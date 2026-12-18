import { networkDevices, normalizeMac } from '../utils/bluetooth.js';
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

  // ==================== 绑定设备 ====================
  async bindDevice(req, res) {
    let transaction = null;
    try {
      const mac = normalizeMac(req.body.mac);
      const bluetooth = req.body.deviceType === 'bluetooth';
      const backfill = req.body.backfillOnly === true;
      const upgradeFrom = req.body.upgradeFrom;
      if (upgradeFrom != null && (bluetooth || backfill || !mac || upgradeFrom !== 'BT-' + mac.replace(/:/g, ''))) {
        return fail(res, '原蓝牙设备编码与地址不匹配');
      }
      if ((bluetooth || backfill || req.body.mac != null) && !mac) return fail(res, '蓝牙地址无效');
      if (bluetooth && (req.body.deviceCode || backfill)) return fail(res, '设备类型与编码不匹配');
      const deviceCode = bluetooth ? 'BT-' + mac.replace(/:/g, '') : String(req.body.deviceCode || '').trim();
      const remarkName = String(req.body.remarkName || '').trim();
      if (remarkName.length > 100) return fail(res, '备注名称不能超过 100 个字符');
      // initialName 兼容旧版 App。
      const deviceName = String(req.body.deviceName || req.body.initialName || '').trim();
      if (!deviceCode) return fail(res, '缺少必填参数: deviceCode');
      if (!bluetooth && (!/^\d+$/.test(deviceCode) || /^0+$/.test(deviceCode))) return fail(res, '未获取到有效 IMEI，无法绑定设备');
      if (!deviceName) return fail(res, '缺少必填参数: deviceName');
      if (deviceCode.length > 100 || deviceName.length > 100) return fail(res, '设备编码和名称长度不能超过 100 个字符');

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
      if (mac) {
        const linked = await Device.findOne({ where: { mac }, transaction, lock: transaction.LOCK.UPDATE });
        // 从已绑定列表发起升级时，原记录失效不能回退到新建设备。
        if (upgradeFrom && (!linked || linked.userId !== req.user.id || linked.status !== 1 ||
            (linked.deviceCode !== upgradeFrom && linked.deviceCode !== deviceCode))) {
          await transaction.rollback();
          return fail(res, '原设备绑定已变更，请刷新列表', 409);
        }
        if (!device && !bluetooth && !backfill && linked?.deviceType === 'bluetooth') {
          if (linked.userId && linked.userId !== req.user.id) {
            await transaction.rollback();
            return fail(res, '设备已被其他用户绑定', 409);
          }
          device = linked;
          device.deviceCode = deviceCode;
          device.deviceType = 'dtu';
        }
        if ((linked && linked.deviceCode !== deviceCode) || (device?.mac && device.mac !== mac)) {
          await transaction.rollback();
          return fail(res, '蓝牙地址与已登记设备不一致', 409);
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
        await transaction.rollback();
        return fail(res, '设备已被其他用户绑定', 409);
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
      device.remarkName = remarkName || device.deviceName;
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
    try {
      const { deviceCode, remarkName } = req.body;
      const name = String(remarkName || '').trim();

      if (!deviceCode) return fail(res, '缺少必填参数: deviceCode');
      if (name.length > 100) return fail(res, '备注名称不能超过 100 个字符');

      const device = await Device.findOne({
        where: { deviceCode, userId: req.user.id, status: 1 },
      });
      if (!device) return fail(res, '设备不存在或不属于当前用户', 404);

      device.remarkName = name || device.deviceName;
      await device.save();

      return success(res, device, '设备备注名称修改成功');
    } catch (err) {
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
