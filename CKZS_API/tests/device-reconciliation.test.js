import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { auditSplitDevices, mergeVerifiedDevice } from '../src/services/deviceReconciliation.service.js';
import { decideIdentityBindAction, parseDeviceIdentity } from '../../CKZS/common/bluetoothIdentity.js';

const createMockStore = ({ devices, users = [], dtuGroups = [], btGroups = [], dtuMembers = [], btMembers = [], otaTasks = [] }) => {
  const writes = [];
  const lockOrder = [];

  const attachRowMethods = (row) => Object.assign(row, {
    toJSON() {
      const { toJSON, save, destroy, ...rest } = this;
      return { ...rest };
    },
    async save() {
      writes.push({ op: 'device.save', id: this.id, mac: this.mac });
      // 模拟 MySQL uniq_devices_mac 唯一索引校验
      if (this.mac && devices.some((d) => d.id !== this.id && d.mac === this.mac)) {
        throw Object.assign(new Error('Duplicate entry for uniq_devices_mac'), { name: 'SequelizeUniqueConstraintError' });
      }
      return this;
    },
    async destroy() {
      writes.push({ op: 'device.destroy', id: this.id, deviceCode: this.deviceCode });
      const idx = devices.findIndex((d) => d.id === this.id);
      if (idx !== -1) devices.splice(idx, 1);
    },
  });

  devices.forEach(attachRowMethods);

  const filterList = (list, where = {}) => list.filter((row) => Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && Op.in in value) return value[Op.in].includes(row[key]);
    return row[key] === value;
  }));

  const models = {
    User: {
      async findAll({ where } = {}) {
        return where ? filterList(users, where) : [...users];
      },
    },
    Device: {
      async findAll() {
        return devices.map((d) => ({
          ...d,
          owner: d.userId ? users.find((u) => u.id === d.userId) || null : null,
          toJSON: () => ({
            ...d.toJSON(),
            owner: d.userId ? users.find((u) => u.id === d.userId) || null : null,
          }),
        }));
      },
      async findByPk(id, options = {}) {
        if (options.lock) lockOrder.push(id);
        return devices.find((d) => d.id === id) || null;
      },
      async findOne({ where } = {}) {
        return filterList(devices, where)[0] || null;
      },
    },
    DeviceGroup: {
      async findAll() { return [...dtuGroups]; },
    },
    BluetoothDeviceGroup: {
      async findAll() { return [...btGroups]; },
    },
    DeviceGroupMember: {
      async findAll({ where } = {}) { return where ? filterList(dtuMembers, where) : [...dtuMembers]; },
    },
    BluetoothDeviceGroupMember: {
      async findAll({ where } = {}) { return where ? filterList(btMembers, where) : [...btMembers]; },
      async destroy({ where }) {
        writes.push({ op: 'btGroupMember.destroy', where });
        const toDelete = filterList(btMembers, where);
        for (const row of toDelete) {
          const idx = btMembers.indexOf(row);
          if (idx !== -1) btMembers.splice(idx, 1);
        }
        return toDelete.length;
      },
      async update(values, { where }) {
        writes.push({ op: 'btGroupMember.update', values, where });
        const targets = filterList(btMembers, where);
        targets.forEach((row) => Object.assign(row, values));
        return [targets.length];
      },
    },
    OtaTask: {
      async findAll({ where } = {}) { return where ? filterList(otaTasks, where) : [...otaTasks]; },
    },
  };

  let txCount = 0;
  let commits = 0;
  let rollbacks = 0;
  const mockSequelize = {
    async transaction() {
      txCount += 1;
      const tx = {
        LOCK: { UPDATE: 'UPDATE' },
        finished: false,
        async commit() { tx.finished = true; commits += 1; },
        async rollback() { tx.finished = true; rollbacks += 1; },
      };
      return tx;
    },
  };

  return {
    models,
    sequelize: mockSequelize,
    writes,
    lockOrder,
    stats: () => ({ txCount, commits, rollbacks }),
    btMembers,
    devices,
  };
};

