import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { byTool, less, measure, mergeHours, mergeUsage, NO_SESSION, same, UNSURE } from './history.js';
import { toolId } from './normalize.js';

const USAGE = `day TEXT NOT NULL, client TEXT NOT NULL, session TEXT NOT NULL, model TEXT NOT NULL,
    input INTEGER NOT NULL, output INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL,
    cost REAL NOT NULL, messages INTEGER NOT NULL,
    PRIMARY KEY (day, client, session, model)`;
const HOURS = `day TEXT NOT NULL, hour INTEGER NOT NULL, client TEXT NOT NULL, tokens INTEGER NOT NULL, cost REAL NOT NULL,
    PRIMARY KEY (day, hour, client)`;
/** usage 和 hours 跟日志现在的内容一样，gone 和 gone_hours 是日志里已经没有了的，规则见 history.js。days 只有 0.2.0 和更早的版本用。 */
const SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS usage (${USAGE}) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS gone (${USAGE}) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS hours (${HOURS}) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS gone_hours (${HOURS}) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS days (
    day TEXT PRIMARY KEY, detailed INTEGER NOT NULL, source_tokens INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS sessions (
    client TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, project TEXT NOT NULL, parent TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (client, id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`;

const SESSIONS = '(SELECT day, client, session FROM usage UNION SELECT day, client, session FROM gone)';
const TOKENS = 'input + output + cache_read + cache_write';
const total = (rows) => rows.reduce((n, row) => n + row.input + row.output + row.cacheRead + row.cacheWrite, 0);
const hourTotal = ({ hours, goneHours }) => [...hours, ...goneHours].reduce((n, row) => n + row.tokens, 0);
const coarse = (rows) => rows.some((row) => row.session === '');

/** 读一个数据库里某一天的全部内容，按工具分开。旧版本的库没有 gone 这两张表。 */
function dayReader(db) {
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
  const usage = (table) => (tables.has(table) ? db.prepare(`SELECT client, session, model, input, output, cache_read AS cacheRead, cache_write AS cacheWrite, cost, messages FROM ${table} WHERE day = ?`) : null);
  const hours = (table) => (tables.has(table) ? db.prepare(`SELECT client, hour, tokens, cost FROM ${table} WHERE day = ?`) : null);
  const queries = { live: usage('usage'), gone: usage('gone'), hours: hours('hours'), goneHours: hours('gone_hours') };
  return (day) => {
    const tools = new Map();
    for (const [part, query] of Object.entries(queries)) for (const [tool, rows] of byTool(query?.all(day) ?? [])) {
      (tools.get(tool) ?? tools.set(tool, { live: [], gone: [], hours: [], goneHours: [] }).get(tool))[part] = rows;
    }
    return tools;
  };
}
const NOTHING = { live: [], gone: [], hours: [], goneHours: [] };

export class Store {
  constructor(file) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.file = file;
    this.db = new DatabaseSync(file);
    // 另一个程序（比如 npm run sync）正在写时等一会儿，不要马上报错。
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.db.exec(SCHEMA);
    // 0.1.0 的会话表没有 parent。
    if (!this.db.prepare('PRAGMA table_info(sessions)').all().some((column) => column.name === 'parent')) this.db.exec("ALTER TABLE sessions ADD COLUMN parent TEXT NOT NULL DEFAULT ''");
    this.read = dayReader(this.db);
  }

  transaction(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = work(); this.db.exec('COMMIT'); return result; } catch (error) { try { this.db.exec('ROLLBACK'); } catch { /* 锁冲突等情况下事务可能已自动结束 */ } throw error; }
  }

  /**
   * 每天每个工具已经存了多少，用来和日志比。键是“日期/工具”。
   * live 是日志里还有的用量，coarse 表示其中有些只有总量、还没查明细；gone 是日志里已经没有了的 token 数。
   */
  toolDays() {
    const result = new Map();
    const at = ({ day, client }) => { const key = `${day}/${toolId(client)}`; return result.get(key) ?? result.set(key, { day, tool: toolId(client), live: { size: 0, output: 0 }, coarse: false, cost: 0, gone: 0, hours: 0, hoursCost: 0, goneHours: 0 }).get(key); };
    for (const row of this.db.prepare(`SELECT day, client, SUM(input + cache_read + cache_write) AS size, SUM(output) AS output, SUM(cost) AS cost, MAX(session = '') AS coarse FROM usage GROUP BY day, client`).all()) {
      const sum = at(row);
      sum.live.size += row.size;
      sum.live.output += row.output;
      sum.cost += row.cost;
      sum.coarse ||= row.coarse === 1;
    }
    for (const row of this.db.prepare(`SELECT day, client, SUM(${TOKENS}) AS n FROM gone GROUP BY day, client`).all()) at(row).gone += row.n;
    for (const row of this.db.prepare('SELECT day, client, SUM(tokens) AS n, SUM(cost) AS cost FROM hours GROUP BY day, client').all()) { at(row).hours += row.n; at(row).hoursCost += row.cost; }
    for (const row of this.db.prepare('SELECT day, client, SUM(tokens) AS n FROM gone_hours GROUP BY day, client').all()) at(row).goneHours += row.n;
    return result;
  }

  /** 日志里还有、但没有费用的用量，写成“日期/来源/模型”。可能是免费的模型，也可能是存的时候还没有价格。 */
  unpriced() {
    return new Set(this.db.prepare(`SELECT DISTINCT day, client, model FROM usage WHERE cost = 0 AND ${TOKENS} > 0`).all().map((row) => `${row.day}/${row.client}/${row.model}`));
  }

  #clear(table, day, tool) {
    const remove = this.db.prepare(`DELETE FROM ${table} WHERE day = ? AND client = ?`);
    for (const { client } of this.db.prepare(`SELECT DISTINCT client FROM ${table} WHERE day = ?`).all(day)) if (toolId(client) === tool) remove.run(day, client);
  }

  #writeUsage(table, day, tool, rows) {
    this.#clear(table, day, tool);
    const put = this.db.prepare(`INSERT INTO ${table} VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET
      input = input + excluded.input, output = output + excluded.output, cache_read = cache_read + excluded.cache_read,
      cache_write = cache_write + excluded.cache_write, cost = cost + excluded.cost, messages = messages + excluded.messages`);
    for (const r of rows) put.run(day, r.client, r.session, r.model, r.input, r.output, r.cacheRead, r.cacheWrite, r.cost, r.messages);
  }

  /** 小时数据一律用归并后的工具编号，见 Syncer 里的说明。 */
  #writeHours(table, day, tool, rows) {
    this.#clear(table, day, tool);
    const put = this.db.prepare(`INSERT INTO ${table} VALUES (?,?,?,?,?) ON CONFLICT DO UPDATE SET tokens = tokens + excluded.tokens, cost = cost + excluded.cost`);
    for (const r of rows) put.run(day, r.hour, tool, r.tokens, r.cost);
  }

  /** 写入一天新查到的用量。只动 rows 里有的工具；日志里少了的部分留在 gone 里，规则见 history.js。fresh 是各个工具新增了多少。 */
  putUsage(day, rows, { recount, fresh = () => UNSURE } = {}) {
    this.transaction(() => {
      const stored = this.read(day);
      for (const [tool, now] of byTool(rows)) {
        const { live, gone } = mergeUsage(stored.get(tool) ?? NOTHING, now, { recount, fresh: fresh(tool) });
        this.#writeUsage('usage', day, tool, live);
        this.#writeUsage('gone', day, tool, gone);
      }
    });
  }

  /** 某天某个工具的小时数据。要在用量写好之后再写，gone 的部分要和用量对上。 */
  putHours(day, tool, rows) {
    this.transaction(() => {
      const { gone, hours, goneHours } = this.read(day).get(tool) ?? NOTHING;
      const merged = mergeHours({ live: hours, gone: goneHours }, rows, { tokens: total(gone), cost: gone.reduce((n, row) => n + row.cost, 0) });
      this.#writeHours('hours', day, tool, merged.live);
      this.#writeHours('gone_hours', day, tool, merged.gone);
    });
  }

  /** 这些天这些工具的日志整个没有了，把用量和小时都挪到 gone 里。 */
  vanish(list) {
    if (!list.length) return;
    this.transaction(() => {
      for (const { day, tool } of list) {
        const entry = this.read(day).get(tool);
        if (!entry) continue;
        const { live, gone, hours, goneHours } = entry;
        this.#writeUsage('usage', day, tool, []);
        this.#writeUsage('gone', day, tool, [...gone, ...live]);
        this.#writeHours('hours', day, tool, []);
        this.#writeHours('gone_hours', day, tool, [...goneHours, ...hours]);
      }
    });
  }

  /** 大规模重算之前留一份副本，放在数据库旁边。已经有同名的就不再写，先留下的那份更完整。 */
  backup(name) {
    const file = path.join(path.dirname(this.file), name);
    if (this.file === ':memory:' || existsSync(file)) return;
    const temp = `${file}.${process.pid}.tmp`;
    rmSync(temp, { force: true });
    try {
      this.db.prepare('VACUUM INTO ?').run(temp);
      renameSync(temp, file);
    } catch (error) {
      rmSync(temp, { force: true });
      throw error;
    }
  }

  /** 只返回库里还没有标题记录的会话。 */
  unknownSessions() {
    return this.db.prepare(`SELECT DISTINCT u.client, u.session AS id FROM ${SESSIONS} u
      LEFT JOIN sessions s ON s.client = u.client AND s.id = u.session
      WHERE u.session NOT IN ('', '${NO_SESSION}') AND s.id IS NULL`).all();
  }

  allSessions() {
    return this.db.prepare(`SELECT DISTINCT client, session AS id FROM ${SESSIONS} WHERE session NOT IN ('', '${NO_SESSION}')`).all();
  }

  sessionsOn(day) {
    return this.db.prepare(`SELECT DISTINCT client, session AS id FROM ${SESSIONS} WHERE day = ? AND session NOT IN ('', '${NO_SESSION}')`).all(day);
  }

  #writeSessions(rows) {
    const put = this.db.prepare(`INSERT INTO sessions (client, id, title, project, parent) VALUES (?,?,?,?,?) ON CONFLICT DO UPDATE SET
      title = CASE WHEN excluded.title = '' THEN title ELSE excluded.title END,
      project = CASE WHEN excluded.project = '' THEN project ELSE excluded.project END,
      parent = CASE WHEN excluded.parent = '' THEN parent ELSE excluded.parent END`);
    for (const r of rows) put.run(r.client, r.id, r.title ?? '', r.project ?? '', r.parent ?? '');
  }

  #fillSessions(rows) {
    const put = this.db.prepare(`INSERT INTO sessions (client, id, title, project, parent) VALUES (?,?,?,?,?) ON CONFLICT DO UPDATE SET
      title = CASE WHEN title = '' THEN excluded.title ELSE title END,
      project = CASE WHEN project = '' THEN excluded.project ELSE project END,
      parent = CASE WHEN parent = '' THEN excluded.parent ELSE parent END`);
    for (const r of rows) put.run(r.client, r.id, r.title ?? '', r.project ?? '', r.parent ?? '');
  }

  putSessions(rows) { this.transaction(() => this.#writeSessions(rows)); }

  /** 全部用量，日志里还有的和已经没有的都在。没有会话编号的，session 是空的。 */
  usage() {
    return this.db.prepare(`SELECT u.day, u.client, CASE WHEN u.session = '${NO_SESSION}' THEN '' ELSE u.session END AS session, u.model, u.input, u.output,
        u.cache_read AS cacheRead, u.cache_write AS cacheWrite, u.cost, u.messages, s.title, s.project, s.parent
      FROM (SELECT * FROM usage UNION ALL SELECT * FROM gone) u LEFT JOIN sessions s ON s.client = u.client AND s.id = u.session ORDER BY u.day`).all();
  }

  hours() { return this.db.prepare('SELECT day, hour, client, tokens, cost FROM hours UNION ALL SELECT day, hour, client, tokens, cost FROM gone_hours').all(); }

  /**
   * 并入另一份数据库。两边是各自独立的数据，会话对不上号，所以每天每个工具整个用更全的那份，一样全时用自己的；
   * 自己这边没有明细或者小时不全、那边有的，也用那边的。标题只补自己没有的。要么全部写进去，要么一点不写。返回补了几天。
   */
  absorb(file) {
    const other = new DatabaseSync(file, { readOnly: true });
    other.exec('PRAGMA busy_timeout = 5000');
    try {
      const theirs = dayReader(other);
      const version = other.prepare("SELECT value FROM meta WHERE key = 'usageVersion'").get()?.value ?? '1';
      const days = other.prepare('SELECT DISTINCT day FROM usage').all().map((row) => row.day);
      if (other.prepare("SELECT 1 FROM sqlite_master WHERE name = 'gone'").get()) days.push(...other.prepare('SELECT DISTINCT day FROM gone').all().map((row) => row.day));
      const sessions = other.prepare('SELECT * FROM sessions').all();
      return this.transaction(() => {
        const changed = new Set();
        const ownVersion = this.getMeta('usageVersion');
        const recount = ownVersion !== null && version !== ownVersion;
        for (const day of new Set(days)) {
          const mine = this.read(day);
          for (const [tool, that] of theirs(day)) {
            const own = mine.get(tool) ?? NOTHING;
            const [a, b] = [own, that].map(({ live, gone }) => measure([...live, ...gone]));
            const tie = !less(a, b, recount) && !less(b, a, recount);
            const fuller = less(a, b, recount) || (tie && coarse(own.live) && !coarse(that.live));
            if (!fuller && !(tie && hourTotal(own) < hourTotal(that))) continue;
            changed.add(day);
            if (fuller) {
              this.#writeUsage('usage', day, tool, that.live);
              this.#writeUsage('gone', day, tool, that.gone);
            }
            this.#writeHours('hours', day, tool, that.hours);
            this.#writeHours('gone_hours', day, tool, that.goneHours);
          }
        }
        // 那边是旧算法数的，下次刷新要按重算处理；不能把旧本地版本号改成新版本号。
        if (changed.size && ownVersion !== null && Number(version) < Number(ownVersion)) this.setMeta('usageVersion', version);
        this.#fillSessions(sessions);
        return changed.size;
      });
    } finally { other.close(); }
  }

  getMeta(key) { return this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null; }
  setMeta(key, value) { this.db.prepare('INSERT INTO meta VALUES (?,?) ON CONFLICT DO UPDATE SET value = excluded.value').run(key, String(value)); }
  close() { this.db.close(); }
}
