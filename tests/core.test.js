import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { zstdCompressSync } from 'node:zlib';
import { ClaudeWindow, currentWindow } from '../src/core/quota/claude-window.js';
import { copyMissing } from '../src/core/files.js';
import { modelId, nameProjects, projectOf, toolId } from '../src/core/normalize.js';
import { openZone } from '../src/core/open.js';
import { PolledQuota } from '../src/core/quota/polled.js';
import { zonePaths } from '../src/core/paths.js';
import { findAgy, parseAgyUsage, readAntigravityQuota, usageArgs } from '../src/core/quota/antigravity.js';
import { CodexQuota, lastRateLimits } from '../src/core/quota/codex.js';
import { dueAlerts } from '../src/core/quota/alerts.js';
import { parseClaudeUsage, readClaudeQuota } from '../src/core/quota/claude.js';
import { DEFAULTS, mergeSettings } from '../src/core/settings.js';
import { buildSnapshot } from '../src/core/snapshot.js';
import { claudeSessions } from '../src/core/sources/claude.js';
import { Store } from '../src/core/store.js';
import { Syncer, usageRow } from '../src/core/sync.js';

const row = (extra = {}) => ({ client: 'claude', session: 's1', model: 'opus', input: 10, output: 5, cacheRead: 80, cacheWrite: 5, cost: 0.5, messages: 2, ...extra });
const tempDir = () => mkdtempSync(path.join(os.tmpdir(), 'tokstrata-'));

describe('名称归并', () => {
  it('同一目录的不同写法得到同一个 key', () => {
    const forms = ['E:\\Blog', 'e:/Blog', 'E:/Blog/', 'file:///e%3A/Blog', 'E:\\Blog\\.claude\\worktrees\\fix-1'];
    assert.deepEqual([...new Set(forms.map((f) => projectOf(f).key))], ['e:/blog']);
    assert.equal(projectOf('e:/Blog').path, 'E:/Blog');
  });
  it('区分大小写的系统路径不会被合并', () => {
    assert.notEqual(projectOf('/home/me/App', '/home/me').key, projectOf('/home/me/app', '/home/me').key);
  });
  it('重名和太短的目录带上上一级', () => {
    const names = nameProjects(['D:/a/web', 'D:/b/web', 'E:/codex/1', 'E:/blog', ''].map((p) => projectOf(p)));
    assert.deepEqual(names.map((n) => n.kind ?? n.name), ['a/web', 'b/web', 'codex/1', 'blog', 'unknown']);
  });
  it('合并 Antigravity 的各种来源和 Gemini 的档位后缀', () => {
    assert.equal(toolId('antigravity, antigravity-extension'), 'antigravity');
    assert.equal(modelId('gemini-4-hydrogen-tiered-high'), 'gemini-4-hydrogen');
    assert.equal(modelId('claude-opus-5-6'), 'claude-opus-5-6');
  });
});

describe('数据库', () => {
  it('源日志被清理后保留已有历史', () => {
    const store = new Store(':memory:');
    store.putUsage('2026-12-01', [row(), row({ session: 's2' })]);
    store.putUsage('2026-12-01', [row()]);
    assert.equal(store.usage().length, 2);
  });
  it('重复写入同一天是覆盖，不会累加', () => {
    const store = new Store(':memory:');
    for (let i = 0; i < 2; i++) store.putUsage('2026-12-01', [row()]);
    assert.equal(store.usage()[0].input, 10);
  });
  it('写到一半出错会整体回滚', () => {
    const store = new Store(':memory:');
    store.putUsage('2026-12-01', [row()]);
    assert.throws(() => store.putUsage('2026-12-01', [row({ input: 999 }), row({ session: 's2', model: null })]));
    assert.equal(store.usage()[0].input, 10);
  });
});

