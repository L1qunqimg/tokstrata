// 统计口径：哪些 token 算进来、哪些名字算同一个模型、哪些会话算同一件事。
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { modelId } from '../src/core/normalize.js';
import { buildSnapshot } from '../src/core/snapshot.js';
import { codexSessions } from '../src/core/sources/codex.js';
import { workbuddySessions } from '../src/core/sources/workbuddy.js';
import { Store } from '../src/core/store.js';
import { Syncer, usageRow } from '../src/core/sync.js';
import { parseRules } from '../src/shared/model-rules.js';

const row = (extra = {}) => ({ client: 'claude', session: 's1', model: 'opus', input: 10, output: 5, cacheRead: 80, cacheWrite: 5, cost: 0.5, messages: 2, ...extra });
const tempDir = () => mkdtempSync(path.join(os.tmpdir(), 'tokstrata-'));

describe('思考 token', () => {
  const usage = (n, reasoning) => ({ client: 'codex', sessionId: 's', model: 'm', input: n, output: 0, cacheRead: 0, cacheWrite: 0, reasoning, cost: 0, messageCount: 1 });
  const day = '2026-12-20';
  const fake = (entries, calls = []) => ({
    calls,
    graph: async () => [{ date: day, clients: [{ client: 'codex', modelId: 'm', tokens: usage(100, 20), cost: 0, messages: 1 }] }],
    day: async (which) => { calls.push(which); return entries; },
    hours: async () => []
  });
  const sync = (store, tokscale) => new Syncer({ store, tokscale, zone: 'UTC', now: () => Date.UTC(2026, 11, 23), describe: () => [] }).refresh();

  it('tokscale 单独列出的思考 token 算进输出', () => {
    assert.equal(usageRow({ client: 'codex', model: 'm', output: 100, reasoning: 40 }).output, 140);
    assert.equal(usageRow({ client: 'claude', modelId: 'm', tokens: { output: 100 } }).output, 100);
  });
  it('旧版本存下来的日子自动重算一次，期间不丢会话明细', async () => {
    const store = new Store(':memory:');
    store.replaceDay(day, [row({ client: 'codex', session: 's', model: 'm', input: 100, output: 0, cacheRead: 0, cacheWrite: 0 })], { detailed: true, sourceTokens: 120 });
    const tokscale = fake([usage(100, 20)]);
    let during = null;
    tokscale.hours = async () => { during = store.usage().map((r) => r.session); return []; };
    await sync(store, tokscale);
    assert.deepEqual(during, ['s']);
    assert.equal(store.usage()[0].output, 20);
    await sync(store, tokscale);
    assert.deepEqual(tokscale.calls, [day]);
  });
  it('源日志已经清理掉大半的日子保留旧数据，也不会每次刷新都重查', async () => {
    const store = new Store(':memory:');
    store.replaceDay(day, [row({ input: 900 })], { detailed: true, sourceTokens: 990 });
    const tokscale = fake([usage(100, 20)]);
    for (let i = 0; i < 3; i++) await sync(store, tokscale);
    assert.equal(store.usage()[0].input, 900);
    assert.deepEqual(tokscale.calls, [day]);
  });
});

it('重建小时数据时，只换掉重新算出来的日子', () => {
  const store = new Store(':memory:');
  const hour = (day, tokens) => ({ day, hour: 5, tool: 'claude', tokens, cost: 0 });
  store.putHours([hour('2026-10-01', 7), hour('2026-12-01', 99)]);
  store.putHours([hour('2026-12-01', 50)], { replaceAll: true });
  assert.deepEqual(store.hours().map((r) => [r.day, r.tokens]), [['2026-10-01', 7], ['2026-12-01', 50]]);
});

describe('模型合并', () => {
  it('Gemini 档位的全称和缩写都去掉，别家的名字不动', () => {
    const forms = ['', '-n', '-h', '-p', '-tiered', '-high', '-tiered-low'].map((level) => modelId(`gemini-3.8-flash${level}`));
    assert.deepEqual([...new Set(forms)], ['gemini-3.8-flash']);
    assert.deepEqual(['gpt-6-sol-h', 'step-5-preview', 'gemini-3.1-pro'].map((name) => modelId(name)), ['gpt-6-sol-h', 'step-5-preview', 'gemini-3.1-pro']);
  });
  it('自定义规则支持通配符，不分大小写，先写的优先', () => {
    const { rules, invalid } = parseRules('gpt-5.6-* = GPT 5.6\n\ngpt-* = 其他 GPT\nauto=Cursor 自动');
    assert.deepEqual(invalid, []);
    assert.deepEqual(['GPT-5.6-sol', 'gpt-6-sol', 'auto', 'autos'].map((name) => modelId(name, rules)), ['GPT 5.6', '其他 GPT', 'Cursor 自动', 'autos']);
  });
  it('对合并后的名字写规则，各个档位一起跟着走', () => {
    const { rules } = parseRules('gemini-3.8-flash = Flash');
    assert.deepEqual(['gemini-3.8-flash', 'gemini-3.8-flash-n'].map((name) => modelId(name, rules)), ['Flash', 'Flash']);
  });
  it('名字里的点和括号按原样匹配，写错的行报出行号', () => {
    const { rules, invalid } = parseRules('a.b(1) = x\n没有等号\n= y\nz =');
    assert.equal(modelId('a.b(1)', rules), 'x');
    assert.equal(modelId('aXb(1)', rules), 'aXb(1)');
    assert.deepEqual(invalid, [2, 3, 4]);
  });
  it('快照按规则合并用量，并记下合并了哪些原名', () => {
    const store = new Store(':memory:');
    store.replaceDay('2026-12-01', [row({ model: 'gemini-3.8-flash' }), row({ model: 'gemini-3.8-flash-n' }), row({ model: 'opus' })], { detailed: true, sourceTokens: 300 });
    const snapshot = buildSnapshot(store, { now: 0, modelRules: 'opus = Opus' });
    assert.deepEqual(snapshot.models, [{ name: 'gemini-3.8-flash', forms: ['gemini-3.8-flash', 'gemini-3.8-flash-n'] }, { name: 'Opus', forms: ['opus'] }]);
    assert.deepEqual(snapshot.rows.map((r) => [r[2], r[5]]), [[0, 20], [1, 10]]);
  });
});

