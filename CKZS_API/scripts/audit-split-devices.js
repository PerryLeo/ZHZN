#!/usr/bin/env node
import fs from 'node:fs';
import sequelize from '../src/config/database.js';
import { auditSplitDevices } from '../src/services/deviceReconciliation.service.js';

const parseArgs = (argv) => {
  const options = { historyJson: null, pretty: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--history-json' && argv[i + 1]) {
      options.historyJson = argv[++i];
    } else if (arg === '--compact') {
      options.pretty = false;
    } else if (arg === '--help' || arg === '-h') {
      console.log(`用法: node scripts/audit-split-devices.js [选项]

只读盘点可能属于同一台设备的 4G(IMEI) 与独立蓝牙(BT-xxx) 记录，绝不写库。

选项:
  --history-json <path>  可选，外部历史归属线索 JSON 文件（按设备 ID 或 deviceCode 映射）
  --compact              单行 JSON 输出
  -h, --help             显示帮助`);
      process.exit(0);
    }
  }
  return options;
};

const main = async () => {
  const options = parseArgs(process.argv.slice(2));
  let historicalOwnership = {};
  if (options.historyJson) {
    historicalOwnership = JSON.parse(fs.readFileSync(options.historyJson, 'utf8'));
  }

  await sequelize.authenticate();
  try {
    const report = await auditSplitDevices({ historicalOwnership });
    console.log(JSON.stringify(report, null, options.pretty ? 2 : 0));
  } finally {
    await sequelize.close();
  }
};

main().catch((error) => {
  console.error('盘点失败:', error.message || error);
  process.exit(1);
});
