import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Cursor 的用量存在它自己的服务器上，本机日志里没有。装了 tokscale 或 Token Monitor 并登录过 Cursor 的话，
 * 它们会把用量同步成一份缓存。这里只读那份缓存，不登录，也不碰旁边的登录信息。
 */
export const cursorCaches = ({ home = os.homedir(), env = process.env } = {}) =>
  [env.TOKSCALE_CONFIG_DIR, path.join(home, '.config', 'tokscale'), env.APPDATA && path.join(env.APPDATA, 'tokscale')]
    .filter(Boolean).map((dir) => path.join(dir, 'cursor-cache'));

/** 每个账号一个文件。 */
const isUsage = (name) => /^usage.*\.json$/.test(name);

/** 最后一条用量的时间和 token 总数。没有、读不了、写到一半的返回 null。 */
function extent(file) {
  try {
    const events = JSON.parse(readFileSync(file, 'utf8')).usageEventsDisplay;
    const time = ({ timestamp }) => Number(timestamp) || Date.parse(timestamp) || 0;
    const tokens = ({ tokenUsage }) => Object.entries(tokenUsage ?? {}).reduce((n, [key, value]) => n + (key.endsWith('Tokens') ? Number(value) || 0 : 0), 0);
    return { at: events.reduce((n, e) => Math.max(n, time(e)), 0), tokens: events.reduce((n, e) => n + tokens(e), 0) };
  } catch { return null; }
}

/**
 * 把 from 里更新过的缓存换到 to，返回换了几个文件。看里面的内容，不看文件时间：tokscale 读的时候会改写文件。
 * 换掉的旧缓存里如果有新的没有的用量，数据库会照样留着，见 history.js。
 */
export function takeNewer(from, to) {
  let taken = 0;
  for (const name of existsSync(from) ? readdirSync(from).filter(isUsage) : []) {
    const [source, target] = [path.join(from, name), path.join(to, name)];
    const [theirs, ours] = [extent(source), extent(target)];
    if (!theirs || (ours && (theirs.at < ours.at || (theirs.at === ours.at && theirs.tokens <= ours.tokens)))) continue;
    // 先写到旁边再换过去，免得别的程序读到半个文件。正被占用就下次刷新再换。
    const temp = `${target}.${process.pid}.tmp`;
    try {
      mkdirSync(to, { recursive: true });
      copyFileSync(source, temp);
      renameSync(temp, target);
      taken++;
    } catch { rmSync(temp, { force: true }); }
  }
  return taken;
}
