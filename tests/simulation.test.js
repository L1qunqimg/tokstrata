// 随机模拟：日志不断增加、删除、分叉、清理、恢复，中间夹着断网、查询失败、重启和导入，每一步都核对几条硬规则。
// 出错时报出种子，用 SEED=数字 可以单独重跑；ROUNDS=数字 多跑几轮。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { FakeLogs, HOUR, program } from './helpers/fake-logs.js';

const DAYS = ['2026-11-01', '2026-12-18', '2026-12-20'];
const TOOLS = ['claude', 'codex', 'antigravity'];

function random(seed) { let x = seed * 2654435761 % 4294967296; return (n) => { x = (x * 1664525 + 1013904223) % 4294967296; return Math.floor((x / 4294967296) * n); }; }

const MINUTE = 60_000;
const stamp = (now) => ({ day: new Date(now).toISOString().slice(0, 10), hour: new Date(now).getUTCHours() });

/**
 * 一台电脑连着用几个月。truth 记着程序有机会看到的每一条回复，结果不能比它多。
 * 只有两种情况允许少算，记在 slack 里：删除和新增撞在同一次刷新里，最多少算其中较小的；
 * 已经过完的时间里冒出从没见过的用量，分不清是不是清理掉的又回来了。旧日志回来的同时又有新用量时，新的那部分思考 token 也可能少算，
 * 因为小时数据里没有思考；那天有日志消失过的也一样。其余情况一个 token 都不能差。
 * anonymous 里的工具没有会话编号，认不出是谁回来了：那天有日志消失过以后，新用量会先当成它回来了，可以少算，但一样不能多算。
 * 只有一种情况不保证：消失和新增撞在同一次刷新里，消失的那部分记在哪个小时分不准，紧接着又在一小时内回来。mixed 记着哪些天撞过。
 */