describe('同步', () => {
  const now = Date.UTC(2026, 11, 23, 17);
  const zone = 'America/Los_Angeles';
  const tokens = (n) => ({ input: n, output: 0, cacheRead: 0, cacheWrite: 0 });
  function fake(days) {
    const calls = [];
    return {
      calls,
      graph: async () => Object.entries(days).map(([date, n]) => ({ date, clients: [{ client: 'claude', modelId: 'opus', tokens: tokens(n), cost: 1, messages: 1 }] })),
      day: async (day) => { calls.push(day); return [{ client: 'claude', sessionId: `s-${day}`, model: 'opus', ...tokens(days[day]), cost: 1, messageCount: 1 }]; },
      hours: async () => []
    };
  }
  const make = (store, tokscale, extra) => new Syncer({ store, tokscale, zone, now: () => now, concurrency: 1, describe: (list) => list.map((s) => ({ ...s, title: 't', project: 'E:/x' })), ...extra });

  it('先给总览，再从新到旧补明细', async () => {
    const store = new Store(':memory:');
    const tokscale = fake({ '2026-12-21': 100, '2026-12-22': 200, '2026-12-23': 300 });
    const seen = [];
    await make(store, tokscale, { onChange: () => seen.push(store.usage().filter((r) => r.session).length) }).refresh();
    assert.equal(seen[0], 0);
    assert.deepEqual(tokscale.calls, ['2026-12-23', '2026-12-22', '2026-12-21']);
    assert.equal(store.usage().every((r) => r.session && r.title === 't'), true);
  });
  it('没变化的日子不重扫，变多的才重扫', async () => {
    const store = new Store(':memory:');
    const days = { '2026-12-22': 200, '2026-12-23': 300 };
    await make(store, fake(days)).refresh();
    const again = fake({ ...days, '2026-12-23': 350 });
    await make(store, again).refresh();
    assert.deepEqual(again.calls, ['2026-12-23']);
    assert.equal(store.usage().at(-1).input, 350);
  });
  it('同时触发两次刷新只扫描一次', async () => {
    const tokscale = fake({ '2026-12-23': 300 });
    const syncer = make(new Store(':memory:'), tokscale);
    await Promise.all([syncer.refresh(), syncer.refresh()]);
    assert.equal(tokscale.calls.length, 1);
  });
  it('联网更新价格失败时改用本地价格', async () => {
    const tokscale = fake({ '2026-12-23': 300 });
    tokscale.refreshPricing = async () => { throw new Error('offline'); };
    const store = new Store(':memory:');
    await make(store, tokscale).refresh();
    assert.equal(store.usage().length, 1);
    assert.equal(store.getMeta('pricedAt'), null);
  });
  it('同一工具的多个来源放在一次查询里，避免重复计算', async () => {
    const store = new Store(':memory:');
    const tokscale = fake({});
    const queries = [];
    tokscale.graph = async () => [{ date: '2026-12-22', clients: ['antigravity', 'antigravity-extension', 'claude'].map((client) => ({ client, modelId: 'm', tokens: tokens(5), cost: 0, messages: 1 })) }];
    tokscale.hours = async (clients) => { queries.push(clients); return [{ hour: '2026-12-22 05:00', input: 10, output: 0, cacheRead: 0, cacheWrite: 0, cost: 1 }]; };
    // 旧算法存下来的数是重复的，算法换了要重建，不能因为旧的更大就留着。
    store.db.exec("INSERT INTO hours (day, hour, client, tokens, cost) VALUES ('2026-12-22', 5, 'antigravity-extension', 999, 9)");
    store.setMeta('hoursVersion', '1');
    await make(store, tokscale).refresh();
    assert.deepEqual(queries.sort(), ['antigravity,antigravity-extension', 'claude']);
    assert.deepEqual(store.hours().map((r) => [r.client, r.tokens]), [['antigravity', 10], ['claude', 10]]);
  });
  it('小时数据从最早缺的那天补起，不缺就不查', async () => {
    const store = new Store(':memory:');
    const days = { '2026-12-20': 100 };
    const since = [];
    const run = async () => {
      const tokscale = fake(days);
      tokscale.hours = async (_clients, from) => { since.push(from); return Object.entries(days).filter(([day]) => day >= from).map(([day, n]) => ({ hour: `${day} 05:00`, ...tokens(n), cost: 1 })); };
      await make(store, tokscale).refresh();
    };
    await run();
    // 隔几天没开程序。
    Object.assign(days, { '2026-12-21': 200, '2026-12-23': 300 });
    await run();
    await run();
    assert.deepEqual(since, ['2026-12-20', '2026-12-21']);
    assert.deepEqual(store.hours().map((r) => r.tokens), [100, 200, 300]);
  });
  it('两种查询的字段统一成同一种行', () => {
    assert.deepEqual(usageRow({ client: 'c', modelId: 'm', tokens: tokens(3), cost: 1, messages: 2 }), usageRow({ client: 'c', model: 'm', ...tokens(3), cost: 1, messageCount: 2 }));
  });
});

