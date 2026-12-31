// 2026 深度体检回归测试：覆盖历史恢复、SQLite 锁等待、备份与吸收、并发初始化、坏数据容错、转义与跨年/夏令时边界。
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { resolveAsset } from '../src/core/assets.js';
import { GrokBuild } from '../src/core/grok-build.js';
import { mergeHours } from '../src/core/history.js';
import { importData } from '../src/core/import.js';
import { projectOf } from '../src/core/normalize.js';
import { openZone } from '../src/core/open.js';
import { readTranscript } from '../src/core/sources/claude.js';
import { Store } from '../src/core/store.js';
import { antigravityTurns } from '../src/core/turns/antigravity.js';
import { claudeTurns } from '../src/core/turns/claude.js';
import { codexTurns } from '../src/core/turns/codex.js';
import { Timeline } from '../src/core/turns/timeline.js';
import { cell } from '../src/renderer/csv.js';
import { Data } from '../src/renderer/data.js';
import { rhythmGrid, strataSeries } from '../src/renderer/grids.js';
import { cardSvg } from '../src/renderer/panels/card.js';
import { payback } from '../src/renderer/plans.js';
import { quotaPanel } from '../src/renderer/panels/quota.js';
import { presetRange, stepRange } from '../src/renderer/range.js';
import { setLanguage, t } from '../src/shared/i18n/index.js';
import { offsetLabel, wallTime } from '../src/shared/zone.js';
import { FakeLogs, program } from './helpers/fake-logs.js';

const tempDir = () => mkdtempSync(path.join(os.tmpdir(), 'tokstrata-audit-中文-'));
const row = (extra = {}) => ({ client: 'claude', session: 's1', model: 'm', input: 100, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, messages: 1, ...extra });
const none = { tool: null, model: null, project: null };

describe('历史恢复：无会话编号的当天用量', () => {
  it('当天同一小时里少掉一部分又恢复，不会重复计算', async () => {
    const logs = new FakeLogs();
    const origDay = logs.day.bind(logs);
    logs.day = (d) => origDay(d).map((e) => ({ ...e, sessionId: '' }));
    logs.add('cursor', 'a', { day: '2026-12-20', hour: 12, input: 40 });
    logs.add('cursor', 'b', { day: '2026-12-20', hour: 12, input: 60 });
    const app = program(logs, { now: Date.UTC(2026, 11, 20, 12, 30) });
    try {
      await app.refresh(0);
      const b = logs.sessions.get('b');
      logs.delete('b');
      await app.refresh(60_000);
      logs.sessions.set('b', b);
      await app.refresh(60_000);
      assert.deepEqual([app.total(), app.hourTotal()], [100, 100]);
    } finally { app.store.close(); }
  });

  it('当天恢复旧用量同时又有新用量，合计准确', async () => {
    const logs = new FakeLogs();
    const origDay = logs.day.bind(logs);
    logs.day = (d) => origDay(d).map((e) => ({ ...e, sessionId: '' }));
    logs.add('cursor', 'a', { day: '2026-12-20', hour: 12, input: 40 });
    logs.add('cursor', 'b', { day: '2026-12-20', hour: 12, input: 60 });
    const app = program(logs, { now: Date.UTC(2026, 11, 20, 12, 30) });
    try {
      await app.refresh(0);
      const b = logs.sessions.get('b');
      logs.delete('b');
      await app.refresh(60_000);
      logs.sessions.set('b', b);
      logs.add('cursor', 'c', { day: '2026-12-20', hour: 12, input: 50 });
      await app.refresh(60_000);
      assert.deepEqual([app.total(), app.hourTotal()], [150, 150]);
    } finally { app.store.close(); }
  });
});

