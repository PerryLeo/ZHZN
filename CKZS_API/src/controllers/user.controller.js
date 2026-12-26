import { previewDeletion, deleteAccount } from '../services/accountDeletion.service.js';
import { previewRebind, confirmRebind } from '../services/rebind.service.js';
import { buildBluetoothDeviceCode, networkDevices, normalizeMac } from '../utils/bluetooth.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';
import sequelize from '../config/database.js';
import { User, Device, DeviceGroup, DeviceGroupMember, BluetoothDeviceGroup, BluetoothDeviceGroupMember, clearDeviceMemberships } from '../models/index.js';
import config from '../config/index.js';
import { success, fail, paginate } from '../utils/response.js';

const generateToken = (user) => {
  return jwt.sign(
    { id: user.id, username: user.username, tokenVersion: user.tokenVersion ?? 0 },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
};

const userInfo = (user) => {
  const obj = user.toJSON ? user.toJSON() : user;
  const { password, tokenVersion, ...info } = obj;
  return info;
};

export const UserController = {
  // ==================== 注册 ====================
  async register(req, res) {
    try {
      const { username, password } = req.body;
      if (!username || !password) {
        return fail(res, '请输入账号和密码');
      }
      if (password.length < 6) {
        return fail(res, '密码长度不能少于6位');
      }
      const exist = await User.findOne({ where: { username } });
      if (exist) return fail(res, '账号已被注册');

      const hashedPassword = await bcrypt.hash(password, 10);
      const user = await User.create({ username, password: hashedPassword });

      return success(res, { user: userInfo(user), token: generateToken(user) }, '注册成功', 201);
    } catch (err) {
      return fail(res, err.message || '注册失败');
    }
  },

  // ==================== 登录 ====================
  async login(req, res) {
    try {
      const { username, password } = req.body;
      if (!username || !password) return fail(res, '请输入账号和密码');

      const user = await User.findOne({ where: { username } });
      if (!user) return fail(res, '账号或密码错误');

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) return fail(res, '账号或密码错误');

      return success(res, { user: userInfo(user), token: generateToken(user) }, '登录成功');
    } catch (err) {
      return fail(res, err.message || '登录失败');
    }
  },

  // ==================== 当前用户信息 ====================
  async profile(req, res) {
    try {
      const user = await User.findByPk(req.user.id, {
        attributes: { exclude: ['password', 'tokenVersion'] },
      });
      if (!user) return fail(res, '用户不存在', 404);
      return success(res, user);
    } catch (err) {
      return fail(res, err.message);
    }
  },

  // ==================== 修改本人登录用户名 ====================
  async changeUsername(req, res) {
    const { newUsername, password } = req.body || {};
    const username = typeof newUsername === 'string' ? newUsername.trim() : '';
    const length = Array.from(username).length;
    if (length < 2 || length > 50) return fail(res, '用户名长度应为 2～50 个字符');
    if (typeof password !== 'string' || !password) return fail(res, '请输入当前密码');
    try {
      const user = await User.findByPk(req.user.id);
      if (!user || user.tokenVersion !== req.user.tokenVersion) return fail(res, '请重新登录', 401);
      if (username === user.username) return fail(res, '新用户名与当前用户名相同');
      if (!await bcrypt.compare(password, user.password)) return fail(res, '当前密码错误', 403);

      // 验密期间账号可能已变更。原子更新登录名和会话版本，重名由数据库唯一索引兜底。
      const [changed] = await User.update({ username, tokenVersion: user.tokenVersion + 1 }, {
        where: { id: user.id, tokenVersion: user.tokenVersion, username: user.username },
      });
      if (!changed) return fail(res, '账号信息已变更，请重新登录', 401);
      return success(res, { username }, '用户名已修改，请重新登录');
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') return fail(res, '该用户名已被使用', 409);
      return fail(res, '用户名修改失败，请稍后重试', 500);
    }
  },

  // ==================== 修改密码 ====================
  async changePassword(req, res) {
    try {
      const { oldPassword, newPassword } = req.body;
      if (!oldPassword || !newPassword) return fail(res, '请输入旧密码和新密码');
      if (newPassword.length < 6) return fail(res, '新密码长度不能少于6位');

      const user = await User.findByPk(req.user.id);
      if (!user) return fail(res, '用户不存在', 404);
      const isMatch = await bcrypt.compare(oldPassword, user.password);
      if (!isMatch) return fail(res, '旧密码错误');

      user.password = await bcrypt.hash(newPassword, 10);
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();
      return success(res, null, '密码修改成功');
    } catch (err) {
      return fail(res, err.message || '修改失败');
    }
  },

  async deletionPreview(req, res) {
    try {
      return success(res, await previewDeletion(req.user));
    } catch {
      return fail(res, '无法获取注销信息，请稍后重试', 500);
    }
  },

  async deleteAccount(req, res) {
    try {
      await deleteAccount(req.user, req.body);
      return success(res, null, '账号已注销');
    } catch (error) {
      if ([400, 403, 409].includes(error.statusCode)) return fail(res, error.message, error.statusCode);
      console.error('[deleteAccount]', error.name, error.original?.code);
      return fail(res, '注销未完成，请稍后重试', 500);
    }
  },

  async rebindDevice(req, res) {
    try {
      const device = await confirmRebind(req.body, req.user.id);
      return success(res, device, '换绑成功');
    } catch (error) {
      if (error.statusCode === 409) return fail(res, error.message, 409);
      console.error('[rebindDevice]', error.name, error.original?.code);
      return fail(res, '换绑未完成，请刷新后重试', 409);
    }
  },

  async checkBinding(req, res) {
    try {
      const mac = normalizeMac(req.body.mac);
      const deviceCode = String(req.body.deviceCode || '').trim();
      if (!mac || !deviceCode) return fail(res, '设备身份信息不完整');
      const device = await Device.findOne({
        where: { deviceCode, mac, userId: req.user.id, status: 1 },
        attributes: ['id'],
      });
      if (!device) return fail(res, '绑定已变更，请返回设备列表重新连接', 403);
      return success(res, { id: device.id });
    } catch {
      return fail(res, '校验绑定失败，请重试', 500);
    }
  },

  // ==================== 绑定设备 ====================
  async bindDevice(req, res) {
    let transaction = null;
    try {
      const mac = normalizeMac(req.body.mac);
      const bluetooth = req.body.deviceType === 'bluetooth';
      const backfill = req.body.backfillOnly === true;
      const upgradeFrom = req.body.upgradeFrom;
      if (upgradeFrom != null && (bluetooth || backfill || !mac || upgradeFrom !== buildBluetoothDeviceCode(mac))) {
        return fail(res, '原蓝牙设备编码与地址不匹配');
      }
      if ((bluetooth || backfill || req.body.mac != null) && !mac) return fail(res, '蓝牙地址无效');
      if (bluetooth && (req.body.deviceCode || backfill)) return fail(res, '设备类型与编码不匹配');
      const deviceCode = bluetooth ? buildBluetoothDeviceCode(mac) : String(req.body.deviceCode || '').trim();
      const remarkName = String(req.body.remarkName || '').trim();
      if (remarkName.length > 100) return fail(res, '备注名称不能超过 100 个字符');
      // initialName 兼容旧版 App。
      const deviceName = String(req.body.deviceName || req.body.initialName || '').trim();
      if (!bluetooth && (!/^\d+$/.test(deviceCode) || /^0+$/.test(deviceCode))) return fail(res, '未获取到有效 IMEI，无法绑定设备');
      if (!deviceName) return fail(res, '缺少必填参数: deviceName');
      if (deviceCode.length > 100 || deviceName.length > 100) return fail(res, '设备编码和名称长度不能超过 100 个字符');

      // 从已绑定 4G 列表进入时，只允许预览硬件变化，不自动创建记录。
      if (req.body.boundSource) {
        const source = await Device.findOne({ where: {
          deviceCode: String(req.body.boundSource), mac, userId: req.user.id, status: 1, deviceType: 'dtu',
        } });
        if (!source || !mac || backfill || upgradeFrom) return fail(res, '原设备绑定已变更，请刷新列表', 409);
        const ticket = await previewRebind(req.body, req.user.id);
        return fail(res, '蓝牙读取的设备身份与原记录不一致', 409, -1, { ticket });
      }

      const rejectConflict = async (reason, message, extra = {}) => {
        console.warn('[bindDevice conflict]', JSON.stringify({
          reason,
          userId: req.user.id,
          deviceCode,
          mac,
          deviceType: bluetooth ? 'bluetooth' : 'dtu',
          backfill,
          upgradeFrom: upgradeFrom || null,
          ...extra,
        }));
        await transaction.rollback();
        const data = { reason };
        if (req.body.allowRebindPrompt === true && reason !== 'UPGRADE_SOURCE_CHANGED' && mac) {
          data.ticket = await previewRebind(req.body, req.user.id);
        }
        return fail(res, message, 409, -1, data);
      };

      transaction = await sequelize.transaction();
      let device = await Device.findOne({
        where: { deviceCode },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (backfill && (!device || device.status !== 1 || device.userId !== req.user.id || device.deviceType === 'bluetooth')) {
        await transaction.rollback();
        return fail(res, '只能补录本人已绑定的 4G 设备', 403);
      }

      if (device && device.userId && device.userId !== req.user.id) {
        return rejectConflict('DEVICE_BOUND_OTHER_USER', '设备已被其他用户绑定', {
          existingDeviceId: device.id,
          existingUserId: device.userId,
        });
      }

      if (mac) {
        const linked = await Device.findOne({ where: { mac }, transaction, lock: transaction.LOCK.UPDATE });
        // 从已绑定列表发起升级时，原记录失效不能回退到新建设备。
        if (upgradeFrom && (!linked || linked.userId !== req.user.id || linked.status !== 1 ||
            (linked.deviceCode !== upgradeFrom && linked.deviceCode !== deviceCode))) {
          return rejectConflict('UPGRADE_SOURCE_CHANGED', '原设备绑定已变更，请刷新列表', {
            linkedDeviceId: linked?.id ?? null,
            linkedDeviceCode: linked?.deviceCode ?? null,
            linkedUserId: linked?.userId ?? null,
          });
        }
        // 仅在显式从本人已绑定的纯蓝牙记录升级、且目标 IMEI 尚未登记时，原地升级为 4G 记录。
        if (!device && !bluetooth && !backfill && upgradeFrom && linked?.deviceType === 'bluetooth') {
          if (linked.userId && linked.userId !== req.user.id) {
            return rejectConflict('DEVICE_BOUND_OTHER_USER', '设备已被其他用户绑定', {
              linkedDeviceId: linked.id,
              linkedUserId: linked.userId,
            });
          }
          device = linked;
          device.deviceCode = deviceCode;
          device.deviceType = 'dtu';
        }
        if (device?.mac && device.mac !== mac) {
          return rejectConflict(
            'DEVICE_MAC_MISMATCH',
            '该设备已登记其他蓝牙地址，请核实后处理',
            {
              existingDeviceId: device.id,
              existingMac: device.mac,
            }
          );
        }
        if (linked && linked.deviceCode !== deviceCode) {
          if (linked.userId && linked.userId !== req.user.id) {
            return rejectConflict('MAC_BOUND_OTHER_USER', '该蓝牙地址已被其他账号绑定', {
              existingDeviceId: device?.id ?? null,
              linkedDeviceId: linked.id,
              linkedDeviceCode: linked.deviceCode,
              linkedUserId: linked.userId,
            });
          }
          if (bluetooth && linked.deviceType !== 'bluetooth') {
            return rejectConflict('MAC_REGISTERED_OTHER_4G_RECORD', '该蓝牙地址已登记在 4G 设备中，请按 4G 设备重新绑定', {
              existingDeviceId: device?.id ?? null,
              linkedDeviceId: linked.id,
              linkedDeviceCode: linked.deviceCode,
            });
          }
          if (linked.deviceType === 'bluetooth') {
            return rejectConflict('MAC_REGISTERED_OTHER_BLUETOOTH_RECORD', '该蓝牙地址已登记在另一条独立蓝牙记录中，请核实并处理历史记录', {
              existingDeviceId: device?.id ?? null,
              linkedDeviceId: linked.id,
              linkedDeviceCode: linked.deviceCode,
            });
          }
          return rejectConflict('MAC_REGISTERED_OTHER_4G_RECORD', '该蓝牙地址已登记在其他 4G 设备中，请核实后处理', {
            existingDeviceId: device?.id ?? null,
            linkedDeviceId: linked.id,
            linkedDeviceCode: linked.deviceCode,
          });
        }
      }
      if (!device) {
        device = await Device.create({
          deviceCode, deviceName, mac,
          remarkName: deviceName,
          deviceType: bluetooth ? 'bluetooth' : 'dtu',
          status: 0, online: 0,
        }, { transaction });
      }

      // 已被别人绑定（userId 非空且不是当前用户）
      if (device.userId && device.userId !== req.user.id) {
        return rejectConflict('DEVICE_BOUND_OTHER_USER', '设备已被其他用户绑定', {
          existingDeviceId: device.id,
          existingUserId: device.userId,
        });
      }
      if (mac && !device.mac) device.mac = mac;
      if (!device.deviceName) device.deviceName = deviceName;
      if (!device.remarkName) device.remarkName = device.deviceName;
      if (device.userId === req.user.id) {
        await device.save({ transaction });
        await transaction.commit();
        return success(res, device, '设备已绑定到当前用户');
      }

      // 未绑定 → 执行绑定
      device.userId = req.user.id;
      device.status = 1;
      device.online = 0;
      device.remarkName = remarkName || device.remarkName || device.deviceName;
      device.bindAt = new Date();
      await device.save({ transaction });
      await transaction.commit();

      return success(res, device, '设备绑定成功');
    } catch (err) {
      if (transaction && !transaction.finished) await transaction.rollback();
      if (err.name === 'SequelizeUniqueConstraintError') return fail(res, '设备信息已变更，请刷新重试', 409);
      return fail(res, err.message || '绑定失败');
    }
  },

  // ==================== 我的设备列表 ====================
  async myDeviceSummary(req, res) {
    try {
      const where = { userId: req.user.id, status: 1, ...networkDevices };
      const [total, online] = await Promise.all([
        Device.count({ where }),
        Device.count({ where: { ...where, online: 1 } }),
      ]);

      return success(res, {
        total,
        online,
        offline: total - online,
      });
    } catch (err) {
      return fail(res, err.message || '设备汇总获取失败');
    }
  },

  async myDevices(req, res) {
    try {
      const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
      const pageSize = Math.min(Math.max(Number.parseInt(req.query.pageSize, 10) || 10, 1), 100);
      const groupId = Number.parseInt(req.query.groupId, 10);
      const where = { userId: req.user.id, status: 1 };
      const bluetooth = req.query.view === 'bluetooth';
      if (!bluetooth) Object.assign(where, networkDevices);

      if (Number.isInteger(groupId) && groupId > 0) {
        const Group = bluetooth ? BluetoothDeviceGroup : DeviceGroup;
        const Member = bluetooth ? BluetoothDeviceGroupMember : DeviceGroupMember;
        const group = await Group.findOne({
          where: { id: groupId, userId: req.user.id },
          attributes: ['id'],
        });
        if (!group) return fail(res, '设备分组不存在或不属于当前用户', 404);

        const members = await Member.findAll({
          where: { groupId },
          attributes: ['deviceId'],
        });
        where.id = { [Op.in]: members.map(member => member.deviceId) };
      }

      const { count, rows } = await Device.findAndCountAll({
        where,
        order: [['bindAt', 'DESC'], ['id', 'DESC']],
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      const list = rows.map((device) => {
        const data = device.toJSON();
        return data;
      });
      return paginate(res, { list, total: count, page, pageSize });
    } catch (err) {
      return fail(res, err.message);
    }
  },

  // ==================== 修改已绑定设备备注名称 ====================
  async updateDeviceRemark(req, res) {
    let transaction;
    try {
      const { deviceCode, remarkName } = req.body;
      const name = String(remarkName || '').trim();

      if (!deviceCode) return fail(res, '缺少必填参数: deviceCode');
      if (name.length > 100) return fail(res, '备注名称不能超过 100 个字符');

      transaction = await sequelize.transaction();
      const device = await Device.findOne({
        where: { deviceCode, userId: req.user.id, status: 1 },
        transaction, lock: transaction.LOCK.UPDATE,
      });
      if (!device) {
        await transaction.rollback();
        return fail(res, '设备不存在或不属于当前用户', 404);
      }

      device.remarkName = name || device.deviceName;
      await device.save({ transaction });
      await transaction.commit();
      return success(res, device, '设备备注名称修改成功');
    } catch (err) {
      if (transaction && !transaction.finished) await transaction.rollback();
      return fail(res, err.message || '设备备注名称修改失败');
    }
  },

  // ==================== 重置密码（管理员）====================
  async resetPassword(req, res) {
    try {
      const admin = await User.findByPk(req.user.id);
      if (!admin || admin.role !== 'admin') return fail(res, '无权限', 403);

      const { username } = req.body;
      if (!username) return fail(res, '缺少 username');

      const user = await User.findOne({ where: { username } });
      if (!user) return fail(res, '用户不存在', 404);

      const defaultPwd = '123456';
      user.password = await bcrypt.hash(defaultPwd, 10);
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();

      return success(res, null, `已重置 ${username} 的密码为 ${defaultPwd}`);
    } catch (err) {
      return fail(res, err.message || '重置失败');
    }
  },

  // ==================== 解绑设备 ====================
  async unbindDevice(req, res) {
    let transaction = null;
    try {
      const { deviceCode } = req.body;
      if (!deviceCode) return fail(res, '缺少必填参数: deviceCode');

      transaction = await sequelize.transaction();
      const device = await Device.findOne({
        where: { deviceCode, userId: req.user.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!device) {
        await transaction.rollback();
        return fail(res, '设备不存在或不属于当前用户', 404);
      }

      await clearDeviceMemberships(device.id, transaction);
      device.userId = null;
      device.status = 0;
      device.online = 0;
      device.bindAt = null;
      await device.save({ transaction });
      await transaction.commit();

      return success(res, device, '设备解绑成功');
    } catch (err) {
      if (transaction && !transaction.finished) await transaction.rollback();
      return fail(res, err.message || '解绑失败');
    }
  },
};