describe('快照', () => {
  it('同一会话的不同来源合并，费用和 token 相加', () => {
    const store = new Store(':memory:');
    store.putUsage('2026-12-01', [row({ client: 'antigravity' }), row({ client: 'antigravity-extension' })]);
    store.putSessions([{ client: 'antigravity', id: 's1', title: '标题', project: 'E:\\Blog' }, { client: 'antigravity-extension', id: 's1', title: '标题', project: 'file:///e%3A/Blog' }]);
    const snapshot = buildSnapshot(store, { now: 0 });
    assert.equal(snapshot.rows.length, 1);
    assert.deepEqual(snapshot.rows[0].slice(5), [20, 10, 160, 10, 1, 4]);
    assert.deepEqual(snapshot.projects, [{ kind: null, name: 'Blog', path: 'E:/Blog', forms: 2 }]);
  });
  it('空数据库也能生成快照', () => {
    const snapshot = buildSnapshot(new Store(':memory:'));
    assert.equal(snapshot.base, null);
    assert.deepEqual(snapshot.rows, []);
  });
});

describe('按时区分开存', () => {
  it('不同时区用不同目录，正负偏移不会混在一起', () => {
    const files = ['Asia/Shanghai', 'America/Los_Angeles', 'Etc/GMT+8', 'Etc/GMT-8'].map((zone) => zonePaths('/data', zone).database);
    assert.equal(new Set(files).size, 4);
  });
  it('打开时区后的第一条 tokscale 命令必须是固定时区', async () => {
    const calls = [];
    const commands = [];
    const run = async (_binary, args) => { commands.push(args); calls.push(args[0] === 'config' ? args.join(' ') : args[0]); return '{}'; };
    const { store, refresh } = openZone(tempDir(), 'Asia/Shanghai', { cursor: [], grokLog: '', tokscale: { binary: 'b', run } });
    await refresh();
    await refresh();
    store.close();
    // 第一次用时，拿到价格后要重查一次总览，所以是两次 graph。
    assert.deepEqual(calls, ['config set timezone Asia/Shanghai', 'pricing', 'graph', 'graph', 'graph']);
    // 不带 --offline 时，tokscale 会读取 Cursor 等程序的登录信息去联网同步。
    assert.ok(commands.filter(([name]) => !['config', 'pricing'].includes(name)).every((args) => args.includes('--offline')));
  });
  it('只跑一次的脚本会等价格更新完，再核对一遍费用', async () => {
    const now = Date.UTC(2026, 11, 23, 17);
    let cost = 0;
    const usage = { client: 'claude', model: 'm', modelId: 'm', input: 10, output: 0, cacheRead: 0, cacheWrite: 0 };
    const run = async (_binary, [name]) => {
      if (name === 'pricing') { await new Promise((resolve) => { setTimeout(resolve, 20); }); cost = 5; }
      if (name === 'graph') return JSON.stringify({ contributions: [{ date: '2026-12-22', clients: [{ ...usage, tokens: usage, cost, messages: 1 }] }] });
      return JSON.stringify({ entries: [name === 'hourly' ? { ...usage, hour: '2026-12-22 09:00', cost } : { ...usage, sessionId: 's', cost, messageCount: 1 }] });
    };
    const { store, refresh, settle } = openZone(tempDir(), 'UTC', { cursor: [], grokLog: '', tokscale: { binary: 'b', run }, now: () => now, describe: () => [] });
    // 不是第一次用，价格过期了，这次在后台更新。
    for (const key of ['pricedAt', 'pricesChecked']) store.setMeta(key, now - 25 * 3_600_000);
    await refresh();
    assert.equal(store.usage()[0].cost, 0);
    await settle();
    assert.deepEqual([store.usage()[0].cost, store.hours()[0].cost], [5, 5]);
    store.close();
  });
  it('复制缓存支持中文路径，不覆盖已有文件', () => {
    const [from, to] = [path.join(tempDir(), '来源'), path.join(tempDir(), '目标')];
    mkdirSync(path.join(from, '子目录'), { recursive: true });
    mkdirSync(to);
    writeFileSync(path.join(from, 'a'), '新');
    writeFileSync(path.join(from, '子目录', 'b'), 'b');
    writeFileSync(path.join(to, 'a'), '旧');
    assert.equal(copyMissing(from, to), 1);
    assert.equal(readFileSync(path.join(to, 'a'), 'utf8'), '旧');
    assert.equal(copyMissing(path.join(from, '不存在'), to), 0);
  });
});

