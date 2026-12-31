import { toolId } from './normalize.js';

/**
 * 怎么保住历史。库里把每天每个工具的用量分成两份：live 和日志现在的内容一模一样，gone 是日志里已经没有了的。显示时两份相加。
 *
 * 续聊、分叉时，新日志会带上旧会话的历史，去重后同一份用量可能换到别的会话名下，所以会话不见了不等于用量没了。
 * 但不管怎么换，当天那个工具的总量不变，只有删除和清理会让总量变少。所以只看总量少了多少，少的那部分记进 gone，不去猜会话去了哪。
 */

/** 没有会话编号的明细用它占位。编号是空的表示只有总量，还没查明细。 */
export const NO_SESSION = '?';

const SIZE = ['input', 'cacheRead', 'cacheWrite'];
const PARTS = { size: SIZE, output: ['output'] };
const FIELDS = [...SIZE, 'output'];
const count = (row, fields = FIELDS) => fields.reduce((n, field) => n + row[field], 0);
const sum = (rows, fields) => rows.reduce((n, row) => n + count(row, fields), 0);

/** 一份用量有多少。输出单独算：0.1.0 漏算了思考 token，同样的日志只有输出不一样。 */
export const measure = (rows) => ({ size: sum(rows, SIZE), output: sum(rows, ['output']) });
export const same = (a, b) => a.size === b.size && a.output === b.output;
/** a 是不是比 b 少。recount 表示两边算法不同，输出没法直接比，先看其余的。 */
export const less = (a, b, recount) => (recount && a.size !== b.size ? a.size < b.size : a.size + a.output < b.size + b.output);
export const byTool = (rows) => Map.groupBy(rows, (row) => toolId(row.client));

/** 从一行里取出一部分，费用和消息数按比例分。 */
function slice(row, amount) {
  const share = count(row) ? FIELDS.reduce((n, field) => n + amount[field], 0) / count(row) : 0;
  return { ...row, ...amount, cost: row.cost * share, messages: Math.round(row.messages * share) };
}

/** 依次从 rows 里取 want.size 和 want.output 这么多。正好取完一行时原样返回那一行。 */
function take(rows, want) {
  const left = { ...want };
  return rows.flatMap((row) => {
    const amount = {};
    for (const [part, fields] of Object.entries(PARTS)) for (const field of fields) {
      amount[field] = Math.min(left[part], row[field]);
      left[part] -= amount[field];
    }
    const taken = count(amount);
    return taken === 0 ? [] : [taken === count(row) ? row : slice(row, amount)];
  });
}

/** 每个会话每个模型，from 比 to 多出来的部分。 */
function excess(from, to) {
  const key = (row) => `${row.session}\n${row.model}`;
  const other = new Map();
  for (const row of to) {
    const have = other.get(key(row)) ?? other.set(key(row), Object.fromEntries(FIELDS.map((field) => [field, 0]))).get(key(row));
    for (const field of FIELDS) have[field] += row[field];
  }
  return from.flatMap((row) => {
    const have = other.get(key(row));
    const amount = Object.fromEntries(FIELDS.map((field) => {
      const matched = Math.min(row[field], have?.[field] ?? 0);
      if (have) have[field] -= matched;
      return [field, row[field] - matched];
    }));
    return count(amount) ? [slice(row, amount)] : [];
  });
}

const minus = (a, b) => ({ size: Math.max(0, a.size - b.size), output: Math.max(0, a.output - b.output) });

/**
 * 日志从 was 变成 now，总量少了的那部分。数量是准的；算在哪个会话名下，优先找正好对得上的那个，其余从少得最多的算起。
 * recount 表示 was 是旧算法数的，没变的会话输出也会变多，不能拿去抵掉别的会话少了的输出。
 */
function lost(was, now, recount) {
  const [missing, added] = [excess(was, now), excess(now, was)];
  const sizes = Map.groupBy(added, (row) => row.session);
  const before = new Set(was.map((row) => row.session));
  const real = recount ? added.filter((row) => !before.has(row.session) || measure(sizes.get(row.session)).size) : added;
  const want = minus(measure(missing), measure(real));
  const sessions = [...Map.groupBy(missing, (row) => row.session).values()];
  const exact = sessions.find((rows) => same(measure(rows), want));
  return take(exact ?? sessions.sort((a, b) => sum(b) - sum(a)).flat(), want);
}

/**
 * 总量变多时，看看是不是 gone 里的日志恢复了。是的话从 gone 里退掉，不然会算两次。
 * fresh 是从时间上看出来的新用量：least 是肯定新增的，most 是最多可能新增的，超出的那些肯定是恢复的，哪怕换了会话名字。
 * over 是已经过完的时间里多出来多少。那里不会再有新用量，所以会话一直都在、只是少了的那部分又回来，也算恢复的
 * （比如 Cursor 换了一份更全的缓存）。没超过新冒出来的会话时，只从那些会话有的里面退。重算时原有的会话变多是算法变了，不算恢复。
 * 夹在中间分不清的，只认又出现了的会话。没有会话编号的对不上是谁，先当成它回来了，宁可少算。
 */
