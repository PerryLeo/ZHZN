const deviceName = device => device.remarkName?.trim() || device.name?.trim() || '未知设备';

// 部分 App 运行环境没有 Intl，分段比较名称中的数字和文字。
const compareDeviceNames = (left, right) => {
  const a = left.toLowerCase().split(/(\d+)/);
  const b = right.toLowerCase().split(/(\d+)/);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    if (i % 2 === 0) return a[i] < b[i] ? -1 : 1;

    // 去除前导零后先比较位数，避免长编号转成 Number 丢失精度。
    const x = a[i].replace(/^0+/, '');
    const y = b[i].replace(/^0+/, '');
    if (x.length !== y.length) return x.length - y.length;
    if (x !== y) return x < y ? -1 : 1;
  }
  return a.length - b.length;
};

export const sortBluetoothDevices = devices => {
  return devices.slice().sort((a, b) => {
    if (a.canConnect !== b.canConnect) return a.canConnect ? -1 : 1;
    return compareDeviceNames(deviceName(a), deviceName(b));
  });
};
