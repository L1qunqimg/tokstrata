import { systemZone, wallTime, zoneDay } from '../shared/zone.js';
import { byTool, freshIn, measure, NO_SESSION, OVER, same, UNSURE } from './history.js';
import { toolId } from './normalize.js';
import { describeSessions } from './sources/index.js';
import { pool } from './tokscale.js';

const DAY_MS = 86_400_000;
/** 小时数据的算法变了就加一，旧数据会自动重建。 */
const HOURS_VERSION = '2';
/** 标题、文件夹或主会话的判断规则变了就加一，已有会话会重新归类一次。 */
const SESSIONS_VERSION = '4';
/** usageRow 的算法变了就加一，重算之前会先给数据库留一份副本。 */
const USAGE_VERSION = '2';
/** 价格没更新成功时，隔这么久再试。 */
const PRICES_RETRY = 3_600_000;
/** 查过以后还是比日志少的，日志没变就隔这么久再查，免得每次刷新都白扫一遍。 */
const ASK_AGAIN = 3_600_000;
const count = (n) => (Number.isFinite(Number(n)) ? Math.max(0, Math.round(Number(n))) : 0);

/**
 * graph 和按会话的查询字段位置不同，统一成一种行。
 * tokscale 把 Codex、Antigravity 的思考 token 单独列在 reasoning，不含在 output 里；
 * 这里都算输出，和 Claude 的口径、各家的计费方式一致。小时查询没有这个字段，所以另外记着，比小时数据时要减掉。
 */
export function usageRow(entry) {
  const t = entry.tokens ?? entry;
  return {
    client: entry.client, session: entry.sessionId ?? '', model: entry.model ?? entry.modelId ?? 'unknown',
    input: count(t.input), output: count(t.output) + count(t.reasoning), cacheRead: count(t.cacheRead), cacheWrite: count(t.cacheWrite),
    thinking: count(t.reasoning), cost: Number.isFinite(Number(entry.cost)) ? Math.max(0, Number(entry.cost)) : 0, messages: count(entry.messageCount ?? entry.messages)
  };
}

const total = (rows) => rows.reduce((sum, r) => sum + r.input + r.output + r.cacheRead + r.cacheWrite, 0);
/** 小时查询数得到的那部分，不含思考 token。 */
const plainOf = (rows) => total(rows) - rows.reduce((n, r) => n + r.thinking, 0);

/**
 * 两步同步：
 * 1. 一次总览查询拿到所有日期的用量，界面马上有数；
 * 2. 从新到旧补每天的会话明细和小时数据。
 * 要补哪些，每次都是拿库里的和总览直接比：同样的日志，几种查询一个 token 都不差，所以不一样就是日志变了，或者上次没补完。
 * 不记“上次同步到哪”，中途失败、导入、日志被清理以后，下次刷新都能自己接上。日志变少时怎么保住历史，见 history.js。
 */
export class Syncer {
  constructor({ store, tokscale, describe = describeSessions, onChange = () => {}, onProgress = () => {}, concurrency = 3, now = Date.now, zone = systemZone() }) {
    Object.assign(this, { store, tokscale, describe, onChange, onProgress, concurrency, now, zone });
    this.running = null;
    this.asked = new Map();
  }

  /** 刚导入了别的数据：正在跑的这次同步不能算已经重算完。 */
  reset() { this.imported = true; }

  get #recount() { return this.store.getMeta('usageVersion') !== USAGE_VERSION; }

  /** 正在同步时再次调用，会等同一次的结果，不会重复扫描。 */
  refresh() {
    this.running ??= this.#run().finally(() => { this.running = null; });
    return this.running;
  }