describe('Claude 会话信息', () => {
  it('读最后一次改的标题和工作目录', () => {
    const home = tempDir();
    const dir = path.join(home, '.claude', 'projects', 'p');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'abc.jsonl'), [
      { type: 'user', cwd: 'E:\\博客', message: '"type":"x"' }, { type: 'ai-title', aiTitle: '自动标题' },
      { type: 'custom-title', customTitle: '旧标题' }, { type: 'custom-title', customTitle: '新标题' }
    ].map((o) => JSON.stringify(o)).join('\n'), 'utf8');
    assert.deepEqual(claudeSessions(['abc', '不存在'], { home, env: {} }), [{ id: 'abc', title: '新标题', project: 'E:\\博客' }, { id: '不存在' }]);
  });
});

describe('额度', () => {
  const end = Date.UTC(2026, 11, 23, 17, 40);
  const body = { five_hour: { utilization: 36.4, resets_at: new Date(end).toISOString() }, seven_day: { utilization: null, resets_at: null } };
  function login(extra) {
    const home = tempDir();
    mkdirSync(path.join(home, '.claude'));
    writeFileSync(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'test-token', ...extra } }), 'utf8');
    return home;
  }

  it('换算窗口起止时间，缺数据的窗口不显示', () => {
    assert.deepEqual(parseClaudeUsage(body), [{ id: 'claude-5h', tool: 'claude', kind: '5h', group: null, used: 36, start: end - 5 * 3_600_000, end }]);
    assert.deepEqual(parseClaudeUsage(null), []);
  });
  it('没登录和登录过期都不发请求', async () => {
    const fetch = () => assert.fail('不应该发请求');
    assert.equal((await readClaudeQuota({ home: tempDir(), env: {}, fetch })).status, 'no-login');
    assert.equal((await readClaudeQuota({ home: login({ expiresAt: 1 }), env: {}, fetch, now: 2 })).status, 'expired');
  });
  it('令牌只发给 Anthropic，也不出现在返回值里', async () => {
    let url;
    const result = await readClaudeQuota({ home: login(), env: {}, fetch: async (target) => { url = target; return Response.json(body); } });
    assert.equal(new URL(url).host, 'api.anthropic.com');
    assert.equal(result.status, 'ok');
    assert.doesNotMatch(JSON.stringify(result), /test-token/);
  });
  it('被限流时按对方说的时间停，没说就停 15 分钟', async () => {
    const wait = async (headers) => (await readClaudeQuota({ home: login(), env: {}, fetch: async () => new Response('', { status: 429, headers }) })).wait / 60_000;
    assert.deepEqual([await wait({}), await wait({ 'retry-after': '1200' }), await wait({ 'retry-after': '3' }), await wait({ 'retry-after': '999999' })], [15, 20, 5, 60]);
  });
  it('断网时返回 error，不抛异常', async () => {
    assert.deepEqual(await readClaudeQuota({ home: login(), env: {}, fetch: async () => { throw new Error('offline'); } }), { status: 'error', windows: [] });
  });
  it('每一档只提醒一次，重置后重新计', () => {
    const sent = new Set();
    const at = (used, reset = 1000) => dueAlerts([{ id: 'a', used, end: reset }], sent, 0).length;
    assert.deepEqual([at(79), at(80), at(85), at(96), at(99), at(81, 2000)], [0, 1, 0, 1, 0, 1]);
  });
});