test('App 蓝牙身份解析：有效 IMEI 按 4G 绑定，DTU_IMEI:ERROR 直接按纯蓝牙绑定，超时与不完整回包不写入', () => {
  assert.deepEqual(
    parseDeviceIdentity(['<Idle|Fan:OFF|Times:0>', 'DTU_IMEI:868926083637386']),
    { kind: 'imei', imei: '868926083637386' }
  );
  assert.deepEqual(parseDeviceIdentity(['DTU_IMEI:000000000000000']), { kind: 'unknown' });
  assert.deepEqual(parseDeviceIdentity(['<Idle|Fan:OFF|Times:0>', '$1=5|$2=5']), { kind: 'unknown' });
  assert.deepEqual(parseDeviceIdentity(['DTU_IMEI:ERROR']), { kind: 'pure_bluetooth' });

  // 首次蓝牙连接：有效 IMEI -> bind_4g
  assert.deepEqual(
    decideIdentityBindAction({
      identity: { kind: 'imei', imei: '868926083637386' },
      account: true,
      addingDevice: true,
      identityPending: true,
    }),
    { action: 'bind_4g', imei: '868926083637386', backfillOnly: false }
  );

  // DTU_IMEI:ERROR -> 直接按纯蓝牙绑定
  assert.deepEqual(
    decideIdentityBindAction({
      identity: { kind: 'pure_bluetooth' },
      account: true,
      addingDevice: true,
      identityPending: true,
    }),
    { action: 'bind_bluetooth' }
  );

  // 补录未登记 MAC 的 4G 设备时，IMEI 不一致或连到纯蓝牙设备必须拒绝
  assert.deepEqual(
    decideIdentityBindAction({
      identity: { kind: 'imei', imei: '868926083699999' },
      account: true,
      addingDevice: true,
      targetDeviceCode: '868926083637386',
      identityPending: true,
    }),
    { action: 'target_mismatch', imei: '868926083699999', expectedDeviceCode: '868926083637386' }
  );
  assert.deepEqual(
    decideIdentityBindAction({
      identity: { kind: 'pure_bluetooth' },
      account: true,
      addingDevice: true,
      targetDeviceCode: '868926083637386',
      identityPending: true,
    }),
    { action: 'target_mismatch', expectedDeviceCode: '868926083637386' }
  );

  // 回包不完整 / 无 IMEI -> 等待直至超时，不触发绑定
  assert.deepEqual(
    decideIdentityBindAction({
      identity: { kind: 'unknown' },
      account: true,
      addingDevice: true,
      identityPending: true,
    }),
    { action: 'wait' }
  );
});

test('只读盘点脚本不写库，输出线索、引用、历史归属并标明仅作线索', async () => {
  const store = createMockStore({
    users: [{ id: 32, username: 'abc' }, { id: 33, username: 'ajie' }],
    devices: [
      { id: 101, deviceCode: '868926083637386', deviceType: 'dtu', deviceName: 'LY-SPP-048', remarkName: '48', mac: null, userId: null, status: 0, bindAt: null },
      { id: 102, deviceCode: 'BT-66C6BC2CD7AA', deviceType: 'bluetooth', deviceName: 'LY-SPP-048', remarkName: '48', mac: '66:C6:BC:2C:D7:AA', userId: null, status: 0, bindAt: null },
      { id: 103, deviceCode: '868926083626637', deviceType: 'dtu', deviceName: 'LY-SPP-036017779', remarkName: '33', mac: null, userId: 33, status: 1, bindAt: '2026-12-20T00:00:00Z' },
      { id: 104, deviceCode: 'BT-94D415F6E4F5', deviceType: 'bluetooth', deviceName: 'LY-SPP-036017779', remarkName: '33', mac: '94:D4:15:F6:E4:F5', userId: 33, status: 1, bindAt: '2026-12-20T00:00:00Z' },
      { id: 105, deviceCode: 'BT-90400C6971E8', deviceType: 'bluetooth', deviceName: 'LY-SPP-036017779', remarkName: 'LY-SPP-036017779', mac: '90:40:0C:69:71:E8', userId: null, status: 0, bindAt: null },
    ],
    btGroups: [{ id: 5, name: '一区蓝牙', userId: 33 }],
    btMembers: [{ groupId: 5, deviceId: 104 }],
    otaTasks: [{ deviceCode: '868926083637386', ownerId: 32, ownerName: 'abc', createdAt: '2026-12-18T00:00:00Z' }],
  });

  const report = await auditSplitDevices({
    models: store.models,
    historicalOwnership: {
      'BT-66C6BC2CD7AA': [{ userId: 32, username: 'abc', source: 'binlog' }],
    },
  });

  assert.equal(report.readOnly, true);
  assert.equal(store.writes.length, 0);
  assert.equal(store.stats().txCount, 0);
  assert.equal(report.summary.candidatePairCount, 3);

  const abcPair = report.candidatePairs.find(
    (p) => p.dtuRecord.deviceCode === '868926083637386' && p.btRecord.deviceCode === 'BT-66C6BC2CD7AA'
  );
  assert.ok(abcPair);
  assert.equal(abcPair.verificationStatus, 'CLUE_ONLY_NEEDS_HARDWARE_VERIFICATION');
  assert.ok(abcPair.clues.includes('SAME_DEVICE_NAME'));
  assert.ok(abcPair.clues.includes('SAME_REMARK_NAME'));
  assert.ok(abcPair.clues.includes('SAME_HISTORICAL_USER'));
  assert.ok(abcPair.clues.includes('BOTH_UNBOUND'));
  assert.equal(abcPair.dtuRecord.references.otaTaskCount, 1);
  assert.equal(abcPair.conflicts.length, 0);

  const conflictPair = report.candidatePairs.find(
    (p) => p.dtuRecord.deviceCode === '868926083626637' && p.btRecord.deviceCode === 'BT-90400C6971E8'
  );
  assert.ok(conflictPair.conflicts.includes('ONE_BOUND_ONE_UNBOUND'));
});

