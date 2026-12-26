import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { AdminController } from '../src/controllers/admin.controller.js';
import { DeviceController } from '../src/controllers/device.controller.js';
import sequelize from '../src/config/database.js';
import { Device, DeviceGroupMember, BluetoothDeviceGroupMember, User } from '../src/models/index.js';
import { UserController } from '../src/controllers/user.controller.js';

const call = async (method, body, id = 1, query = {}) => {
  const res = { status(code) { this.code = code; return this; }, json(data) { return { ...data, status: this.code }; } };
  return UserController[method]({ body, query, user: { id } }, res);
};

test('蓝牙账号绑定、旧设备补录、备注与归属校验', async t => {
  const devices = [];
  let nextId = 1;
  t.mock.method(sequelize, 'transaction', async () => ({ LOCK: { UPDATE: true }, commit() {}, rollback() {} }));
  t.mock.method(Device, 'findOne', async ({ where }) => devices.find(d => Object.entries(where).every(([k,v]) => d[k] === v)));
  t.mock.method(Device, 'create', async data => {
    const device = { id: nextId++, ...data, save() {} };
    devices.push(device);
    return device;
  });
  const bt = { deviceName: 'JDY-1', deviceType: 'bluetooth', mac: 'aa-bb-cc-dd-ee-01' };
  const first = (await call('bindDevice', bt)).data;
  assert.equal(first.mac, 'AA:BB:CC:DD:EE:01');
  assert.equal(first.deviceCode, 'BT-AABBCCDDEE01');
  assert.equal(first.remarkName, bt.deviceName);
  const otherUserBt = await call('bindDevice', bt, 2);
  assert.equal(otherUserBt.status, 409);
  assert.equal(otherUserBt.data?.reason, 'DEVICE_BOUND_OTHER_USER');
  await call('updateDeviceRemark', { deviceCode: first.deviceCode, remarkName: '一号' });
  await call('bindDevice', { ...bt, deviceName: 'JDY-2' });
  assert.equal(first.deviceName, 'JDY-1');
  assert.equal(first.remarkName, '一号');
  const legacy = { deviceCode: '123456789', deviceName: 'LY-SPP' };
  const dtu = (await call('bindDevice', legacy)).data;
  assert.equal(dtu.mac, null);
  const fill = { ...legacy, mac: 'AABBCCDDEE02', backfillOnly: true };
  assert.equal((await call('bindDevice', fill, 2)).status, 403);
  const conflictFill = await call('bindDevice', { ...fill, mac: bt.mac });
  assert.equal(conflictFill.status, 409);
  assert.equal(conflictFill.data?.reason, 'MAC_REGISTERED_OTHER_BLUETOOTH_RECORD');
  assert.equal(dtu.mac, null);
  assert.equal((await call('bindDevice', fill)).status, 200);
  assert.equal(dtu.mac, 'AA:BB:CC:DD:EE:02');
  assert.equal((await call('bindDevice', { ...fill, deviceCode: '987' })).status, 403);
  const emptyImei = await call('bindDevice', { ...legacy, deviceCode: '' });
  assert.equal(emptyImei.status, 400);
  assert.equal(emptyImei.message, '未获取到有效 IMEI，无法绑定设备');
  const zeroImei = await call('bindDevice', { ...legacy, deviceCode: '0000' });
  assert.equal(zeroImei.status, 400);
  assert.equal(zeroImei.message, '未获取到有效 IMEI，无法绑定设备');
  const upgrade = { deviceName: 'JDY-2', deviceCode: '987654321', mac: bt.mac, upgradeFrom: first.deviceCode };
  const originalBindAt = first.bindAt;
  assert.equal((await call('bindDevice', upgrade, 2)).status, 409);
  assert.equal((await call('bindDevice', { ...upgrade, deviceCode: legacy.deviceCode })).status, 409);
  assert.equal((await call('bindDevice', { ...upgrade, mac: 'AABBCCDDEE03', upgradeFrom: 'BT-AABBCCDDEE03' })).status, 409);
  assert.equal(first.deviceType, 'bluetooth');
  const upgraded = await call('bindDevice', upgrade);
  assert.equal(upgraded.status, 200);
  assert.equal(upgraded.data, first);
  assert.equal(first.deviceCode, upgrade.deviceCode);
  assert.equal(first.deviceType, 'dtu');
  assert.equal(first.deviceName, 'JDY-1');
  assert.equal(first.remarkName, '一号');
  assert.equal(first.bindAt, originalBindAt);
  assert.equal(first.userId, 1);
  assert.equal((await call('bindDevice', upgrade)).status, 200);
  assert.equal(devices.length, 2);

  const cached = { ...bt, mac: 'AABBCCDDEE04', remarkName: '旧蓝牙备注' };
  const imported = (await call('bindDevice', cached)).data;
  assert.equal(imported.deviceName, bt.deviceName);
  assert.equal(imported.remarkName, cached.remarkName);
  const cached4g = { ...legacy, mac: 'AABBCCDDEE05', deviceCode: '777', remarkName: '旧4G备注' };
  assert.equal((await call('bindDevice', cached4g)).data.remarkName, cached4g.remarkName);
  await call('updateDeviceRemark', { deviceCode: imported.deviceCode, remarkName: '新备注' });
  await call('bindDevice', cached);
  assert.equal(imported.remarkName, '新备注');
  assert.equal((await call('bindDevice', cached, 2)).status, 409);
});

