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
    client TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, project TEXT NOT NULL, parent TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (client, id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`;

/** 按天存的表。导入时按列名取，两边版本不同也不会错位。 */
const DAILY = {
  usage: ['day', 'client', 'session', 'model', 'input', 'output', 'cache_read', 'cache_write', 'cost', 'messages'],
  days: ['day', 'detailed', 'source_tokens'],
  hours: ['day', 'hour', 'client', 'tokens', 'cost']
};

const tokens = (row) => row.input + row.output + row.cacheRead + row.cacheWrite;
const dayTotals = (db) => new Map(db.prepare('SELECT day, SUM(input + output + cache_read + cache_write) AS n FROM usage GROUP BY day').all().map((row) => [row.day, row.n]));

export class Store {
  constructor(file) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(SCHEMA);
    // 0.1.0 的会话表没有 parent。
    if (!this.db.prepare('PRAGMA table_info(sessions)').all().some((column) => column.name === 'parent')) this.db.exec("ALTER TABLE sessions ADD COLUMN parent TEXT NOT NULL DEFAULT ''");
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
    if (after < before * 0.9) {
      // 记下已经看过，否则每次刷新都会再查一遍这天。
      this.db.prepare('UPDATE days SET source_tokens = ?, detailed = MAX(detailed, ?) WHERE day = ?').run(sourceTokens, detailed ? 1 : 0, day);
      return false;
    }
    this.transaction(() => {
      this.db.prepare('DELETE FROM usage WHERE day = ?').run(day);
      for (const r of rows) this.insertUsage.run(day, r.client, r.session, r.model, r.input, r.output, r.cacheRead, r.cacheWrite, r.cost, r.messages);
      this.db.prepare('INSERT INTO days VALUES (?,?,?) ON CONFLICT DO UPDATE SET detailed = excluded.detailed, source_tokens = excluded.source_tokens')
        .run(day, detailed ? 1 : 0, sourceTokens);
    });
    return true;
  }

  /** 统计规则变了时让所有日子重查一次。已有的明细先留着，查到新的才替换。 */
  recheckDays() { this.db.exec('UPDATE days SET source_tokens = 0'); }

  /** client 存的是归并后的工具编号，见 Syncer 里的说明。replaceAll 只清掉重新算出来的日子，源日志已经没了的不动。 */
  putHours(rows, { replaceAll = false } = {}) {
    const put = this.db.prepare(`INSERT INTO hours VALUES (?,?,?,?,?)
      ON CONFLICT DO UPDATE SET tokens = excluded.tokens, cost = excluded.cost WHERE excluded.tokens >= tokens`);
    this.transaction(() => {
      if (replaceAll) for (const day of new Set(rows.map((r) => r.day))) this.db.prepare('DELETE FROM hours WHERE day = ?').run(day);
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
    const put = this.db.prepare(`INSERT INTO sessions (client, id, title, project, parent) VALUES (?,?,?,?,?) ON CONFLICT DO UPDATE SET
      title = CASE WHEN excluded.title = '' THEN title ELSE excluded.title END,
      project = CASE WHEN excluded.project = '' THEN project ELSE excluded.project END,
      parent = CASE WHEN excluded.parent = '' THEN parent ELSE excluded.parent END`);
    this.transaction(() => { for (const r of rows) put.run(r.client, r.id, r.title ?? '', r.project ?? '', r.parent ?? ''); });
  }

  usage() {
    return this.db.prepare(`SELECT u.day, u.client, u.session, u.model, u.input, u.output, u.cache_read AS cacheRead,
        u.cache_write AS cacheWrite, u.cost, u.messages, s.title, s.project, s.parent
      FROM usage u LEFT JOIN sessions s ON s.client = u.client AND s.id = u.session ORDER BY u.day`).all();
  }

  /** 并入另一份数据库：那边更多的日子整天换过来，标题只补自己没有的。返回换了几天。 */
  absorb(file) {
    const other = new DatabaseSync(file, { readOnly: true });
    try {
      const mine = dayTotals(this.db);
      const days = [...dayTotals(other)].filter(([day, n]) => n > (mine.get(day) ?? 0)).map(([day]) => day);
      const titled = new Set(this.db.prepare("SELECT client, id FROM sessions WHERE title <> ''").all().map((row) => `${row.client}/${row.id}`));
      const sessions = other.prepare('SELECT * FROM sessions').all().filter((row) => !titled.has(`${row.client}/${row.id}`));
      this.transaction(() => {
        for (const [table, columns] of Object.entries(DAILY)) {
          const read = other.prepare(`SELECT ${columns.join()} FROM ${table} WHERE day = ?`);
          const clear = this.db.prepare(`DELETE FROM ${table} WHERE day = ?`);
          const write = this.db.prepare(`INSERT INTO ${table} (${columns.join()}) VALUES (${columns.map(() => '?').join()})`);
          for (const day of days) {
            clear.run(day);
            for (const row of read.all(day)) write.run(...columns.map((column) => row[column]));
          }
        }
      });
      this.putSessions(sessions);
      return days.length;
    } finally { other.close(); }
  }

  hours() { return this.db.prepare('SELECT day, hour, client, tokens, cost FROM hours').all(); }
  getMeta(key) { return this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null; }
  setMeta(key, value) { this.db.prepare('INSERT INTO meta VALUES (?,?) ON CONFLICT DO UPDATE SET value = excluded.value').run(key, String(value)); }
  close() { this.db.close(); }
}
