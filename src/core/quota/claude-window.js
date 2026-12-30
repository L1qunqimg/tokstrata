import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MINUTE = 60_000;
const WINDOW = 300 * MINUTE;
const STEP = 10 * MINUTE;
const LOOKBACK = 3 * 24 * 60 * MINUTE;

/**
 * 推算 Claude 的 5 小时窗口：从第一条消息开始计时，起点按 10 分钟向下取整；
 * 窗口结束后的下一条消息开始新的窗口。没有进行中的窗口时返回 null。
 * 规律是和官方刷新时间对照得出的，不是公开接口，只能当作估计。
 */
export function currentWindow(times, now = Date.now()) {
  let window = null;
  for (const time of [...times].sort((a, b) => a - b)) {
    if (window && time < window.end) continue;
    const start = Math.floor(time / STEP) * STEP;
    window = { start, end: start + WINDOW };
  }
  return window && window.end > now ? window : null;
}

function transcripts(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true }).map(String).filter((name) => name.endsWith('.jsonl')).map((name) => path.join(root, name));
}

function readFrom(file, offset, size) {
  const buffer = Buffer.alloc(size - offset);
  const handle = openSync(file, 'r');
  try { return buffer.subarray(0, readSync(handle, buffer, 0, buffer.length, offset)); } finally { closeSync(handle); }
}

/** 记住每个文件读到哪里，之后只读新增的部分。 */
export class ClaudeWindow {
  constructor({ home = os.homedir(), env = process.env } = {}) {
    this.root = path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects');
    this.files = new Map();
  }

  read(now = Date.now()) {
    const since = now - LOOKBACK;
    const found = transcripts(this.root);
    const alive = new Set(found);
    for (const file of this.files.keys()) if (!alive.has(file)) this.files.delete(file);
    for (const file of found) {
      try { this.#update(file, since); } catch { /* 文件刚被删除或正在写入，下次再读 */ }
    }
    return currentWindow([...this.files.values()].flatMap((entry) => entry.times).filter((time) => time >= since && time <= now), now);
  }

  #update(file, since) {
    const { size, mtimeMs } = statSync(file);
    if (mtimeMs < since) { this.files.delete(file); return; }
    let entry = this.files.get(file);
    if (!entry || size < entry.offset) this.files.set(file, entry = { offset: 0, times: [] });
    if (size === entry.offset) return;
    const chunk = readFrom(file, entry.offset, size);
    // 最后一行可能只写了一半，留到下次。
    const complete = chunk.lastIndexOf(10) + 1;
    entry.offset += complete;
    for (const line of chunk.toString('utf8', 0, complete).split('\n')) {
      if (!line.includes('"type":"user"')) continue;
      try {
        const row = JSON.parse(line);
        const time = Date.parse(row.timestamp);
        if (row.type === 'user' && time >= since) entry.times.push(time);
      } catch { /* 跳过损坏的行 */ }
    }
  }
}
