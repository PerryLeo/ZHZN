#!/usr/bin/env node
import sequelize from '../src/config/database.js';
import { mergeVerifiedDevice } from '../src/services/deviceReconciliation.service.js';

const printUsage = () => {
  console.log(`用法: node scripts/merge-verified-device.js --dtu-id <id> --bt-id <id> --imei <imei> --mac <mac> [--apply]

单设备归并修复脚本（默认 dry-run，不写库；仅支持明确核实后的单台设备）。

必填参数:
  --dtu-id <id>    原 4G 设备记录 ID
  --bt-id <id>     待归并的独立蓝牙记录 ID
  --imei <imei>    现场核实的 4G 设备 IMEI
  --mac <mac>      现场核实的蓝牙 MAC 地址

可选参数:
  --apply          实际执行事务写入（默认不传为 dry-run 只读预演）
  --compact        单行 JSON 输出
  -h, --help       显示帮助`);
};

const parseArgs = (argv) => {
  const options = { dtuId: null, btId: null, imei: null, mac: null, dryRun: true, pretty: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dtu-id' && argv[i + 1]) options.dtuId = argv[++i];
    else if (arg === '--bt-id' && argv[i + 1]) options.btId = argv[++i];
    else if (arg === '--imei' && argv[i + 1]) options.imei = argv[++i];
    else if (arg === '--mac' && argv[i + 1]) options.mac = argv[++i];
    else if (arg === '--apply') options.dryRun = false;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--compact') options.pretty = false;
    else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`不支持的参数: ${arg}`);
    }
  }
  return options;
};

const main = async () => {
  const options = parseArgs(process.argv.slice(2));
  if (!options.dtuId || !options.btId || !options.imei || !options.mac) {
    printUsage();
    process.exit(2);
  }

  await sequelize.authenticate();
  try {
    const result = await mergeVerifiedDevice({
      dtuId: options.dtuId,
      btId: options.btId,
      imei: options.imei,
      mac: options.mac,
      dryRun: options.dryRun,
    });
    console.log(JSON.stringify(result, null, options.pretty ? 2 : 0));
    if (result.status === 'INVALID_INPUT' || result.status === 'MANUAL_REVIEW') {
      process.exitCode = 1;
    }
  } finally {
    await sequelize.close();
  }
};

main().catch((error) => {
  console.error('修复执行失败:', error.message || error);
  process.exit(1);
});
