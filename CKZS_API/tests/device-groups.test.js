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
