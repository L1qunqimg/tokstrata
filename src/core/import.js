import { existsSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { takeNewer } from './cursor-cache.js';
import { copyMissing } from './files.js';
import { dataPaths, zoneFolder } from './paths.js';
import { Store } from './store.js';

const refuse = (code) => Object.assign(new Error(code), { code });
const sameDir = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
/** tokscale 配置目录里要带走的用量缓存。旁边还有登录信息，不能整个目录复制。 */
const CACHES = ['antigravity-cache', 'cursor-cache'];

/**
 * 把 tokscale 的用量缓存放进来，各时区下次刷新时会用上。已有的文件不覆盖，只有 Cursor 的会换成更新的那份。返回新增和换掉的文件数。
 * 要马上放进每个时区的 tokscale 目录，否则下次同步会少算这部分。
 */
export function importCaches(from, dataDir) {
  const { imported, zones } = dataPaths(dataDir);
  let copied = 0;
  for (const name of CACHES) copied += copyMissing(path.join(from, name), path.join(imported, name));
  const cursor = path.join(imported, 'cursor-cache');
  copied += takeNewer(path.join(from, 'cursor-cache'), cursor);
  for (const zone of existsSync(zones) ? readdirSync(zones) : []) {
    const target = path.join(zones, zone, 'tokscale');
    copyMissing(imported, target);
    takeNewer(cursor, path.join(target, 'cursor-cache'));
  }
  return copied;
}

/**
 * 把另一个数据目录里的历史并进来，用在从源码版换到安装版、或者换电脑的时候；也可以选 tokscale 的配置目录。
 * 每个时区里，每天每个工具哪边更全就用哪边的，所以重复导入也不会多算。
 * 返回当前时区补了几天、另外有几个时区也补了数据、带来了几个缓存文件。
 */
export function importData(from, dataDir, zone) {
  const source = [from, path.join(from, 'data')].find((dir) => existsSync(dataPaths(dir).zones));
  if (!source) {
    if (!CACHES.some((name) => existsSync(path.join(from, name)))) throw refuse('import-invalid');
    return { days: 0, others: 0, caches: importCaches(from, dataDir) };
  }
  if (existsSync(dataDir) && sameDir(realpathSync(source), realpathSync(dataDir))) throw refuse('import-same');
  const { zones } = dataPaths(dataDir);
  const result = { days: 0, others: 0, caches: 0 };
  for (const name of readdirSync(dataPaths(source).zones)) {
    const file = path.join(dataPaths(source).zones, name, 'usage.sqlite');
    if (!existsSync(file)) continue;
    const store = new Store(path.join(zones, name, 'usage.sqlite'));
    let days = 0;
    try { days = store.absorb(file); } finally { store.close(); }
    if (name === zoneFolder(zone)) result.days = days;
    else if (days) result.others++;
  }
  result.caches = importCaches(dataPaths(source).imported, dataDir);
  return result;
}
