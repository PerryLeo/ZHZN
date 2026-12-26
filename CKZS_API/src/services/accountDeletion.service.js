import bcrypt from 'bcryptjs';
import { createHmac } from 'node:crypto';
import { Op } from 'sequelize';
import config from '../config/index.js';
import sequelize from '../config/database.js';
import {
  User, Device, DeviceGroup, DeviceGroupMember, BluetoothDeviceGroup, BluetoothDeviceGroupMember,
  OtaBatch, OtaTask, RebindLog, AppRelease,
} from '../models/index.js';
import { reserveActivity } from './deviceActivity.js';
import ota from './ota.service.js';
import mqtt from './mqtt.service.js';

function reject(message, statusCode = 409) {
  throw Object.assign(new Error(message), { statusCode });
}

const busyMessage = '设备有指令或升级任务未完成，请稍后再注销';
const groups = [[DeviceGroup, DeviceGroupMember], [BluetoothDeviceGroup, BluetoothDeviceGroupMember]];

async function inventory(userId, transaction) {
  const options = {
    where: { userId }, order: [['id', 'ASC']], raw: true,
    ...(transaction && { transaction, lock: transaction.LOCK.UPDATE }),
  };
  const devices = await Device.findAll({
    ...options, attributes: ['id', 'deviceCode', 'mac', 'deviceType', 'bindAt', 'status'],
  });
  const groupIds = [];
  for (const [Group] of groups) {
    const rows = await Group.findAll({ ...options, attributes: ['id'] });
    groupIds.push(rows.map(row => row.id));
  }
  return { devices, groupIds };
}

function sign(user, data, expires) {
  return createHmac('sha256', config.jwtSecret)
    .update(JSON.stringify(['delete-account', user.id, user.username, user.tokenVersion, expires, data]))
    .digest('hex');
}

export async function previewDeletion(user) {
  const data = await inventory(user.id);
  const expires = Date.now() + 300000;
  return {
    username: user.username,
    deviceCount: data.devices.length,
    groupCount: data.groupIds[0].length + data.groupIds[1].length,
    expires, signature: sign(user, data, expires),
  };
}

// 只清理本人的任务。跨用户升级批次需按保留下来的任务重算数量。
async function cleanUpgrades(userId, codes, options) {
  const { transaction } = options;
  const related = { [Op.or]: [{ ownerId: userId }, { deviceCode: codes }, { operatorId: userId }] };
  const tasks = await OtaTask.findAll({
    ...options, where: related, attributes: ['id', 'batchId', 'ownerId', 'deviceCode', 'status'], raw: true,
  });
  if (tasks.some(t => !['skipped', 'success', 'failed'].includes(t.status))) reject(busyMessage);
  const owned = tasks.filter(t => t.ownerId === userId || t.ownerId == null);
  const batchIds = new Set(owned.map(t => t.batchId).filter(Boolean));
  const targeted = await OtaBatch.findAll({ ...options, where: { targetUserId: userId }, attributes: ['id'] });
  for (const batch of targeted) batchIds.add(batch.id);
  await OtaTask.destroy({ transaction, where: { id: owned.map(t => t.id) } });
  await OtaTask.update({ rebindInvalidated: true }, { transaction, where: { deviceCode: codes, status: 'failed' } });
  for (const batchId of batchIds) {
    const batch = await OtaBatch.findByPk(batchId, options);
    if (!batch) continue;
    const remaining = await OtaTask.findAll({ ...options, where: { batchId }, attributes: ['status'], raw: true });
    if (!remaining.length) {
      await batch.destroy({ transaction });
      continue;
    }
    if (remaining.some(t => !['skipped', 'success', 'failed'].includes(t.status))) reject('关联的升级批次尚未结束，请稍后再注销');
    const count = status => remaining.filter(t => t.status === status).length;
    const successCount = count('success');
    const failedCount = count('failed');
    const skippedCount = count('skipped');
    const status = !successCount ? (failedCount ? 'failed' : 'skipped')
      : successCount === remaining.length ? 'success' : 'partial';
    await batch.update({
      targetCount: remaining.length, eligibleCount: successCount + failedCount,
      successCount, failedCount, skippedCount, status, isPaused: false,
    }, { transaction });
  }
  await OtaBatch.update({ targetUserId: null, targetUserName: null }, { transaction, where: { targetUserId: userId } });
  // operatorId 为非空字段，0 表示已注销的操作人，保留其他用户的任务和共用安装包。
  const operator = { transaction, where: { operatorId: userId } };
  await OtaTask.update({ operatorId: 0 }, operator);
  await OtaBatch.update({ operatorId: 0, operatorName: null }, operator);
  await AppRelease.update({ operatorId: 0, operatorName: null }, operator);
}

export async function deleteAccount(session, body) {
  const { password, expires, signature, confirmed } = body || {};
  if (confirmed !== true || typeof password !== 'string' || !password ||
      !Number.isSafeInteger(expires) || typeof signature !== 'string') reject('请确认注销并输入当前密码', 400);
  const account = await User.findByPk(session.id);
  if (!account || !await bcrypt.compare(password, account.password)) reject('当前密码错误', 403);

  let release;
  try {
    await sequelize.transaction(async transaction => {
      const options = { transaction, lock: transaction.LOCK.UPDATE };
      const userId = session.id;
      if (account.role === 'admin') {
        const admins = await User.findAll({ ...options, where: { role: 'admin' }, attributes: ['id'], order: [['id', 'ASC']] });
        if (admins.length <= 1) reject('这是最后一个管理员账号，请先设置其他管理员');
      }
      const user = await User.findByPk(userId, options);
      if (!user || user.password !== account.password || user.role !== account.role ||
          user.tokenVersion !== session.tokenVersion) reject('账号信息已变更，请重新登录');
      const data = await inventory(userId, transaction);
      if (expires <= Date.now() || signature !== sign(user, data, expires)) {
        reject('确认已过期或设备、分组已变更，请重新打开注销窗口');
      }
      const codes = data.devices.map(d => d.deviceCode);
      const ids = data.devices.map(d => d.id);
      release = reserveActivity([...codes, 'account:' + userId], true);
      if (!release || codes.some(code => ota.isBusy(code) || mqtt.hasPendingRawCommand(code))) reject(busyMessage);
      await cleanUpgrades(userId, codes, options);

      for (const [index, [Group, Member]] of groups.entries()) {
        await Member.destroy({ transaction, where: { [Op.or]: [{ deviceId: ids }, { groupId: data.groupIds[index] }] } });
        await Group.destroy({ transaction, where: { userId } });
      }
      // 换绑历史还会在 JSON 快照中记录原所有人。
      await RebindLog.destroy({ transaction, where: { [Op.or]: [
        { userId }, { deviceId: ids },
        sequelize.where(sequelize.fn('JSON_CONTAINS', sequelize.col('previousBindings'), JSON.stringify({ userId })), 1),
      ] } });

      if (ids.length) {
        const [unbound] = await Device.update({ userId: null, status: 0, online: 0, bindAt: null }, {
          transaction, where: { id: ids, userId },
        });
        if (unbound !== ids.length) reject('设备归属已变更，请重新确认');
        const deleted = await Device.destroy({ transaction, where: { id: ids, userId: null, status: 0 } });
        if (deleted !== ids.length) reject('设备清理未完成，请重试');
      }
      await user.destroy({ transaction });
    });
  } finally {
    release?.();
  }
}
