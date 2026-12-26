// 与 MQTT 队列同进程。先占用设备，再查权限，直到整个请求结束才释放。
const active = new Map();
const changing = new Set();
let scheduling = 0;

export function reserveActivity(codes, exclusive = false, schedule = false) {
  const keys = [...new Set(codes.map(code => String(code).trim().toUpperCase()))];
  if ((schedule && changing.size) || (exclusive && scheduling) ||
      keys.some(key => changing.has(key) || (exclusive && active.has(key)))) return null;
  if (schedule) scheduling++;
  for (const key of keys) {
    if (exclusive) changing.add(key);
    else active.set(key, (active.get(key) || 0) + 1);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (schedule) scheduling--;
    for (const key of keys) {
      if (exclusive) changing.delete(key);
      else if (active.get(key) === 1) active.delete(key);
      else active.set(key, active.get(key) - 1);
    }
  };
}

export const trackActivity = (handler, schedule = false) => async (req, res) => {
  const body = req.body || {};
  const codes = Array.isArray(body.deviceCodes) ? body.deviceCodes.slice(0, 5000) : [];
  if (req.user?.id) codes.push('account:' + req.user.id);
  const release = reserveActivity([...codes, body.deviceCode || ''], false, schedule);
  if (!release) return res.status(409).json({ code: -1, message: '账号或设备正在变更，请稍后重试' });
  try {
    return await handler(req, res);
  } finally {
    release();
  }
};
