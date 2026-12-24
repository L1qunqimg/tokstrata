// 历史不能丢，也不能算两次：删除、分叉、恢复、重算、导入、小时数据、价格。每个用例是一种遇到过的情况，随机组合见 simulation.test.js。
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { mergeUsage } from '../src/core/history.js';
import { Store } from '../src/core/store.js';
import { FakeLogs, HOUR, program } from './helpers/fake-logs.js';

const [today, old, older] = ['2026-12-20', '2026-11-10', '2026-11-09'];
const DAY = 24 * HOUR;
const nothing = { days: [], hours: [] };
const temp = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'tokstrata-')), 'usage.sqlite');
const until = async (ready) => { while (!ready()) await new Promise((resolve) => { setImmediate(resolve); }); };
const totals = (app) => [app.total(), app.hourTotal()];
/** 用一份日志建好数据库，返回文件路径，用来导入。 */
async function saved(fill, change = () => {}) {
  const file = temp();
  const logs = new FakeLogs();
  fill(logs);
  const app = program(logs, { file });
  await app.refresh();
  change(app.store);
  app.store.close();
  return file;
}
async function started(fill, options) {
  const logs = new FakeLogs();
  fill(logs);
  const app = program(logs, options);
  await app.refresh();
  return app;
}
/** 只有总量、还没查明细的数据库。 */
const coarse = (store) => store.db.exec("UPDATE usage SET session = ''");
/** 0.2.0 和更早的版本没有 gone 两张表，usageVersion 为空的是 0.1.0。 */
const before = (store) => { store.db.exec("DROP TABLE gone; DROP TABLE gone_hours; DELETE FROM meta WHERE key IN ('usageVersion', 'syncedFrom')"); };

