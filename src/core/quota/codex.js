import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { limitWindow } from './windows.js';

const MARK = '"rate_limits":{';
const KINDS = { 300: '5h', 10080: '7d' };
const MAX_FILES = 6;
const MAX_BYTES = 64 * 1024 * 1024;

/** Codex 每次回复都会把官方返回的额度写进日志，取最后一条主额度即可。 */
export function lastRateLimits(text) {
  for (let i = text.lastIndexOf(MARK); i >= 0; i = i > 0 ? text.lastIndexOf(MARK, i - 1) : -1) {
    const end = text.indexOf('\n', i);
    try {
      const row = JSON.parse(text.slice(text.lastIndexOf('\n', i) + 1, end < 0 ? undefined : end));
      const limits = row.payload?.rate_limits;
      if (!limits || (limits.limit_id && limits.limit_id !== 'codex')) continue;
      const windows = [limits.primary, limits.secondary]
        .map((w) => w && limitWindow({ tool: 'codex', kind: KINDS[w.window_minutes], used: w.used_percent, end: w.resets_at * 1000 })).filter(Boolean);
      if (windows.length) return { asOf: Date.parse(row.timestamp), windows };
    } catch { /* 命中了正文里的同名文字，或最后一行没写完 */ }
  }
  return null;
}

function newestLogs(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true }).map(String)
    .filter((name) => /^rollout-.*\.jsonl(\.zst)?$/.test(path.basename(name)))
    .flatMap((name) => {
      const file = path.join(root, name);
      try { const { mtimeMs, size } = statSync(file); return [{ file, mtimeMs, size }]; } catch { return []; }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

/** 返回 { asOf, windows }；窗口里可能有已经过期的，表示那之后额度已经刷新。 */
export class CodexQuota {
  constructor({ home = os.homedir(), env = process.env } = {}) {
    this.root = path.join(env.CODEX_HOME || path.join(home, '.codex'), 'sessions');
    this.cache = { key: null, value: null };
  }

  read() {
    const logs = newestLogs(this.root);
    const key = logs.slice(0, MAX_FILES).map((log) => `${log.file}:${log.mtimeMs}:${log.size}`).join('|');
    if (key === this.cache.key) return this.cache.value;
    let value = null;
    for (const { file, size } of logs.slice(0, MAX_FILES)) {
      if (size > MAX_BYTES) continue;
      try {
        const raw = readFileSync(file);
        const found = lastRateLimits((file.endsWith('.zst') ? zstdDecompressSync(raw) : raw).toString('utf8'));
        if (found && (!value || found.asOf > value.asOf)) value = found;
      } catch { /* 文件正在写入或已损坏，看下一个 */ }
    }
    this.cache = { key, value };
    return value;
  }
}