async function simulate(seed, steps, anonymous = []) {
  const next = random(seed);
  const pick = (list) => list[next(list.length)];
  const logs = new FakeLogs();
  logs.anonymous = anonymous;
  const app = program(logs, { now: Date.UTC(2026, 9, 1, 8) });
  const [seen, slack, thought, trash, parked] = [new Map(), new Map(), new Map(), new Map(), new Map()];
  const bump = (map, key, n) => map.set(key, (map.get(key) ?? 0) + n);
  const mixed = new Set();
  const history = [];
  let name = 0;
  let last = new Map();
  let cut = null;
  let synced = { day: '', hour: 0 };
  const over = (r) => r.day < synced.day || (r.day === synced.day && r.hour < synced.hour);
  const live = (tool) => [...logs.sessions].filter(([, s]) => s.tool === tool).map(([id]) => id);
  const drop = (id) => { trash.set(id, logs.sessions.get(id)); logs.delete(id); };
  const actions = {
    add() {
      app.now += next(20) * MINUTE;
      const tool = pick(TOOLS); const mine = live(tool);
      const session = mine.length && next(3) ? pick(mine) : `s${name++}`;
      // 有的回复跨过整点才写进日志，时间记的是开始的时候。
      const reply = { ...stamp(app.now - next(2) * next(40) * MINUTE), model: pick(['opus', 'sonnet', 'free']), input: next(5) ? 1 + next(300) : 0, output: 1 + next(60), thinking: next(3) ? 0 : next(20), client: tool === 'antigravity' ? pick(['antigravity', 'antigravity-ide']) : tool };
      logs.add(tool, session, reply);
      return `${tool} ${session} ${reply.day.slice(5)} h${reply.hour} ${reply.model} ${reply.input}+${reply.output}+${reply.thinking}`;
    },
    delete() { const id = pick([...logs.sessions.keys()]); if (!id) return ''; drop(id); return id; },
    fork() { const id = pick([...logs.sessions.keys()]); if (!id) return ''; const n = next(2) ? Infinity : 1 + next(3); logs.fork(id, `s${name++}`, n); return `${id} -> s${name - 1} (${n})`; },
    // 从回收站或备份里恢复。当前这个小时里的用量，换了会话名字回来时认不出来，不在保证范围内；本来就没有编号的要能认出来。
    restore() { const id = pick([...trash].filter(([, s]) => s.replies.every((r) => over(r) || (anonymous.includes(s.client) && !mixed.has(`${r.day}/${s.tool}`)))).map(([key]) => key)); if (!id) return ''; logs.sessions.set(id, trash.get(id)); trash.delete(id); return id; },
    order() { if (parked.size) return 'skip'; logs.reverse = !logs.reverse; return String(logs.reverse); },
    wipe() { const tool = pick(TOOLS); live(tool).forEach(drop); return tool; },
    // 某个工具的日志整个读不到了，过一阵又回来。
    park() { if (parked.size) { if (![...parked.values()].every((s) => s.replies.every(over))) return 'skip'; for (const [id, s] of parked) if (!logs.sessions.has(id)) logs.sessions.set(id, s); parked.clear(); return 'back'; } const tool = pick(TOOLS); for (const id of live(tool)) { parked.set(id, logs.sessions.get(id)); logs.delete(id); } return `${tool} away`; },
    // 会话还在，只是开头一部分读不到了，过一阵又回来，比如 Cursor 换了一份只有最近用量的缓存。
    trim() {
      if (cut) { if (!cut.replies.every(over)) return 'skip'; const s = logs.sessions.get(cut.id); if (s) s.replies = [...cut.replies, ...s.replies]; cut = null; return 'back'; }
      const id = pick([...logs.sessions].filter(([, s]) => s.replies.length > 1).map(([key]) => key));
      if (!id) return '';
      const s = logs.sessions.get(id);
      const n = 1 + next(s.replies.length - 1);
      cut = { id, replies: s.replies.slice(0, n) };
      s.replies = s.replies.slice(n);
      return `${id} -${n}`;
    },
    wait() { const hours = pick([1, 3, 9, 26, 24 * 7, 24 * 35]); app.now += hours * HOUR; for (const [id, s] of [...logs.sessions]) if (s.replies.every((r) => Date.parse(r.day) < app.now - 30 * 24 * HOUR)) logs.delete(id); return `${hours}h`; }
  };
  /** 这次刷新让程序看到了什么。刷新途中又有新用量时再调一次，接着上次的算：都算撞在同一次刷新里。 */
  const observe = ({ gained, removed, thinking, back } = { gained: new Map(), removed: new Map(), thinking: new Map(), back: new Set() }) => {
    const now = new Map([...logs.replies()].map((r) => [r.id, r]));
    const size = (r) => r.input + r.output + r.thinking;
    for (const [id, r] of now) { const key = `${r.day}/${r.tool}`; if (!last.has(id)) bump(gained, key, size(r)); if (!seen.has(id)) { seen.set(id, r); bump(thought, key, r.thinking); if (over(r)) { bump(slack, key, size(r)); back.add(key); } else if (anonymous.includes(r.client) && app.store.toolDays().get(key)?.gone) bump(slack, key, size(r)); else if (r.thinking) bump(app.store.toolDays().get(key)?.gone ? slack : thinking, key, r.thinking); } else if (!last.has(id)) back.add(key); }
    for (const key of back) bump(slack, key, thinking.get(key) ?? 0);
    for (const [id, r] of last) if (!now.has(id)) bump(removed, `${r.day}/${r.tool}`, size(r));
    for (const [key, n] of removed) if (gained.has(key)) { bump(slack, key, Math.min(n, gained.get(key))); mixed.add(key); }
    last = now;
    return { gained, removed, thinking, back };
  };
  const check = () => {
    const [days, hours, truth] = [app.days(), app.hours(), new Map()];
    for (const r of seen.values()) bump(truth, `${r.day}/${r.tool}`, r.input + r.output + r.thinking);
    for (const key of new Set([...days.keys(), ...truth.keys()])) {
      const [have, want] = [days.get(key) ?? 0, truth.get(key) ?? 0];
      assert.ok(have <= want, `${key} 重复计算：${have} > ${want}`);
      assert.ok(have >= want - (slack.get(key) ?? 0), `${key} 丢了用量：${have} < ${want}，最多允许少 ${slack.get(key) ?? 0}`);
      const gap = have - (hours.get(key) ?? 0);
      assert.ok(gap >= 0 && gap <= (thought.get(key) ?? 0), `${key} 小时合计和每天对不上：${hours.get(key)} 和 ${have}，思考最多 ${thought.get(key)}`);
    }
    assert.ok(Math.abs(app.dayCost() - app.hourCost()) < 1e-6, `费用对不上：每天合计 ${app.dayCost()}，小时合计 ${app.hourCost()}`);
    for (const [key, n] of logs.totals()) assert.ok(days.get(key) >= n, `${key} 比日志还少：${days.get(key)} < ${n}`);
  };
  try {
    for (let i = 0; i < steps; i++) {
      for (let n = next(4); n >= 0; n--) { const action = pick(['add', 'add', 'add', 'add', 'add', 'delete', 'fork', 'restore', 'order', 'wipe', 'park', 'trim', 'wait']); history.push(`${action} ${actions[action]()}`); }
      // 中途失败的那次也看到了一部分，之后日志没再变，所以不影响结论。
      let wait = next(3) ? 5 : 61;
      if (!next(6)) { app.fail = pick([{ hours: true }, { hours: 'claude' }, { day: true }, { empty: true }]); await app.refresh(0); history.push(`refresh with failure ${JSON.stringify(app.fail)}`); if (app.fail.empty) wait = 61; app.fail = {}; }
      if (!next(5)) { app.restart(); history.push('restart'); }
      const seenNow = observe();
      // 查出来是空的会隔一小时再查。
      // 有时几次查询之间，用户又用了一点。
      let busy = false;
      if (!next(4)) app.beforeHours = () => { app.beforeHours = null; busy = true; history.push(`meanwhile add ${actions.add()}`); };
      assert.equal(await app.refresh(wait * MINUTE), null);
      app.beforeHours = null;
      if (busy) { observe(seenNow); assert.equal(await app.refresh(wait * MINUTE), null); }
      synced = stamp(app.now - HOUR);
      history.push(`refresh ${synced.day} h${synced.hour}`);
      check();
      await app.refresh();
      assert.deepEqual(app.asked, { days: [], hours: [] }, '日志没变却又查了一遍');
      check();
    }
  } catch (error) { throw new Error(`SEED=${seed} ${error.message}\n${history.slice(-25).join('\n')}`); } finally { app.store.close(); }
}