describe('删除、分叉、恢复', () => {
  it('删除后的结果和刷新了几次无关', async () => {
    const run = async (...steps) => { const app = await started((l) => { l.add('claude', 'a', { day: today, input: 200 }); l.add('claude', 'b', { day: today, input: 300 }); }); app.logs.delete('a'); await app.refresh(); for (const n of steps) { app.logs.add('claude', 'b', { day: today, hour: 12, input: n }); await app.refresh(); } return app.total(); };
    assert.deepEqual([await run(250), await run(125, 125)], [750, 750]);
  });
  for (const models of [['opus', 'opus', 'opus'], ['opus', 'sonnet', 'gpt']]) it(`删一个、同时转移两个（${new Set(models).size} 种模型）`, async () => {
    const app = await started((l) => ['a', 'b', 'c'].forEach((s, i) => l.add('claude', s, { day: today, hour: 9 + i, model: models[i], input: i ? 100 : 110 })));
    app.logs.fork('b', 'f'); app.logs.fork('c', 'g'); for (const s of ['a', 'b', 'c']) app.logs.delete(s);
    await app.refresh();
    assert.deepEqual([app.total(), app.hourTotal(), app.bySession()], [310, 310, { a: 110, f: 100, g: 100 }]);
  });
  it('删掉只有输出的会话，输出也留住', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: today, output: 18 }); l.add('claude', 'b', { day: today, input: 100 }); });
    app.logs.delete('a'); await app.refresh(); assert.equal(app.total(), 118);
  });
  it('同一个小时里删了会话接着用，小时数据也照常涨', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: today, hour: 12, input: 200 }); l.add('claude', 'b', { day: today, hour: 12, input: 300 }); });
    app.logs.delete('a'); await app.refresh(); app.logs.add('claude', 'b', { day: today, hour: 12, input: 30 }); app.logs.add('claude', 'c', { day: today, hour: 12, input: 10 }); await app.refresh();
    assert.deepEqual(totals(app), [540, 540]);
  });
  it('同一天的规则不会因为过了一小时就变', async () => {
    const run = async (hour) => { const app = await started((l) => { l.add('claude', 'a', { day: '2026-12-06', input: 200 }); l.add('claude', 'b', { day: '2026-12-06', input: 300 }); }); app.now = Date.UTC(2026, 11, 20, hour); app.logs.delete('a'); app.logs.add('claude', 'c', { day: '2026-12-06', input: 210 }); await app.refresh(0); return app.total(); };
    const results = []; for (const h of [0, 12, 23, 24, 48]) results.push(await run(h)); assert.equal(new Set(results).size, 1);
  });
  it('今天删了会话以后新开的会话，正好和删掉的一样大，也照常算', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: today, hour: 12, input: 100 }); l.add('claude', 'b', { day: today, hour: 12, input: 300 }); });
    app.logs.delete('a'); await app.refresh(); app.logs.add('claude', 'c', { day: today, hour: 12, input: 100 }); await app.refresh();
    assert.deepEqual(totals(app), [500, 500]);
  });
  it('日志整个读不到、又回来，不会算两次', async () => {
    const app = await started((l) => { for (const [day, hour] of [[old, 9], [today, 8], [today, 12]]) { l.add('claude', 'a', { day, hour, input: 100 }); l.add('codex', 'c', { day, hour, input: 7 }); } });
    const saved = new Map(app.logs.sessions);
    app.logs.sessions.clear(); await app.refresh(); assert.equal(app.total(), 321);
    for (const [id, s] of saved) app.logs.sessions.set(id, s); await app.refresh(); assert.deepEqual(totals(app), [321, 321]);
  });
  for (const day of [old, today]) it(`分叉的一对都删了，只恢复另一个，不会算两次（${day}）`, async () => {
    const app = await started((l) => { l.add('claude', 'a', { day, hour: 8, input: 100 }); l.fork('a', 'f'); });
    const f = app.logs.sessions.get('f'); app.logs.sessions.clear(); await app.refresh(); app.logs.sessions.set('f', f); await app.refresh();
    assert.deepEqual(totals(app), [100, 100]);
  });
  it('日志恢复时又正在用，两次查询之间多出来的用量不会造成重复', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: today, hour: 12, input: 200 }); l.add('claude', 'b', { day: today, hour: 12, input: 300 }); });
    const a = app.logs.sessions.get('a');
    app.logs.delete('a');
    await app.refresh();
    app.logs.sessions.set('a', a);
    app.beforeHours = () => { app.beforeHours = null; app.logs.add('claude', 'b', { day: today, hour: 12, input: 50 }); };
    await app.refresh();
    await app.refresh();
    assert.deepEqual(totals(app), [550, 550]);
  });
  it('日志恢复的同时，新用量来自总览里还没有的来源，也不会被抵掉', async () => {
    const app = await started((l) => { l.add('antigravity', 'a', { day: today, hour: 8, input: 53, client: 'antigravity-ide' }); l.add('antigravity', 'b', { day: today, hour: 9, input: 155, client: 'antigravity-ide' }); l.add('claude', 'c', { day: today, hour: 9, input: 1 }); });
    const a = app.logs.sessions.get('a');
    app.logs.delete('a');
    app.logs.delete('b');
    await app.refresh();
    app.logs.sessions.set('a', a);
    app.beforeDay = () => { app.beforeDay = null; app.logs.add('antigravity', 'n', { day: today, hour: 12, input: 7 }); };
    await app.refresh();
    await app.refresh();
    assert.deepEqual(totals(app), [216, 216]);
  });
  it('半夜前后才写进日志的用量，不会被当成恢复的旧日志', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: today, hour: 12, input: 100 }); l.add('claude', 'b', { day: today, hour: 12, input: 50 }); });
    app.logs.delete('a'); app.now = Date.UTC(2026, 11, 21, 0, 1); await app.refresh(0);
    app.logs.add('claude', 'n', { day: today, hour: 23, input: 30 }); await app.refresh(); assert.equal(app.total(), 180);
  });
  for (const day of [old, today]) it(`已经过完的时间里，会话一直都在、只是少了一部分又回来，也不会算两次（${day}）`, async () => {
    const app = await started((l) => { for (const [hour, input] of [[7, 40], [8, 60]]) l.add('cursor', 'a', { day, hour, input }); });
    const a = app.logs.sessions.get('a');
    const all = a.replies;
    for (let i = 0; i < 3; i++) for (const replies of [all.slice(1), all]) { a.replies = replies; await app.refresh(); assert.deepEqual(totals(app), [100, 100]); }
  });
  it('没有会话编号的用量少了一部分又回来，也不会算两次', async () => {
    const logs = new FakeLogs();
    const day = logs.day.bind(logs);
    logs.day = (date) => day(date).map((e) => ({ ...e, sessionId: '' }));
    for (const [session, input] of [['a', 40], ['b', 60]]) logs.add('claude', session, { day: old, input });
    const app = program(logs);
    await app.refresh();
    const b = logs.sessions.get('b');
    logs.delete('b');
    await app.refresh();
    logs.sessions.set('b', b);
    await app.refresh();
    assert.deepEqual(totals(app), [100, 100]);
  });
  it('同一小时里用了几种价格的模型，删掉一个会话后，小时费用和每天的一样', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: old, model: 'opus', input: 100 }); l.add('claude', 'b', { day: old, model: 'sonnet', input: 100 }); l.add('claude', 'c', { day: old, hour: 11, model: 'opus', input: 10 }); });
    const costs = () => [app.dayCost(), app.hourCost()];
    const b = app.logs.sessions.get('b');
    app.logs.delete('b');
    await app.refresh();
    assert.deepEqual([costs(), app.store.hours().filter((r) => r.hour === 9).reduce((n, r) => n + r.cost, 0)], [[320, 320], 300]);
    app.logs.delete('c');
    await app.refresh();
    assert.deepEqual(costs(), [320, 320]);
    app.logs.sessions.set('b', b);
    await app.refresh();
    assert.deepEqual([costs(), ...totals(app)], [[320, 320], 210, 210]);
  });
});
describe('日志恢复时从 gone 里退多少', () => {
  const row = (session, input, output = 0) => ({ client: 'claude', session, model: 'm', input, output, cacheRead: 0, cacheWrite: 0, cost: 0, messages: 1 });
  const left = (gone, now, options) => mergeUsage({ live: [row('b', 500)], gone }, [row('b', 500), ...now], options).gone.map((r) => [r.session, r.input, r.output]);

  it('gone 里输入和输出分得不准时，按总数退完', () => {
    assert.deepEqual(left([row('a', 325, 80)], [row('a', 340, 65)]), []);
  });
  it('gone 里记在这个会话名下的偏多时，不会把同时新增的用量也抵掉', () => {
    assert.deepEqual(left([row('a', 300)], [row('a', 248 + 130)], { fresh: { least: 130, most: Infinity } }), [['a', 52, 0]]);
  });
});