describe('Codex 额度', () => {
  const line = (used, at, limit = 'codex') => JSON.stringify({ timestamp: new Date(at).toISOString(), payload: { rate_limits: { limit_id: limit, primary: { used_percent: used, window_minutes: 300, resets_at: 20_000 }, secondary: { used_percent: 22, window_minutes: 10080, resets_at: 700_000 } } } });

  it('取最后一条主额度，跳过别的额度、正文里的同名文字和没写完的行', () => {
    const text = [line(3, 1000), line(7, 2000), line(99, 3000, 'other'), '{"text":"看 \\"rate_limits\\":{ 这里"}', line(50, 4000).slice(0, 60)].join('\n');
    const { asOf, windows } = lastRateLimits(text);
    assert.equal(asOf, 2000);
    assert.deepEqual(windows.map((w) => [w.id, w.used, w.end]), [['codex-5h', 7, 20_000_000], ['codex-7d', 22, 700_000_000]]);
    assert.equal(lastRateLimits('没有记录'), null);
  });
  it('能读压缩过的日志，没有日志时返回空', () => {
    const home = tempDir();
    const dir = path.join(home, '.codex', 'sessions', '2026', '11');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'rollout-a.jsonl.zst'), zstdCompressSync(Buffer.from(line(5, 1000))));
    assert.equal(new CodexQuota({ home, env: {} }).read().windows[0].used, 5);
    assert.equal(new CodexQuota({ home: tempDir(), env: {} }).read(), null);
  });
});

describe('Antigravity 额度', () => {
  const bucket = (window, left, reset) => ({ window, remaining_fraction: left, reset_time: reset });
  const report = (extra) => JSON.stringify({ status: 'SUCCESS', num_turns: 0, conversation_id: '', command: { data: { groups: [
    { name: 'Gemini Models', buckets: [bucket('weekly', 0.79, '2026-12-27T06:28:22Z'), bucket('5h', 0.8, '2026-12-23T18:07:12Z')] },
    { name: 'Claude and GPT models', buckets: [bucket('5h', 1, '1970-01-01T00:00:00Z')] }] } }, ...extra });

  it('旧版本会把命令当成提问，所以不调用', async () => {
    assert.deepEqual([usageArgs('1.1.10'), usageArgs('1.0.99'), usageArgs('nightly')], [null, null, null]);
    assert.equal(usageArgs('1.4.7')[0], '-p');
    assert.deepEqual(usageArgs('1.5.22\n'), ['usage', '--json']);
    const calls = [];
    const result = await readAntigravityQuota({ find: () => 'agy', run: async (_file, args) => { calls.push(args); return '1.1.10'; } });
    assert.deepEqual([result.status, calls], ['old', [['--version']]]);
  });
  it('换算剩余比例，去掉没用过的窗口，5 小时排在每周前面', () => {
    assert.deepEqual(parseAgyUsage(report()).map((w) => [w.id, w.used]), [['antigravity-gemini-5h', 20], ['antigravity-gemini-7d', 21]]);
    assert.deepEqual(parseAgyUsage(report({ num_turns: 1 })), []);
  });
  it('网络挂住时最多试三次，成功就停', async () => {
    let calls = 0;
    const flaky = (failures) => async (_file, args) => { if (args[0] === '--version') return '1.4.7'; if (++calls <= failures) throw new Error('超时'); return report(); };
    assert.equal((await readAntigravityQuota({ find: () => 'agy', run: flaky(2) })).windows.length, 2);
    assert.equal(calls, 3);
    calls = 0;
    assert.equal((await readAntigravityQuota({ find: () => 'agy', run: flaky(9) })).status, 'error');
    assert.equal(calls, 3);
  });
  it('没装和出错时给出状态，不抛异常', async () => {
    assert.equal((await readAntigravityQuota({ find: () => null })).status, 'missing');
    assert.equal((await readAntigravityQuota({ find: () => 'agy', run: async () => { throw new Error('超时'); } })).status, 'error');
  });
  it('只找真正的程序，不会选中同名的 cmd 脚本', () => {
    const seen = [];
    findAgy({ platform: 'win32', env: { PATH: '' }, home: 'C:/Users/me', exists: (file) => { seen.push(path.basename(file)); return false; } });
    assert.deepEqual([...new Set(seen)], ['agy.exe']);
  });
});

