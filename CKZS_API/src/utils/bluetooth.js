export const networkDevices = { deviceType: 'dtu' };
export const bluetoothViewDeviceTypes = ['dtu', 'bluetooth'];

export function buildBluetoothDeviceCode(mac) {
  return 'BT-' + String(mac || '').replace(/:/g, '');
}

export function normalizeMac(value) {
  const mac = String(value || '').trim().toUpperCase();
  if (!/^[A-F0-9]{2}([:-]?[A-F0-9]{2}){5}$/.test(mac)) return null;
  const hex = mac.replace(/[:-]/g, '');
  if (/^(0{12}|F{12})$/.test(hex)) return null;
  return hex.match(/../g).join(':');
}
