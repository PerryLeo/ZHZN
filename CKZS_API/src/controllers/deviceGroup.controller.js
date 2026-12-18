import { networkDevices } from '../utils/bluetooth.js';
import { Op } from 'sequelize';
import sequelize from '../config/database.js';
import { Device, DeviceGroup, DeviceGroupMember, BluetoothDeviceGroup, BluetoothDeviceGroupMember } from '../models/index.js';
import { success, fail } from '../utils/response.js';

const serializeGroup = (group) => {
  const data = group.toJSON ? group.toJSON() : group;
  const devices = Array.isArray(data.devices) ? data.devices : [];
  return {
    id: data.id,
    name: data.name,
    deviceIds: devices.map(device => device.id),
    deviceCount: devices.length,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
};

const createGroupController = (Group, Member, deviceFilter) => {
  const groupInclude = (userId) => ({
    model: Device,
    as: 'devices',
    attributes: ['id'],
    where: { userId, status: 1, ...deviceFilter },
    required: false,
    through: { attributes: [] },
  });

  const listGroups = async (userId, res) => {
    try {
      const groups = await Group.findAll({
        where: { userId },
        include: [groupInclude(userId)],
        order: [['createdAt', 'DESC']],
      });
      return success(res, groups.map(serializeGroup));
    } catch (error) {
      return fail(res, error.message || '设备分组获取失败');
    }
  };

  return {
    list(req, res) {
      return listGroups(req.user.id, res);
    },

    listForUser(req, res) {
      const userId = Number(req.params.id);
      if (!Number.isSafeInteger(userId) || userId <= 0) return fail(res, '用户 ID 无效');
      return listGroups(userId, res);
    },

    async save(req, res) {
      const editing = req.params.id !== undefined;
      const id = Number(req.params.id);
      const userId = req.user.id;
      if (editing && (!Number.isSafeInteger(id) || id <= 0)) return fail(res, '分组 ID 无效');
      const name = String(req.body?.name || '').trim();
      if (!name) return fail(res, '请输入分组名称');
      if (name.length > 50) return fail(res, '分组名称不能超过 50 个字符');
      if (!Array.isArray(req.body.deviceIds)) return fail(res, '缺少设备列表');
      const deviceIds = [...new Set(req.body.deviceIds.map(Number))];
      if (deviceIds.some(value => !Number.isSafeInteger(value) || value <= 0)) return fail(res, '设备 ID 无效');
      if (!editing && !deviceIds.length) return fail(res, '请至少选择一台设备');

      let transaction;
      try {
        transaction = await sequelize.transaction();
        const options = { transaction, lock: transaction.LOCK.UPDATE };
        let group;
        if (editing) {
          group = await Group.findOne({ where: { id, userId }, ...options });
          if (!group) {
            await transaction.rollback();
            return fail(res, '分组不存在或无权操作', 404);
          }
        }
        const devices = deviceIds.length ? await Device.findAll({
          where: { id: { [Op.in]: deviceIds }, status: 1, ...deviceFilter, userId },
          ...options,
        }) : [];
        if (devices.length !== deviceIds.length) {
          await transaction.rollback();
          return fail(res, '包含无效设备或无权操作的设备');
        }

        if (editing) await group.update({ name }, { transaction });
        else group = await Group.create({ name, userId }, { transaction });
        await group.setDevices(devices, { transaction });
        const result = serializeGroup({ ...group.toJSON(), devices });
        await transaction.commit();
        return success(res, result, editing ? '分组已更新' : '分组创建成功', editing ? 200 : 201);
      } catch (error) {
        if (transaction && !transaction.finished) await transaction.rollback();
        if (error?.name === 'SequelizeUniqueConstraintError') return fail(res, '分组名称已存在');
        return fail(res, '分组保存失败');
      }
    },

    async remove(req, res) {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id <= 0) return fail(res, '分组 ID 无效');
      let transaction;
      try {
        transaction = await sequelize.transaction();
        const group = await Group.findOne({
          where: { id, userId: req.user.id }, transaction, lock: transaction.LOCK.UPDATE,
        });
        if (!group) {
          await transaction.rollback();
          return fail(res, '分组不存在或无权操作', 404);
        }
        await Member.destroy({ where: { groupId: id }, transaction });
        await group.destroy({ transaction });
        await transaction.commit();
        return success(res, { id }, '分组已删除');
      } catch (error) {
        if (transaction && !transaction.finished) await transaction.rollback();
        return fail(res, '分组删除失败');
      }
    },
  };
};

export const DeviceGroupController = createGroupController(DeviceGroup, DeviceGroupMember, networkDevices);
export const BluetoothGroupController = createGroupController(BluetoothDeviceGroup, BluetoothDeviceGroupMember, {});
