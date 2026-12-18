import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';
import config from '../src/config/index.js';
import sequelize from '../src/config/database.js';
import { User, Device, DeviceGroup, DeviceGroupMember } from '../src/models/index.js';
import routes from '../src/routes/deviceGroup.routes.js';

test('分组路由支持编辑、清空和删除，限制账号归属及设备类型', async t => {
  const app = express();
  app.use(express.json());
  app.use('/api/device-groups', routes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/device-groups`;
  const request = async (method, body, id = 1) => {
    const token = jwt.sign({ id }, config.jwtSecret, { expiresIn: '1m' });
    const res = await fetch(method === 'POST' ? url : url + '/8', {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, ...(await res.json()) };
  };

  const members = new Map([[9, [1, 2]]]);
  let removed = false;
  let rollbacks = 0;
  const group = {
    id: 8, userId: 1,
    toJSON() { return { id: this.id, name: this.name }; },
    update({ name }) {
      if (name === '重名') throw Object.assign(new Error(), { name: 'SequelizeUniqueConstraintError' });
      this.name = name;
    },
    setDevices(rows) { members.set(this.id, rows.map(row => row.id)); },
    destroy() { removed = true; },
  };
  t.mock.method(User, 'findByPk', async id => ({ id }));
  t.mock.method(sequelize, 'transaction', async () => ({
    LOCK: { UPDATE: true }, commit() {}, rollback() { rollbacks++; },
  }));
  t.mock.method(DeviceGroup, 'create', async data => Object.assign(group, data));
  t.mock.method(DeviceGroup, 'findOne', async ({ where }) =>
    where.userId === group.userId && where.id === group.id ? group : null);
  t.mock.method(Device, 'findAll', async ({ where }) => {
    assert.equal(where.deviceType, 'dtu');
    assert.equal(where.status, 1);
    assert.equal(where.userId, 1);
    return where.id[Op.in].filter(id => [1, 2, 11].includes(id)).map(id => ({ id }));
  });
  t.mock.method(DeviceGroupMember, 'destroy', async ({ where }) => members.delete(where.groupId));
  const destroyDevice = t.mock.method(Device, 'destroy', async () => {});
  const body = { name: '原分组', deviceIds: [1, 2] };
  assert.equal((await request('POST', body)).status, 201);
  assert.equal((await request('PUT', body, 2)).status, 404);
  assert.equal((await request('DELETE', undefined, 2)).status, 404);
  assert.equal((await request('PUT', { name: '修改' })).status, 400);
  assert.equal((await request('PUT', { ...body, deviceIds: [1, 999] })).status, 400);
  assert.equal((await request('PUT', { ...body, name: '重名' })).status, 400);
  assert.equal(rollbacks, 4);
  assert.deepEqual(members.get(8), [1, 2]);
  const edited = await request('PUT', { name: ' 东区 ', deviceIds: [2, 11, 11] });
  assert.equal(edited.data.name, '东区');
  assert.equal(edited.data.deviceCount, 2);
  assert.deepEqual(edited.data.deviceIds, [2, 11]);
  assert.deepEqual(members.get(8), [2, 11]);
  assert.equal((await request('PUT', { name: '东区', deviceIds: [] })).data.deviceCount, 0);
  assert.deepEqual(members.get(8), []);
  await request('PUT', body);
  assert.equal((await request('DELETE')).status, 200);
  assert.equal(removed, true);
  assert.equal(members.has(8), false);
  assert.deepEqual(members.get(9), [1, 2]);
  assert.equal(destroyDevice.mock.callCount(), 0);
});

test('蓝牙与 4G 分组可同名同 ID，成员、编辑及删除各自独立', async t => {
  const { BluetoothDeviceGroup, BluetoothDeviceGroupMember, clearDeviceMemberships } = await import('../src/models/index.js');
  const { bluetoothGroupRoutes } = await import('../src/routes/deviceGroup.routes.js');
  const { UserController } = await import('../src/controllers/user.controller.js');
  assert.notEqual(BluetoothDeviceGroup.tableName, DeviceGroup.tableName);
  assert.equal(BluetoothDeviceGroup.associations.devices.through.model, BluetoothDeviceGroupMember);
  assert.equal(DeviceGroup.associations.devices.through.model, DeviceGroupMember);

  const app = express();
  app.use(express.json());
  app.use('/device-groups', routes);
  app.use('/bluetooth-device-groups', bluetoothGroupRoutes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = async (bluetooth, method, body, userId = 1) => {
    const path = bluetooth ? 'bluetooth-device-groups' : 'device-groups';
    const suffix = ['PUT', 'DELETE'].includes(method) ? '/1' : '';
    const token = jwt.sign({ id: userId }, config.jwtSecret, { expiresIn: '1m' });
    const res = await fetch(`http://127.0.0.1:${server.address().port}/${path}${suffix}`, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, ...(await res.json()) };
  };

  const devices = [
    { id: 1, deviceType: 'dtu', userId: 1, status: 1 },
    { id: 2, deviceType: 'bluetooth', userId: 1, status: 1 },
    { id: 3, deviceType: 'bluetooth', userId: 2, status: 1 },
  ];
  const matching = where => devices.filter(d => d.userId === where.userId && d.status === where.status &&
    (!where.deviceType || where.deviceType === d.deviceType) && (!where.id || where.id[Op.in].includes(d.id)));
  t.mock.method(User, 'findByPk', async id => ({ id }));
  t.mock.method(sequelize, 'transaction', async () => ({ LOCK: { UPDATE: true }, commit() {}, rollback() {} }));
  t.mock.method(Device, 'findAll', async ({ where }) => matching(where));
  t.mock.method(Device, 'findAndCountAll', async ({ where }) => {
    const rows = matching(where).map(d => ({ toJSON: () => d }));
    return { rows, count: rows.length };
  });
  for (const [Group, Member] of [[DeviceGroup, DeviceGroupMember], [BluetoothDeviceGroup, BluetoothDeviceGroupMember]]) {
    let group;
    let ids = [];
    t.mock.method(Group, 'create', async data => {
      group = {
        id: 1, ...data, toJSON() { return { id: 1, name: this.name }; },
        setDevices(rows) { ids = rows.map(row => row.id); },
        update({ name }) { this.name = name; },
        destroy() { group = null; },
      };
      return group;
    });
    t.mock.method(Group, 'findOne', async ({ where }) => group?.userId === where.userId && group?.id === where.id ? group : null);
    t.mock.method(Group, 'findAll', async ({ where, include }) => group?.userId === where.userId ?
      [{ ...group.toJSON(), devices: matching(include[0].where).filter(d => ids.includes(d.id)) }] : []);
    t.mock.method(Member, 'findAll', async () => ids.map(deviceId => ({ deviceId })));
    t.mock.method(Member, 'destroy', async ({ where }) => {
      ids = where.groupId === 1 ? [] : ids.filter(id => id !== where.deviceId);
    });
  }
  const body = { name: '东区', deviceIds: [1, 2] };
  assert.equal((await call(false, 'POST', body)).status, 400);
  assert.equal((await call(false, 'POST', { ...body, deviceIds: [1] })).status, 201);
  assert.equal((await call(true, 'POST', body)).status, 201);
  assert.equal((await call(true, 'PUT', { ...body, deviceIds: [3] })).status, 400);
  assert.equal((await call(true, 'DELETE', undefined, 2)).status, 404);
  const list = async bt => (await call(bt, 'GET')).data;
  assert.deepEqual((await list(true))[0].deviceIds, [1, 2]);
  assert.deepEqual((await list(false))[0].deviceIds, [1]);
  await call(true, 'PUT', { name: '西区', deviceIds: [2] });
  assert.equal((await list(false))[0].name, '东区');
  const res = { status() { return this; }, json(result) { return result; } };
  for (const [view, id] of [['bluetooth', 2], [undefined, 1]]) {
    const result = await UserController.myDevices({ user: { id: 1 }, query: { groupId: 1, view } }, res);
    assert.deepEqual(result.data.list.map(d => d.id), [id]);
  }
  await call(true, 'PUT', body);
  await clearDeviceMemberships(2, {});
  assert.deepEqual((await list(true))[0].deviceIds, [1]);
  assert.equal((await call(true, 'DELETE')).status, 200);
  assert.deepEqual(await list(true), []);
  assert.deepEqual((await list(false))[0].deviceIds, [1]);
});