describe('聊天归到哪个文件夹', () => {
  const temp = 'C:\\Users\\me\\AppData\\Local\\Claude-Data\\x\\scratch-workspaces\\y\\scratch-2026-01-01-1';
  const folder = (...cwds) => {
    const home = tempDir();
    const dir = path.join(home, '.claude', 'projects', 'p');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 's.jsonl'), cwds.map((cwd) => JSON.stringify({ type: 'user', cwd })).join('\n'));
    return claudeSessions(['s'], { home, env: {} })[0].project;
  };

  it('从临时目录移到真实文件夹后，按移到的文件夹算', () => {
    assert.equal(folder(temp, temp, 'D:\\博客', 'D:\\博客\\src'), 'D:\\博客');
  });
  it('一直在真实文件夹里的，按最早的算，不受中途切换目录影响', () => {
    assert.equal(folder('D:\\博客', 'D:\\博客\\src', temp), 'D:\\博客');
  });
  it('从头到尾都在临时目录的，仍算无文件夹', () => {
    assert.equal(projectOf(folder(temp, temp)).key, '~scratch');
    assert.equal(folder(), '');
  });
  it('规则变了之后，已有的会话重新归类一次', async () => {
    const store = new Store(':memory:');
    store.putUsage('2026-12-01', [row()]);
    store.putSessions([{ client: 'claude', id: 's1', title: '旧', project: temp }]);
    let described = 0;
    const tokscale = { graph: async () => [], hours: async () => [], day: async () => [] };
    const syncer = new Syncer({ store, tokscale, zone: 'UTC', describe: (list) => { described++; return list.map((s) => ({ ...s, title: '新', project: 'D:/blog' })); } });
    await syncer.refresh();
    await syncer.refresh();
    assert.deepEqual([described, store.usage()[0].project], [1, 'D:/blog']);
  });
});

