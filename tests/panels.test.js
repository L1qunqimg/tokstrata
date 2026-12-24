// 界面里的计算：翻页、额度预测、连续天数、会话列表。画面本身靠 npm run demo 看。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { COL, Data } from '../src/renderer/data.js';
import { streaks } from '../src/renderer/grids.js';
import { collectSessions, findSessions } from '../src/renderer/panels/lists.js';
import { runsOutAt } from '../src/renderer/panels/quota.js';
import { stepRange } from '../src/renderer/range.js';
import { sampleSnapshot, sampleTurns } from '../src/renderer/sample.js';
import { LANGUAGES } from '../src/shared/i18n/index.js';

const HOUR = 3_600_000;
const none = { tool: null, model: null, project: null };

describe('前后翻页', () => {
  // 历史从 10 月 10 日开始，今天是 12 月 23 日。
  const data = new Data({ base: '2026-10-10', now: Date.UTC(2026, 11, 23, 12), zone: 'UTC', tools: [], models: [], projects: [], sessions: [], rows: [], hours: [] });
  const day = (text) => data.indexOf(Date.parse(`${text}T00:00Z`));
  const step = (from, to, direction) => stepRange(data, { from: day(from), to: day(to) }, direction)?.map((i) => data.date(i).toISOString().slice(0, 10));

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
  it('翻到头就没有了', () => {
    assert.equal(step('2026-12-23', '2026-12-23', 1), undefined);
    assert.equal(step('2026-10-10', '2026-10-12', -1), undefined);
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

it('连续天数：今天还没用不算断', () => {
  const days = (...list) => new Map(list.map((d) => [d, 5]));
  assert.deepEqual(streaks(days(1, 2, 3, 7, 8), { from: 0, to: 8 }), { best: 3, current: 2 });
  assert.deepEqual(streaks(days(1, 2, 3, 7), { from: 0, to: 8 }), { best: 3, current: 1 });
  assert.deepEqual(streaks(days(1), { from: 0, to: 8 }), { best: 1, current: 0 });
  assert.deepEqual(streaks(new Map(), { from: 0, to: 8 }), { best: 0, current: 0 });
});

describe('会话列表', () => {
  const row = (session, model, tokens) => { const r = [0, 0, model, 0, session, tokens, 0, 0, 0, 1, 2]; return r; };
  const data = new Data({
    base: '2026-12-23', now: Date.UTC(2026, 11, 23, 12), zone: 'UTC', hours: [],
    tools: [{ id: 'codex', name: 'Codex' }], models: [{ name: 'gpt-6.1-sol', forms: ['gpt-6.1-sol'] }, { name: 'gpt-6.1-terra', forms: ['gpt-6.1-terra'] }],
    projects: [{ kind: null, name: 'blog', path: 'D:/blog', forms: 1 }],
    sessions: [{ id: 'a', title: '写首页', tool: 0, project: 0, root: -1 }, { id: 'b', title: 'Hooke', tool: 0, project: 0, root: 0 }, { id: 'c', title: '改样式', tool: 0, project: 0, root: -1 }],
    rows: [row(0, 0, 100), row(1, 1, 50), row(2, 0, 10)]
  });
  const state = { from: 0, to: 0, filters: none };
  const titles = (query) => findSessions(data, collectSessions(data, state), query).map((s) => data.title(s.k));

  it('子代理的用量并进主会话，不单独占一行', () => {
    assert.deepEqual(collectSessions(data, state).map((s) => [s.k, s.tokens, s.cost, s.messages, s.agents.size]), [[0, 150, 2, 4, 1], [2, 10, 1, 2, 0]]);
    assert.deepEqual(data.family(0), [0, 1]);
  });
  it('能按标题、项目、工具、模型和子代理的名字搜', () => {
    assert.deepEqual([titles('首页'), titles('BLOG').length, titles('codex').length, titles('terra'), titles('hooke'), titles('没有')], [['写首页'], 2, 2, ['写首页'], ['写首页'], []]);
  });
  it('多个词要同时满足', () => {
    assert.deepEqual(titles('codex 样式'), ['改样式']);
  });
});

describe('示例数据', () => {
  it('每一轮加起来等于会话总量', () => {
    const snapshot = sampleSnapshot(Date.UTC(2026, 11, 23, 17), 60, 'UTC');
    const data = new Data(snapshot);
    const sum = (turns) => turns.reduce((n, t) => n + t.input + t.output + t.cacheRead + t.cacheWrite, 0);
    for (const k of [0, 5, snapshot.sessions.length - 1]) {
      const { id, tool } = snapshot.sessions[k];
      const total = data.rows.filter((r) => r[COL.session] === k).reduce((n, r) => n + r[5] + r[6] + r[7] + r[8], 0);
      const { status, turns } = sampleTurns(snapshot, snapshot.tools[tool].id, id);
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