/** 两台电脑各自记录，再把一份导入另一份。每天每个工具应该是更全的那份，以后怎么刷新都不变。 */
async function simulateImport(seed) {
  const next = random(seed);
  const pick = (list) => list[next(list.length)];
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tokstrata-sim-'));
  const apps = [];
  try {
    const shared = new FakeLogs();
    const fill = (logs, n, prefix) => { for (let i = 0; i < n; i++) logs.add(pick(TOOLS), `${prefix}${next(5)}`, { day: pick(DAYS), hour: next(4), input: 1 + next(200), output: next(40) }); };
    fill(shared, 6, 'x');
    for (const side of ['a', 'b']) {
      const logs = new FakeLogs();
      logs.next = side === 'a' ? 1000 : 5000;
      for (const [id, s] of shared.sessions) if (next(4)) logs.sessions.set(next(3) ? id : `${side}-${id}`, { ...s, replies: [...s.replies] });
      fill(logs, next(5), side);
      const app = program(logs, side === 'b' ? { file: path.join(dir, 'b.sqlite') } : {});
      await app.refresh();
      if (next(2)) { for (const id of [...logs.sessions.keys()]) if (!next(3)) logs.delete(id); await app.refresh(); }
      apps.push(app);
    }
    const [a, b] = apps;
    if (!next(4)) b.store.db.exec('DELETE FROM hours; DELETE FROM gone_hours');
    const [mine, theirs] = [a.days(), b.days()];
    a.absorb(path.join(dir, 'b.sqlite'));
    const want = new Map([...new Set([...mine.keys(), ...theirs.keys()])].map((key) => [key, Math.max(mine.get(key) ?? 0, theirs.get(key) ?? 0)]));
    const sorted = (m) => [...m].sort(([x], [y]) => (x < y ? -1 : 1));
    for (const wait of [null, 0, HOUR * 2, HOUR * 30]) {
      if (wait !== null) { if (!next(3)) a.restart(); assert.equal(await a.refresh(wait), null); }
      for (const [key, n] of sorted(want)) assert.ok(Math.abs((a.days().get(key) ?? 0) - n) <= 40 * 6, `${key}: ${a.days().get(key)} 应该约 ${n}`);
      if (wait !== null) for (const [key, n] of a.hours()) assert.equal(n, a.days().get(key), `${key} 小时合计对不上`);
    }
    const before = sorted(a.days());
    assert.equal(a.absorb(path.join(dir, 'b.sqlite')), 0, '第二次导入不该再补');
    await a.refresh(2 * HOUR);
    assert.deepEqual(sorted(a.days()), before);
    assert.deepEqual(a.asked, { days: [], hours: [] });
  } catch (error) { throw new Error(`导入 SEED=${seed} ${error.message}`); } finally { for (const app of apps) app.store.close(); rmSync(dir, { recursive: true, force: true }); }
}

const only = Number(process.env.SEED) || null;
const rounds = Number(process.env.ROUNDS) || 100;
const imports = Number(process.env.IMPORTS) || Math.ceil(rounds / 10);
const start = only ?? (Number(process.env.FROM) || 1);
it('随机模拟：不丢、不重复、小时对得上、日志没变就不再查', async () => { for (let seed = start; seed < (only ?? start + rounds - 1) + 1; seed++) await simulate(seed, 20); });
it('随机模拟：有的工具没有会话编号时，可以少算，不能重复算', async () => { for (let seed = start; seed < (only ?? start + Math.ceil(rounds / 4) - 1) + 1; seed++) await simulate(seed, 20, ['codex']); });
it('随机导入：每天每个工具是更全的那份，之后怎么刷新都不变', async () => { for (let seed = start; seed < start + (only ? 1 : imports); seed++) await simulateImport(seed); });
