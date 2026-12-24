import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
    for (const row of db.prepare('SELECT id, cwd, title FROM threads').all()) rows.set(row.id, row);
  } catch { /* 表结构变了就只用 session_index 里的标题 */ } finally { db?.close(); }
  return rows;
}

/** tokscale 给的编号是 rollout 文件名，末尾的 UUID 才是会话编号。 */
export function codexSessions(ids, { home = os.homedir(), env = process.env } = {}) {
  const root = env.CODEX_HOME || path.join(home, '.codex');
  const names = threadNames(root);
  const rows = threads(root);
  return ids.map((id) => {
    const uuid = id.match(UUID)?.[0];
    const row = rows.get(uuid);
    return { id, title: names.get(uuid) ?? row?.title ?? '', project: (row?.cwd ?? '').replace(/^\\\\\?\\/, '') };
  });
}