describe('同步和重算', () => {
  it('用量多了又变回去，照样马上认出来', async () => {
    const app = await started((l) => l.add('claude', 'b', { day: today, hour: 12, input: 300 }));
    app.logs.add('claude', 'b', { day: today, hour: 12, input: 10 });
    app.beforeDay = () => { app.beforeDay = null; app.logs.add('claude', 'a', { day: today, hour: 12, input: 80 }); };
    await app.refresh();
    app.logs.delete('a');
    await app.refresh();
    app.logs.add('claude', 'c', { day: today, hour: 12, input: 50 });
    await app.refresh();
    assert.deepEqual(totals(app), [440, 440]);
  });
  it('一个工具补齐明细，不会把另一个工具的总量当成明细', async () => {
    const logs = new FakeLogs(); logs.add('codex', 'c', { day: old, input: 50 });
    const app = program(logs);
    app.absorb(await saved((l) => l.add('claude', 'a', { day: old, input: 100 }), coarse));
    await app.refresh(); logs.add('claude', 'a', { day: old, input: 100 }); await app.refresh(3 * HOUR);
    assert.deepEqual(app.bySession(), { a: 100, c: 50 });
  });
  it('小时算法升级，不会删掉日志里已经没有的小时', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: old, hour: 9, input: 80 }); l.add('claude', 'b', { day: old, hour: 10, input: 30 }); });
    app.logs.delete('a'); app.store.setMeta('hoursVersion', '1'); await app.refresh(); assert.deepEqual(totals(app), [110, 110]);
  });
  it('总览里工具的顺序变了，不会重复查', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: today, input: 200 }); l.add('claude', 'b', { day: today, input: 300 }); l.add('codex', 'c', { day: today, input: 5 }); });
    app.logs.delete('a'); await app.refresh(); app.fail.empty = true;
    for (let i = 0; i < 5; i++) { app.swap = !app.swap; await app.refresh(); assert.deepEqual(app.asked, nothing); }
  });
  it('一个工具的小时查询一直失败，不拖累别的工具和会话明细', async () => {
    const logs = new FakeLogs(); logs.add('claude', 'a', { day: today, input: 10 }); logs.add('codex', 'c', { day: today, input: 20 });
    const app = program(logs); app.fail.hours = 'codex'; assert.ok(await app.refresh());
    assert.deepEqual([app.hours().get(`${today}/claude`), app.bySession()], [10, { a: 10, c: 20 }]);
    assert.ok(await app.refresh()); assert.deepEqual(app.asked, { days: [], hours: ['codex'] });
    app.fail.hours = null; assert.equal(await app.refresh(), null); assert.equal(app.hourTotal(), 30);
  });
  it('从 0.1.0 升级时，日志已经清理掉的照样保留，重算前留一份副本，只重查数不一样的日子', async () => {
    const file = await saved((l) => { l.add('claude', 'a', { day: old, input: 80 }); l.add('codex', 'b', { day: old, input: 920 }); l.add('claude', 'c', { day: older, input: 7 }); }, before);
    // 0.1.0 漏算了思考 token；claude 那天的日志后来被清理了。
    const app = await started((l) => { l.add('codex', 'b', { day: old, input: 920, thinking: 20 }); l.add('claude', 'c', { day: older, input: 7 }); }, { file });
    assert.deepEqual([app.bySession(), app.asked.days, app.hourTotal()], [{ a: 80, b: 940, c: 7 }, [old], 1007]);
    app.store.close();
    const copy = new Store(path.join(path.dirname(file), 'usage.before-v2.sqlite'));
    assert.equal(copy.usage().reduce((n, r) => n + r.output, 0), 0);
    copy.close();
  });
  it('升级时同一个工具有的会话被清理了，没变的会话补上思考 token，不会拿去抵', async () => {
    const file = await saved((l) => { l.add('codex', 'a', { day: old, input: 80, output: 30 }); l.add('codex', 'b', { day: old, input: 920 }); }, before);
    const app = await started((l) => l.add('codex', 'b', { day: old, input: 920, thinking: 25 }), { file });
    assert.deepEqual(app.bySession(), { a: 110, b: 945 });
  });
  it('今天删过会话，小时查询又失败时，下次刷新就补上，不用等一小时', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: today, hour: 12, input: 200 }); l.add('claude', 'b', { day: today, hour: 12, input: 300 }); });
    app.logs.delete('a');
    await app.refresh();
    app.logs.add('claude', 'b', { day: today, hour: 12, input: 40 });
    app.fail.hours = true;
    assert.ok(await app.refresh());
    app.fail.hours = false;
    assert.equal(await app.refresh(), null);
    assert.deepEqual(totals(app), [540, 540]);
  });
  it('新装的数据库没有历史，不用留副本', async () => {
    const file = temp();
    const app = await started((l) => l.add('codex', 'b', { day: old, input: 5 }), { file });
    app.store.close();
    assert.ok(!existsSync(path.join(path.dirname(file), 'usage.before-v2.sqlite')));
  });
  for (const extra of [1200, 1000, 300]) it(`旧日志已经清理，又多了别的工具的缓存（${extra}）：两边都在，小时数据也补上`, async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: old, input: 1000 }); l.add('claude', 'z', { day: today, input: 1 }); });
    app.logs.delete('a');
    app.logs.add('cursor', 'c', { day: old, input: extra });
    await app.refresh();
    assert.deepEqual([app.bySession(), app.asked.hours], [{ a: 1000, z: 1, c: extra }, ['cursor']]);
    assert.deepEqual([...app.hours()].sort(), [...app.days()].sort());
    await app.refresh();
    assert.deepEqual(app.asked, nothing);
  });
  it('明细查出来是空的，总量照样跟着日志走；日志没变时不重复查', async () => {
    const app = program(new FakeLogs());
    app.logs.add('claude', 'a', { day: old, input: 100 });
    app.fail.empty = true;
    await app.refresh();
    await app.refresh();
    assert.deepEqual([app.asked, app.total(), app.bySession()], [nothing, 100, {}]);
    app.logs.add('claude', 'a', { day: old, input: 50 });
    await app.refresh();
    assert.deepEqual([app.asked.days, app.total()], [[old], 150]);
    app.fail.empty = false;
    await app.refresh(2 * HOUR);
    assert.deepEqual(app.bySession(), { a: 150 });
  });
  it('小时查询失败，下次刷新会补上，不管那天的明细补没补过', async () => {
    const app = program(new FakeLogs());
    for (const total of [100, 200]) {
      app.logs.add('claude', 'a', { day: old, input: 100 });
      app.fail.hours = true;
      assert.ok(await app.refresh());
      app.fail.hours = false;
      assert.equal(await app.refresh(), null);
      assert.equal(app.hourTotal(), total);
    }
  });
});

