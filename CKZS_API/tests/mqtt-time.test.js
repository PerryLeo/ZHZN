import test from 'node:test';
import assert from 'node:assert/strict';
import mqttService from '../src/services/mqtt.service.js';
import { Device } from '../src/models/index.js';

test('主动校时按北京时间回复原设备并保留透传等待队列', async (t) => {
  t.mock.method(Device, 'update', async () => {});
  const sent = [];
  const service = new mqttService.constructor();
  service.connected = true;
  service.client = {
    publish(topic, data, options, done) {
      sent.push([topic, data]);
      done();
    },
  };
  const imei = '123456789012345';
  const up = (data) => service._handleMessage('test/up/' + imei, Buffer.from(data));
  const pending = service.publishRawCommandAndWait(imei, '$#');
  const NativeDate = Date;
  t.mock.method(globalThis, 'Date', class extends NativeDate {
    constructor() { super('2026-12-12T16:03:05Z'); }
  });
  await up('TIME?\n');
  assert.equal(service.hasPendingRawCommand(imei), true);
  await up('OK');
  assert.equal((await pending).data, 'OK');
  assert.deepEqual(sent, [
    ['test/down/' + imei, '$#'],
    ['test/down/' + imei, '$T=000305\n'],
  ]);
});