describe('限制查询频率', () => {
  const minute = 60_000;
  function setup(file = path.join(tempDir(), 'q.json')) {
    const state = { now: 1000 * minute, calls: 0, next: { status: 'ok', windows: [{ id: 'a', end: 2000 * minute }] } };
    const quota = new PolledQuota({ file, now: () => state.now, read: async () => { state.calls++; return state.next; } });
    return { state, quota, file };
  }

  it('自动刷新 30 分钟一次，手动刷新最快 2 分钟一次', async () => {
    const { state, quota } = setup();
    for (const [advance, manual] of [[0, false], [5, false], [0, true], [1, true], [31, false]]) {
      state.now += advance * minute;
      await quota.refresh({ manual });
    }
    assert.equal(state.calls, 3);
  });
  it('失败时继续用上次的结果，窗口过期后才显示失败', async () => {
    const { state, quota } = setup();
    await quota.refresh();
    state.next = { status: 'error', windows: [] };
    state.now += 31 * minute;
    assert.equal((await quota.refresh()).windows.length, 1);
    state.now += 2000 * minute;
    assert.equal((await quota.refresh()).status, 'error');
  });
  it('从开始查的时候算间隔，查得慢也不会错过下一次', async () => {
    let now = 1e9;
    let calls = 0;
    const quota = new PolledQuota({ now: () => now, every: 5 * minute, read: async () => { calls++; now += 2000; return { status: 'ok', windows: [] }; } });
    for (let i = 0; i <= 12; i++) { now = 1e9 + i * 5 * minute + i; await quota.refresh(); }
    assert.equal(calls, 13);
  });
  it('失败后 5 分钟就重试，不用等半小时', async () => {
    const { state, quota } = setup();
    state.next = { status: 'error', windows: [] };
    await quota.refresh();
    for (const advance of [4, 2]) { state.now += advance * minute; await quota.refresh(); }
    assert.equal(state.calls, 2);
  });
  it('重新打开程序时先显示存下来的结果，不马上再查', async () => {
    const first = setup();
    await first.quota.refresh();
    const second = setup(first.file);
    assert.equal(second.quota.value.windows[0].id, 'a');
    await second.quota.refresh();
    assert.equal(second.state.calls, 0);
  });
  it('没登录时没有真的去查，登录后马上能查到', async () => {
    const { state, quota } = setup(null);
    state.next = { status: 'no-login', windows: [], asked: false };
    assert.equal((await quota.refresh()).status, 'no-login');
    state.next = { status: 'ok', windows: [{ id: 'a', end: 2000 * minute }] };
    assert.equal((await quota.refresh()).status, 'ok');
  });
  it('被限流后，手动刷新也要等到对方说的时间，这期间继续用上次的结果', async () => {
    const { state, quota } = setup(null);
    await quota.refresh();
    state.next = { status: 'error', windows: [], wait: 20 * minute };
    state.now += 31 * minute;
    assert.equal((await quota.refresh()).windows.length, 1);
    state.next = { status: 'ok', windows: [{ id: 'b', end: 2000 * minute }] };
    state.now += 19 * minute;
    assert.equal((await quota.refresh({ manual: true })).windows[0].id, 'a');
    state.now += 2 * minute;
    assert.equal((await quota.refresh({ manual: true })).windows[0].id, 'b');
  });
  it('同时触发多次只查一次', async () => {
    const { state, quota } = setup();
    await Promise.all([quota.refresh(), quota.refresh({ manual: true })]);
    assert.equal(state.calls, 1);
  });
});

describe('推算 5 小时窗口', () => {
  const at = (hour, minute, second = 0) => Date.UTC(2026, 11, 23, hour, minute, second);
  const hhmm = (window) => window && [window.start, window.end].map((t) => new Date(t).toISOString().slice(11, 16));

  it('从首条消息起算，按 10 分钟取整', () => {
    assert.deepEqual(hhmm(currentWindow([at(12, 41, 11), at(16, 0)], at(16, 42))), ['12:40', '17:40']);
  });
  it('窗口结束后的下一条消息才开始新窗口', () => {
    const times = [at(7, 20, 37), at(12, 19), at(12, 41, 11)];
    assert.deepEqual(hhmm(currentWindow(times, at(13, 0))), ['12:40', '17:40']);
    assert.equal(currentWindow(times, at(17, 40)), null);
    assert.equal(currentWindow([], at(13, 0)), null);
  });
  it('只读新增内容，写了一半的行留到下次，忽略助手消息', () => {
    const home = tempDir();
    const dir = path.join(home, '.claude', 'projects', 'p');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 's.jsonl');
    const now = Date.now();
    const line = (type, ago) => JSON.stringify({ type, timestamp: new Date(now - ago * 60_000).toISOString() });
    writeFileSync(file, `${line('assistant', 200)}\n${line('user', 100)}\n`);
    const reader = new ClaudeWindow({ home, env: {} });
    const first = reader.read(now);
    assert.equal(first.start, Math.floor((now - 100 * 60_000) / 600_000) * 600_000);
    const extra = line('user', 1);
    appendFileSync(file, extra.slice(0, 20));
    reader.read(now);
    appendFileSync(file, `${extra.slice(20)}\n`);
    reader.read(now);
    assert.equal([...reader.files.values()][0].times.length, 2);
  });
});

it('设置只接受认识的键和合法的值', () => {
  assert.deepEqual(mergeSettings({}, { theme: 'pink', refreshMinutes: 0, claudeQuota: true, extra: 1, language: 'xx', zone: '+08:00' }), { ...DEFAULTS, claudeQuota: true });
  const { language, zone } = mergeSettings({}, { language: 'en', zone: 'Asia/Shanghai' });
  assert.deepEqual([language, zone], ['en', 'Asia/Shanghai']);
});