describe('模型价格', () => {
  const unpriced = () => { const logs = new FakeLogs(); logs.add('claude', 'a', { day: old, input: 5 }); logs.prices = {}; const app = program(logs); app.prices = async () => { throw new Error('offline'); }; return app.refresh().then(() => app); };
  it('同一小时里只有一部分模型缺价格，小时费用也会补', async () => {
    const logs = new FakeLogs(); logs.prices = { opus: 1 }; logs.add('claude', 'a', { day: old, model: 'opus', input: 2 }); logs.add('claude', 'a', { day: old, model: 'sonnet', input: 5 });
    const app = program(logs); await app.refresh(); assert.equal(app.dayCost(), 2);
    app.prices = async () => { logs.prices.sonnet = 1; }; await app.refresh(25 * HOUR); await app.refresh(); assert.deepEqual([app.dayCost(), app.hourCost()], [7, 7]);
  });
  it('第一次用时先给出用量，价格到了再补明细，费用一次就对', async () => {
    const logs = new FakeLogs();
    logs.add('claude', 'a', { day: old, input: 5 });
    logs.prices = {};
    const app = program(logs);
    let shown = null;
    app.prices = async () => { await until(() => app.store.usage().length); shown = app.dayCost(); logs.prices = { opus: 1 }; };
    await app.refresh();
    assert.deepEqual([shown, app.asked.days, app.dayCost(), app.hourCost()], [0, [old], 5, 5]);
  });
  it('一开始连不上，以后拿到价格时把没有费用的日子和小时都补上，只补一次', async () => {
    const app = await unpriced();
    assert.equal(app.dayCost(), 0);
    app.prices = async () => { app.logs.prices = { opus: 1 }; };
    await app.refresh(2 * HOUR);
    await app.refresh();
    assert.deepEqual([app.dayCost(), app.hourCost()], [5, 5]);
    await app.refresh();
    assert.deepEqual(app.asked, nothing);
  });
  it('离线用过一阵，拿到价格的同时又多了旧日期的用量，小时数据也不漏', async () => {
    const app = await unpriced();
    app.prices = async () => {};
    app.logs.add('claude', 'b', { day: older, input: 50 });
    await app.refresh(2 * HOUR);
    assert.equal(app.hourTotal(), 55);
  });
  it('价格在查完小时、查明细之前才到，下次刷新把小时的费用补上', async () => {
    const app = await started((l) => l.add('claude', 'a', { day: old, input: 5 }));
    app.logs.add('claude', 'a', { day: old, input: 2 });
    app.logs.prices = {};
    let arrive;
    let landed = false;
    app.prices = async () => { await new Promise((resolve) => { arrive = resolve; }); app.logs.prices = { opus: 1 }; landed = true; };
    app.beforeDay = async () => { arrive(); await until(() => landed); };
    await app.refresh(25 * HOUR);
    app.beforeDay = null;
    await app.refresh();
    assert.deepEqual([app.dayCost(), app.hourCost()], [7, 7]);
  });
  it('同一天同一个模型，只有一部分会话没有费用也会补', async () => {
    const file = await saved((l) => { l.add('claude', 'a', { day: old, input: 5 }); l.add('claude', 'b', { day: old, input: 5 }); }, (s) => s.db.exec("UPDATE usage SET cost = 0 WHERE session = 'b'; DELETE FROM meta WHERE key LIKE 'price%'"));
    const app = await started((l) => { l.add('claude', 'a', { day: old, input: 5 }); l.add('claude', 'b', { day: old, input: 5 }); }, { file });
    assert.equal(app.dayCost(), 20);
  });
  it('旧模型降价后，那天的明细又重查过，小时费用也跟着降', async () => {
    const app = await started((l) => { l.add('claude', 'a', { day: old, input: 10 }); l.add('claude', 'b', { day: old, input: 5 }); l.add('codex', 'c', { day: old, input: 20 }); });
    app.prices = async () => { app.logs.prices.opus = 1; };
    await app.refresh(25 * HOUR);
    // claude 清理了旧日志，那天所有工具的明细都按新价格重写，codex 的日志没变。
    app.logs.delete('a');
    await app.refresh();
    app.prices = async () => {};
    await app.refresh(25 * HOUR);
    await app.refresh();
    assert.deepEqual([app.dayCost(), app.hourCost()], [45, 45]);
    await app.refresh();
    assert.deepEqual(app.asked, nothing);
  });
  it('新模型有了价格、旧模型同时降价，小时费用也跟着改', async () => {
    const logs = new FakeLogs(); logs.prices = { opus: 2 }; logs.add('claude', 'a', { day: old, model: 'opus', input: 10 }); logs.add('claude', 'a', { day: old, hour: 10, model: 'sonnet', input: 2 });
    const app = program(logs); await app.refresh();
    app.prices = async () => { logs.prices = { opus: 1, sonnet: 1 }; }; await app.refresh(25 * HOUR); await app.refresh(); assert.deepEqual([app.dayCost(), app.hourCost()], [12, 12]);
  });
  it('没有标价的模型不会每天都重查明细', async () => {
    const app = await unpriced();
    app.prices = async () => {};
    await app.refresh(2 * HOUR);
    for (let i = 0; i < 3; i++) { await app.refresh(25 * HOUR); assert.deepEqual(app.asked, nothing); }
  });
  it('更新价格不挡着读用量；失败后隔一小时再试', async () => {
    const app = await started((l) => l.add('claude', 'a', { day: old, input: 5 }));
    let [tried, finish] = [0, null];
    app.prices = () => { tried++; return new Promise((_resolve, reject) => { finish = () => reject(new Error('timeout')); }); };
    app.logs.add('claude', 'b', { day: today, input: 7 });
    const running = app.refresh(25 * HOUR);
    await until(() => app.bySession().b);
    finish();
    await running;
    app.prices = async () => { tried++; throw new Error('offline'); };
    for (let i = 0; i < 12; i++) await app.refresh();
    assert.equal(tried, 1);
    await app.refresh();
    assert.equal(tried, 2);
  });
});

