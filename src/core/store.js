import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS usage (
    day TEXT NOT NULL, client TEXT NOT NULL, session TEXT NOT NULL, model TEXT NOT NULL,
    input INTEGER NOT NULL, output INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL,
    cost REAL NOT NULL, messages INTEGER NOT NULL,
    PRIMARY KEY (day, client, session, model)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS days (
    day TEXT PRIMARY KEY, detailed INTEGER NOT NULL, source_tokens INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS hours (
    day TEXT NOT NULL, hour INTEGER NOT NULL, client TEXT NOT NULL, tokens INTEGER NOT NULL, cost REAL NOT NULL,
    PRIMARY KEY (day, hour, client)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS sessions (
    client TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, project TEXT NOT NULL,
    PRIMARY KEY (client, id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`;

const tokens = (row) => row.input + row.output + row.cacheRead + row.cacheWrite;

export class Store {
  constructor(file) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(SCHEMA);
    this.insertUsage = this.db.prepare(`INSERT INTO usage VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT DO UPDATE SET input = input + excluded.input, output = output + excluded.output,
        cache_read = cache_read + excluded.cache_read, cache_write = cache_write + excluded.cache_write,
        cost = cost + excluded.cost, messages = messages + excluded.messages`);
  }

  transaction(work) {
    this.db.exec('BEGIN');
    try { const result = work(); this.db.exec('COMMIT'); return result; } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  dayStates() {
    const rows = this.db.prepare('SELECT day, detailed, source_tokens AS sourceTokens FROM days').all();
    return new Map(rows.map((row) => [row.day, { detailed: row.detailed === 1, sourceTokens: row.sourceTokens }]));
  }

  /**
   * 覆盖一天的数据。原始日志可能已经被工具清理掉一部分，
   * 所以新数据明显比已有的少时保留旧数据，返回 false。
   */
  replaceDay(day, rows, { detailed, sourceTokens }) {
    const before = this.db.prepare('SELECT COALESCE(SUM(input + output + cache_read + cache_write), 0) AS n FROM usage WHERE day = ?').get(day).n;
    const after = rows.reduce((sum, row) => sum + tokens(row), 0);
    if (after < before * 0.9) return false;
    this.transaction(() => {
      this.db.prepare('DELETE FROM usage WHERE day = ?').run(day);
      for (const r of rows) this.insertUsage.run(day, r.client, r.session, r.model, r.input, r.output, r.cacheRead, r.cacheWrite, r.cost, r.messages);
      this.db.prepare('INSERT INTO days VALUES (?,?,?) ON CONFLICT DO UPDATE SET detailed = excluded.detailed, source_tokens = excluded.source_tokens')
        .run(day, detailed ? 1 : 0, sourceTokens);
    });
    return true;
  }

  /** client 存的是归并后的工具编号，见 Syncer 里的说明。 */
  putHours(rows, { replaceAll = false } = {}) {
    const put = this.db.prepare(`INSERT INTO hours VALUES (?,?,?,?,?)
      ON CONFLICT DO UPDATE SET tokens = excluded.tokens, cost = excluded.cost WHERE excluded.tokens >= tokens`);
    this.transaction(() => {
      if (replaceAll) this.db.exec('DELETE FROM hours');
      for (const r of rows) put.run(r.day, r.hour, r.tool, r.tokens, r.cost);
    });
  }

  /** 只返回库里还没有标题记录的会话。 */
  unknownSessions() {
    return this.db.prepare(`SELECT DISTINCT u.client, u.session AS id FROM usage u
      LEFT JOIN sessions s ON s.client = u.client AND s.id = u.session
      WHERE u.session <> '' AND s.id IS NULL`).all();
  }

  allSessions() {
    return this.db.prepare("SELECT DISTINCT client, session AS id FROM usage WHERE session <> ''").all();
  }

  sessionsOn(day) {
    return this.db.prepare("SELECT DISTINCT client, session AS id FROM usage WHERE day = ? AND session <> ''").all(day);
  }

  putSessions(rows) {
    const put = this.db.prepare(`INSERT INTO sessions VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET
      title = CASE WHEN excluded.title = '' THEN title ELSE excluded.title END,
      project = CASE WHEN excluded.project = '' THEN project ELSE excluded.project END`);
    this.transaction(() => { for (const r of rows) put.run(r.client, r.id, r.title ?? '', r.project ?? ''); });
  }

  usage() {
    return this.db.prepare(`SELECT u.day, u.client, u.session, u.model, u.input, u.output, u.cache_read AS cacheRead,
        u.cache_write AS cacheWrite, u.cost, u.messages, s.title, s.project
      FROM usage u LEFT JOIN sessions s ON s.client = u.client AND s.id = u.session ORDER BY u.day`).all();
  }

  hours() { return this.db.prepare('SELECT day, hour, client, tokens, cost FROM hours').all(); }
  getMeta(key) { return this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null; }
  setMeta(key, value) { this.db.prepare('INSERT INTO meta VALUES (?,?) ON CONFLICT DO UPDATE SET value = excluded.value').run(key, String(value)); }
  close() { this.db.close(); }
}
