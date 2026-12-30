import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function workbuddySessions(ids, { home = os.homedir() } = {}) {
  const found = new Map();
  const file = path.join(home, '.workbuddy', 'workbuddy.db');
  if (existsSync(file)) {
    let db;
    try {
      db = new DatabaseSync(file, { readOnly: true });
      db.exec('PRAGMA busy_timeout = 1000');
      for (const row of db.prepare('SELECT id, cwd, custom_title AS custom, title FROM sessions').all()) {
        found.set(row.id, { title: row.custom || row.title || '', project: row.cwd ?? '' });
      }
    } catch { /* 正被占用或表结构变了时没有标题，用量不受影响 */ } finally { db?.close(); }
  }
  return ids.map((id) => ({ id, ...found.get(id) }));
}
