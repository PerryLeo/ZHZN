// 仅在独立的本地空白 MySQL 库中执行：node tests/account-deletion.mysql.js
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import app from '../src/app.js';
import sequelize from '../src/config/database.js';
import { syncDB, Device, User, DeviceGroup, DeviceGroupMember, BluetoothDeviceGroup,
  BluetoothDeviceGroupMember, RebindLog, OtaBatch, OtaTask, AppRelease } from '../src/models/index.js';
import { reserveActivity } from '../src/services/deviceActivity.js';

assert.equal(process.env.NODE_ENV, 'test');
assert.equal(sequelize.config.database, 'ckzs_delete_test');
assert.equal(sequelize.config.host, '127.0.0.1');
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  assert.deepEqual(await sequelize.getQueryInterface().showAllTables(), [], '只允许空白测试库');
  await syncDB();
  const request = async (route, token, data = {}, status = 200) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/users/' + route, {
      method: route === 'profile' ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: route === 'profile' ? undefined : JSON.stringify(data),
    });
    const result = await response.json();
    assert.equal(response.status, status, result.message);
    return result.data;
  };
  const password = randomUUID();
  async function register(username) {
    await request('register', '', { username, password }, 201);
    return request('login', '', { username, password });
  }
  const { user, token } = await register('alice');
  const other = await register('bob');
  const userId = user.id;
  const device = await Device.create({ userId, status: 1, deviceCode: '111', mac: 'AA:BB:CC:DD:EE:01', deviceType: 'dtu' });
  const unrelated = await Device.create({ userId: other.user.id, status: 1, deviceCode: '222', deviceType: 'dtu' });
  for (const [Group, Member] of [[DeviceGroup, DeviceGroupMember], [BluetoothDeviceGroup, BluetoothDeviceGroupMember]]) {
    for (const d of [device, unrelated]) {
      const group = await Group.create({ userId: d.userId, name: 'group' });
      await Member.create({ groupId: group.id, deviceId: d.id });
    }
  }
  const preview = () => request('deleteAccount/preview', token);
  const remove = (ticket, status, extra = {}) => request('deleteAccount', token, {
    ...ticket, confirmed: true, password, userId: other.user.id, ...extra,
  }, status);
  const old = await preview();
  await Device.create({ userId, status: 1, deviceCode: 'BT-AABBCCDDEE02', mac: 'AA:BB:CC:DD:EE:02', deviceType: 'bluetooth' });
  await remove(old, 409);
  const ticket = await preview();
  assert.equal(ticket.deviceCount, 2);
  assert.equal(ticket.groupCount, 2);
  await remove(ticket, 400, { confirmed: false });
  await remove(ticket, 403, { password: randomUUID() });
  await remove(ticket, 409, { signature: 'bad' });
  const release = reserveActivity(['111']);
  try { await remove(ticket, 409); } finally { release(); }

  const details = { operatorId: other.user.id, firmwareFile: 'test.pkg', firmwareSize: 100, firmwareSha256: 'a'.repeat(64) };
  const batch = await OtaBatch.create({ ...details, scope: 'all' });
  const task = await OtaTask.create({ ...details, batchId: batch.id, ownerId: userId, deviceCode: '111' });
  await remove(ticket, 409);
  await task.update({ status: 'failed' });
  await OtaTask.create({ ...details, batchId: batch.id, ownerId: other.user.id, deviceCode: '222', status: 'success' });
  const personal = await OtaBatch.create({ ...details, scope: 'user', targetUserId: userId, targetUserName: user.username });
  await OtaTask.create({ ...details, batchId: personal.id, ownerId: userId, deviceCode: '111', status: 'success' });
  const log = { userId: other.user.id, action: 'transfer', deviceId: unrelated.id, deviceCode: '222', mac: device.mac };
  await RebindLog.create({ ...log, id: randomUUID(), previousBindings: [{ userId }] });
  await RebindLog.create({ ...log, id: randomUUID(), previousBindings: [{ userId: other.user.id }] });
  User.addHook('beforeDestroy', 'rollback', async (_, { transaction }) => {
    assert.equal(await Device.count({ where: { userId }, transaction }), 0);
    throw new Error('模拟最后一步失败');
  });
  await remove(ticket, 500);
  User.removeHook('beforeDestroy', 'rollback');
  for (const model of [User, DeviceGroupMember, BluetoothDeviceGroupMember, OtaBatch, RebindLog]) {
    assert.equal(await model.count(), 2);
  }
  assert.equal(await Device.count(), 3);
  assert.equal(await OtaTask.count(), 3);
  await remove(ticket, 200);
  await request('profile', token, {}, 401);
  await request('profile', other.token);
  for (const model of [User, Device, DeviceGroup, BluetoothDeviceGroup, DeviceGroupMember,
    BluetoothDeviceGroupMember, RebindLog, OtaBatch, OtaTask]) {
    assert.equal(await model.count(), 1, model.name);
  }
  assert.equal((await unrelated.reload()).userId, other.user.id);
  assert.equal((await batch.reload()).targetCount, 1);
  assert.equal(batch.status, 'success');
  assert.equal((await RebindLog.findOne()).previousBindings[0].userId, other.user.id);

  const fresh = await register('alice');
  assert.notEqual(fresh.user.id, userId);
  await request('profile', token, {}, 401);
  const empty = await request('deleteAccount/preview', fresh.token);
  assert.equal(empty.deviceCount, 0);
  await request('deleteAccount', fresh.token, { ...empty, confirmed: true, password });
  await User.update({ role: 'admin' }, { where: { id: other.user.id } });
  const adminTicket = await request('deleteAccount/preview', other.token);
  await request('deleteAccount', other.token, { ...adminTicket, confirmed: true, password }, 409);
  const second = await register('second');
  await User.update({ role: 'admin' }, { where: { id: second.user.id } });
  await AppRelease.create({ operatorId: other.user.id, operatorName: 'bob', packageName: 'test', versionName: 'test',
    versionCode: 1, certificateSha256: 'test', fileName: 'test.apk', fileSize: 1, sha256: 'a'.repeat(64) });
  await request('deleteAccount', other.token, { ...adminTicket, confirmed: true, password });
  const apk = await AppRelease.findOne();
  assert.equal(apk.operatorId, 0);
  assert.equal(apk.operatorName, null);
  console.log('PASS account deletion MySQL + HTTP');
} finally {
  server.close();
  await sequelize.close();
}
