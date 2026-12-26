import sequelize from '../config/database.js';
import { DataTypes } from 'sequelize';
import { initUserModel, User } from './user.model.js';
import { initDeviceModel, Device } from './device.model.js';
import { initDeviceGroupModels } from './deviceGroup.model.js';
import { initOtaModels, OtaBatch, OtaTask } from './ota.model.js';
import { initAppReleaseModel, AppRelease } from './appRelease.model.js';

// 初始化所有模型
export const RebindLog = sequelize.define('RebindLog', {
  id: { type: DataTypes.UUID, primaryKey: true },
  userId: { type: DataTypes.INTEGER, allowNull: false },
  action: { type: DataTypes.STRING(32), allowNull: false },
  previousBindings: { type: DataTypes.JSON, allowNull: false },
  deviceId: { type: DataTypes.INTEGER, allowNull: false },
  deviceCode: { type: DataTypes.STRING(100), allowNull: false },
  mac: { type: DataTypes.STRING(17), allowNull: false },
}, { tableName: 'device_rebind_logs', updatedAt: false, indexes: [{ fields: ['deviceId'] }] });

initUserModel(sequelize);
initDeviceModel(sequelize);
const { DeviceGroup, DeviceGroupMember } = initDeviceGroupModels(sequelize);
export const {
  DeviceGroup: BluetoothDeviceGroup,
  DeviceGroupMember: BluetoothDeviceGroupMember,
} = initDeviceGroupModels(sequelize, true);
initOtaModels(sequelize);
initAppReleaseModel(sequelize);

// 关联关系
User.hasMany(Device, { foreignKey: 'userId', as: 'devices' });
Device.belongsTo(User, { foreignKey: 'userId', as: 'owner' });
const associateGroups = (Group, Member, userAlias, deviceAlias) => {
  User.hasMany(Group, { foreignKey: 'userId', as: userAlias });
  Group.belongsTo(User, { foreignKey: 'userId', as: 'owner' });
  Group.belongsToMany(Device, {
    through: Member, foreignKey: 'groupId', otherKey: 'deviceId', as: 'devices', onDelete: 'CASCADE',
  });
  Device.belongsToMany(Group, {
    through: Member, foreignKey: 'deviceId', otherKey: 'groupId', as: deviceAlias, onDelete: 'CASCADE',
  });
};
associateGroups(DeviceGroup, DeviceGroupMember, 'deviceGroups', 'groups');
associateGroups(BluetoothDeviceGroup, BluetoothDeviceGroupMember, 'bluetoothDeviceGroups', 'bluetoothGroups');

// 仅当设备解绑、转移账号或删除时，清理两边的成员关系。
export const clearDeviceMemberships = async (deviceId, transaction) => {
  await DeviceGroupMember.destroy({ where: { deviceId }, transaction });
  await BluetoothDeviceGroupMember.destroy({ where: { deviceId }, transaction });
};

// 同步数据库 (开发环境自动建表)
export const syncDB = async () => {
  // force: true 会删表重建 — 生产环境务必设为 false
  await sequelize.sync({ force: false, alter: false });
  const queryInterface = sequelize.getQueryInterface();
  const otaColumns = await queryInterface.describeTable('ota_tasks');
  if (!otaColumns.rebindInvalidated) {
    await queryInterface.addColumn('ota_tasks', 'rebindInvalidated', {
      type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false,
    });
  }
  const userColumns = await queryInterface.describeTable('users');
  if (!userColumns.tokenVersion) {
    await queryInterface.addColumn('users', 'tokenVersion', {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      comment: 'Token 版本号，修改/重置密码后递增以使旧 Token 立即失效',
    });
  }
  const deviceColumns = await queryInterface.describeTable('devices');
  if (!deviceColumns.remarkName) {
    await queryInterface.addColumn('devices', 'remarkName', {
      type: DataTypes.STRING(100),
      allowNull: true,
      comment: '用户备注名称（可修改）',
    });
  }
  if (!deviceColumns.mac) {
    await queryInterface.addColumn('devices', 'mac', {
      type: DataTypes.STRING(17),
      allowNull: true,
    });
  }
  const deviceIndexes = await queryInterface.showIndex('devices');
  if (!deviceIndexes.some(index => index.unique && index.fields.length === 1 && index.fields[0].attribute === 'mac')) {
    await queryInterface.addIndex('devices', ['mac'], { name: 'uniq_devices_mac', unique: true });
  }
  if (deviceIndexes.some(index => index.name === 'uniq_devices_initial_name')) {
    await queryInterface.removeIndex('devices', 'uniq_devices_initial_name').catch(error => {
      if (error.original?.code !== 'ER_CANT_DROP_FIELD_OR_KEY') throw error;
    });
  }
  console.log('✅ 数据库表已同步');
};

export { User, Device, DeviceGroup, DeviceGroupMember, OtaBatch, OtaTask, AppRelease };
