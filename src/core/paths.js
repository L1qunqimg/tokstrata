import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 打包后代码在 app.asar 里，但外部程序不能从里面启动，electron-builder 会把它们放到旁边的 app.asar.unpacked。 */
export const unpacked = (root) => root.replace(/app\.asar$/, 'app.asar.unpacked');

/** 从源码运行时数据放在项目的 data/ 里（已被 .gitignore 忽略），打包后由主进程传入系统目录。环境变量优先，测试时用。 */
export const resolveDataDir = (installed) => path.resolve(process.env.TOKSTRATA_DATA_DIR || installed || path.join(PROJECT_ROOT, 'data'));

export const dataPaths = (dir) => ({
  settings: path.join(dir, 'settings.json'),
  antigravityQuota: path.join(dir, 'antigravity-quota.json'),
  imported: path.join(dir, 'imported'),
  zones: path.join(dir, 'zones')
});

export const zoneFolder = (zone) => zone.replace(/[^\w+-]/g, '_');

/** 每个时区各有一份数据库和 tokscale 目录，因为“哪天用了多少”取决于按哪个时区切分日期。 */
export function zonePaths(dir, zone) {
  const root = path.join(dataPaths(dir).zones, zoneFolder(zone));
  return { database: path.join(root, 'usage.sqlite'), tokscale: path.join(root, 'tokscale') };
}
