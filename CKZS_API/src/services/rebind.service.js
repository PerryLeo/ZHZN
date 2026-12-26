import { createHmac, randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import config from '../config/index.js';
import sequelize from '../config/database.js';
import { Device, RebindLog, OtaTask, clearDeviceMemberships } from '../models/index.js';
import { buildBluetoothDeviceCode, normalizeMac } from '../utils/bluetooth.js';
import { reserveActivity } from './deviceActivity.js';
import ota from './ota.service.js';
import mqtt from './mqtt.service.js';

const messages = {
  transfer: '原账号将解绑，设备将绑定到当前账号。',
  board: '将替换原蓝牙地址并绑定到当前账号。',
  module: '旧 4G 设备将解绑并释放蓝牙地址，新模块将绑定到当前账号。',
  bluetooth: '将解绑并删除原 4G 记录，按纯蓝牙设备重新绑定，原远程控制将失效。',
  merge: '将移除独立蓝牙记录，合并为当前账号的 4G 设备。',
  rebuild: '将解绑并删除这两条 4G 记录，按当前 IMEI 和蓝牙地址重新绑定。',
};

const validCode = code => typeof code === 'string' && /^\d{1,100}$/.test(code) && !/^0+$/.test(code);
const consistent = row => (row.userId ? row.status === 1 : row.status === 0) &&
  (row.deviceType === 'bluetooth'
    ? row.mac && row.deviceCode === buildBluetoothDeviceCode(row.mac)
    : row.deviceType === 'dtu' && validCode(row.deviceCode));

export function classify(rows, target) {
  const { deviceCode, mac, userId, bluetooth, backfill, upgradeFrom } = target;
  if (!rows.length || rows.length > 2 || !rows.every(consistent)) return null;
  const byCode = rows.find(row => row.deviceCode === deviceCode);
  const byMac = rows.find(row => row.mac === mac);
  if (rows.some(row => row !== byCode && row !== byMac)) return null;
  if (byCode && (byCode.deviceType === 'bluetooth') !== bluetooth) return null;
  if (target.boundSource && (byMac?.userId !== userId || byMac.deviceCode !== target.boundSource)) return null;
  if (backfill && (bluetooth || byCode?.userId !== userId || byCode.mac)) return null;
  if (upgradeFrom && (bluetooth || byMac?.userId !== userId || byMac.deviceCode !== upgradeFrom)) return null;
  if (rows.length === 2) {
    if (!byCode || !byMac || byCode === byMac || bluetooth) return null;
    if (byMac.deviceType === 'dtu') {
      return rows.every(row => row.userId === userId) ? 'rebuild' : null;
    }
    if (byCode.mac || (byCode.userId && byCode.userId !== userId && byMac.userId && byMac.userId !== byCode.userId)) return null;
    return 'merge';
  }
  if (byCode) {
    if (byCode.mac && byCode.mac !== mac) return bluetooth ? null : 'board';
    return byCode.userId && byCode.userId !== userId ? 'transfer' : null;
  }
  if (!byMac) return null;
  if (bluetooth) return byMac.deviceType === 'dtu' ? 'bluetooth' : null;
  return byMac.deviceType === 'bluetooth' ? 'merge' : 'module';
}

const snapshot = rows => rows.map(({ id, deviceCode, mac, userId, status, bindAt, deviceType }) =>
  ({ id, deviceCode, mac, userId, status, bindAt, deviceType }));
const readRows = (target, transaction) => Device.findAll({
  where: { [Op.or]: [{ deviceCode: target.deviceCode }, { mac: target.mac }] },
  order: [['id', 'ASC']],
  ...(transaction ? { transaction, lock: transaction.LOCK.UPDATE } : {}),
});

// 只签发本次冲突的确认凭据。在线状态、心跳时间不参与比较。
const sign = async (target, rows, id, expires, transaction) => {
  // MySQL 的 bindAt 可能只精确到秒，防止同一秒内 A→B→A 后旧确认再次有效。
  const revision = await RebindLog.count({
    where: { deviceId: { [Op.in]: rows.map(row => row.id) } }, transaction,
  });
  return createHmac('sha256', config.jwtSecret)
    .update(JSON.stringify(['device-rebind', id, expires, target, snapshot(rows), revision])).digest('hex');
};

export function makeTarget(body, userId) {
  const mac = normalizeMac(body.mac);
  const bluetooth = body.deviceType === 'bluetooth';
  const deviceCode = bluetooth ? buildBluetoothDeviceCode(mac) : String(body.deviceCode || '').trim();
  const deviceName = String(body.deviceName || '').trim();
  if (!mac || !deviceName || deviceName.length > 100 || (bluetooth ? body.deviceCode : !validCode(deviceCode))) return null;
  return {
    userId, deviceCode, mac, bluetooth, deviceName,
    boundSource: body.boundSource || null,
    backfill: body.backfillOnly === true,
    upgradeFrom: body.upgradeFrom || null,
  };
}

export async function previewRebind(body, userId) {
  const target = makeTarget(body, userId);
  if (!target) return null;
  const rows = await readRows(target);
  const action = classify(rows, target);
  if (!action) return null;
  const id = randomUUID();
  const expires = Date.now() + 120000;
  const detail = action === 'rebuild' ? '\n原设备：' + rows.map(row => row.deviceCode).join('、') : '';
  return { id, expires, signature: await sign(target, rows, id, expires),
    message: messages[action] + detail + '\n原分组关联和备注将清除，设备上的定时和参数会保留。' };
}

const conflict = (message = '设备绑定已变更，请刷新重试') => {
  throw Object.assign(new Error(message), { statusCode: 409 });
};

export async function confirmRebind(body, userId) {
  const target = makeTarget(body, userId);
  const { id, expires, signature } = body.ticket || {};
  if (!target || typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) ||
      !Number.isSafeInteger(expires) || typeof signature !== 'string') conflict();
  const { deviceCode, mac, deviceName, bluetooth } = target;
  let release;
  try {
    return await sequelize.transaction(async transaction => {
      const options = { transaction, lock: transaction.LOCK.UPDATE };
      const rows = await readRows(target, transaction);
      const prior = await RebindLog.findByPk(id, options);
      if (prior) {
        const current = rows.find(row => row.id === prior.deviceId && row.userId === userId &&
          row.deviceCode === deviceCode && row.mac === mac && row.status === 1);
        if (prior.userId === userId && current) return current;
        conflict();
      }
      const action = classify(rows, target);
      if (!action || expires < Date.now() || signature !== await sign(target, rows, id, expires, transaction)) conflict();
      const previousBindings = snapshot(rows);
      const codes = [...new Set([deviceCode, ...rows.map(row => row.deviceCode)])];
      release = reserveActivity(codes, true);
      if (!release || codes.some(code => ota.isBusy(code) || mqtt.hasPendingRawCommand(code))) {
        conflict('有指令或升级任务正在执行，请稍后重试');
      }
      const where = { deviceCode: { [Op.in]: codes } };
      const pending = await OtaTask.findOne({ ...options, where: {
        ...where, status: { [Op.in]: ['pending', 'starting', 'transferring', 'verifying', 'rebooting'] },
      } });
      if (pending) conflict('存在未结束的升级任务，请处理后重试');
      // 旧批次只能查看，不能按复用的 IMEI 再次下发。
      await OtaTask.update({ rebindInvalidated: true },
        { where: { ...where, status: 'failed' }, transaction });
      let device;
      for (const row of rows) {
        await clearDeviceMemberships(row.id, transaction);
        await row.update({ userId: null, status: 0, online: 0, bindAt: null,
          remarkName: row.deviceName, mac: null }, { transaction });
        if (row.deviceCode === deviceCode && action !== 'rebuild') device = row;
        else if (action !== 'module') await row.destroy({ transaction });
      }
      const values = { deviceCode, mac, deviceName, remarkName: deviceName,
        deviceType: bluetooth ? 'bluetooth' : 'dtu', userId, status: 1, online: 0, bindAt: new Date() };
      if (device) await device.update(values, { transaction });
      else device = await Device.create(values, { transaction });
      await RebindLog.create({ id, action, userId, previousBindings, deviceId: device.id, deviceCode, mac }, { transaction });
      return device;
    });
  } finally {
    release?.();
  }
}
