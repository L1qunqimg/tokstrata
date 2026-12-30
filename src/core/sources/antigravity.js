import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function firstWorkspace(value) {
  if (!value) return '';
  try { const list = JSON.parse(value); return Array.isArray(list) ? list[0] ?? '' : String(list); } catch { return value.split(',')[0]; }
}

/** 标题和工作目录都在 conversation_summaries.db 里，命令行版和编辑器版各有一份。 */
export function antigravitySessions(ids, { home = os.homedir() } = {}) {
  const root = path.join(home, '.gemini');
  const found = new Map();
  if (existsSync(root)) {
    for (const dir of readdirSync(root).filter((name) => name.startsWith('antigravity'))) {
      const file = path.join(root, dir, 'conversation_summaries.db');
      if (!existsSync(file)) continue;
      let db;
      try {
        db = new DatabaseSync(file, { readOnly: true });
        db.exec('PRAGMA busy_timeout = 1000');
        for (const row of db.prepare('SELECT conversation_id AS id, title, preview, workspace_uris AS workspace FROM conversation_summaries').all()) {
          const title = row.title || row.preview || '';
          const project = firstWorkspace(row.workspace);
          const old = found.get(row.id);
          found.set(row.id, { title: title || old?.title || '', project: project || old?.project || '' });
        }
      } catch { /* 正被占用或版本不同时跳过，下次刷新再读 */ } finally { db?.close(); }
    }
  }
  return ids.map((id) => ({ id, ...found.get(id) }));
}