test('单设备修复 dry-run 不写库；核实后的归并保留原 4G 记录、处理蓝牙分组并保持解绑状态', async () => {
  // 场景 A：abc 两条均未绑定记录 — dry-run 绝不写库
  const dryStore = createMockStore({
    users: [{ id: 32, username: 'abc' }],
    devices: [
      { id: 101, deviceCode: '868926083637386', deviceType: 'dtu', deviceName: 'LY-SPP-048', remarkName: '48', mac: null, userId: null, status: 0, bindAt: null },
      { id: 102, deviceCode: 'BT-66C6BC2CD7AA', deviceType: 'bluetooth', deviceName: 'LY-SPP-048', remarkName: '48', mac: '66:C6:BC:2C:D7:AA', userId: null, status: 0, bindAt: null },
    ],
  });

  const dryRes = await mergeVerifiedDevice({
    dtuId: 101,
    btId: 102,
    imei: '868926083637386',
    mac: '66:C6:BC:2C:D7:AA',
    dryRun: true,
    sequelize: dryStore.sequelize,
    models: dryStore.models,
  });
  assert.equal(dryRes.mode, 'dry-run');
  assert.equal(dryRes.status, 'READY_TO_MERGE');
  assert.equal(dryRes.written, false);
  assert.deepEqual(dryRes.resultingBindState, { status: 0, userId: null, username: null });
  assert.equal(dryStore.writes.length, 0);
  assert.equal(dryStore.stats().txCount, 0);
  assert.equal(dryStore.devices.length, 2);

  // 场景 B：apply 事务内按主键顺序加锁、迁移/去重蓝牙分组、先删独立蓝牙再写入 MAC、保留原 4G 记录
  const applyStore = createMockStore({
    users: [{ id: 33, username: 'ajie' }],
    devices: [
      { id: 205, deviceCode: '868926083626637', deviceType: 'dtu', deviceName: 'LY-SPP-036017779', remarkName: '33', mac: null, userId: 33, status: 1, bindAt: '2026-12-20T00:00:00Z' },
      { id: 201, deviceCode: 'BT-94D415F6E4F5', deviceType: 'bluetooth', deviceName: 'LY-SPP-036017779', remarkName: '33', mac: '94:D4:15:F6:E4:F5', userId: 33, status: 1, bindAt: '2026-12-20T00:00:00Z' },
    ],
    btMembers: [
      { groupId: 1, deviceId: 205 },
      { groupId: 1, deviceId: 201 }, // 重复组：应删除 bt 成员
      { groupId: 2, deviceId: 201 }, // 独立组：应迁移到 dtu 205
    ],
  });

  const applyRes = await mergeVerifiedDevice({
    dtuId: 205,
    btId: 201,
    imei: '868926083626637',
    mac: '94-d4-15-f6-e4-f5',
    dryRun: false,
    sequelize: applyStore.sequelize,
    models: applyStore.models,
  });
  assert.equal(applyRes.status, 'MERGED');
  assert.equal(applyRes.written, true);
  assert.deepEqual(applyStore.lockOrder, [201, 205]);
  assert.equal(applyStore.stats().commits, 1);
  assert.equal(applyStore.devices.length, 1);
  assert.equal(applyStore.devices[0].id, 205);
  assert.equal(applyStore.devices[0].deviceCode, '868926083626637');
  assert.equal(applyStore.devices[0].mac, '94:D4:15:F6:E4:F5');
  assert.equal(applyStore.devices[0].userId, 33);
  assert.deepEqual(applyStore.btMembers, [
    { groupId: 1, deviceId: 205 },
    { groupId: 2, deviceId: 205 },
  ]);

  // 场景 C：归属冲突或 4G 已有不同 MAC -> 拒绝归并交人工处理且不写库
  const conflictStore = createMockStore({
    users: [{ id: 1, username: 'u1' }, { id: 2, username: 'u2' }],
    devices: [
      { id: 301, deviceCode: '868926083600009', deviceType: 'dtu', deviceName: 'D9', remarkName: '9', mac: 'AA:BB:CC:DD:EE:09', userId: 1, status: 1, bindAt: null },
      { id: 302, deviceCode: 'BT-66C6BC2CD7AA', deviceType: 'bluetooth', deviceName: 'D9', remarkName: '9', mac: '66:C6:BC:2C:D7:AA', userId: 2, status: 1, bindAt: null },
    ],
  });
  const conflictRes = await mergeVerifiedDevice({
    dtuId: 301,
    btId: 302,
    imei: '868926083600009',
    mac: '66:C6:BC:2C:D7:AA',
    dryRun: false,
    sequelize: conflictStore.sequelize,
    models: conflictStore.models,
  });
  assert.equal(conflictRes.status, 'MANUAL_REVIEW');
  assert.equal(conflictRes.written, false);
  assert.ok(conflictRes.reasons.some((r) => r.startsWith('DTU_HAS_DIFFERENT_MAC')));
  assert.ok(conflictRes.reasons.some((r) => r.startsWith('OWNERSHIP_CONFLICT')));
  assert.equal(conflictStore.writes.length, 0);
  assert.equal(conflictStore.stats().rollbacks, 1);
});
