/**
 * 解析蓝牙 `$#` 回执中的设备身份信息：
 * - `DTU_IMEI:<非全零数字>` -> 4G 设备 (`{ kind: 'imei', imei }`)
 * - `DTU_IMEI:ERROR` -> 纯蓝牙设备 (`{ kind: 'pure_bluetooth' }`)
 * - 其余（超时、回包不完整、全零、无 DTU_IMEI 字段） -> `{ kind: 'unknown' }`
 */
export const parseDeviceIdentity = (lines) => {
  if (!Array.isArray(lines) || !lines.length) return { kind: 'unknown' };
  const text = lines.join('|').replace(/[<>]/g, '|');
  const imei = text.match(/(?:^|\|)\s*DTU_IMEI:\s*(\d+)\s*(?:\||$)/i)?.[1];
  if (imei && !/^0+$/.test(imei)) {
    return { kind: 'imei', imei };
  }
  if (/(?:^|\|)\s*DTU_IMEI:\s*ERROR\s*(?:\||$)/i.test(text)) {
    return { kind: 'pure_bluetooth' };
  }
  return { kind: 'unknown' };
};

/**
 * 根据读取到的身份决定蓝牙绑定动作。
 */
export const decideIdentityBindAction = ({
  identity,
  account = false,
  addingDevice = false,
  currentDeviceCode = '',
  targetDeviceCode = '',
  isPureBluetooth = false,
  identityPending = false,
}) => {
  if (!account) return { action: 'ignore' };
  if (currentDeviceCode && !isPureBluetooth) return { action: 'ignore' };

  if (identity?.kind === 'imei') {
    if (targetDeviceCode && identity.imei !== targetDeviceCode) {
      return {
        action: 'target_mismatch',
        imei: identity.imei,
        expectedDeviceCode: targetDeviceCode,
      };
    }
    if (isPureBluetooth) {
      return { action: 'bind_4g', imei: identity.imei, upgradeFrom: currentDeviceCode };
    }
    if (addingDevice && !currentDeviceCode) {
      return {
        action: 'bind_4g',
        imei: identity.imei,
        backfillOnly: Boolean(targetDeviceCode),
      };
    }
    return { action: 'ignore' };
  }

  if (identity?.kind === 'pure_bluetooth' && identityPending && addingDevice && !currentDeviceCode) {
    if (targetDeviceCode) {
      return { action: 'target_mismatch', expectedDeviceCode: targetDeviceCode };
    }
    return { action: 'bind_bluetooth' };
  }

  return { action: 'wait' };
};
