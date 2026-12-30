// 界面里的计算：翻页、额度预测、连续天数、会话列表。画面本身靠 npm run demo 看。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { COL, Data } from '../src/renderer/data.js';
import { streaks } from '../src/renderer/grids.js';
import { collectSessions, findSessions } from '../src/renderer/panels/lists.js';
import { quotaPanel, runsOutAt } from '../src/renderer/panels/quota.js';
import { drawSummary } from '../src/renderer/panels/summary.js';
import { presetRange, stepRange } from '../src/renderer/range.js';
import { sampleSnapshot, sampleTurns } from '../src/renderer/sample.js';
import { LANGUAGES } from '../src/shared/i18n/index.js';

const HOUR = 3_600_000;
const none = { tool: null, model: null, project: null };

describe('前后翻页', () => {
  // 历史从 10 月 10 日开始，今天是 12 月 23 日。
  const data = new Data({ base: '2026-10-10', now: Date.UTC(2026, 11, 23, 12), zone: 'UTC', tools: [], models: [], projects: [], sessions: [], rows: [], hours: [] });
  const day = (text) => data.indexOf(Date.parse(`${text}T00:00Z`));
  const move = (state, direction, on = data) => stepRange(on, state, direction);
  const show = (range, on = data) => range && [range.from, range.to].map((i) => on.date(i).toISOString().slice(0, 10));
  const step = (from, to, direction, extra = {}) => show(move({ from: day(from), to: day(to), ...extra }, direction));

  it('整月按月翻，长短月不错位', () => {
    assert.deepEqual(step('2026-12-01', '2026-12-23', -1), ['2026-11-01', '2026-11-30']);
    assert.deepEqual(step('2026-11-01', '2026-11-30', 1), ['2026-12-01', '2026-12-23']);
    assert.deepEqual(step('2026-11-01', '2026-11-30', -1), ['2026-10-10', '2026-10-31']);
    assert.deepEqual(step('2026-10-10', '2026-10-31', 1), ['2026-11-01', '2026-11-30']);
  });
  it('其他范围按天数翻', () => {
    assert.deepEqual(step('2026-12-23', '2026-12-23', -1), ['2026-12-22', '2026-12-22']);
    assert.deepEqual(step('2026-12-17', '2026-12-23', -1), ['2026-12-10', '2026-12-16']);
  });
  it('“7 天”正好从 1 号开始时也按天数翻，“本月”只有一天时也按月翻', () => {
    const early = (date) => new Data({ base: '2026-10-10', now: Date.parse(`${date}T12:00Z`), zone: 'UTC', tools: [], models: [], projects: [], sessions: [], rows: [], hours: [] });
    const [seventh, first] = [early('2026-12-07'), early('2026-12-01')];
    assert.deepEqual(show(move({ from: seventh.today - 6, to: seventh.today, preset: 'week' }, -1, seventh), seventh), ['2026-11-24', '2026-11-30']);
    assert.deepEqual(show(move({ from: seventh.today - 6, to: seventh.today, preset: 'month' }, -1, seventh), seventh), ['2026-11-01', '2026-11-30']);
    assert.deepEqual(show(move({ from: first.today, to: first.today, preset: 'month' }, -1, first), first), ['2026-11-01', '2026-11-30']);
  });
  it('翻到历史开头被截短后，再往回翻还是原来的天数', () => {
    const back = move({ from: day('2026-10-13'), to: day('2026-10-19') }, -1);
    assert.deepEqual(show(back), ['2026-10-10', '2026-10-12']);
    assert.deepEqual(show(move(back, 1)), ['2026-10-13', '2026-10-19']);
    const late = move({ from: day('2026-10-24'), to: day('2026-11-03') }, -1);
    assert.deepEqual(show(late), ['2026-10-13', '2026-10-23']);
    // 截短后正好是 10 月 10 日到月底，也不能当成整月。
    assert.deepEqual(show(move({ from: 0, to: day('2026-10-31'), span: 40 }, 1)), ['2026-11-01', '2026-12-10']);
  });
  it('按月翻到只有一天历史的那个月，再翻回来还是整月', () => {
    const late = new Data({ base: '2026-10-31', now: Date.UTC(2026, 11, 23, 12), zone: 'UTC', tools: [], models: [], projects: [], sessions: [], rows: [], hours: [] });
    const back = move({ from: 1, to: 30 }, -1, late);
    assert.deepEqual(show(back, late), ['2026-10-31', '2026-10-31']);
    assert.deepEqual(show(move(back, 1, late), late), ['2026-11-01', '2026-11-30']);
  });
  it('这个月才开始用的话，没有“上月”可看', () => {
    const fresh = new Data({ base: '2026-12-05', now: Date.UTC(2026, 11, 23, 12), zone: 'UTC', tools: [], models: [], projects: [], sessions: [], rows: [], hours: [] });
    assert.equal(presetRange(fresh, 'lastMonth'), null);
    assert.deepEqual([presetRange(fresh, 'month'), presetRange(fresh, 'days30'), presetRange(fresh, 'week')], [[0, 18], [0, 18], [12, 18]]);
    assert.deepEqual(presetRange(data, 'lastMonth').map((i) => data.date(i).toISOString().slice(0, 10)), ['2026-11-01', '2026-11-30']);
  });
  it('翻到头就没有了', () => {
    assert.equal(step('2026-12-23', '2026-12-23', 1), null);
    assert.equal(step('2026-10-10', '2026-10-12', -1), null);
  });
});

