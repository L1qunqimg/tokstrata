// 导入旧数据、订阅回本、托盘文字、设置项。
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { importData } from '../src/core/import.js';
import { PROJECT_ROOT, zonePaths } from '../src/core/paths.js';
import { limitLines } from '../src/core/quota/brief.js';
import { mergeSettings } from '../src/core/settings.js';
import { Store } from '../src/core/store.js';
import { COL, Data } from '../src/renderer/data.js';
import { payback } from '../src/renderer/plans.js';
import { setLanguage } from '../src/shared/i18n/index.js';

const row = (extra = {}) => ({ client: 'claude', session: 's1', model: 'opus', input: 10, output: 5, cacheRead: 80, cacheWrite: 5, cost: 0.5, messages: 2, ...extra });
const tempDir = () => mkdtempSync(path.join(os.tmpdir(), 'tokstrata-'));
const zone = 'Asia/Shanghai';

describe('导入旧数据', () => {
  function folder(days, titles = {}) {
    const dir = tempDir();
    const store = new Store(zonePaths(dir, zone).database);
    for (const [day, input] of Object.entries(days)) {
      store.putUsage(day, [row({ input })]);
      store.putHours(day, 'claude', [{ hour: 9, tokens: input, cost: 0 }]);
    }
    store.putSessions(Object.entries(titles).map(([id, title]) => ({ client: 'claude', id, title, project: 'D:/blog' })));
    store.close();
    return dir;
  }
  const read = (dir, work) => { const store = new Store(zonePaths(dir, zone).database); try { return work(store); } finally { store.close(); } };

  it('逐天比较，哪边多留哪边，重复导入不会多算', () => {
    const [old, current] = [folder({ '2026-10-01': 100, '2026-12-01': 500 }, { s1: '旧标题' }), folder({ '2026-12-01': 700, '2026-12-20': 50 })];
    assert.deepEqual(importData(old, current, zone), { days: 1, others: 0, caches: 0 });
    assert.deepEqual(importData(old, current, zone), { days: 0, others: 0, caches: 0 });
    const rows = read(current, (store) => store.usage().map((r) => [r.day, r.input, r.title]));
    assert.deepEqual(rows, [['2026-10-01', 100, '旧标题'], ['2026-12-01', 700, '旧标题'], ['2026-12-20', 50, '旧标题']]);
    assert.deepEqual(read(current, (store) => store.hours().map((r) => r.day)), ['2026-10-01', '2026-12-01', '2026-12-20']);
  });
  it('已有的标题不会被旧标题盖掉', () => {
    const [old, current] = [folder({ '2026-10-01': 100 }, { s1: '旧标题' }), folder({ '2026-12-01': 700 }, { s1: '新标题' })];
    importData(old, current, zone);
    assert.deepEqual([...new Set(read(current, (store) => store.usage().map((r) => r.title)))], ['新标题']);
  });
  it('没用过的时区整个带过来，选到上一级项目目录也认', () => {
    const project = tempDir();
    mkdirSync(path.join(project, 'data'));
    const store = new Store(zonePaths(path.join(project, 'data'), 'UTC').database);
    store.putUsage('2026-10-01', [row()]);
    store.close();
    mkdirSync(path.join(project, 'data', 'imported', 'cursor-cache'), { recursive: true });
    writeFileSync(path.join(project, 'data', 'imported', 'cursor-cache', 'usage.json'), '{}');
    const target = tempDir();
    assert.deepEqual(importData(project, target, zone), { days: 0, others: 1, caches: 1 });
    // 旧缓存要马上放进 tokscale 目录，否则下次同步会少算这部分。
    assert.ok(existsSync(path.join(zonePaths(target, 'UTC').tokscale, 'cursor-cache', 'usage.json')));
    const copy = new Store(zonePaths(target, 'UTC').database);
    assert.equal(copy.usage().length, 1);
    copy.close();
  });
  it('也认 tokscale 的配置目录，只带走用量缓存，不碰登录信息', () => {
    const tokscale = tempDir();
    mkdirSync(path.join(tokscale, 'cursor-cache'));
    writeFileSync(path.join(tokscale, 'cursor-cache', 'usage.json'), '{}');
    writeFileSync(path.join(tokscale, 'cursor-credentials.json'), '不能复制');
    const current = folder({ '2026-12-01': 700 });
    assert.deepEqual(importData(tokscale, current, zone), { days: 0, others: 0, caches: 1 });
    const target = zonePaths(current, zone).tokscale;
    assert.ok(existsSync(path.join(target, 'cursor-cache', 'usage.json')));
    assert.ok(!existsSync(path.join(target, 'cursor-credentials.json')) && !existsSync(path.join(current, 'imported', 'cursor-credentials.json')));
  });
  it('选错目录、选了自己、文件损坏时说清楚原因，原数据不动', () => {
    const current = folder({ '2026-12-01': 700 });
    assert.throws(() => importData(tempDir(), current, zone), { code: 'import-invalid' });
    assert.throws(() => importData(current, current, zone), { code: 'import-same' });
    const broken = tempDir();
    mkdirSync(path.join(broken, 'zones', 'Asia_Shanghai'), { recursive: true });
    writeFileSync(path.join(broken, 'zones', 'Asia_Shanghai', 'usage.sqlite'), '这不是数据库');
    assert.throws(() => importData(broken, current, zone));
    assert.equal(read(current, (store) => store.usage().length), 1);
  });
});

