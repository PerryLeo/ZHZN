import { LEGACY_BLUETOOTH_KEY, getGuestDevices } from './bluetoothStorage.js';
import http from './request.js';
import { TOKEN_KEY } from './config.js';

export const normalizeMac = mac => String(mac || '').replace(/[^0-9A-F]/gi, '').toUpperCase();

export const fetchAccountDevices = async () => {
  const devices = [];
  const token = uni.getStorageSync(TOKEN_KEY);
  let page = 1;
  let totalPages = 1;
  do {
    const result = await http.get('/api/users/devices', { view: 'bluetooth', page, pageSize: 100 });
    if (!token || token !== uni.getStorageSync(TOKEN_KEY)) throw new Error('登录状态已变更');
    devices.push(...result.list);
    totalPages = Number(result.totalPages);
    page++;
  } while (page <= totalPages);
  return devices;
};

export const findAccountDeviceByMac = async mac => {
  const address = normalizeMac(mac);
  if (address.length !== 12) return;
  const devices = await fetchAccountDevices();
  return devices.find(device => normalizeMac(device.mac) === address);
};

// 兼容此前已导入并标记过的历史记录。
const importedKey = 'IMPORTED_BLUETOOTH_DEVICES_V1';
let pendingImport = null;

const importSavedDevices = async token => {
  const saved = uni.getStorageSync(LEGACY_BLUETOOTH_KEY);
  if (!Array.isArray(saved) || !saved.length) return false;
  // 启动时若复制失败，这里先重试，未能写入游客缓存时不消费原记录。
  getGuestDevices();
  const processed = uni.getStorageSync(importedKey) || {};
  const macOf = item => String(item?.mac || '').trim().toUpperCase().replace(/[:-]/g, '');
  const pending = new Map();
  for (const item of saved) {
    const mac = macOf(item);
    if (!/^[A-F0-9]{12}$/.test(mac) || /^(0{12}|F{12})$/.test(mac) || processed[mac]) continue;
    if (!pending.has(mac) || !pending.get(mac).deviceCode) pending.set(mac, item);
  }
  const persist = () => {
    if (pending.size) uni.setStorageSync(LEGACY_BLUETOOTH_KEY, Array.from(pending.values()));
    else uni.removeStorageSync(LEGACY_BLUETOOTH_KEY);
  };
  if (pending.size !== saved.length) persist();
  if (uni.getStorageSync(importedKey)) uni.removeStorageSync(importedKey);
  let changed = false;
  for (const [mac, item] of pending) {
    if (token !== uni.getStorageSync(TOKEN_KEY)) return false;
    const imei = String(item.deviceCode || '').trim();
    const hasImei = /^\d+$/.test(imei) && !/^0+$/.test(imei);
    const deviceName = String(item.initialName || item.name || '').trim() || '未知设备';
    try {
      await http.post('/api/users/bindDevice', {
        mac,
        deviceName,
        remarkName: String(item.remarkName || '').trim() || deviceName,
        ...(hasImei ? { deviceCode: imei } : { deviceType: 'bluetooth' }),
      });
      changed = true;
    } catch (error) {
      // 仅跳过明确的归属冲突，网络错误、并发冲突等保留待重试。
      if (String(error) !== 'HTTP 409: 设备已被其他用户绑定') continue;
    }
    pending.delete(mac);
    persist();
  }
  return changed && token === uni.getStorageSync(TOKEN_KEY);
};

export const importCachedBluetoothDevices = async () => {
  const token = uni.getStorageSync(TOKEN_KEY);
  if (!token) return false;
  // 切换账号时等上一笔请求落盘，防止旧队列覆盖新进度。
  if (pendingImport) {
    if (pendingImport.token === token) return pendingImport.task;
    await pendingImport.task;
    if (token !== uni.getStorageSync(TOKEN_KEY)) return false;
    return importCachedBluetoothDevices();
  }
  const task = importSavedDevices(token);
  pendingImport = { token, task };
  try {
    return await task;
  } finally {
    if (pendingImport?.task === task) pendingImport = null;
  }
};