test('4G 首次蓝牙绑定、重复提交、解绑重绑与冲突可区分且不覆盖数据', async t => {
  const devices = [];
  let nextId = 100;
  t.mock.method(sequelize, 'transaction', async () => ({ LOCK: { UPDATE: true }, commit() {}, rollback() {} }));
  t.mock.method(Device, 'findOne', async ({ where }) => devices.find(d => Object.entries(where).every(([k, v]) => d[k] === v)));
  t.mock.method(Device, 'create', async data => {
    const device = { id: nextId++, ...data, save() {} };
    devices.push(device);
    return device;
  });
  t.mock.method(DeviceGroupMember, 'destroy', async () => 0);
  t.mock.method(BluetoothDeviceGroupMember, 'destroy', async () => 0);

  // 1. 4G 首次蓝牙绑定只产生一条记录
  const payload = { deviceCode: '868926083600001', mac: '11:22:33:44:55:66', deviceName: 'LY-SPP-001', remarkName: '一号棚' };
  const firstBind = await call('bindDevice', payload, 1);
  assert.equal(firstBind.status, 200);
  assert.equal(devices.length, 1);
  assert.equal(firstBind.data.deviceType, 'dtu');
  assert.equal(firstBind.data.mac, '11:22:33:44:55:66');
  const originalId = firstBind.data.id;

  // 2. 重复提交返回同一条记录，不新增
  const dupBind = await call('bindDevice', payload, 1);
  assert.equal(dupBind.status, 200);
  assert.equal(dupBind.data.id, originalId);
  assert.equal(devices.length, 1);

  // 3. 已有不同 MAC 冲突不覆盖原 MAC
  const diffMac = await call('bindDevice', { ...payload, mac: 'AA:BB:CC:DD:EE:FF' }, 1);
  assert.equal(diffMac.status, 409);
  assert.equal(diffMac.data?.reason, 'DEVICE_MAC_MISMATCH');
  assert.equal(diffMac.message, '该设备已登记其他蓝牙地址，请核实后处理');
  assert.equal(firstBind.data.mac, '11:22:33:44:55:66');

  // 4. 其他账号绑定冲突不覆盖原归属
  const otherUser = await call('bindDevice', payload, 2);
  assert.equal(otherUser.status, 409);
  assert.equal(otherUser.data?.reason, 'DEVICE_BOUND_OTHER_USER');
  assert.equal(firstBind.data.userId, 1);

  // 5. 纯蓝牙尝试占用已登记 4G 的 MAC 返回可区分冲突
  const btOn4gMac = await call('bindDevice', { deviceType: 'bluetooth', mac: '11:22:33:44:55:66', deviceName: 'LY-SPP-001' }, 1);
  assert.equal(btOn4gMac.status, 409);
  assert.equal(btOn4gMac.data?.reason, 'MAC_REGISTERED_OTHER_4G_RECORD');
  assert.equal(devices.length, 1);

  // 6. 解绑只清除绑定关系，保留设备编码和 MAC，同 MAC 重绑复用原记录
  const unbindRes = await call('unbindDevice', { deviceCode: payload.deviceCode }, 1);
  assert.equal(unbindRes.status, 200);
  assert.equal(firstBind.data.userId, null);
  assert.equal(firstBind.data.status, 0);
  assert.equal(firstBind.data.deviceCode, payload.deviceCode);
  assert.equal(firstBind.data.mac, '11:22:33:44:55:66');

  const rebindRes = await call('bindDevice', { deviceCode: payload.deviceCode, mac: payload.mac, deviceName: 'LY-SPP-001' }, 1);
  assert.equal(rebindRes.status, 200);
  assert.equal(rebindRes.data.id, originalId);
  assert.equal(rebindRes.data.userId, 1);
  assert.equal(rebindRes.data.status, 1);
  assert.equal(rebindRes.data.remarkName, '一号棚');
  assert.equal(devices.length, 1);

  // 7. abc 场景：4G(868926083637386, mac=null, 未绑定) 与 BT-66C6BC2CD7AA(未绑定) 同时存在时返回 409 且不修改任一记录
  const abcDtu = {
    id: 201, deviceCode: '868926083637386', deviceType: 'dtu', deviceName: 'LY-SPP-048',
    remarkName: '48', mac: null, userId: null, status: 0, online: 0, bindAt: null, save() {},
  };
  const abcBt = {
    id: 202, deviceCode: 'BT-66C6BC2CD7AA', deviceType: 'bluetooth', deviceName: 'LY-SPP-048',
    remarkName: '48', mac: '66:C6:BC:2C:D7:AA', userId: null, status: 0, online: 0, bindAt: null, save() {},
  };
  devices.push(abcDtu, abcBt);
  const abcConflict = await call('bindDevice', {
    deviceCode: '868926083637386',
    mac: '66:C6:BC:2C:D7:AA',
    deviceName: 'LY-SPP-048',
  }, 32);
  assert.equal(abcConflict.status, 409);
  assert.equal(abcConflict.data?.reason, 'MAC_REGISTERED_OTHER_BLUETOOTH_RECORD');
  assert.equal(abcDtu.mac, null);
  assert.equal(abcDtu.userId, null);
  assert.equal(abcBt.userId, null);
  assert.equal(abcBt.deviceCode, 'BT-66C6BC2CD7AA');
});

