import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdminController } from '../src/controllers/admin.controller.js';
import sequelize from '../src/config/database.js';
import { Device, User } from '../src/models/index.js';
import { UserController } from '../src/controllers/user.controller.js';

const call = async (method, body, id = 1, query = {}) => {
  const res = { status(code) { this.code = code; return this; }, json(data) { return { ...data, status: this.code }; } };
  return UserController[method]({ body, query, user: { id } }, res);
};

test('蓝牙账号绑定、旧设备补录、备注与归属校验', async t => {
  const devices = [];
  t.mock.method(sequelize, 'transaction', async () => ({ LOCK: { UPDATE: true }, commit() {}, rollback() {} }));
  t.mock.method(Device, 'findOne', async ({ where }) => devices.find(d => Object.entries(where).every(([k,v]) => d[k] === v)));
  t.mock.method(Device, 'create', async data => {
    const device = { ...data, save() {} };
    devices.push(device);
    return device;
  });
  const bt = { deviceName: 'JDY-1', deviceType: 'bluetooth', mac: 'aa-bb-cc-dd-ee-01' };
  const first = (await call('bindDevice', bt)).data;
  assert.equal(first.mac, 'AA:BB:CC:DD:EE:01');
  assert.equal(first.deviceCode, 'BT-AABBCCDDEE01');
  assert.equal(first.remarkName, bt.deviceName);
  assert.equal((await call('bindDevice', bt, 2)).status, 409);
  await call('updateDeviceRemark', { deviceCode: first.deviceCode, remarkName: '一号' });
  await call('bindDevice', { ...bt, deviceName: 'JDY-2' });
  assert.equal(first.deviceName, 'JDY-1');
  assert.equal(first.remarkName, '一号');
  const legacy = { deviceCode: '123456789', deviceName: 'LY-SPP' };
  const dtu = (await call('bindDevice', legacy)).data;
  assert.equal(dtu.mac, null);
  const fill = { ...legacy, mac: 'AABBCCDDEE02', backfillOnly: true };
  assert.equal((await call('bindDevice', fill, 2)).status, 403);
  assert.equal((await call('bindDevice', { ...fill, mac: bt.mac })).status, 409);
  assert.equal((await call('bindDevice', fill)).status, 200);
  assert.equal(dtu.mac, 'AA:BB:CC:DD:EE:02');
  assert.equal((await call('bindDevice', { ...fill, deviceCode: '987' })).status, 403);
  assert.equal((await call('bindDevice', { ...legacy, deviceCode: '0000' })).status, 400);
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

test('4G 列表与汇总排除纯蓝牙，蓝牙视图包含当前账号全部绑定设备', async t => {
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

test('管理端概览、用户设备数、用户详情、搜索和分页只查询 4G 设备', async t => {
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
  const res = { status(code) { this.code = code; return this; }, json(body) { return body; } };
  for (const [method, sortBy] of [['dashboard'], ['users'], ['userDevices'], ['devices'], ['devices', 'remarkName']]) {
    const query = { keyword: 'JDY', deviceType: 'bluetooth', sortBy };
    const result = await AdminController[method]({ params: { id: 1 }, query }, res);
    assert.equal(result.code, 0, result.message);
  }
  assert.equal(filters.length, 10);
  for (const filter of filters) assert.equal(filter?.deviceType, 'dtu');
});
