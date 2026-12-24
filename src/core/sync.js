import { systemZone, zoneDay } from '../shared/zone.js';
import { toolId } from './normalize.js';
import { describeSessions } from './sources/index.js';
import { pool } from './tokscale.js';

const DAY_MS = 86_400_000;
/** 小时数据的算法变了就加一，旧数据会自动重建。 */
const HOURS_VERSION = '2';
/** 标题、文件夹或主会话的判断规则变了就加一，已有会话会重新归类一次。 */
const SESSIONS_VERSION = '3';
/** usageRow 的算法变了就加一，源日志还在的日子会重查一次。 */
const USAGE_VERSION = '2';
const count = (n) => Math.round(Number(n) || 0);

/**
 * graph 和按会话的查询字段位置不同，统一成一种行。
 * tokscale 把 Codex、Antigravity 的思考 token 单独列在 reasoning，不含在 output 里；
 * 这里都算输出，和 Claude 的口径、各家的计费方式一致。
 */
export function usageRow(entry) {
  const t = entry.tokens ?? entry;
  return {
    client: entry.client, session: entry.sessionId ?? '', model: entry.model ?? entry.modelId ?? 'unknown',
    input: count(t.input), output: count(t.output) + count(t.reasoning), cacheRead: count(t.cacheRead), cacheWrite: count(t.cacheWrite),
    cost: Number(entry.cost) || 0, messages: count(entry.messageCount ?? entry.messages)
  };
}

const total = (rows) => rows.reduce((sum, r) => sum + r.input + r.output + r.cacheRead + r.cacheWrite, 0);

/**
 * 两步同步：
 * 1. 一次总览查询拿到所有日期的用量，界面马上有数；
 * 2. 从新到旧补每天的会话明细。补过的日子只有在日志变多时才重扫。
 */
export class Syncer {
  constructor({ store, tokscale, describe = describeSessions, onChange = () => {}, onProgress = () => {}, concurrency = 3, now = Date.now, zone = systemZone() }) {
    Object.assign(this, { store, tokscale, describe, onChange, onProgress, concurrency, now, zone });
    this.running = null;
  }

  /** 正在同步时再次调用，会等同一次的结果，不会重复扫描。 */
  refresh() {
    this.running ??= this.#run().finally(() => { this.running = null; });
    return this.running;
  }

  async #run() {
    const today = zoneDay(this.now(), this.zone);
    await this.#updatePrices();
    const graph = await this.tokscale.graph();
    if (this.store.getMeta('usageVersion') !== USAGE_VERSION) {
      this.store.recheckDays();
      this.store.setMeta('usageVersion', USAGE_VERSION);
    }
    const states = this.store.dayStates();
    const seen = [];
    const pending = [];
    for (const item of graph) {
      const rows = item.clients.map(usageRow);
      const sourceTokens = total(rows);
      if (!sourceTokens) continue;
      seen.push(item.date);
      const state = states.get(item.date);
      const grew = !state || sourceTokens > state.sourceTokens;
      if (grew && !state?.detailed) this.store.replaceDay(item.date, rows, { detailed: false, sourceTokens });
      if (grew || !state.detailed) pending.push({ day: item.date, sourceTokens });
    }
    if (this.store.getMeta('sessionsVersion') !== SESSIONS_VERSION) {
      this.store.putSessions(this.describe(this.store.allSessions()));
      this.store.setMeta('sessionsVersion', SESSIONS_VERSION);
    }
    this.onChange();
    await this.#hours(graph, today);
    this.onChange();
    await this.#details(pending.sort((a, b) => b.day.localeCompare(a.day)), today);
    this.store.setMeta('syncedAt', this.now());
    return { days: seen.length, detailed: pending.length };
  }

  async #updatePrices() {
    if (this.now() - Number(this.store.getMeta('pricedAt') ?? 0) <= DAY_MS) return;
    try {
      await this.tokscale.refreshPricing();
      this.store.setMeta('pricedAt', this.now());
    } catch { /* 没有网络，先用本地已有的价格，下次刷新再试 */ }
  }

  /**
   * Antigravity 的几个来源会读到同一批会话，分开查再相加会重复计算，
   * 必须放在同一次查询里让 tokscale 去重，所以按工具而不是按来源查。
   * 平时从上次同步的那天补起，隔几天没开程序也不会漏。
   */
  async #hours(graph, today) {
    const full = this.store.getMeta('hoursVersion') !== HOURS_VERSION;
    const since = full ? '' : this.store.getMeta('hoursThrough') ?? today;
    const clients = new Set(graph.flatMap((item) => item.clients.map((c) => c.client)));
    const active = new Set(graph.filter((item) => item.date >= since).flatMap((item) => item.clients.map((c) => toolId(c.client))));
    const groups = [...Map.groupBy(clients, toolId)].filter(([tool]) => active.has(tool));
    const rows = [];
    await pool(groups, this.concurrency, async ([tool, list]) => {
      for (const e of await this.tokscale.hours(list.join(','), since || undefined)) {
        rows.push({ tool, day: e.hour.slice(0, 10), hour: Number(e.hour.slice(11, 13)), tokens: total([usageRow(e)]), cost: Number(e.cost) || 0 });
      }
    });
    this.store.putHours(rows, { replaceAll: full });
    this.store.setMeta('hoursVersion', HOURS_VERSION);
    this.store.setMeta('hoursThrough', today);
  }

  async #details(pending, today) {
    let done = 0;
    this.onProgress({ done, total: pending.length });
    await pool(pending, this.concurrency, async ({ day, sourceTokens }) => {
      const rows = (await this.tokscale.day(day)).map(usageRow);
      if (rows.length) this.store.replaceDay(day, rows, { detailed: true, sourceTokens });
      const fresh = day === today ? [...this.store.unknownSessions(), ...this.store.sessionsOn(day)] : this.store.unknownSessions();
      if (fresh.length) this.store.putSessions(this.describe(fresh));
      this.onProgress({ done: ++done, total: pending.length });
      if (done % 10 === 0 || day === today) this.onChange();
    });
    this.onChange();
  }
}