test('4G 列表与汇总排除纯蓝牙，蓝牙视图包含当前账号全部绑定设备（含 4G 与纯蓝牙）', async t => {
  const filters = [];
  t.mock.method(Device, 'findAndCountAll', async ({ where }) => {
    filters.push(where);
    return { count: 0, rows: [] };
  });
  t.mock.method(Device, 'count', async ({ where }) => { filters.push(where); return 0; });
  await call('myDevices', {});
  await call('myDeviceSummary', {});
  assert.equal(filters.length, 3);
  for (const filter of filters) assert.equal(filter.deviceType, 'dtu');
  await call('myDevices', {}, 2, { view: 'bluetooth' });
  assert.deepEqual(filters[3], { userId: 2, status: 1 });
});

test('管理端 4G 列表只查 4G，蓝牙列表展示 4G 和纯蓝牙所有已登记记录并支持筛选', async t => {
  const filters = [];
  const user = { id: 1, toJSON: () => ({ id: 1 }) };
  t.mock.method(User, 'count', async () => 1);
  t.mock.method(User, 'findByPk', async () => user);
  t.mock.method(User, 'findAndCountAll', async () => ({ rows: [user], count: 1 }));
  for (const [method, result] of [
    ['count', 0], ['findAll', [{ id: 1 }]], ['findAndCountAll', { rows: [], count: 0 }],
  ]) {
    t.mock.method(Device, method, async options => {
      filters.push(options?.where);
      return result;
    });
  }
  const res = { status(code) { this.code = code; return this; }, json(body) { return { ...body, status: this.code }; } };
  for (const [method, sortBy] of [['dashboard'], ['users'], ['userDevices'], ['devices'], ['devices', 'remarkName']]) {
    const query = { keyword: 'JDY', deviceType: 'bluetooth', sortBy };
    const result = await AdminController[method]({ params: { id: 1 }, query }, res);
    assert.equal(result.code, 0, result.message);
  }
  assert.equal(filters.length, 10);
  for (const filter of filters) assert.equal(filter?.deviceType, 'dtu');

  // 管理端蓝牙列表默认包含 dtu + bluetooth（不限制绑定状态）
  filters.length = 0;
  const btAll = await AdminController.bluetoothDevices({ query: {} }, res);
  assert.equal(btAll.code, 0);
  assert.deepEqual(filters[0].deviceType, { [Op.in]: ['dtu', 'bluetooth'] });
  assert.equal('status' in filters[0], false);

  // 支持按设备类型和蓝牙地址状态筛选
  filters.length = 0;
  await AdminController.bluetoothDevices({ query: { deviceType: 'dtu', macStatus: 'missing' } }, res);
  assert.equal(filters[0].deviceType, 'dtu');
  assert.equal(filters[0].mac, null);
});

test('纯蓝牙设备禁止通过 4G 远程控制接口下发指令', async t => {
  t.mock.method(Device, 'findOne', async () => ({
    id: 9, deviceCode: 'BT-AABBCCDDEE01', deviceType: 'bluetooth', userId: 1, status: 1, online: 1,
  }));
  const res = { status(code) { this.code = code; return this; }, json(body) { return { ...body, status: this.code }; } };
  const result = await DeviceController.sendCommand(
    { user: { id: 1 }, body: { deviceCode: 'BT-AABBCCDDEE01', type: 'send', params: { data: '$#' } } },
    res
  );
  assert.equal(result.status, 403);
});