describe('Codex 子代理', () => {
  const [main, child, review] = ['11111111-1111-7111-8111-111111111111', '22222222-2222-7222-8222-222222222222', '33333333-3333-7333-8333-333333333333'];
  const rollout = (id) => `rollout-2026-11-08T12-33-10-${id}`;
  function codexHome() {
    const home = tempDir();
    const root = path.join(home, '.codex');
    mkdirSync(root);
    const db = new DatabaseSync(path.join(root, 'state_5.sqlite'));
    db.exec('CREATE TABLE threads (id TEXT, rollout_path TEXT, source TEXT, cwd TEXT, title TEXT, agent_nickname TEXT)');
    const put = db.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?)');
    put.run(main, `C:\\x\\${rollout(main)}.jsonl.zst`, 'vscode', '\\\\?\\D:\\blog', '写首页', null);
    put.run(child, `C:\\x\\${rollout(child)}.jsonl`, JSON.stringify({ subagent: { thread_spawn: { parent_thread_id: main, depth: 1 } } }), 'D:\\blog', '', 'Hooke');
    put.run(review, `C:\\x\\${rollout(review)}.jsonl`, JSON.stringify({ subagent: 'review' }), 'D:\\blog', '审查', null);
    db.close();
    return home;
  }

  it('用昵称当标题，并指出主会话；同一会话的续写文件也归到主会话', () => {
    const found = codexSessions([rollout(main), rollout(child), rollout(review), `${rollout(main)}_${review}`], { home: codexHome(), env: {} });
    assert.deepEqual(found.map((s) => [s.title, s.parent ?? '']), [['写首页', ''], ['Hooke', rollout(main)], ['审查', ''], ['写首页', rollout(main)]]);
    assert.equal(found[0].project, 'D:\\blog');
  });
  it('快照里多层子代理都指向最上面的主会话，主会话不在时自己独立', () => {
    const store = new Store(':memory:');
    const names = ['a', 'b', 'c', 'd'];
    store.replaceDay('2026-12-01', names.map((session) => row({ client: 'codex', session })), { detailed: true, sourceTokens: 400 });
    store.putSessions([['a', ''], ['b', 'a'], ['c', 'b'], ['d', '已经没有了']].map(([id, parent]) => ({ client: 'codex', id, title: id, project: '', parent })));
    const { sessions } = buildSnapshot(store, { now: 0 });
    assert.deepEqual(sessions.map((s) => [s.id, s.root]), [['a', -1], ['b', 0], ['c', 0], ['d', -1]]);
  });
  it('互相指向对方的坏数据不会死循环', () => {
    const store = new Store(':memory:');
    store.replaceDay('2026-12-01', ['a', 'b'].map((session) => row({ client: 'codex', session })), { detailed: true, sourceTokens: 200 });
    store.putSessions([['a', 'b'], ['b', 'a']].map(([id, parent]) => ({ client: 'codex', id, title: id, project: '', parent })));
    assert.equal(buildSnapshot(store, { now: 0 }).sessions.length, 2);
  });
  it('0.1.0 建的数据库能直接打开，原来的标题还在', () => {
    const file = path.join(tempDir(), 'usage.sqlite');
    const old = new DatabaseSync(file);
    old.exec("CREATE TABLE sessions (client TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, project TEXT NOT NULL, PRIMARY KEY (client, id)) WITHOUT ROWID; INSERT INTO sessions VALUES ('claude', 's1', '旧标题', 'D:/blog')");
    old.close();
    const store = new Store(file);
    store.replaceDay('2026-12-01', [row()], { detailed: true, sourceTokens: 100 });
    assert.deepEqual([store.usage()[0].title, store.usage()[0].parent], ['旧标题', '']);
    store.close();
    new Store(file).close();
  });
});

it('WorkBuddy 的标题优先用自己改过的，没装时不报错', () => {
  const home = tempDir();
  mkdirSync(path.join(home, '.workbuddy'));
  const db = new DatabaseSync(path.join(home, '.workbuddy', 'workbuddy.db'));
  db.exec("CREATE TABLE sessions (id TEXT, cwd TEXT, title TEXT, custom_title TEXT); INSERT INTO sessions VALUES ('a', 'D:/blog', '自动标题', '我的标题'), ('b', 'D:/api', '自动标题', NULL)");
  db.close();
  assert.deepEqual(workbuddySessions(['a', 'b', 'c'], { home }), [{ id: 'a', title: '我的标题', project: 'D:/blog' }, { id: 'b', title: '自动标题', project: 'D:/api' }, { id: 'c' }]);
  assert.deepEqual(workbuddySessions(['a'], { home: tempDir() }), [{ id: 'a' }]);
  writeFileSync(path.join(home, '.workbuddy', 'workbuddy.db'), '坏文件');
  assert.deepEqual(workbuddySessions(['a'], { home }), [{ id: 'a' }]);
});
