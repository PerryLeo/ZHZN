import { DataTypes } from 'sequelize';

export const initDeviceGroupModels = (sequelize, bluetooth = false) => {
  const prefix = bluetooth ? 'bluetooth_' : '';
  const model = bluetooth ? 'BluetoothDeviceGroup' : 'DeviceGroup';
  const DeviceGroup = sequelize.define(model, {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    name: {
      type: DataTypes.STRING(50),
      allowNull: false,
      comment: '设备分组名称',
      validate: {
        notEmpty: true,
        len: [1, 50],
      },
    },
    userId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      comment: '分组所属用户 ID',
    },
  }, {
    tableName: prefix + 'device_groups',
    timestamps: true,
    underscored: false,
    indexes: [
      {
        unique: true,
        fields: ['userId', 'name'],
        name: 'uniq_' + prefix + 'device_group_user_name',
      },
    ],
  });

  const DeviceGroupMember = sequelize.define(model + 'Member', {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    groupId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      comment: '设备分组 ID',
    },
    deviceId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      comment: '设备 ID',
    },
  }, {
    tableName: prefix + 'device_group_members',
    timestamps: true,
    underscored: false,
    indexes: [
      {
        unique: true,
        fields: ['groupId', 'deviceId'],
        name: 'uniq_' + prefix + 'device_group_member',
      },
    ],
  });

  return { DeviceGroup, DeviceGroupMember };
};
