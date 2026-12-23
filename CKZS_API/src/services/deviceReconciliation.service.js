import { Op } from 'sequelize';
import defaultSequelize from '../config/database.js';
import {
  BluetoothDeviceGroup,
  BluetoothDeviceGroupMember,
  Device,
  DeviceGroup,
  DeviceGroupMember,
  OtaTask,
  User,
} from '../models/index.js';
import { buildBluetoothDeviceCode, normalizeMac } from '../utils/bluetooth.js';

const defaultModels = {
  User,
  Device,
  DeviceGroup,
  DeviceGroupMember,
  BluetoothDeviceGroup,
  BluetoothDeviceGroupMember,
  OtaTask,
};

const toPlain = (row) => (row?.toJSON ? row.toJSON() : row);

const normalizeName = (value) => String(value || '').trim().toLowerCase();

const isValidImei = (value) => {
  const code = String(value || '').trim();
  return /^\d+$/.test(code) && !/^0+$/.test(code) && code.length <= 100;
};

const formatDeviceSnapshot = (device, refs, historicalOwners) => ({
  id: device.id,
  deviceCode: device.deviceCode,
  deviceType: device.deviceType,
  deviceName: device.deviceName ?? null,
  remarkName: device.remarkName ?? null,
  mac: device.mac ?? null,
  userId: device.userId ?? null,
  username: device.owner?.username ?? null,
  status: device.status,
  bindAt: device.bindAt ?? null,
  createdAt: device.createdAt ?? null,
  updatedAt: device.updatedAt ?? null,
  historicalOwners,
  references: refs,
});