describe('订阅回本', () => {
  const cost = (day, tool, value) => { const r = [day, tool, 0, 0, -1, 0, 0, 0, 0, 0, 1]; r[COL.cost] = value; return r; };
  // 从 11 月 1 日开始，今天是 12 月 23 日，也就是第 52 天。
  const data = new Data({
    base: '2026-11-01', now: Date.UTC(2026, 11, 23, 12), zone: 'UTC', syncedAt: 0, sessions: [], hours: [],
    tools: [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }], models: [{ name: 'm', forms: ['m'] }], projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }],
    rows: [cost(0, 0, 60), cost(35, 0, 40), cost(35, 1, 1000)]
  });
  const none = { tool: null, model: null, project: null };
  const at = (from, to, filters = {}) => ({ from, to, filters: { ...none, ...filters } });

  it('整月正好等于月费，不满一个月按天摊', () => {
    assert.equal(payback(data, at(0, 29), { claude: 30 }).fee.toFixed(6), '30.000000');
    assert.equal(payback(data, at(30, 30), { claude: 31 }).fee.toFixed(6), '1.000000');
  });
  it('只拿填了月费的工具来比，没填的不混进来', () => {
    const { cost: spent, fee, times } = payback(data, at(0, 29), { claude: 30 });
    assert.deepEqual([spent, Math.round(fee), times.toFixed(1)], [60, 30, '2.0']);
  });
  it('从第一次用的那个月开始算，之前的月份不收钱', () => {
    assert.equal(payback(data, at(0, 29), { codex: 20 }), null);
    assert.equal(payback(data, at(0, 52), { codex: 31 }).fee.toFixed(6), '23.000000');
  });
  it('筛了模型或项目时没法拆订阅费，不显示；筛工具时只算那个工具', () => {
    assert.equal(payback(data, at(0, 52, { project: 'unknown' }), { claude: 30 }), null);
    assert.equal(payback(data, at(0, 52, { model: 'm' }), { claude: 30 }), null);
    assert.equal(payback(data, at(30, 52, { tool: 'claude' }), { claude: 31, codex: 31 }).cost, 40);
    assert.equal(payback(data, at(0, 52), {}), null);
  });
});

describe('托盘里的额度', () => {
  const now = Date.UTC(2026, 11, 23, 12);
  const window = (tool, kind, used, group = null, end = now + 1000) => ({ id: `${tool}-${kind}`, tool, kind, group, used, start: 0, end });

  it('每个工具一行，过期的窗口不算', () => {
    const quotas = {
      claude: { status: 'ok', windows: [window('claude', '5h', 42), window('claude', '7d', 37)], estimate: null },
      codex: { asOf: now, windows: [window('codex', '5h', 90, null, now - 1), window('codex', '7d', 63)] },
      antigravity: { status: 'missing', windows: [] }
    };
    assert.deepEqual(limitLines(quotas, now), ['Claude Code：5 小时剩 58%，每周剩 63%', 'Codex：每周剩 37%']);
    setLanguage('en');
    assert.deepEqual(limitLines(quotas, now)[1], 'Codex: Weekly 37% left');
    setLanguage('zh-CN');
  });
  it('Antigravity 的两组额度分开写', () => {
    const quotas = { antigravity: { status: 'ok', windows: [window('antigravity', '5h', 20, 'gemini'), window('antigravity', '5h', 50, 'other')] } };
    assert.deepEqual(limitLines(quotas, now), ['Antigravity Gemini：5 小时剩 80%', 'Antigravity Claude/GPT：5 小时剩 50%']);
  });
});

it('免安装版每次启动解压到自己的文件夹，否则再开一次会删掉正在运行那份的文件', () => {
  assert.equal(JSON.parse(readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8')).build.portable.unpackDirName, true);
});

it('新增的设置也只接受合法的值', () => {
  const ok = mergeSettings({}, { background: true, modelRules: 'a = b', plans: { claude: 100, codex: 20.5 } });
  assert.deepEqual([ok.background, ok.modelRules, ok.plans], [true, 'a = b', { claude: 100, codex: 20.5 }]);
  const bad = mergeSettings({}, { background: 'yes', modelRules: 'x'.repeat(5000), plans: { claude: -1 } });
  assert.deepEqual([bad.background, bad.modelRules, bad.plans], [false, '', {}]);
  for (const plans of [null, [], 5, { claude: '100' }, { claude: Infinity }, { 'a b': 1 }]) assert.deepEqual(mergeSettings({}, { plans }).plans, {});
  assert.deepEqual(mergeSettings({ plans: { claude: 100 } }, { plans: {} }).plans, {});
});
