import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** tokscale 给的编号是 rollout 文件名，里面第一个 UUID 才是会话编号；同一会话的续写文件后面还会再带一个。 */
const THREAD = /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:_[0-9a-f-]{36})?$/i;
const rolloutName = (file) => String(file ?? '').match(/([^\\/]+?)\.jsonl(?:\.zst)?$/)?.[1] ?? '';

function threadNames(root) {
  const names = new Map();
  const file = path.join(root, 'session_index.jsonl');
  if (!existsSync(file)) return names;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    try { const row = JSON.parse(line); if (row.thread_name) names.set(row.id, row.thread_name); } catch { /* 空行或写了一半的行 */ }
  }
  return names;
}

function threads(root) {
  const rows = new Map();
  if (!existsSync(root)) return rows;
  const files = readdirSync(root).filter((name) => /^state_\d+\.sqlite$/.test(name))
    .sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]));
  if (!files.length) return rows;
  let db;
  try {
    db = new DatabaseSync(path.join(root, files[0]), { readOnly: true });
    // 各版本的字段不一样，取整行再按名字读，缺了哪个字段都不会报错。
    for (const row of db.prepare('SELECT * FROM threads').all()) rows.set(row.id, row);
  } catch { /* 表结构变了就只用 session_index 里的标题 */ } finally { db?.close(); }
  return rows;
}

/** 子代理的 source 是一段 JSON，里面写着是谁派出来的；普通会话的 source 只是 vscode、cli 这样的词。 */
function spawnedBy(row) {
  try { return JSON.parse(row.source).subagent.thread_spawn.parent_thread_id; } catch { return null; }
}

export function codexSessions(ids, { home = os.homedir(), env = process.env } = {}) {
  const root = env.CODEX_HOME || path.join(home, '.codex');
  const names = threadNames(root);
  const rows = threads(root);
  return ids.map((id) => {
    const thread = id.match(THREAD)?.[1];
    const row = rows.get(thread);
    const main = rolloutName(rows.get(spawnedBy(row) ?? thread)?.rollout_path);
    return {
      id, title: names.get(thread) || row?.title || row?.agent_nickname || '',
      project: (row?.cwd ?? '').replace(/^\\\\\?\\/, ''), parent: main === id ? '' : main
    };
  });
}