  async #run() {
    const started = this.now();
    this.imported = false;
    const first = !this.store.getMeta('pricedAt');
    if (this.#recount) {
      if (this.store.toolDays().size) this.store.backup(`usage.before-v${USAGE_VERSION}.sqlite`);
      else this.store.setMeta('usageVersion', USAGE_VERSION);
    }
    const prices = this.#updatePrices();
    let plan = await this.#overview();
    // 第一次用还没有价格，先让用量显示出来，等价格到了再往下补，免得查到的明细都没有费用。
    if (first && await prices) plan = await this.#overview();
    if (this.store.getMeta('sessionsVersion') !== SESSIONS_VERSION) {
      this.store.putSessions(this.describe(this.store.allSessions()));
      this.store.setMeta('sessionsVersion', SESSIONS_VERSION);
      this.onChange();
    }
    // 小时数据要在那天的用量写好之后补：总量已经对上的先补，其余等明细查完。
    await this.#hours(plan);
    this.onChange();
    await this.#details(plan);
    await this.#hours(plan);
    this.onChange();
    if (plan.error) throw plan.error;
    if (!this.imported) this.store.setMeta('usageVersion', USAGE_VERSION);
    this.store.setMeta('hoursVersion', HOURS_VERSION);
    if (plan.pricedAt) this.store.setMeta('pricesChecked', plan.pricedAt);
    // 有哪天没读全的话，下次还不能当它已经过完了。
    const stored = this.store.toolDays();
    if ([...plan.tools].every(([key, { day, want }]) => { const have = stored.get(key); return plan.read.has(day) || Boolean(have && same(have.live, want)); })) this.store.setMeta('syncedFrom', started);
    this.store.setMeta('syncedAt', this.now());
    return { days: plan.days, detailed: plan.pending.length };
  }

  /** 查一次总览，和库里的比。tools 是日志里每天每个工具有多少，pending 是要查明细的日子。还没有明细的先存总量。 */
  async #overview() {
    const pricedAt = this.store.getMeta('pricedAt');
    const graph = await this.tokscale.graph();
    const stored = this.store.toolDays();
    // 每次拿到新价格后核对一次：之前存的时候没有费用、现在有价格的，要重查。
    const repriced = pricedAt !== null && pricedAt !== this.store.getMeta('pricesChecked');
    const unpriced = repriced ? this.store.unpriced() : new Set();
    // 上次完整刷新之前的日子和小时已经过完了，不会再有新会话。一条回复可能跨过整点才写进日志，所以留一小时余量。
    const rawLast = this.store.getMeta('syncedFrom') ?? this.store.getMeta('syncedAt');
    const last = rawLast !== null && Number.isFinite(Number(rawLast)) && Number(rawLast) > 0 ? Number(rawLast) : null;
    const edge = last === null ? 0 : last - 3_600_000;
    const open = last === null ? { day: '', hour: 0 } : { day: zoneDay(edge, this.zone), hour: new Date(wallTime(edge, this.zone)).getUTCHours() };
    const plan = { pricedAt, open, repriced, clients: new Set(), tools: new Map(), pending: [], read: new Set(), timed: new Set(), days: 0, error: null };
    for (const { date: day, clients } of graph) {
      const rows = clients.map(usageRow);
      if (!total(rows)) continue;
      plan.days++;
      let ask = false;
      for (const [tool, list] of byTool(rows)) {
        const have = stored.get(`${day}/${tool}`);
        const want = measure(list);
        for (const { client } of list) plan.clients.add(client);
        plan.tools.set(`${day}/${tool}`, { day, tool, want, plain: plainOf(list) });
        const differs = !have || !same(have.live, want);
        // 只有总量的才能用总量换；日志没了又回来的要等明细，靠会话编号认出来，免得算两次。
        if (differs && (!have || have.coarse)) this.store.putUsage(day, list, { recount: this.#recount, fresh: () => (day < open.day ? OVER : UNSURE) });
        ask ||= differs || have.coarse || list.some((r) => r.cost > 0 && unpriced.has(`${day}/${r.client}/${r.model}`));
      }
      const mark = JSON.stringify([pricedAt, rows.map((r) => [r.client, r.model, total([r])].join()).sort()]);
      if (ask && !this.#justAsked(mark, day)) plan.pending.push({ day, mark });
    }
    // 有的工具那天的日志整个没了。也可能只是这次没读到，回来以后会从 gone 里退掉，不会算两次。
    this.store.vanish([...stored.values()].filter(({ day, tool, live }) => live.size + live.output > 0 && !plan.tools.has(`${day}/${tool}`)));
    this.onChange();
    return plan;
  }

  /** 库里某天有多少，给了 tool 就只看那个工具，连小时一起。 */
  #state(day, tool) {
    const parts = tool ? ['live', 'gone', 'hours', 'goneHours'] : ['live', 'gone'];
    const amount = (rows) => rows.reduce((n, r) => n + (r.tokens ?? total([r])), 0);
    return [...this.store.read(day)].filter(([name]) => !tool || name === tool).map(([name, all]) => [name, ...parts.map((part) => amount(all[part]))].join()).join(';');
  }

  /** 刚查过，日志和库里都没再变，再查也一样。 */
  #justAsked(mark, day, tool) {
    const last = this.asked.get(`${day}/${tool}`);
    return last?.mark === mark && this.now() - last.at < ASK_AGAIN && last.state === this.#state(day, tool);
  }

  /** 记下查过了。查出来比总览还多，说明两次查询之间日志又变了，这次不算，不然变回去时会误以为刚查过。 */
  #remember(steady, mark, day, tool) {
    if (steady) this.asked.set(`${day}/${tool}`, { mark, state: this.#state(day, tool), at: this.now() });
    else this.asked.delete(`${day}/${tool}`);
  }

  /** 每天更新一次价格，返回有没有拿到新的。网络慢时要一分钟，所以不挡着读用量；失败了先用本地已有的价格。 */
  #updatePrices() {
    const recent = (time, limit) => this.now() - Number(time ?? 0) <= limit;
    if (this.pricing || recent(this.store.getMeta('pricedAt'), DAY_MS) || recent(this.pricesTried, PRICES_RETRY)) return this.pricing;
    this.pricesTried = this.now();
    this.pricing = this.#fetchPrices().finally(() => { this.pricing = null; });
    return this.pricing;
  }

  async #fetchPrices() {
    try {
      await this.tokscale.refreshPricing();
      this.store.setMeta('pricedAt', this.now());
      return true;
    } catch { return false; }
  }

  /**
   * Antigravity 的几个来源会读到同一批会话，分开查再相加会重复计算，
   * 必须放在同一次查询里让 tokscale 去重，所以按工具而不是按来源查。
   * 每个工具从最早要补的那天查起，查到的只写要补的那些天。一个工具查不出来，不影响别的。
   */
  async #hours(plan) {
    const version = this.store.getMeta('hoursVersion');
    const rebuild = version !== null && version !== HOURS_VERSION;
    const stored = this.store.toolDays();
    const needed = new Map();
    for (const [key, { day, tool, want, plain }] of plan.tools) {
      const have = stored.get(key);
      if (plan.timed.has(key) || !have || !(plan.read.has(day) || same(have.live, want))) continue;
      const short = have.hours !== plain || have.goneHours !== have.gone || (plan.repriced && Math.abs(have.hoursCost - have.cost) > have.cost * 1e-9);
      const mark = `${plain}/${have.gone}/${plan.pricedAt}`;
      if (rebuild || (short && !this.#justAsked(mark, day, tool))) (needed.get(tool) ?? needed.set(tool, new Map()).get(tool)).set(day, mark);
    }
    await pool([...needed], this.concurrency, async ([tool, days]) => {
      let found;
      try { found = await this.#queryHours(plan, tool, [...days.keys()].sort()[0]); } catch (error) {
        plan.error ??= error;
        for (const day of days.keys()) plan.timed.add(`${day}/${tool}`);
        return;
      }
      for (const [day, mark] of days) {
        const rows = found.get(day) ?? [];
        this.store.putHours(day, tool, rows);
        plan.timed.add(`${day}/${tool}`);
        this.#remember(rows.reduce((n, r) => n + r.tokens, 0) <= plan.tools.get(`${day}/${tool}`).plain, mark, day, tool);
      }
    });
  }

  async #queryHours(plan, tool, since) {
    const clients = [...plan.clients].filter((client) => toolId(client) === tool);
    const rows = (await this.tokscale.hours(clients.join(','), since))
      .map((e) => ({ day: e.hour.slice(0, 10), hour: Number(e.hour.slice(11, 13)), tokens: total([usageRow(e)]), cost: Number.isFinite(Number(e.cost)) ? Math.max(0, Number(e.cost)) : 0 }))
      .filter((row) => Number.isInteger(row.hour) && row.hour >= 0 && row.hour < 24);
    return Map.groupBy(rows, (row) => row.day);
  }

  /**
   * 写入一天的明细。今天要是有日志消失过，得先看小时数据才分得清变多的是新用量还是日志回来了，
   * 所以这时小时数据先查，一起写。小时查不出来的工具这次先不写，下次刷新再来。返回是不是都写了。
   */
  async #putDay(plan, day, rows) {
    const { open } = plan;
    const recount = this.#recount;
    if (day !== open.day) { this.store.putUsage(day, rows, { recount, fresh: () => (day < open.day ? OVER : UNSURE) }); return true; }
    const stored = this.store.read(day);
    const tools = byTool(rows);
    const early = new Map();
    const failed = new Set();
    for (const [tool, list] of tools) {
      const { live, gone } = stored.get(tool) ?? { gone: [] };
      if (!gone.length || same(measure(live), measure(list))) continue;
      try { early.set(tool, (await this.#queryHours(plan, tool, day)).get(day) ?? []); } catch (error) { plan.error ??= error; failed.add(tool); }
      plan.timed.add(`${day}/${tool}`);
    }
    const fresh = (tool) => (early.has(tool) ? freshIn(stored.get(tool), early.get(tool), open.hour, plainOf(tools.get(tool))) : UNSURE);
    this.store.putUsage(day, rows.filter((row) => !failed.has(toolId(row.client))), { recount, fresh });
    for (const [tool, hours] of early) this.store.putHours(day, tool, hours);
    return !failed.size;
  }

  async #details(plan) {
    const pending = plan.pending.sort((a, b) => b.day.localeCompare(a.day));
    const today = zoneDay(this.now(), this.zone);
    let done = 0;
    this.onProgress({ done, total: pending.length });
    await pool(pending, this.concurrency, async ({ day, mark }) => {
      const rows = (await this.tokscale.day(day)).map((e) => usageRow({ ...e, sessionId: e.sessionId || NO_SESSION }));
      // 总览之后才出现的来源，查小时的时候也要带上。
      for (const { client } of rows) plan.clients.add(client);
      const complete = await this.#putDay(plan, day, rows);
      if (rows.length) plan.read.add(day);
      const steady = [...byTool(rows)].every(([tool, list]) => { const [is, want] = [measure(list), plan.tools.get(`${day}/${tool}`)?.want]; return want && is.size <= want.size && is.output <= want.output; });
      this.#remember(complete && steady, mark, day);
      const fresh = day === today ? [...this.store.unknownSessions(), ...this.store.sessionsOn(day)] : this.store.unknownSessions();
      if (fresh.length) this.store.putSessions(this.describe(fresh));
      this.onProgress({ done: ++done, total: pending.length });
      if (done % 10 === 0 || day === today) this.onChange();
    });
  }
}
