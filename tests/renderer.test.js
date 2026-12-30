import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cell, toCsv } from '../src/renderer/csv.js';
import { COL, Data, groupBy, tokensOf, total } from '../src/renderer/data.js';
import { calendarDays, rhythmGrid } from '../src/renderer/grids.js';
import { axisLabel, duration, esc, niceMax, tokens } from '../src/renderer/format.js';
import { sampleSnapshot } from '../src/renderer/sample.js';
import { quotaPanel } from '../src/renderer/panels/quota.js';
import { setLanguage } from '../src/shared/i18n/index.js';

const now = Date.UTC(2026, 11, 23, 17);
const data = new Data(sampleSnapshot(now, 210, 'America/Los_Angeles'));
const none = { tool: null, model: null, project: null };

describe('时区和语言', () => {
  it('同一时刻换个时区，今天就是不同的日期', () => {
    const shanghai = new Data(sampleSnapshot(now, 210, 'Asia/Shanghai'));
    assert.deepEqual([data, shanghai].map((d) => d.date(d.today).toISOString().slice(0, 16)), ['2026-12-23T00:00', '2026-12-24T00:00']);
    assert.equal(shanghai.now.toISOString().slice(0, 16), '2026-12-24T01:00');
  });
  it('月初按所选时区算', () => {
    const edge = Date.UTC(2027, 0, 1, 2);
    const month = (zone) => { const d = new Data(sampleSnapshot(edge, 60, zone)); return d.date(d.monthStart()).toISOString().slice(0, 10); };
    assert.deepEqual([month('America/Los_Angeles'), month('Asia/Shanghai')], ['2026-12-01', '2027-01-01']);
  });
  it('换语言只改名称，不影响筛选用的键', () => {
    const special = new Data({ ...sampleSnapshot(now), rows: [], projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }] });
    assert.equal(special.name('project', 0), '未识别项目');
    setLanguage('en');
    assert.equal(special.name('project', 0), 'Unknown project');
    assert.equal(special.key('project', 0), 'unknown');
    assert.deepEqual(rhythmGrid(data, { from: data.today - 13, to: data.today, filters: none, metric: 'tokens' }).rows.map((r) => r.label), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    setLanguage('zh-CN');
  });
});

describe('筛选', () => {
  it('日期和序号互相换算，跨夏令时也不错位', () => {
    for (let i = 0; i <= data.today; i++) assert.equal(data.indexOf(data.date(i)), i);
    assert.equal(data.today, 209);
  });
  it('多个条件同时成立，except 指定的维度不参与筛选', () => {
    const filters = { ...none, tool: 'claude', project: 'D:/code/blog' };
    const claude = data.find('tool', 'claude');
    const blog = data.find('project', 'D:/code/blog');
    const rows = data.rowsIn(0, data.today, filters);
    assert.ok(rows.length > 0 && rows.every((r) => r[COL.tool] === claude && r[COL.project] === blog));
    assert.ok(data.rowsIn(0, data.today, filters, 'tool').some((r) => r[COL.tool] !== claude));
  });
  it('分组加起来等于总数', () => {
    const rows = data.rowsIn(0, data.today, none);
    for (const dim of ['tool', 'model', 'project']) {
      const sum = [...groupBy(rows, COL[dim], tokensOf).values()].reduce((a, b) => a + b, 0);
      assert.equal(sum, total(rows, tokensOf));
    }
  });
  it('四个工具颜色固定，其余的里面用得最多的三个也有颜色，再多的归到其他', () => {
    assert.equal(data.color('tool', data.find('tool', 'claude')), 'var(--claude)');
    assert.equal(data.color('tool', data.find('tool', 'cursor')), 'var(--t1)');
    const ids = ['claude', 'zed', 'cline', 'goose', 'pi'];
    // 按第一次用的先后：goose、pi、zed、cline；pi 用得最少，没有颜色。
    const colors = (amounts) => {
      const own = new Data({ ...sampleSnapshot(now), tools: ids.map((id) => ({ id, name: id })), rows: [['goose', 5], ['pi', 1], ['claude', 9], ['zed', 6], ['cline', amounts]].map(([id, n], day) => [day, ids.indexOf(id), 0, 0, -1, n, 0, 0, 0, 0, 1]) });
      return ids.map((id, k) => own.color('tool', k));
    };
    assert.deepEqual(colors(7), ['var(--claude)', 'var(--t2)', 'var(--t3)', 'var(--t1)', 'var(--other)']);
    assert.deepEqual(colors(700), colors(7), '只是排名变了，颜色不能跟着变');
    // 日志被清理后，同一天的几行顺序会变。
    const sameDay = (order) => new Data({ ...sampleSnapshot(now), tools: ids.map((id) => ({ id, name: id })), rows: order.map((id) => [0, ids.indexOf(id), 0, 0, -1, 5, 0, 0, 0, 0, 1]) }).color('tool', 1);
    assert.equal(sameDay(['zed', 'cline']), sameDay(['cline', 'zed']));
  });
  it('模型配色取当前时间段的前四名', () => {
    const range = [data.today - 6, data.today];
    data.focus(...range);
    const ranking = [...groupBy(data.rowsIn(...range, none), COL.model, tokensOf)].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    assert.deepEqual(data.top.model, ranking.slice(0, 4));
    assert.equal(data.color('model', ranking[0]), 'var(--s1)');
    data.focus(0, data.today);
  });
  it('筛选的对象已经不存在时返回空，不报错', () => {
    assert.deepEqual(data.rowsIn(0, data.today, { ...none, tool: '没有这个工具' }), []);
  });
});