describe('额度会不会提前用完', () => {
  const at = (used, passed) => runsOutAt({ used, start: 0, end: 5 * HOUR }, passed * HOUR);

  it('照现在的速度撑不到刷新时，给出大约用完的时刻', () => {
    assert.equal(at(50, 2), 4 * HOUR);
    assert.equal(at(40, 2), null);
  });
  it('刚开始、没用过、已经用完时不预测', () => {
    assert.deepEqual([at(30, 0.1), at(0, 2), at(100, 2)], [null, null, null]);
  });
});

it('同一个工具有两组额度时都写组名，只有一组时不写', () => {
  const now = Date.UTC(2026, 11, 23, 12);
  const data = new Data({
    base: '2026-12-23', now, zone: 'UTC', hours: [], models: [{ name: 'm', forms: ['m'] }], projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
    tools: [{ id: 'antigravity', name: 'Antigravity' }], rows: [[0, 0, 0, 0, -1, 1, 0, 0, 0, 0, 1]]
  });
  const window = (group, kind) => ({ id: group + kind, tool: 'antigravity', group, kind, used: 20, start: now - HOUR, end: now + HOUR });
  const labels = (...windows) => [...quotaPanel(data, { claude: { windows: [] }, codex: { windows: [] }, antigravity: { status: 'ok', asOf: now, windows } }, now)
    .matchAll(/<span>([^<]*)<\/span>\s*<div class="meter"/g)].map((match) => match[1].trim());
  assert.deepEqual(labels(window('gemini', '5h'), window('gemini', '7d')), ['5 小时', '每周']);
  assert.deepEqual(labels(window('gemini', '5h'), window('other', '5h')), ['Gemini 5 小时', 'Claude/GPT 5 小时']);
});

describe('连续天数', () => {
  // 今天是第 8 天。费用一律是 0，也就是用的都是没有标价的模型。
  const at = (days, range = { from: 0, to: 8 }) => streaks(new Data({
    base: '2026-12-15', now: Date.UTC(2026, 11, 23, 12), zone: 'UTC', hours: [], tools: [{ id: 'cursor', name: 'Cursor' }], models: [{ name: 'm', forms: ['m'] }], projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
    rows: days.map((d) => [d, 0, 0, 0, -1, 5, 0, 0, 0, 0, 1])
  }), { ...range, filters: none, metric: 'cost' });

  it('今天还没用不算断；没有标价的模型也算用了', () => {
    assert.deepEqual([at([1, 2, 3, 7, 8]), at([1, 2, 3, 7]), at([1]), at([])], [{ best: 3, current: 2 }, { best: 3, current: 1 }, { best: 1, current: 0 }, { best: 0, current: 0 }]);
  });
  it('看的是过去的时间时，不说“现在连续几天”', () => {
    assert.deepEqual(at([1, 2, 3], { from: 0, to: 3 }), { best: 3, current: 0 });
  });
});

it('1 号当天不预测月底用量', () => {
  const forecast = (now) => {
    const data = new Data({
      base: '2026-12-01', now: Date.parse(now), zone: 'UTC', hours: [], tools: [{ id: 'claude', name: 'Claude Code' }], models: [{ name: 'm', forms: ['m'] }], projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
      rows: [[0, 0, 0, 0, -1, 1000, 0, 0, 0, 1, 1]]
    });
    const el = {};
    drawSummary(el, { data, state: { from: 0, to: data.today, metric: 'tokens', filters: none }, status: { settings: { plans: {} } }, format: String });
    return el.innerHTML.match(/月底约 <b>(\S+)<\/b>/)?.[1];
  };
  assert.deepEqual([forecast('2026-12-01T00:00Z'), forecast('2026-12-01T18:00Z'), forecast('2026-12-02T00:00Z')], [undefined, undefined, '31000']);
});

