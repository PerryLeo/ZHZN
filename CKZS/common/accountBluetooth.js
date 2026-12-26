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

// 旧详情页可能在另一账号换绑后仍保持连接，写入前重新核对账号和地址。
export const verifyBluetoothBinding = async (deviceCode, mac, silent = false) => {
  const socket = getApp().globalData?.sppSocket;
  const token = uni.getStorageSync(TOKEN_KEY);
  try {
    if (!deviceCode || !token || !socket?.isConnected()) throw new Error('请重新连接已绑定的设备');
    await http.post('/api/users/checkBinding', { deviceCode, mac });
    if (token !== uni.getStorageSync(TOKEN_KEY) || socket !== getApp().globalData?.sppSocket || !socket.isConnected()) {
      throw new Error('连接已变更，请重新连接');
    }
    return true;
  } catch (error) {
    const title = String(error?.message || error).replace(/^HTTP \d+:\s*/, '');
    if (!silent) uni.showToast({ title, icon: 'none' });
    return false;
  }
};
