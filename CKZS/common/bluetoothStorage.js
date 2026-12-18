export const LEGACY_BLUETOOTH_KEY = 'SAVED_BLUETOOTH_DEVICES';
const GUEST_BLUETOOTH_KEY = 'GUEST_BLUETOOTH_DEVICES';

// 空数组也表示已完成复制，游客删除全部设备后不能再从旧缓存恢复。
export const getGuestDevices = () => {
  const guest = uni.getStorageSync(GUEST_BLUETOOTH_KEY);
  if (Array.isArray(guest)) return guest;
  const legacy = uni.getStorageSync(LEGACY_BLUETOOTH_KEY);
  const devices = Array.isArray(legacy) ? legacy.map(item => ({ ...item })) : [];
  uni.setStorageSync(GUEST_BLUETOOTH_KEY, devices);
  return devices;
};

export const saveGuestDevices = devices => uni.setStorageSync(GUEST_BLUETOOTH_KEY, devices);