describe('SQLite 并发锁、备份与导入合并', () => {
  it('WAL 并发写会等待 busy_timeout 而不是 0ms 报错，且回滚不遮蔽原错误', () => {
    const dir = tempDir();
    const file = path.join(dir, '并发测试.sqlite');
    const s1 = new Store(file);
    const s2 = new Store(file);
    try {
      s2.db.exec('PRAGMA busy_timeout = 300');
      s1.db.exec('BEGIN IMMEDIATE');
      s1.db.prepare('INSERT INTO meta VALUES (?, ?)').run('k', 'v');
      const start = Date.now();
      let caught = null;
      try {
        s2.putUsage('2026-12-01', [row()]);
      } catch (error) {
        caught = error;
      }
      const elapsed = Date.now() - start;
      assert.ok(caught, '应当抛出锁等待超时错误');
      assert.match(caught.message, /locked/i);
      assert.ok(elapsed >= 200, `应当等待 busy_timeout，实际仅 ${elapsed}ms`);
      // s2 内部不应残留事务状态，解锁后能立即写入
      s1.db.exec('COMMIT');
      s2.putUsage('2026-12-01', [row({ input: 42 })]);
      assert.equal(s2.usage()[0].input, 42);
    } finally { s1.close(); s2.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it('一个连接持有延迟读再升级写时，另一个连接的 putUsage 不会因未等待而报错', () => {
    const dir = tempDir();
    const file = path.join(dir, '延迟读.sqlite');
    const s1 = new Store(file);
    const s2 = new Store(file);
    try {
      s1.putUsage('2026-12-01', [row({ input: 1 })]);
      s2.db.exec('PRAGMA busy_timeout = 300');
      s1.db.exec('BEGIN; SELECT * FROM usage;');
      s1.db.prepare("UPDATE usage SET input = 2 WHERE day = '2026-12-01'").run();
      const start = Date.now();
      let caught = null;
      try { s2.putUsage('2026-12-02', [row({ input: 3 })]); } catch (error) { caught = error; }
      const elapsed = Date.now() - start;
      assert.ok(caught);
      assert.match(caught.message, /locked/i);
      assert.ok(elapsed >= 200, `BEGIN IMMEDIATE 应等待锁，实际仅 ${elapsed}ms`);
      s1.db.exec('COMMIT');
    } finally { s1.close(); s2.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it('vanish 对空列表或不存在的记录不会抛错', () => {
    const store = new Store(':memory:');
    try {
      store.vanish([]);
      store.vanish([{ day: '2026-12-01', tool: 'claude' }]);
      assert.deepEqual(store.usage(), []);
    } finally { store.close(); }
  });

  it('backup 支持 Windows 中文路径且不残留 .tmp 文件', () => {
    const dir = tempDir();
    const store = new Store(path.join(dir, 'usage.sqlite'));
    try {
      store.putUsage('2026-12-01', [row()]);
      store.backup('usage.before-v2.sqlite');
      assert.ok(existsSync(path.join(dir, 'usage.before-v2.sqlite')));
      assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);
    } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it('absorb 导入更高版本的库时不会把本地旧 usageVersion 提前改成新版本', () => {
    const dir = tempDir();
    const f2 = path.join(dir, 'v2.sqlite');
    const s2 = new Store(f2);
    const s1 = new Store(':memory:');
    try {
      s2.putUsage('2026-12-02', [row({ session: 's2', input: 50 })]);
      s2.setMeta('usageVersion', '2');
      s2.close();
      s1.putUsage('2026-12-01', [row({ client: 'codex', session: 's1', input: 100 })]);
      s1.setMeta('usageVersion', '1');
      s1.absorb(f2);
      assert.equal(s1.getMeta('usageVersion'), '1');
    } finally { s1.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it('absorb 会补全缺失的 title、project、parent，且不覆盖已有非空字段', () => {
    const dir = tempDir();
    const f = path.join(dir, 'other.sqlite');
    const other = new Store(f);
    const mine = new Store(':memory:');
    try {
      other.putSessions([
        { client: 'claude', id: 's1', title: '旧标题', project: 'D:/blog', parent: 'p0' },
        { client: 'claude', id: 's2', title: '补充标题', project: 'D:/old', parent: 'p1' }
      ]);
      other.close();
      mine.putSessions([
        { client: 'claude', id: 's1', title: '新标题', project: '', parent: '' },
        { client: 'claude', id: 's2', title: '', project: 'D:/new', parent: '' }
      ]);
      mine.absorb(f);
      const rows = Object.fromEntries(mine.db.prepare('SELECT id, title, project, parent FROM sessions').all().map((r) => [r.id, r]));
      assert.deepEqual(
        [rows.s1.title, rows.s1.project, rows.s1.parent],
        ['新标题', 'D:/blog', 'p0']
      );
      assert.deepEqual(
        [rows.s2.title, rows.s2.project, rows.s2.parent],
        ['补充标题', 'D:/new', 'p1']
      );
    } finally { mine.close(); rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('并发初始化与外部日志容错', () => {
  it('openZone 并发 refresh 只调用一次 pinZone', async () => {
    const dir = tempDir();
    let pins = 0;
    const oz = openZone(path.join(dir, 'oz'), 'UTC', {
      cursor: [], grokLog: '',
      tokscale: {
        binary: 'b',
        run: async (_b, args) => {
          if (args[0] === 'config') {
            pins++;
            await new Promise((resolve) => setTimeout(resolve, 30));
          }
          return '{}';
        }
      }
    });
    try {
      await Promise.all([oz.refresh(), oz.refresh()]);
      assert.equal(pins, 1);
    } finally { oz.store.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it('GrokBuild 遇到其他 Cursor 缓存里的非法时间戳或非数组时不崩', () => {
    const dir = tempDir();
    try {
      const cache = path.join(dir, 'cache');
      mkdirSync(cache, { recursive: true });
      const log = path.join(dir, 'daemon.log');
      writeFileSync(log, '2026-12-23T15:17:10.012Z DEBUG Setting token details for client token ring meta={modelName: "grok-4.7", inputTokens: 100, outputTokens: 5, cacheReadTokens: 60, cacheWriteTokens: 10}\n', 'utf8');
      writeFileSync(path.join(cache, 'usage.json'), JSON.stringify({ usageEventsDisplay: [{ timestamp: 'not-a-date', tokenUsage: { inputTokens: 1 } }] }), 'utf8');
      writeFileSync(path.join(cache, 'usage.bad.json'), JSON.stringify({ usageEventsDisplay: 'nope' }), 'utf8');
      new GrokBuild({ log, archive: path.join(dir, 'arch.json') }).update(cache);
      assert.ok(existsSync(path.join(cache, 'usage.grok-build.json')));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('Claude readTranscript 末尾有空标题或损坏行时继续往前找有效标题', () => {
    const dir = tempDir();
    try {
      const file = path.join(dir, 't.jsonl');
      writeFileSync(file, [
        JSON.stringify({ type: 'custom-title', customTitle: '真实标题' }),
        JSON.stringify({ type: 'custom-title', customTitle: '' }),
        '{"type":"custom-title","truncated'
      ].join('\n'), 'utf8');
      assert.equal(readTranscript(file).title, '真实标题');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('逐轮明细容错', () => {
  it('Timeline 不会因无效时间戳把 at/end 污染成 NaN', () => {
    const tl = new Timeline();
    tl.ask(Date.parse(undefined), '问');
    const valid = Date.UTC(2026, 11, 20, 8);
    tl.reply(valid, { input: 10, output: 1, cacheRead: 0, cacheWrite: 0 }, 'm');
    assert.deepEqual([tl.turns[0].at, tl.turns[0].end], [valid, valid]);
    tl.reply(Number.NaN, { input: 5, output: 1, cacheRead: 0, cacheWrite: 0 }, 'm');
    assert.deepEqual([tl.turns[0].at, tl.turns[0].end], [valid, valid]);
    assert.equal(tl.during(Number.NaN), tl.turns[0]);
  });

  it('claudeTurns 忽略坏子代理文件、缺少 id/uuid 的两条回复不合并、非数组 content 不崩', () => {
    const home = tempDir();
    try {
      const dir = path.join(home, '.claude', 'projects', 'p');
      const sub = path.join(dir, 's1', 'subagents');
      mkdirSync(path.join(sub, 'bad.jsonl'), { recursive: true });
      const ts = new Date(Date.UTC(2026, 11, 20, 8)).toISOString();
      writeFileSync(path.join(dir, 's1.jsonl'), [
        { type: 'user', timestamp: ts, message: { content: 'hi' } },
        { type: 'assistant', timestamp: ts, message: { model: 'm', content: 'text-only', usage: { input_tokens: 1, output_tokens: 2 } } },
        { type: 'assistant', timestamp: ts, message: { model: 'm', content: null, usage: { input_tokens: 3, output_tokens: 4 } } }
      ].map((r) => JSON.stringify(r)).join('\n'), 'utf8');
      const turns = claudeTurns('s1', { home, env: {} });
      assert.equal(turns.length, 1);
      assert.deepEqual([turns[0].input, turns[0].output, turns[0].replies], [4, 6, 2]);
    } finally { rmSync(home, { recursive: true, force: true }); }
  });

  it('codexTurns 接受字符串 content 且缺失 input_tokens 不产生 NaN', () => {
    const home = tempDir();
    try {
      const dir = path.join(home, '.codex', 'sessions', '2026');
      mkdirSync(dir, { recursive: true });
      const id = 'rollout-2026-12-20T08-00-00-11111111-1111-7111-8111-111111111111';
      const ts = new Date(Date.UTC(2026, 11, 20, 8)).toISOString();
      writeFileSync(path.join(dir, `${id}.jsonl`), [
        { timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: '纯字符串提问' } },
        { timestamp: ts, type: 'token_usage_record', payload: { response_id: 'r1', usage: { output_tokens: 5 } } }
      ].map((r) => JSON.stringify(r)).join('\n'), 'utf8');
      const turns = codexTurns(id, { home, env: {} });
      assert.equal(turns.length, 1);
      assert.deepEqual([turns[0].prompt, turns[0].input, turns[0].output], ['纯字符串提问', 0, 5]);
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
});

describe('渲染、导出与时间边界', () => {
  it('时区偏移导致 base 晚于今天时，Data.today 夹到 0，presetRange all 返回 [0, 0]', () => {
    const skewed = new Data({
      base: '2026-12-31', now: Date.UTC(2026, 11, 30, 16), zone: 'America/Los_Angeles',
      tools: [{ id: 'claude', name: 'Claude Code' }], models: [{ name: 'm', forms: ['m'] }],
      projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
      rows: [[0, 0, 0, 0, -1, 100, 0, 0, 0, 1, 1]], hours: []
    });
    assert.equal(skewed.today, 0);
    assert.deepEqual(presetRange(skewed, 'all'), [0, 0]);
  });

  it('strataSeries 在只有今天时返回空数组，rhythmGrid 忽略越界小时', () => {
    const oneDay = new Data({
      base: '2026-12-20', now: Date.UTC(2026, 11, 20, 12), zone: 'UTC',
      tools: [{ id: 'claude', name: 'Claude Code' }], models: [{ name: 'm', forms: ['m'] }],
      projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
      rows: [[0, 0, 0, 0, -1, 100, 0, 0, 0, 1, 1]],
      hours: [[0, -1, 0, 50, 0], [0, 24, 0, 50, 0], [0, 9, 0, 100, 0]]
    });
    assert.deepEqual(strataSeries(oneDay, { from: 0, to: 0, filters: none, metric: 'tokens', by: 'tool' }), []);
    const grid = rhythmGrid(oneDay, { from: 0, to: 0, filters: none, metric: 'tokens' });
    assert.equal(grid.rows[0].hours[9], 100);
    assert.equal(grid.rows[0].hours.reduce((a, b) => a + b, 0), 100);
  });

  it('csv.cell 安全处理 null/undefined 以及前导换行或空格加公式字符', () => {
    assert.equal(cell(null), '');
    assert.equal(cell(undefined), '');
    assert.equal(cell('\n=1+1'), '"\'\n=1+1"');
    assert.equal(cell(' =SUM(A1)'), "' =SUM(A1)");
    assert.equal(cell('=1+1'), "'=1+1");
  });

  it('estimateRow 在 now 早于窗口开始时不输出负百分比宽度', () => {
    const now = Date.UTC(2026, 11, 20, 8);
    const data = new Data({
      base: '2026-12-20', now, zone: 'UTC',
      tools: [{ id: 'claude', name: 'Claude Code' }], models: [{ name: 'm', forms: ['m'] }],
      projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
      rows: [[0, 0, 0, 0, -1, 100, 0, 0, 0, 1, 1]], hours: []
    });
    const html = quotaPanel(data, {
      claude: { status: 'off', windows: [], estimate: { start: now + 60_000, end: now + 5 * 3_600_000 } },
      antigravity: { status: 'hidden', windows: [] },
      codex: { asOf: null, windows: [] }
    }, now);
    assert.doesNotMatch(html, /width:-/);
  });

  it('resolveAsset 拒绝含空字节的路径', () => {
    assert.equal(resolveAsset('/index.html\0.png'), null);
  });

  it('跨年翻页、闰年二月订阅摊销与夏令时换算准确', () => {
    // 2024 年为闰年，2 月有 29 天
    const leap = new Data({
      base: '2024-02-01', now: Date.UTC(2024, 2, 1, 12), zone: 'UTC',
      tools: [{ id: 'claude', name: 'Claude Code' }], models: [{ name: 'm', forms: ['m'] }],
      projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
      rows: [[28, 0, 0, 0, -1, 100, 0, 0, 0, 10, 1]], hours: []
    });
    const back = payback(leap, { from: 0, to: 28, filters: none }, { claude: 29 });
    assert.equal(back.fee.toFixed(6), '29.000000');
    // 跨年翻页 2026-12 -> 2027-01
    const year = new Data({ base: '2026-11-01', now: Date.UTC(2027, 0, 15, 12), zone: 'UTC', tools: [], models: [], projects: [], sessions: [], rows: [], hours: [] });
    const dec = stepRange(year, { from: year.indexOf(Date.UTC(2027, 0, 1)), to: year.today, preset: 'month' }, -1);
    assert.deepEqual([year.date(dec.from).toISOString().slice(0, 10), year.date(dec.to).toISOString().slice(0, 10)], ['2026-12-01', '2026-12-31']);
    // 洛杉矶夏令时切换（春季拨快 / 秋季拨慢）
    assert.equal(new Date(wallTime(Date.UTC(2026, 2, 8, 9, 59), 'America/Los_Angeles')).toISOString().slice(0, 16), '2026-03-08T01:59');
    assert.equal(new Date(wallTime(Date.UTC(2026, 2, 8, 10, 0), 'America/Los_Angeles')).toISOString().slice(0, 16), '2026-03-08T03:00');
    assert.equal(offsetLabel(Date.UTC(2026, 10, 1, 8, 30), 'America/Los_Angeles'), 'UTC−7');
    assert.equal(offsetLabel(Date.UTC(2026, 10, 1, 9, 30), 'America/Los_Angeles'), 'UTC−8');
  });

  it('payback 不依赖 rows 按日期排序', () => {
    const unsorted = new Data({
      base: '2026-11-01', now: Date.UTC(2026, 11, 30, 12), zone: 'UTC',
      tools: [{ id: 'claude', name: 'Claude Code' }], models: [{ name: 'm', forms: ['m'] }],
      projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
      rows: [
        [35, 0, 0, 0, -1, 0, 0, 0, 0, 10, 1],
        [5, 0, 0, 0, -1, 0, 0, 0, 0, 10, 1]
      ],
      hours: []
    });
    const back = payback(unsorted, { from: 0, to: 29, filters: none }, { claude: 30 });
    assert.equal(back.fee.toFixed(6), '30.000000');
  });
});

describe('二轮重审边界加固', () => {
  it('Windows 上 importData 拒绝盘符大小写不同的同一目录', { skip: process.platform !== 'win32' }, () => {
    const dir = tempDir();
    try {
      mkdirSync(path.join(dir, 'zones'), { recursive: true });
      const flipped = dir.replace(/^([A-Za-z]):/, (_, drive) => `${drive === drive.toUpperCase() ? drive.toLowerCase() : drive.toUpperCase()}:`);
      assert.throws(() => importData(flipped, dir, 'Asia/Shanghai'), { code: 'import-same' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('mergeHours 对 0 token 非 0 费用不会产生 NaN 或 Infinity', () => {
    const a = mergeHours({ live: [{ hour: 9, tokens: 0, cost: 5 }], gone: [] }, [], { tokens: 10, cost: 1 });
    const b = mergeHours({ live: [], gone: [{ hour: 9, tokens: 0, cost: 5 }] }, [], { tokens: 0, cost: 0 });
    for (const row of [...a.live, ...a.gone, ...b.live, ...b.gone]) {
      assert.ok(Number.isFinite(row.tokens) && row.tokens >= 0);
      assert.ok(Number.isFinite(row.cost) && row.cost >= 0);
    }
  });

  it('projectOf 正确归并 Windows 长路径前缀、file://localhost/ URI、中文编码与带斜杠的 home', () => {
    assert.equal(projectOf('\\\\?\\D:\\项目').key, 'd:/项目');
    assert.equal(projectOf('file://localhost/D:/%E9%A1%B9%E7%9B%AE').key, 'd:/项目');
    assert.equal(projectOf('C:\\Users\\示例用户', 'C:\\Users\\示例用户\\').key, '~home');
  });

  it('antigravityTurns 容忍非数组 tool_calls 与空元素', () => {
    const home = tempDir();
    const id = '11111111-1111-4111-8111-111111111111';
    try {
      const dir = path.join(home, '.gemini', 'antigravity-ide', 'brain', id, '.system_generated', 'logs');
      mkdirSync(dir, { recursive: true });
      const ts = new Date(Date.UTC(2026, 11, 20, 8)).toISOString();
      writeFileSync(path.join(dir, 'transcript.jsonl'), [
        { type: 'USER_INPUT', created_at: ts, content: '测试' },
        { type: 'PLANNER_RESPONSE', created_at: ts, input_tokens: 1, output_tokens: 2, tool_calls: 'invalid' },
        { type: 'PLANNER_RESPONSE', created_at: ts, input_tokens: 3, output_tokens: 4, tool_calls: [null, { name: 'read_file' }] }
      ].map((r) => JSON.stringify(r)).join('\n'), 'utf8');
      const turns = antigravityTurns(id, { home });
      assert.equal(turns.length, 1);
      assert.deepEqual([turns[0].input, turns[0].output, [...turns[0].tools]], [4, 6, [['read_file', 1]]]);
    } finally { rmSync(home, { recursive: true, force: true }); }
  });

  it('turns.nth 与 turns.detail 在时间为空时不留下多余逗号', () => {
    for (const [lang, nth, badPrefix] of [['zh-CN', '第 1 轮', /^[，,]/], ['en', 'Turn 1', /^[，,]/]]) {
      setLanguage(lang);
      assert.equal(t('turns.nth', 1, ''), nth);
      assert.doesNotMatch(t('turns.detail', '', 2, t('turns.short'), 'opus'), badPrefix);
    }
    setLanguage('zh-CN');
  });

  it('cardSvg 不会把未知工具名里的字面 var(--bg) 当成颜色变量替换', () => {
    const weird = new Data({
      base: '2026-12-20', now: Date.UTC(2026, 11, 20, 12), zone: 'UTC',
      tools: [{ id: 'var(--bg)', name: 'var(--bg)' }], models: [{ name: 'm', forms: ['m'] }],
      projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
      rows: [[0, 0, 0, 0, -1, 100, 0, 0, 0, 1, 1]], hours: []
    });
    for (const layout of ['standard', 'annual']) {
      const svg = cardSvg(
        { data: weird, state: { from: 0, to: 0, filters: none }, status: { settings: { plans: {} } } },
        { layout, withCost: false, icons: {}, logo: '', colorOf: (name) => (name === '--bg' ? '#123456' : '#654321') }
      );
      assert.match(svg, /<text[^>]*>var\(--bg\)<\/text>/, layout);
    }
  });
});
