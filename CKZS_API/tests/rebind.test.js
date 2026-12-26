import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import sequelize from '../src/config/database.js';
import { Device, RebindLog, DeviceGroupMember, BluetoothDeviceGroupMember, OtaTask } from '../src/models/index.js';
import { classify, confirmRebind, makeTarget, previewRebind } from '../src/services/rebind.service.js';
import { reserveActivity, trackActivity } from '../src/services/deviceActivity.js';
import { UserController } from '../src/controllers/user.controller.js';

const a = 'AA:BB:CC:DD:EE:01';
const b = 'AA:BB:CC:DD:EE:02';
const body = { deviceCode: '111', mac: a, deviceName: 'JDY', allowRebindPrompt: true };
const bt = { deviceType: 'bluetooth', mac: a, deviceName: 'JDY', allowRebindPrompt: true };
const row = (id, userId, code = '111', mac = a) => ({
  id, userId, mac, deviceCode: code, deviceType: code.startsWith('BT-') ? 'bluetooth' : 'dtu',
  status: userId ? 1 : 0, online: 1, deviceName: 'JDY', remarkName: '旧备注', bindAt: null,
});
const call = (method, body, id) => UserController[method]({ body, user: { id } }, {
  status(status) { this.statusCode = status; return this; },
  json(json) { return { ...json, status: this.statusCode }; },
});

function setup(t, rows) {
  const state = { rows, logs: [], tasks: [], groups: rows.map(r => r.id), bluetooth: rows.map(r => r.id) };
  const tx = { LOCK: { UPDATE: true }, async rollback() {} };
  t.mock.method(sequelize, 'transaction', async fn => {
    if (!fn) return tx;
    const before = structuredClone(state);
    try { return await fn(tx); } catch (error) { Object.assign(state, before); throw error; }
  });
  const model = data => ({
    ...data,
    async update(fields, { transaction }) {
      assert.equal(transaction, tx);
      Object.assign(this, fields);
      Object.assign(data, fields);
    },
    async destroy({ transaction }) {
      assert.equal(transaction, tx);
      assert.equal(this.userId, null);
      assert.equal(this.status, 0);
      assert.equal(this.bindAt, null);
      assert.equal(this.online, 0);
      state.rows = state.rows.filter(r => r !== data);
    },
  });
  t.mock.method(Device, 'findOne', async ({ where }) =>
    state.rows.find(r => Object.entries(where).every(([k,v]) => r[k] === v)));
  t.mock.method(Device, 'findAll', async ({ where }) => state.rows.filter(r =>
    where[Op.or].some(cond => Object.entries(cond).every(([k,v]) => r[k] === v))).map(model));
  t.mock.method(Device, 'create', async (data, { transaction }) => {
    assert.equal(transaction, tx);
    const record = { id: 99, ...data };
    state.rows.push(record);
    return model(record);
  });
  for (const [Model, key] of [[DeviceGroupMember, 'groups'], [BluetoothDeviceGroupMember, 'bluetooth']]) {
    t.mock.method(Model, 'destroy', async ({ where, transaction }) => {
      assert.equal(transaction, tx);
      state[key] = state[key].filter(id => id !== where.deviceId);
    });
  }
  t.mock.method(RebindLog, 'count', async () => state.logs.length);
  t.mock.method(RebindLog, 'findByPk', async id => state.logs.find(log => log.id === id));
  t.mock.method(RebindLog, 'create', async (log, { transaction }) => {
    assert.equal(transaction, tx);
    if (state.fail) throw new Error('模拟日志写入失败');
    state.logs.push(log);
  });
  t.mock.method(OtaTask, 'findOne', async ({ where }) => state.tasks.find(task =>
    where.deviceCode[Op.in].includes(task.deviceCode) && where.status[Op.in].includes(task.status)));
  t.mock.method(OtaTask, 'update', async (values, { where, transaction }) => {
    assert.equal(transaction, tx);
    for (const task of state.tasks) {
      if (where.deviceCode[Op.in].includes(task.deviceCode) && task.status === where.status) Object.assign(task, values);
    }
  });
  return state;
}

for (const input of [body, bt]) {
  test((input.deviceCode ? '4G' : '蓝牙') + ' A→B→A，旧确认不能再次夺回，旧账号禁止写入', async t => {
    const code = makeTarget(input, 1).deviceCode;
    const state = setup(t, [row(1, 1, code)]);
    const stale = await previewRebind(input, 2);
    for (const user of [2, 1]) {
      const conflict = await call('bindDevice', input, user);
      assert.equal(conflict.status, 409);
      const request = { ...input, ticket: conflict.data.ticket };
      assert.equal(state.rows[0].userId, 3 - user);
      assert.equal((await call('rebindDevice', request, user)).code, 0);
      assert.equal((await call('rebindDevice', request, user)).code, 0);
      assert.equal(state.rows.length, 1);
      assert.equal(state.rows[0].userId, user);
      assert.equal(state.rows[0].remarkName, 'JDY');
      assert.equal((await call('checkBinding', { deviceCode: code, mac: a }, 3 - user)).status, 403);
    }
    assert.equal(state.logs.length, 2);
    assert.deepEqual(state.groups, []);
    assert.deepEqual(state.bluetooth, []);
    state.rows[0].bindAt = null; // 模拟时间精度不足，前后快照完全一致
    await assert.rejects(confirmRebind({ ...input, ticket: stale }, 2));
  });
}