const dedupeOwners = (entries) => {
  const seen = new Set();
  const result = [];
  for (const item of entries) {
    const key = `${item.userId ?? ''}|${item.username ?? ''}|${item.source ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
};

/**
 * 只读盘点：列出可能属于同一台设备的 4G(IMEI) 与独立蓝牙(BT-xxx) 记录。
 * 注意：仅执行只读查询，不写入数据库；同名、同备注、曾属同账号、均已解绑仅作为排查线索。
 */
export const auditSplitDevices = async ({
  models = defaultModels,
  historicalOwnership = {},
} = {}) => {
  const {
    User: UserModel,
    Device: DeviceModel,
    DeviceGroup: DeviceGroupModel,
    DeviceGroupMember: DeviceGroupMemberModel,
    BluetoothDeviceGroup: BtGroupModel,
    BluetoothDeviceGroupMember: BtGroupMemberModel,
    OtaTask: OtaTaskModel,
  } = models;

  const [
    rawDevices,
    rawDtuMembers,
    rawBtMembers,
    rawDtuGroups,
    rawBtGroups,
    rawOtaTasks,
  ] = await Promise.all([
    DeviceModel.findAll({
      include: [{ model: UserModel, as: 'owner', attributes: ['id', 'username'] }],
      order: [['id', 'ASC']],
    }),
    DeviceGroupMemberModel.findAll({ raw: true }),
    BtGroupMemberModel.findAll({ raw: true }),
    DeviceGroupModel.findAll({ attributes: ['id', 'name', 'userId'], raw: true }),
    BtGroupModel.findAll({ attributes: ['id', 'name', 'userId'], raw: true }),
    OtaTaskModel.findAll({
      attributes: ['deviceCode', 'ownerId', 'ownerName', 'createdAt'],
      raw: true,
    }),
  ]);

  const devices = rawDevices.map(toPlain);
  const dtuGroupMap = new Map(rawDtuGroups.map((g) => [g.id, g]));
  const btGroupMap = new Map(rawBtGroups.map((g) => [g.id, g]));

  const dtuGroupsByDevice = new Map();
  for (const m of rawDtuMembers) {
    const list = dtuGroupsByDevice.get(m.deviceId) || [];
    const group = dtuGroupMap.get(m.groupId);
    list.push({ groupId: m.groupId, groupName: group?.name ?? null, userId: group?.userId ?? null });
    dtuGroupsByDevice.set(m.deviceId, list);
  }

  const btGroupsByDevice = new Map();
  for (const m of rawBtMembers) {
    const list = btGroupsByDevice.get(m.deviceId) || [];
    const group = btGroupMap.get(m.groupId);
    list.push({ groupId: m.groupId, groupName: group?.name ?? null, userId: group?.userId ?? null });
    btGroupsByDevice.set(m.deviceId, list);
  }

  const otaByDeviceCode = new Map();
  for (const task of rawOtaTasks) {
    const entry = otaByDeviceCode.get(task.deviceCode) || { count: 0, owners: [], lastTaskAt: null };
    entry.count += 1;
    if (task.ownerId || task.ownerName) {
      entry.owners.push({
        userId: task.ownerId ?? null,
        username: task.ownerName ?? null,
        source: 'ota_tasks',
      });
    }
    if (task.createdAt && (!entry.lastTaskAt || new Date(task.createdAt) > new Date(entry.lastTaskAt))) {
      entry.lastTaskAt = task.createdAt;
    }
    otaByDeviceCode.set(task.deviceCode, entry);
  }

  const getHistoricalOwners = (device) => {
    const fromOta = otaByDeviceCode.get(device.deviceCode)?.owners || [];
    const fromExternal = [
      ...(historicalOwnership[String(device.id)] || []),
      ...(historicalOwnership[device.deviceCode] || []),
    ].map((item) => ({
      userId: item.userId ?? null,
      username: item.username ?? null,
      source: item.source || 'external_history',
    }));
    return dedupeOwners([...fromOta, ...fromExternal]);
  };

  const getReferences = (device) => {
    const ota = otaByDeviceCode.get(device.deviceCode);
    return {
      dtuGroups: dtuGroupsByDevice.get(device.id) || [],
      bluetoothGroups: btGroupsByDevice.get(device.id) || [],
      otaTaskCount: ota?.count || 0,
      lastOtaAt: ota?.lastTaskAt || null,
    };
  };

  const dtuDevices = devices.filter((d) => d.deviceType === 'dtu');
  const btDevices = devices.filter((d) => d.deviceType === 'bluetooth');
  const anomalies = [];

  for (const d of devices) {
    if (Boolean(d.userId) !== (d.status === 1)) {
      anomalies.push({
        type: 'INCONSISTENT_BIND_STATE',
        deviceId: d.id,
        deviceCode: d.deviceCode,
        deviceType: d.deviceType,
        userId: d.userId,
        status: d.status,
      });
    }
    if (d.mac && !normalizeMac(d.mac)) {
      anomalies.push({
        type: 'INVALID_MAC_FORMAT',
        deviceId: d.id,
        deviceCode: d.deviceCode,
        mac: d.mac,
      });
    }
    if (d.deviceType === 'bluetooth') {
      const normalized = normalizeMac(d.mac);
      if (!normalized || d.deviceCode !== buildBluetoothDeviceCode(normalized)) {
        anomalies.push({
          type: 'BT_CODE_MAC_MISMATCH',
          deviceId: d.id,
          deviceCode: d.deviceCode,
          mac: d.mac,
        });
      }
    }
  }

  const candidatePairs = [];
  const matchedDtuIds = new Set();

  for (const dtu of dtuDevices) {
    const dtuHistory = getHistoricalOwners(dtu);
    const dtuRefs = getReferences(dtu);
    const dtuName = normalizeName(dtu.deviceName);
    const dtuRemark = normalizeName(dtu.remarkName);
    const dtuOwnerKeys = new Set(
      [
        ...(dtu.userId ? [`id:${dtu.userId}`] : []),
        ...dtuHistory.flatMap((h) => [
          ...(h.userId ? [`id:${h.userId}`] : []),
          ...(h.username ? [`name:${normalizeName(h.username)}`] : []),
        ]),
      ]
    );

    for (const bt of btDevices) {
      const btHistory = getHistoricalOwners(bt);
      const btRefs = getReferences(bt);
      const btName = normalizeName(bt.deviceName);
      const btRemark = normalizeName(bt.remarkName);

      const clues = [];
      if (dtuName && btName && dtuName === btName) clues.push('SAME_DEVICE_NAME');
      if (dtuRemark && btRemark && dtuRemark === btRemark) clues.push('SAME_REMARK_NAME');
      if (dtu.userId && bt.userId && dtu.userId === bt.userId) clues.push('SAME_CURRENT_USER');

      const btHistoryKeys = btHistory.flatMap((h) => [
        ...(h.userId ? [`id:${h.userId}`] : []),
        ...(h.username ? [`name:${normalizeName(h.username)}`] : []),
      ]);
      if (btHistoryKeys.some((key) => dtuOwnerKeys.has(key))) {
        clues.push('SAME_HISTORICAL_USER');
      }

      if (!clues.length) continue;

      if (!dtu.userId && dtu.status === 0 && !bt.userId && bt.status === 0) {
        clues.push('BOTH_UNBOUND');
      }
      if (!dtu.mac) clues.push('DTU_MAC_EMPTY');

      const conflicts = [];
      const btMac = normalizeMac(bt.mac);
      const dtuMac = normalizeMac(dtu.mac);
      if (dtuMac && btMac && dtuMac !== btMac) conflicts.push('DTU_HAS_DIFFERENT_MAC');
      if (dtu.userId && bt.userId && dtu.userId !== bt.userId) conflicts.push('OWNERSHIP_CONFLICT');
      else if (Boolean(dtu.userId) !== Boolean(bt.userId)) conflicts.push('ONE_BOUND_ONE_UNBOUND');
      if (btRefs.dtuGroups.length > 0) conflicts.push('BT_HAS_4G_GROUP_REFS');
      if (btRefs.otaTaskCount > 0) conflicts.push('BT_HAS_OTA_HISTORY');

      matchedDtuIds.add(dtu.id);
      candidatePairs.push({
        verificationStatus: 'CLUE_ONLY_NEEDS_HARDWARE_VERIFICATION',
        note: '名称、备注、历史归属与解绑状态仅作排查线索，需现场核实同一硬件的 IMEI 与 MAC 后再执行单设备修复',
        clues,
        conflicts,
        dtuRecord: formatDeviceSnapshot(dtu, dtuRefs, dtuHistory),
        btRecord: formatDeviceSnapshot(bt, btRefs, btHistory),
      });
    }
  }

  const unmatchedDtuWithoutMac = dtuDevices
    .filter((d) => !d.mac && !matchedDtuIds.has(d.id))
    .map((d) => formatDeviceSnapshot(d, getReferences(d), getHistoricalOwners(d)));

  return {
    readOnly: true,
    generatedAt: new Date().toISOString(),
    summary: {
      totalDevices: devices.length,
      dtuTotal: dtuDevices.length,
      dtuWithMac: dtuDevices.filter((d) => Boolean(d.mac)).length,
      dtuWithoutMac: dtuDevices.filter((d) => !d.mac).length,
      bluetoothTotal: btDevices.length,
      candidatePairCount: candidatePairs.length,
      candidatePairsWithConflicts: candidatePairs.filter((p) => p.conflicts.length > 0).length,
      anomalyCount: anomalies.length,
    },
    candidatePairs,
    unmatchedDtuWithoutMac,
    anomalies,
  };
};

/**
 * 单设备核实修复（默认 dryRun: true）：
 * - 必须明确传入 dtuId、btId 与已核实的 imei、mac；
 * - dry-run 不执行任何写库操作；
 * - apply 在同一事务中锁定并复核两条记录，保留原 4G 记录 ID/编码/历史，迁移蓝牙分组引用并归并 MAC 后删除独立蓝牙记录；
 * - 发现归属冲突、不同 MAC、状态不一致或蓝牙记录存在异常引用时，中止并输出人工处理明细。
 */
export const mergeVerifiedDevice = async ({
  dtuId,
  btId,
  imei,
  mac,
  dryRun = true,
  sequelize = defaultSequelize,
  models = defaultModels,
} = {}) => {
  const parsedDtuId = Number(dtuId);
  const parsedBtId = Number(btId);
  const verifiedImei = String(imei || '').trim();
  const verifiedMac = normalizeMac(mac);

  const inputErrors = [];
  if (!Number.isSafeInteger(parsedDtuId) || parsedDtuId <= 0) inputErrors.push('dtuId 必须是正整数');
  if (!Number.isSafeInteger(parsedBtId) || parsedBtId <= 0) inputErrors.push('btId 必须是正整数');
  if (parsedDtuId > 0 && parsedDtuId === parsedBtId) inputErrors.push('dtuId 与 btId 不能相同');
  if (!isValidImei(verifiedImei)) inputErrors.push('imei 必须为非全零数字');
  if (!verifiedMac) inputErrors.push('mac 地址格式无效');

  const mode = dryRun ? 'dry-run' : 'apply';
  if (inputErrors.length) {
    return {
      mode,
      status: 'INVALID_INPUT',
      written: false,
      reasons: inputErrors,
    };
  }

  const {
    User: UserModel,
    Device: DeviceModel,
    DeviceGroupMember: DeviceGroupMemberModel,
    BluetoothDeviceGroupMember: BtGroupMemberModel,
    OtaTask: OtaTaskModel,
  } = models;

  const expectedBtCode = buildBluetoothDeviceCode(verifiedMac);

  const inspectAndExecute = async (transaction = null) => {
    const lockOptions = transaction ? { transaction, lock: transaction.LOCK.UPDATE } : {};
    const txOptions = transaction ? { transaction } : {};

    // 按主键升序锁定，避免并发死锁。
    const firstId = Math.min(parsedDtuId, parsedBtId);
    const secondId = Math.max(parsedDtuId, parsedBtId);
    const firstRow = await DeviceModel.findByPk(firstId, lockOptions);
    const secondRow = await DeviceModel.findByPk(secondId, lockOptions);
    const dtuRow = firstId === parsedDtuId ? firstRow : secondRow;
    const btRow = firstId === parsedBtId ? firstRow : secondRow;

    const macHolder = await DeviceModel.findOne({
      where: { mac: verifiedMac },
      ...lockOptions,
    });

    const userIds = [...new Set([dtuRow?.userId, btRow?.userId].filter(Boolean))];
    const users = userIds.length
      ? await UserModel.findAll({ where: { id: { [Op.in]: userIds } }, attributes: ['id', 'username'], ...txOptions })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u.username]));

    const [btDtuGroupMembers, btBtGroupMembers, dtuBtGroupMembers, btOtaTasks] = await Promise.all([
      btRow ? DeviceGroupMemberModel.findAll({ where: { deviceId: btRow.id }, ...txOptions }) : [],
      btRow ? BtGroupMemberModel.findAll({ where: { deviceId: btRow.id }, ...txOptions }) : [],
      dtuRow ? BtGroupMemberModel.findAll({ where: { deviceId: dtuRow.id }, ...txOptions }) : [],
      btRow ? OtaTaskModel.findAll({ where: { deviceCode: btRow.deviceCode }, ...txOptions }) : [],
    ]);

    const reasons = [];
    if (!dtuRow) reasons.push(`DTU_RECORD_NOT_FOUND: 未找到 4G 记录 id=${parsedDtuId}`);
    if (!btRow) reasons.push(`BT_RECORD_NOT_FOUND: 未找到蓝牙记录 id=${parsedBtId}`);

    if (dtuRow) {
      if (dtuRow.deviceType !== 'dtu') {
        reasons.push(`DTU_TYPE_INVALID: 记录 id=${dtuRow.id} 的 deviceType=${dtuRow.deviceType}，不是 4G 设备`);
      }
      if (dtuRow.deviceCode !== verifiedImei) {
        reasons.push(`DTU_IMEI_MISMATCH: 4G 记录编码为 ${dtuRow.deviceCode}，与核实 IMEI(${verifiedImei}) 不一致`);
      }
      if (Boolean(dtuRow.userId) !== (dtuRow.status === 1)) {
        reasons.push(`DTU_INCONSISTENT_BIND_STATE: 4G 记录 userId=${dtuRow.userId} 与 status=${dtuRow.status} 不一致`);
      }
      const existingDtuMac = dtuRow.mac ? normalizeMac(dtuRow.mac) : null;
      if (dtuRow.mac && existingDtuMac !== verifiedMac) {
        reasons.push(`DTU_HAS_DIFFERENT_MAC: 4G 记录已登记不同 MAC(${dtuRow.mac})，禁止覆盖`);
      }
    }

    if (btRow) {
      if (btRow.deviceType !== 'bluetooth') {
        reasons.push(`BT_TYPE_INVALID: 记录 id=${btRow.id} 的 deviceType=${btRow.deviceType}，不是纯蓝牙记录`);
      }
      if (btRow.deviceCode !== expectedBtCode) {
        reasons.push(`BT_CODE_MISMATCH: 蓝牙记录编码为 ${btRow.deviceCode}，与核实 MAC 对应编码 ${expectedBtCode} 不一致`);
      }
      if (normalizeMac(btRow.mac) !== verifiedMac) {
        reasons.push(`BT_MAC_MISMATCH: 蓝牙记录 MAC 为 ${btRow.mac}，与核实 MAC(${verifiedMac}) 不一致`);
      }
      if (Boolean(btRow.userId) !== (btRow.status === 1)) {
        reasons.push(`BT_INCONSISTENT_BIND_STATE: 蓝牙记录 userId=${btRow.userId} 与 status=${btRow.status} 不一致`);
      }
      if (btDtuGroupMembers.length > 0) {
        reasons.push(`BT_HAS_4G_GROUP_MEMBERSHIPS: 蓝牙记录存在 ${btDtuGroupMembers.length} 条 4G 分组引用，请人工核查`);
      }
      if (btOtaTasks.length > 0) {
        reasons.push(`BT_HAS_OTA_TASKS: 蓝牙记录存在 ${btOtaTasks.length} 条 OTA 历史任务，请人工核查`);
      }
    }

    if (macHolder && macHolder.id !== parsedBtId && macHolder.id !== parsedDtuId) {
      reasons.push(`MAC_HELD_BY_THIRD_RECORD: MAC(${verifiedMac}) 已被第三条记录 id=${macHolder.id}(${macHolder.deviceCode}) 占用`);
    }

    if (dtuRow && btRow) {
      const dtuBound = Boolean(dtuRow.userId) && dtuRow.status === 1;
      const btBound = Boolean(btRow.userId) && btRow.status === 1;
      if (dtuBound && btBound && dtuRow.userId !== btRow.userId) {
        reasons.push(
          `OWNERSHIP_CONFLICT: 4G 记录归属用户 ${dtuRow.userId}(${userMap.get(dtuRow.userId) || '未知'})，蓝牙记录归属用户 ${btRow.userId}(${userMap.get(btRow.userId) || '未知'})`
        );
      } else if (dtuBound !== btBound) {
        reasons.push(
          `ONE_BOUND_ONE_UNBOUND: 两条记录绑定状态不一致（4G status=${dtuRow.status}/userId=${dtuRow.userId ?? 'null'}，蓝牙 status=${btRow.status}/userId=${btRow.userId ?? 'null'}），交人工处理`
        );
      }
    }

    const dtuBtGroupIdSet = new Set(dtuBtGroupMembers.map((m) => m.groupId));
    const migrateGroupIds = [];
    const dedupeGroupIds = [];
    for (const member of btBtGroupMembers) {
      if (dtuBtGroupIdSet.has(member.groupId)) dedupeGroupIds.push(member.groupId);
      else migrateGroupIds.push(member.groupId);
    }

    const buildRecordSummary = (row) => (row ? {
      id: row.id,
      deviceCode: row.deviceCode,
      deviceType: row.deviceType,
      deviceName: row.deviceName ?? null,
      remarkName: row.remarkName ?? null,
      mac: row.mac ?? null,
      userId: row.userId ?? null,
      username: row.userId ? (userMap.get(row.userId) ?? null) : null,
      status: row.status,
      bindAt: row.bindAt ?? null,
    } : null);

    const reportBase = {
      mode,
      verifiedImei,
      verifiedMac,
      dtuRecord: buildRecordSummary(dtuRow),
      btRecord: buildRecordSummary(btRow),
      references: {
        btBluetoothGroupCount: btBtGroupMembers.length,
        migrateBluetoothGroupIds: migrateGroupIds,
        dedupeBluetoothGroupIds: dedupeGroupIds,
        btDtuGroupCount: btDtuGroupMembers.length,
        btOtaTaskCount: btOtaTasks.length,
      },
    };

    if (reasons.length > 0) {
      return {
        ...reportBase,
        status: 'MANUAL_REVIEW',
        written: false,
        reasons,
        plannedActions: [],
      };
    }

    const resultingBindState = dtuRow.status === 1 && dtuRow.userId
      ? { status: 1, userId: dtuRow.userId, username: userMap.get(dtuRow.userId) ?? null }
      : { status: 0, userId: null, username: null };

    const plannedActions = [
      ...(dedupeGroupIds.length ? [`删除重复的蓝牙分组成员引用: groupIds=${dedupeGroupIds.join(',')}, btDeviceId=${btRow.id}`] : []),
      ...(migrateGroupIds.length ? [`将蓝牙分组成员引用从 btDeviceId=${btRow.id} 迁移到 dtuDeviceId=${dtuRow.id}: groupIds=${migrateGroupIds.join(',')}`] : []),
      `删除已归并的独立蓝牙记录 id=${btRow.id} (${btRow.deviceCode})，释放 MAC 唯一约束`,
      dtuRow.mac
        ? `保留原 4G 记录 id=${dtuRow.id} (${dtuRow.deviceCode}) 已有 MAC(${dtuRow.mac})`
        : `将已核实 MAC(${verifiedMac}) 归并到原 4G 记录 id=${dtuRow.id} (${dtuRow.deviceCode})`,
      resultingBindState.status === 0
        ? '两条记录均未绑定：归并后保持未绑定状态，由用户正常重新绑定'
        : `保留原 4G 记录账号归属 userId=${resultingBindState.userId} 与绑定状态`,
    ];

    if (dryRun) {
      return {
        ...reportBase,
        status: 'READY_TO_MERGE',
        written: false,
        reasons: [],
        resultingBindState,
        plannedActions,
      };
    }

    if (dedupeGroupIds.length > 0) {
      await BtGroupMemberModel.destroy({
        where: { deviceId: btRow.id, groupId: { [Op.in]: dedupeGroupIds } },
        transaction,
      });
    }
    if (migrateGroupIds.length > 0) {
      await BtGroupMemberModel.update(
        { deviceId: dtuRow.id },
        { where: { deviceId: btRow.id, groupId: { [Op.in]: migrateGroupIds } }, transaction }
      );
    }

    await btRow.destroy({ transaction });

    if (!dtuRow.mac) {
      dtuRow.mac = verifiedMac;
      await dtuRow.save({ transaction });
    }

    return {
      ...reportBase,
      status: 'MERGED',
      written: true,
      reasons: [],
      resultingBindState,
      dtuRecordAfter: buildRecordSummary(dtuRow),
      plannedActions,
    };
  };

  if (dryRun) {
    return inspectAndExecute(null);
  }

  let transaction = null;
  try {
    transaction = await sequelize.transaction();
    const result = await inspectAndExecute(transaction);
    if (result.written) {
      await transaction.commit();
    } else {
      await transaction.rollback();
    }
    return result;
  } catch (error) {
    if (transaction && !transaction.finished) await transaction.rollback();
    throw error;
  }
};