describe('导入', () => {
  for (const day of ['2026-12-15', today]) it(`导入分叉会话后过多久刷新都不重复（${day}）`, async () => {
    const app = await started((l) => l.add('claude', 'a', { day, input: 100 }));
    app.absorb(await saved((l) => { l.add('claude', 'a', { day, input: 100 }); l.fork('a', 'f'); l.add('claude', 'f', { day, input: 10 }); l.delete('a'); }));
    for (const wait of [0, 5 * 60_000, HOUR, 25 * HOUR]) { await app.refresh(wait); assert.equal(app.total(), 110); }
  });
  for (const day of [old, '2026-12-15']) it(`导入只有总量的数据，不影响别的工具的会话明细（${day}）`, async () => {
    const app = await started((l) => { l.add('claude', 'a', { day, input: 50 }); l.add('codex', 'c', { day, input: 100 }); });
    app.absorb(await saved((l) => l.add('codex', 'x', { day, input: 110 }), coarse));
    app.fail.empty = true; await app.refresh();
    assert.deepEqual([app.bySession().a, app.total()], [50, 160]);
  });
  it('补查更早的日期，不会把导入时舍弃的小时加回来', async () => {
    const app = await started((l) => l.add('claude', 'a', { day: old, hour: 9, input: 100 }));
    app.absorb(await saved((l) => l.add('claude', 'x', { day: old, hour: 10, input: 110 }))); await app.refresh();
    assert.deepEqual(totals(app), [110, 110]);
    app.logs.add('claude', 'b', { day: older, input: 7 }); await app.refresh(); await app.refresh(2 * HOUR);
    assert.deepEqual(totals(app), [117, 117]);
  });
  it('导入的一方没有小时记录时清掉原来的，以后补齐了还能再导入', async () => {
    const fill = (l) => l.add('claude', 'x', { day: old, hour: 10, input: 110 });
    const app = await started((l) => l.add('claude', 'a', { day: old, hour: 9, input: 100 }));
    app.absorb(await saved(fill, (s) => s.db.exec('DELETE FROM hours'))); assert.deepEqual(totals(app), [110, 0]);
    app.absorb(await saved(fill)); await app.refresh(2 * HOUR); assert.deepEqual(totals(app), [110, 110]);
  });
  it('旧工具编号存的小时，不会和新编号的并存', async () => {
    const app = program(new FakeLogs()); app.logs.add('antigravity', 's', { day: today, input: 100, client: 'antigravity-ide' });
    app.absorb(await saved((l) => l.add('antigravity', 's', { day: today, input: 100, client: 'antigravity-ide' }), (s) => s.db.exec("UPDATE hours SET client = 'antigravity-ide'")));
    app.logs.add('antigravity', 's', { day: today, input: 20 }); await app.refresh(); assert.deepEqual(totals(app), [120, 120]);
  });
  it('按工具比较：导入 0.1.0 的数据，漏算的思考 token 不会盖掉新算的，只有旧数据里才有的工具也不漏', async () => {
    const app = await started((l) => l.add('codex', 'b', { day: old, input: 900, thinking: 40 }));
    const file = await saved((l) => { l.add('claude', 'a', { day: old, input: 15 }); l.add('codex', 'b', { day: old, input: 900 }); }, before);
    assert.equal(app.absorb(file), 1);
    assert.deepEqual(app.bySession(), { a: 15, b: 940 });
    assert.equal(app.absorb(file), 0);
  });
  it('0.1.0 的数据更全时换成它，再按现在的算法重算', async () => {
    const app = await started((l) => l.add('codex', 'b', { day: old, input: 900, thinking: 300 }));
    app.absorb(await saved((l) => { l.add('codex', 'a', { day: old, input: 50 }); l.add('codex', 'b', { day: old, input: 900 }); }, before));
    await app.refresh();
    assert.deepEqual([app.bySession(), app.hourTotal()], [{ a: 50, b: 1200 }, 950]);
  });
  it('同步到一半时导入，下次刷新照样按现在的算法重算', async () => {
    const app = await started((l) => l.add('codex', 'b', { day: old, input: 900, thinking: 300 }));
    const file = await saved((l) => { l.add('codex', 'a', { day: old, input: 50 }); l.add('codex', 'b', { day: old, input: 900 }); }, before);
    app.logs.add('codex', 'n', { day: today, input: 1 });
    app.beforeDay = () => { app.beforeDay = null; app.absorb(file); };
    await app.refresh();
    await app.refresh();
    assert.deepEqual(app.bySession(), { a: 50, b: 1200, n: 1 });
  });
  it('旧数据里是分叉后的会话时，和现有的原会话不会加在一起', async () => {
    const app = await started((l) => l.add('claude', 'old', { day: old, input: 100 }));
    app.absorb(await saved((l) => l.add('claude', 'fork', { day: old, input: 110 })));
    assert.deepEqual(app.bySession(), { fork: 110 });
  });
  it('小时数据跟着用量走：用了哪边哪个工具的，就用哪边的小时', async () => {
    const app = await started((l) => l.add('claude', 'a', { day: old, hour: 9, input: 100 }));
    app.absorb(await saved((l) => { l.add('claude', 'x', { day: old, hour: 10, input: 90 }); l.add('codex', 'y', { day: old, hour: 10, input: 20 }); }));
    assert.deepEqual([app.total(), app.store.hours().map((r) => [r.client, r.hour, r.tokens])], [120, [['claude', 9, 100], ['codex', 10, 20]]]);
  });
  it('只有输出的记录也能导入', async () => {
    const app = program(new FakeLogs());
    assert.equal(app.absorb(await saved((l) => l.add('claude', 'a', { day: old, output: 18 }))), 1);
    assert.equal(app.total(), 18);
  });
  it('日志里已经没有的用量也一起导入', async () => {
    const file = temp();
    const other = await started((l) => l.add('claude', 'a', { day: old, input: 80 }), { file });
    other.logs.delete('a');
    await other.refresh();
    other.store.close();
    const app = program(new FakeLogs());
    assert.equal(app.absorb(file), 1);
    assert.deepEqual(totals(app), [80, 80]);
  });
  it('写到一半出错就整个不算，修好以后再导入还能补上', async () => {
    const file = await saved((l) => l.add('claude', 'a', { day: old, input: 100 }));
    const app = program(new FakeLogs());
    app.store.db.exec("CREATE TRIGGER broken BEFORE INSERT ON hours BEGIN SELECT RAISE(ABORT, '磁盘坏了'); END");
    assert.throws(() => app.absorb(file));
    assert.equal(app.total(), 0);
    app.store.db.exec('DROP TRIGGER broken');
    assert.deepEqual([app.absorb(file), ...totals(app)], [1, 100, 100]);
  });
  it('新装的程序先导入再同步，只有旧数据里才有的不会被删掉', async () => {
    const app = program(new FakeLogs());
    app.logs.add('codex', 'c', { day: old, input: 30 });
    app.absorb(await saved((l) => { l.add('claude', 'a', { day: old, input: 80 }); l.add('codex', 'c', { day: old, input: 30 }); }));
    await app.refresh();
    assert.deepEqual([app.bySession(), app.hourTotal()], [{ a: 80, c: 30 }, 110]);
  });
});

it('另一个程序正在写数据库时会等一会儿，不马上报错', () => {
  assert.equal(new Store(':memory:').db.prepare('PRAGMA busy_timeout').get().timeout, 5000);
});