test('拆 4G 模块时先解绑再删除并新建 BT 记录', async t => {
  const state = setup(t, [row(1, 1)]);
  const input = { ...bt, boundSource: '111' };
  const { data } = await call('bindDevice', input, 1);
  await confirmRebind({ ...input, ticket: data.ticket }, 1);
  assert.equal(state.rows[0].deviceCode, 'BT-AABBCCDDEE01');
  assert.equal(state.rows[0].deviceType, 'bluetooth');
  assert.equal(state.rows[0].id, 99);
  assert.equal(state.logs[0].previousBindings[0].userId, 1);
});

test('两台本人设备重组，先清两边分组和旧记录，旧升级失败任务不可重试', async t => {
  const state = setup(t, [row(1, 1, '111', b), row(2, 1, '222', a)]);
  state.tasks.push({ deviceCode: '222', status: 'failed' });
  const input = { ...body, boundSource: '222' };
  const ticket = (await call('bindDevice', input, 1)).data.ticket;
  const request = { ...input, ticket };
  state.fail = true;
  const before = structuredClone(state);
  await assert.rejects(confirmRebind(request, 1), /模拟/);
  assert.deepEqual(state, before);
  state.fail = false;
  await confirmRebind(request, 1);
  assert.deepEqual(state.rows.map(r => [r.id, r.deviceCode, r.mac]), [[99, '111', a]]);
  assert.deepEqual(state.groups, []);
  assert.deepEqual(state.bluetooth, []);
  assert.equal(state.tasks[0].rebindInvalidated, true);
});

test('未知、混合归属、补录不符、旧升级来源不发确认凭据', () => {
  const target = makeTarget(body, 1);
  assert.equal(classify([row(1, 1, '111', b), row(2, 2, '222')], target), null);
  assert.equal(classify([row(1, 2, '111', null), row(2, 3, 'BT-AABBCCDDEE01')], target), null);
  assert.equal(classify([row(1, 2)], { ...target, backfill: true }), null);
  assert.equal(classify([row(1, 2)], { ...target, upgradeFrom: 'BT-AABBCCDDEE01' }), null);
  assert.equal(makeTarget({ ...body, mac: null }, 1), null);
  assert.equal(makeTarget({ ...body, deviceCode: '0000' }, 1), null);
});

test('禁止篡改、过期、身份变化、在途指令、待升级期间换绑', async t => {
  const state = setup(t, [row(1, 1)]);
  const ticket = await previewRebind(body, 2);
  const request = { ...body, ticket };
  await assert.rejects(confirmRebind(request, 3));
  await assert.rejects(confirmRebind({ ...request, mac: b }, 2));
  await assert.rejects(confirmRebind({ ...request, ticket: { ...ticket, expires: 0 } }, 2));
  const release = reserveActivity(['111']);
  try { await assert.rejects(confirmRebind(request, 2), /指令/); } finally { release(); }
  state.tasks.push({ deviceCode: '111', status: 'pending' });
  await assert.rejects(confirmRebind(request, 2), /升级/);
  state.tasks = [];
  state.rows[0].userId = 3;
  await assert.rejects(confirmRebind(request, 2));
  assert.equal(state.logs.length, 0);
});

test('换绑期间禁止新指令、批量任务和 OTA 调度，结束后恢复', async () => {
  const release = reserveActivity(['111'], true);
  const route = trackActivity(async () => 'ok');
  const req = { body: { deviceCodes: ['111', '222'] } };
  const res = { status(code) { return { json: () => code }; } };
  try {
    assert.equal(await route(req, res), 409);
    assert.equal(reserveActivity([], false, true), null);
  } finally { release(); }
  assert.equal(await route(req, res), 'ok');
});

for (const [action, records] of [
  ['board', [row(1, 1, '111', b)]],
  ['module', [row(1, 1, '222')]],
  ['merge', [row(1, 2, '111', null), row(2, 1, 'BT-AABBCCDDEE01')]],
]) {
  test(action + ' 换绑后地址唯一且旧模块释放', async t => {
    const state = setup(t, records);
    const ticket = await previewRebind(body, 2);
    await confirmRebind({ ...body, ticket }, 2);
    assert.equal(state.logs[0].action, action);
    assert.deepEqual(state.rows.filter(r => r.mac === a).map(r => [r.deviceCode, r.userId]), [['111', 2]]);
    if (action === 'module') {
      const old = state.rows.find(r => r.deviceCode === '222');
      assert.equal(old.mac, null);
      assert.equal(old.userId, null);
    }
  });
}
