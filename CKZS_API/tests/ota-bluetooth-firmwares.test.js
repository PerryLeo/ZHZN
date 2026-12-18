import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import express from 'express';
import router from '../src/routes/ota.routes.js';
import otaService from '../src/services/ota.service.js';

test('蓝牙固件列表按当前版本后缀过滤并保留原顺序', async t => {
  const versions = ['A-V3', 'B-V1', 'C-V2', 'D-V10', ''];
  t.mock.method(otaService, 'listFirmwareFiles', async () =>
    versions.map((firmwareVersion, i) => ({ firmwareVersion, firmwareFile: i + '.pkg' })));
  const app = express();
  app.use('/api/ota', router);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/api/ota/bluetooth/firmwares';
  for (const [version, expected] of [
    ['device-V1', ['B-V1']],
    ['device-V2', ['A-V3', 'C-V2']],
    ['device-V3', ['A-V3', 'C-V2']],
    ['device-V10', versions],
    ['', versions],
    [undefined, versions],
  ]) {
    const response = await fetch(version === undefined ? url : url + '?currentVersion=' + version);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.deepEqual(data.map(file => file.firmwareVersion), expected, version);
  }
});
