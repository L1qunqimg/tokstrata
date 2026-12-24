import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT, unpacked } from './paths.js';

const EXE = process.platform === 'win32' ? 'tokscale.exe' : 'tokscale';

/** npm 只会装当前系统对应的 @tokscale/cli-* 包，找到里面的可执行文件即可。 */
export function findBinary(root = unpacked(PROJECT_ROOT)) {
  const scope = path.join(root, 'node_modules', '@tokscale');
  if (!existsSync(scope)) return null;
  for (const name of readdirSync(scope)) {
    const file = path.join(scope, name, 'bin', EXE);
    if (name.startsWith('cli-') && existsSync(file)) return file;
  }
  return null;
}

function runBinary(binary, args, configDir) {
  mkdirSync(configDir, { recursive: true });
  return new Promise((resolve, reject) => {
    execFile(binary, args, {
      env: { ...process.env, TOKSCALE_CONFIG_DIR: configDir },
      maxBuffer: 256 * 1024 * 1024,
      timeout: 120_000,
      windowsHide: true
    }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(new Error((stderr || error.message).trim().slice(0, 400)), { code: 'tokscale-failed' }));
      else resolve(stdout);
    });
  });
}

export class Tokscale {
  constructor({ configDir, binary = findBinary(), run = runBinary }) {
    this.configDir = configDir;
    this.binary = binary;
    this.run = run;
  }

  /** 统计查询一律离线。不带 --offline 时，tokscale 会顺手读取 Cursor 等程序的登录信息去联网同步用量。 */
  async json(args) {
    if (!this.binary) throw Object.assign(new Error('tokscale not found'), { code: 'tokscale-missing' });
    return JSON.parse(await this.run(this.binary, [...args, '--offline', '--no-spinner'], this.configDir));
  }

  /** 下载公开的模型价格表，是唯一联网的命令。 */
  async refreshPricing() { await this.run(this.binary, ['pricing', 'refresh', '--no-spinner'], this.configDir); }

  /**
   * 让这个配置目录固定按某个时区切分日期。tokscale 定了就不能改，所以每个时区用单独的目录。
   * 必须赶在其他命令之前执行：在新目录里，哪怕只是查询时区，也会让它固定成系统时区。
   */
  async pinZone(zone) {
    if (this.binary) await this.run(this.binary, ['config', 'set', 'timezone', zone], this.configDir);
  }

  /** 每天、每个工具和模型的总量。一次扫完全部历史，但没有会话信息。 */
  async graph() {
    return (await this.json(['graph'])).contributions ?? [];
  }

  /** 某一天按会话拆开的明细。 */
  async day(day) {
    const args = ['--json', '--group-by', 'client,session,model', '--since', day, '--until', day];
    return (await this.json(args)).entries ?? [];
  }

  /** 小时用量。clients 可以用逗号连接多个来源；不传起始日就是全部历史。 */
  async hours(clients, since) {
    const range = since ? ['--since', since] : [];
    return (await this.json(['hourly', '--json', '-c', clients, ...range])).entries ?? [];
  }
}

/** 并发执行，最多同时跑 limit 个。有一个出错就不再开始新的，等正在跑的都结束再报错，免得它们还在写的时候又开始下一轮。 */
export async function pool(items, limit, work) {
  const queue = [...items];
  const errors = [];
  const lane = async () => { while (queue.length && !errors.length) await work(queue.shift()).catch((error) => errors.push(error)); };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, lane));
  if (errors.length) throw errors[0];
}
