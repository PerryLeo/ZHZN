import http from './request.js';

const ask = (ticket, deviceCode, mac) => new Promise(resolve => {
  uni.showModal({
    title: '确认换绑设备？',
    content: [deviceCode ? 'IMEI：' + deviceCode : '纯蓝牙设备', '蓝牙地址：' + mac, ticket.message].join('\n'),
    confirmText: '换绑',
    cancelText: '取消',
    success: result => resolve(result.confirm),
    fail: () => resolve(false),
  });
});

export async function bindWithConfirmation(payload, stillCurrent) {
  try {
    return await http.post('/api/users/bindDevice', { ...payload, allowRebindPrompt: true }, { bindingConflict: true });
  } catch (error) {
    if (!error?.ticket || !stillCurrent()) throw error;
    if (!await ask(error.ticket, payload.deviceCode, payload.mac)) throw error;
    if (!stillCurrent()) throw new Error('连接或设备身份已变更，请刷新重试');
    const device = await http.post('/api/users/rebindDevice', { ...payload, ticket: error.ticket });
    uni.showToast({ title: '换绑成功', icon: 'success' });
    return device;
  }
}
