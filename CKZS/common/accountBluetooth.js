import http from './request.js';
import { TOKEN_KEY } from './config.js';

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

// 旧缓存只用于按 IMEI 补录，不能作为账号设备来源。
export const backfillMacs = async (devices, isCurrent) => {
  const saved = uni.getStorageSync('SAVED_BLUETOOTH_DEVICES');
  if (!Array.isArray(saved)) return;
  const token = uni.getStorageSync(TOKEN_KEY);
  for (const device of devices) {
    if (!isCurrent()) return;
    if (device.mac || !/^\d+$/.test(device.deviceCode)) continue;
    const matches = saved.filter(item => item.mac && item.deviceCode === device.deviceCode);
    if (matches.length !== 1 || !token || token !== uni.getStorageSync(TOKEN_KEY)) continue;
    const item = matches[0];
    try {
      const result = await http.post('/api/users/bindDevice', {
        deviceCode: device.deviceCode,
        deviceName: device.deviceName || item.initialName || item.name,
        mac: item.mac,
        backfillOnly: true,
      });
      device.mac = result.mac;
    } catch {
      // 单台补录失败时保留待补录状态，仍可通过添加页面重新连接。
    }
  }
};