it('单独说今天用了多少，超过平时一整天才说倍数', () => {
  const today = (amounts, range = {}) => {
    const data = new Data({
      base: '2026-12-01', now: Date.UTC(2026, 11, 3, 12), zone: 'UTC', hours: [], tools: [{ id: 'claude', name: 'Claude Code' }], models: [{ name: 'm', forms: ['m'] }], projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }], sessions: [],
      rows: amounts.map((n, day) => [day, 0, 0, 0, -1, n, 0, 0, 0, 1, 1])
    });
    const el = {};
    drawSummary(el, { data, state: { from: 0, to: data.today, metric: 'tokens', filters: none, ...range }, status: { settings: { plans: {} } }, format: String });
    return el.innerHTML.match(/今天到现在[^<]*<b>[^/]*<\/b>[^<]*/)?.[0].replace(/<[^>]+>/g, '');
  };
  assert.deepEqual([today([100, 200, 300]), today([100, 200, 30]), today([100, 200, 152]), today([100, 200, 300], { to: 1 }), today([100, 200, 300], { from: 2 })],
    ['今天到现在 300，是平时一天的 2.0 倍。', '今天到现在 30。', '今天到现在 152。', undefined, undefined]);
});

describe('会话列表', () => {
  const row = (session, model, tokens) => { const r = [0, 0, model, 0, session, tokens, 0, 0, 0, 1, 2]; return r; };
  const data = new Data({
    base: '2026-12-23', now: Date.UTC(2026, 11, 23, 12), zone: 'UTC', hours: [],
    tools: [{ id: 'codex', name: 'Codex' }], models: [{ name: 'gpt-6.1-sol', forms: ['gpt-6.1-sol'] }, { name: 'gpt-6.1-terra', forms: ['gpt-6.1-terra'] }],
    projects: [{ kind: null, name: 'blog', path: 'D:/blog', forms: 1 }],
    sessions: [{ id: 'a', title: '写首页', tool: 0, project: 0, parts: ['a2'], root: -1 }, { id: 'b', parts: [], title: 'Hooke', tool: 0, project: 0, root: 0 }, { id: 'c', title: '改样式', tool: 0, project: 0, root: -1 }],
    rows: [row(0, 0, 100), row(1, 1, 50), row(2, 0, 10)]
  });
  const state = { from: 0, to: 0, filters: none };
  const titles = (query) => findSessions(data, collectSessions(data, state), query).map((s) => data.title(s.k));

  it('子代理的用量并进主会话，不单独占一行', () => {
    assert.deepEqual(collectSessions(data, state).map((s) => [s.k, s.tokens, s.cost, s.messages, s.agents.size]), [[0, 150, 2, 4, 1], [2, 10, 1, 2, 0]]);
    assert.deepEqual([data.family(0), data.logs(0)], [[0, 1], ['a', 'a2', 'b']]);
  });
  it('能按标题、项目、工具、模型和子代理的名字搜', () => {
    assert.deepEqual([titles('首页'), titles('BLOG').length, titles('codex').length, titles('terra'), titles('hooke'), titles('没有')], [['写首页'], 2, 2, ['写首页'], ['写首页'], []]);
  });
  it('多个词要同时满足', () => {
    assert.deepEqual(titles('codex 样式'), ['改样式']);
  });
});

describe('示例数据', () => {
  it('每一轮加起来等于会话总量，子代理的也算', () => {
    const snapshot = sampleSnapshot(Date.UTC(2026, 11, 23, 17), 60, 'UTC');
    const data = new Data(snapshot);
    const sum = (turns) => turns.reduce((n, t) => n + t.input + t.output + t.cacheRead + t.cacheWrite, 0);
    for (const k of [0, 5, snapshot.sessions.length - 1, snapshot.sessions.find((s) => s.root >= 0).root]) {
      const { tool } = snapshot.sessions[k];
      const total = data.rows.filter((r) => data.family(k).includes(r[COL.session])).reduce((n, r) => n + r[5] + r[6] + r[7] + r[8], 0);
      const { status, turns } = sampleTurns(snapshot, snapshot.tools[tool].id, data.logs(k));
      if (status === 'ok') assert.equal(sum(turns), total);
    }
  });
  it('每种语言都有自己的标题，英文里不会冒出中文', () => {
    for (const language of Object.keys(LANGUAGES)) {
      const { sessions } = sampleSnapshot(Date.UTC(2026, 11, 23), 30, 'UTC', language);
      assert.equal(sessions.some((s) => /[\u4e00-\u9fff]/.test(s.title)), language === 'zh-CN');
    }
  });
});