function stillGone(gone, was, now, fresh, recount) {
  const back = minus(measure(now), measure(was));
  const before = new Set(was.map((row) => row.session));
  const appeared = now.filter((row) => !before.has(row.session));
  const again = new Set(appeared.map((row) => row.session));
  const more = back.size + back.output;
  const cap = !recount && fresh.over > sum(appeared) ? Infinity : sum(appeared);
  const room = { sure: Math.max(0, more - fresh.least), other: Math.min(cap, Math.max(0, more - fresh.most)) };
  const anonymous = (session) => !session || session === NO_SESSION;
  const sessions = [...Map.groupBy(gone, (row) => row.session)]
    .sort(([a], [b]) => (again.has(b) - again.has(a)) || (anonymous(b) - anonymous(a)))
    .map(([session, rows]) => ({ kind: anonymous(session) || again.has(session) ? 'sure' : 'other', rows, left: measure(rows) }));
  const settle = (entry, part, from) => {
    const n = Math.min(entry.left[part], back[from], room[entry.kind]);
    entry.left[part] -= n;
    back[from] -= n;
    for (const kind of ['sure', 'other']) room[kind] = Math.max(0, room[kind] - n);
  };
  for (const entry of sessions) for (const part of ['size', 'output']) settle(entry, part, part);
  // 又删又加撞在一次刷新里时，gone 的输入和输出分得不一定准，剩下的按总数退。
  for (const entry of sessions) { settle(entry, 'size', 'output'); settle(entry, 'output', 'size'); }
  return sessions.flatMap(({ rows, left }) => (same(left, measure(rows)) ? rows : take(rows, left)));
}

/** 从时间上看不出来时，和已经过完、不会再有新用量的日子。 */
export const UNSURE = { least: 0, most: Infinity, over: 0 };
export const OVER = { least: 0, most: 0, over: Infinity };

/** 某天某个工具重新查了一次。返回新的 { live, gone }。 */
export function mergeUsage({ live, gone }, now, { recount = false, fresh = UNSURE } = {}) {
  return { live: now, gone: [...stillGone(gone, live, now, fresh, recount), ...lost(live, now, recount)] };
}

/**
 * 从小时数据看今天新增了多少。openHour 之前的已经过完了，那里变多的都是恢复的；
 * 之后变多的可能是新用量，但不超过 gone 里那个小时有的，也可能是恢复的。
 * plain 是明细里有多少。小时比明细晚查几秒，正在用的话会多出一点，那部分明细里还没有，不能算进来。
 */
export function freshIn({ hours, goneHours }, now, openHour, plain) {
  const at = (rows, hour) => rows.reduce((n, row) => n + (row.hour === hour ? row.tokens : 0), 0);
  let [over, least, most] = [0, 0, 0];
  for (const hour of new Set(now.map((row) => row.hour))) {
    const more = Math.max(0, at(now, hour) - at(hours, hour));
    if (hour < openHour) over += more;
    else { most += more; least += Math.max(0, more - at(goneHours, hour)); }
  }
  const late = Math.max(0, now.reduce((n, row) => n + row.tokens, 0) - plain);
  return { least: Math.max(0, least - late), most: over ? Math.max(0, most - late) : Infinity, over };
}

/**
 * 小时数据跟着用量走：live 换成日志现在的，gone 的合计凑到和用量那边的 target 一样多，费用也是。
 * 少了的从变少的小时里补，退回的从变多的小时里减；实在对不上时放在用量最多的那个小时。
 * 单价看那个小时少了或多了的那部分，不能用整个小时的平均价：同一小时里可能用了几种价格的模型。
 */
export function mergeHours({ live, gone }, now, target) {
  const table = (rows) => { const m = new Map(); for (const { hour, tokens, cost } of rows) { const e = m.get(hour) ?? m.set(hour, { hour, tokens: 0, cost: 0 }).get(hour); e.tokens += tokens; e.cost += cost; } return m; };
  const [was, is, kept] = [table(live), table(now), table(gone)];
  const change = (hour) => (is.get(hour)?.tokens ?? 0) - (was.get(hour)?.tokens ?? 0);
  /** 那个小时变化的那部分的单价。算出来不合理时（比如刚改过价格）用 row 的平均价。 */
  const price = (hour, row) => {
    const delta = change(hour);
    const changed = delta ? ((is.get(hour)?.cost ?? 0) - (was.get(hour)?.cost ?? 0)) / delta : NaN;
    const unit = row.tokens > 0 ? row.cost / row.tokens : 0;
    return Number.isFinite(changed) && changed >= 0 ? changed : (Number.isFinite(unit) && unit >= 0 ? unit : 0);
  };
  let gap = target.tokens - [...kept.values()].reduce((n, row) => n + row.tokens, 0);
  const add = (hour, tokens, each) => {
    const row = kept.get(hour) ?? kept.set(hour, { hour, tokens: 0, cost: 0 }).get(hour);
    row.tokens += tokens;
    row.cost = Math.max(0, row.cost + tokens * each);
    gap -= tokens;
  };
  if (gap < 0) {
    for (const row of [...kept.values()].sort((a, b) => change(b.hour) - change(a.hour))) add(row.hour, -Math.min(-gap, row.tokens), price(row.hour, row));
  } else if (gap > 0) {
    for (const hour of [...was.keys()].filter((h) => change(h) < 0).sort((a, b) => change(a) - change(b))) if (gap) add(hour, Math.min(gap, -change(hour)), price(hour, was.get(hour)));
    const most = [...is.values(), ...was.values()].sort((a, b) => b.tokens - a.tokens)[0];
    if (gap && most) add(most.hour, gap, price(most.hour, most));
  }
  const rows = [...kept.values()].filter((row) => row.tokens > 0);
  const [tokens, cost] = [rows.reduce((n, row) => n + row.tokens, 0), rows.reduce((n, row) => n + row.cost, 0)];
  if (Math.abs(cost - target.cost) > target.cost * 1e-9) for (const row of rows) row.cost = cost > 0 ? row.cost * target.cost / cost : target.cost * row.tokens / tokens;
  return { live: [...is.values()], gone: rows };
}