describe('方格图', () => {
  const at = (from, to, filters = none) => ({ from, to, filters, metric: 'tokens' });
  const sumHours = (state) => rhythmGrid(data, state).rows.flatMap((r) => r.hours).reduce((a, b) => a + b, 0);
  const inRange = (from, to) => data.hours.filter((h) => h[0] >= from && h[0] <= to).reduce((n, h) => n + h[3], 0);

  it('日历只返回所选时间内的日子', () => {
    const [from, to] = [data.today - 20, data.today - 10];
    const days = [...calendarDays(data, at(from, to)).keys()];
    assert.ok(days.length > 0 && days.every((day) => day >= from && day <= to));
  });
  it('作息图选 7 天以内时一行一天，按日期排列', () => {
    const { daily, rows } = rhythmGrid(data, at(data.today - 6, data.today));
    assert.equal(daily, true);
    assert.deepEqual(rows.map((r) => r.label), ['12/17 周四', '12/18 周五', '12/19 周六', '12/20 周日', '12/21 周一', '12/22 周二', '12/23 周三']);
  });
  it('更长时按周几合并，并记下合并了几天', () => {
    const { daily, rows } = rhythmGrid(data, at(data.today - 22, data.today));
    assert.equal(daily, false);
    assert.deepEqual(rows.map((r) => [r.label, r.days]), [['周一', 3], ['周二', 4], ['周三', 4], ['周四', 3], ['周五', 3], ['周六', 3], ['周日', 3]]);
  });
  it('作息图合计等于所选时间的小时合计，不含范围外的数据', () => {
    for (const [from, to] of [[data.today, data.today], [data.today - 6, data.today], [data.today - 50, data.today - 21]]) assert.equal(sumHours(at(from, to)), inRange(from, to));
  });
});

describe('额度区', () => {
  const HOUR = 3_600_000;
  const window = (tool, kind, used, left) => ({ id: `${tool}-${kind}`, tool, kind, group: null, used, start: now + left - 5 * HOUR, end: now + left });
  const empty = { claude: { status: 'off', windows: [], estimate: null }, antigravity: { status: 'missing', windows: [] }, codex: { asOf: null, windows: [] } };
  const text = (quotas) => quotaPanel(data, { ...empty, ...quotas }, now).replace(/title="[^"]*"/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  it('有官方数据时显示剩余百分比和刷新时间', () => {
    assert.match(text({ codex: { asOf: now, windows: [window('codex', '5h', 11, 2 * HOUR)] } }), /Codex ↗ 5 小时 剩 89% 11:00/);
  });
  it('Claude 没有官方数据时显示推算，并且标明', () => {
    assert.match(text({ claude: { status: 'off', windows: [], estimate: { start: now - 4 * HOUR, end: now + HOUR } } }), /Claude Code ↗ 5 小时 推算 约 10:00/);
    assert.match(text({}), /发出下一条消息后/);
  });
  it('窗口都过期就说明已经刷新', () => {
    assert.match(text({ codex: { asOf: now - 72 * HOUR, windows: [window('codex', '5h', 90, -HOUR)] } }), /额度已刷新，上次用是 12 月 20 日/);
  });
  it('没用过的工具和在设置里关掉的工具不显示', () => {
    const only = new Data({ ...sampleSnapshot(now), rows: data.rows.filter((r) => data.tools[r[COL.tool]].id === 'claude') });
    assert.doesNotMatch(quotaPanel(only, empty, now), /Codex|Antigravity/);
    assert.doesNotMatch(text({ antigravity: { status: 'hidden', windows: [] } }), /Antigravity/);
  });
});

describe('导出', () => {
  it('会变成 Excel 公式的标题会被转义', () => {
    assert.equal(cell('=1+1'), "'=1+1");
    assert.equal(cell('a,"b"'), '"a,""b"""');
    assert.equal(cell(-3), '-3');
  });
  it('每条记录一行，带 BOM 和表头', () => {
    const rows = data.rowsIn(0, data.today, none);
    const text = toCsv(data, rows);
    assert.ok(text.startsWith('\ufeff日期,工具,模型'));
    assert.equal(text.trimEnd().split('\n').length, rows.length + 1);
  });
});

it('格式化', () => {
  assert.deepEqual([tokens(999), tokens(1500), tokens(73_700_000), tokens(8.84e9)], ['999', '1.5K', '73.7M', '8.84B']);
  assert.deepEqual([niceMax(0), niceMax(73), niceMax(100), niceMax(101), niceMax(121)], [1, 80, 100, 120, 160]);
  // 最高的柱子至少占图高的四分之三，刻度不能四舍五入成错的数。
  for (let v = 1e6; v < 1e10; v *= 1.013) assert.ok(v / niceMax(v) > 0.74, String(v));
  assert.deepEqual([0.25, 0.5, 0.75, 1].map((f) => axisLabel(5e6 * f, 'tokens')), ['1.25M', '2.5M', '3.75M', '5M']);
  assert.deepEqual([axisLabel(250_000, 'tokens'), axisLabel(1.6e9, 'tokens'), axisLabel(0.75, 'cost')], ['250K', '1.6B', '$0.75']);
  assert.deepEqual([0.25, 0.5, 0.75, 1].map((f) => axisLabel(0.02 * f, 'cost')), ['$0.005', '$0.01', '$0.015', '$0.02']);
  assert.deepEqual([42 * 60, 125, 56].map((minutes) => duration(minutes * 60_000)), ['1 天 18 小时', '2 小时 5 分', '56 分钟']);
  assert.equal(esc('<img src=x onerror="a">\''), '&lt;img src=x onerror=&quot;a&quot;&gt;&#39;');
});
