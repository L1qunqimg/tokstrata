// 模拟各工具的日志和 tokscale 的三种查询。日志由一条条回复组成，查询结果都从回复算出来，
// 所以像真的一样：同一条回复出现在几个会话里只算一次，删掉其中一个，用量就换到另一个名下，总量不变。
import { Store } from '../../src/core/store.js';
import { Syncer } from '../../src/core/sync.js';

export const HOUR = 3_600_000;

export class FakeLogs {
  constructor() {
    this.sessions = new Map();
    this.prices = { opus: 2, sonnet: 1, gpt: 1, flash: 1 };
    this.next = 1;
    this.reverse = false;
    /** 这些来源的日志里没有会话编号，比如 Cursor。 */
    this.anonymous = [];
  }

  /** 在某个会话里产生一条回复。 */
  add(tool, session, { day, hour = 9, model = 'opus', input = 0, output = 0, thinking = 0, client = tool }) {
    const list = this.sessions.get(session) ?? this.sessions.set(session, { tool, client, replies: [] }).get(session);
    list.replies.push({ id: this.next++, day, hour, model, input, output, thinking });
  }

  /** 分叉：新会话带着原会话（前 n 条）的历史。 */
  fork(from, to, n = Infinity) {
    const { tool, client, replies } = this.sessions.get(from);
    this.sessions.set(to, { tool, client, replies: replies.slice(0, n) });
  }

  delete(session) { this.sessions.delete(session); }

  /** 去重后的回复，带上它算在哪个会话名下。reverse 换一种扫描顺序，同一条回复会算到别的会话名下。 */
  *replies() {
    const seen = new Set();
    const sessions = [...this.sessions].sort(([a], [b]) => (a < b ? -1 : 1) * (this.reverse ? -1 : 1));
    for (const [session, { tool, client, replies }] of sessions) {
      for (const reply of replies) if (!seen.has(reply.id)) { seen.add(reply.id); yield { ...reply, session, tool, client }; }
    }
  }

  group(rows, keys) {
    const result = new Map();
    for (const r of rows) {
      const key = keys.map((k) => r[k]).join('|');
      const e = result.get(key) ?? result.set(key, { client: r.client, session: r.session, model: r.model, day: r.day, hour: r.hour, input: 0, output: 0, reasoning: 0, cost: 0, n: 0 }).get(key);
      e.input += r.input; e.output += r.output; e.reasoning += r.thinking; e.n++;
      e.cost += (r.input + r.output + r.thinking) * (this.prices[r.model] ?? 0);
    }
    return [...result.values()];
  }

  graph() {
    const days = Map.groupBy(this.group(this.replies(), ['day', 'client', 'model']), (e) => e.day);
    return [...days].map(([date, list]) => ({ date, clients: list.map((e) => ({ client: e.client, modelId: e.model, tokens: { input: e.input, output: e.output, reasoning: e.reasoning, cacheRead: 0, cacheWrite: 0 }, cost: e.cost, messages: e.n })) }));
  }

  day(day) {
    return this.group([...this.replies()].filter((r) => r.day === day).map((r) => (this.anonymous.includes(r.client) ? { ...r, session: '' } : r)), ['client', 'session', 'model'])
      .map((e) => ({ client: e.client, sessionId: e.session, model: e.model, input: e.input, output: e.output, reasoning: e.reasoning, cacheRead: 0, cacheWrite: 0, cost: e.cost, messageCount: e.n }));
  }

  hours(clients, since) {
    return this.group([...this.replies()].filter((r) => clients.split(',').includes(r.client) && (!since || r.day >= since)), ['day', 'hour'])
      .map((e) => ({ hour: `${e.day} ${String(e.hour).padStart(2, '0')}:00`, input: e.input, output: e.output, cacheRead: 0, cacheWrite: 0, cost: e.cost }));
  }

  /** 日志现在的总量，key 是“日期/工具”。 */
  totals() {
    const result = new Map();
    for (const r of this.replies()) { const key = `${r.day}/${r.tool}`; result.set(key, (result.get(key) ?? 0) + r.input + r.output + r.thinking); }
    return result;
  }
}

/** 接上模拟日志的程序。asked 记着查了哪些，fail 让某种查询出错，prices 是更新价格时做的事。 */
export function program(logs, { file = ':memory:', store = new Store(file), now = Date.UTC(2026, 11, 20, 12), describe = () => [] } = {}) {
  const app = { logs, store, now, asked: { days: [], hours: [] }, fail: {}, prices: async () => {} };
  const tokscale = {
    graph: async () => { const list = app.logs.graph(); return app.swap ? list.map((d) => ({ ...d, clients: [...d.clients].reverse() })) : list; },
    day: async (day) => { app.asked.days.push(day); await app.beforeDay?.(); if (app.fail.day) throw new Error('day'); return app.fail.empty ? [] : app.logs.day(day); },
    hours: async (clients, since) => { app.asked.hours.push(clients); await app.beforeHours?.(); if (app.fail.hours === true || app.fail.hours === clients) throw new Error('hours'); return app.logs.hours(clients, since); },
    refreshPricing: async () => app.prices()
  };
  const start = () => new Syncer({ store: app.store, zone: 'UTC', concurrency: 2, now: () => app.now, describe, tokscale });
  let syncer = start();
  app.restart = () => { syncer = start(); };
  app.absorb = (file) => { try { return app.store.absorb(file); } finally { syncer.reset(); } };
  app.refresh = async (after = 5 * 60_000) => {
    app.now += after;
    app.asked = { days: [], hours: [] };
    const error = await syncer.refresh().then(() => null, (reason) => reason);
    await syncer.pricing;
    return error;
  };
  const sum = (rows, value) => { const m = new Map(); for (const r of rows) { const key = `${r.day}/${r.client.startsWith('antigravity') ? 'antigravity' : r.client}`; m.set(key, (m.get(key) ?? 0) + value(r)); } return m; };
  app.days = () => sum(app.store.usage(), (r) => r.input + r.output);
  app.hours = () => sum(app.store.hours(), (r) => r.tokens);
  app.dayCost = () => app.store.usage().reduce((n, r) => n + r.cost, 0);
  app.hourCost = () => app.store.hours().reduce((n, r) => n + r.cost, 0);
  app.total = () => [...app.days().values()].reduce((a, b) => a + b, 0);
  app.hourTotal = () => [...app.hours().values()].reduce((a, b) => a + b, 0);
  app.bySession = () => { const m = {}; for (const r of app.store.usage()) if (r.session) m[r.session] = (m[r.session] ?? 0) + r.input + r.output; return m; };
  return app;
}
