import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import config from '../src/config/index.js';
import { AppRelease, User } from '../src/models/index.js';

test('管理员可分享指定 APK，公开下载仍只允许已发布版本', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ckzs-apk-'));
  const previous = process.env.APP_RELEASE_DIR;
  process.env.APP_RELEASE_DIR = dir;
  t.after(async () => {
    if (previous === undefined) delete process.env.APP_RELEASE_DIR;
    else process.env.APP_RELEASE_DIR = previous;
    await fs.rm(dir, { recursive: true, force: true });
  });
  const routes = (await import('../src/routes/appRelease.routes.js')).default;
  const app = express();
  app.use('/api/app', routes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const row = { id: 'abc', fileName: 'sample.apk', fileSize: 6, versionCode: 42, sha256: 'mock', updatedAt: new Date() };
  await fs.writeFile(path.join(dir, row.fileName), 'sample');
  t.mock.method(AppRelease, 'findByPk', async id => id === row.id ? row : null);
  t.mock.method(AppRelease, 'findOne', async ({ where }) => where.status === row.status ? row : null);
  t.mock.method(User, 'findByPk', async id => ({ id, role: id === 1 ? 'admin' : 'user' }));
  const create = (id = 1) => fetch(base + '/api/app/releases/abc/download-link', {
    method: 'POST', headers: id ? { Authorization: 'Bearer ' + jwt.sign({ id }, config.jwtSecret) } : {},
  });
  assert.equal((await create(null)).status, 401);
  assert.equal((await create(2)).status, 403);
  assert.equal((await fetch(base + '/api/app/shared/invalid')).status, 410);
  for (const status of ['draft', 'published', 'withdrawn', 'archived']) {
    row.status = status;
    const { data } = await (await create()).json();
    const url = base + data.downloadUrl;
    const res = await fetch(url);
    assert.match(res.headers.get('content-disposition'), /ckzs-42\.apk/);
    assert.equal(await res.text(), 'sample');
    assert.equal(await (await fetch(url, { headers: { Range: 'bytes=1-2' } })).text(), 'am');
    for (const route of ['latest/download', 'releases/abc/download']) {
      assert.equal((await fetch(base + '/api/app/' + route)).status, status === 'published' ? 200 : 404);
    }
    const now = t.mock.method(Date, 'now', () => data.expiresAt + 1);
    assert.equal((await fetch(url)).status, 410);
    now.mock.restore();
    row.status = 'changed';
    assert.equal((await fetch(url)).status, 410);
  }
  await fs.unlink(path.join(dir, row.fileName));
  assert.equal((await create()).status, 404);
});
