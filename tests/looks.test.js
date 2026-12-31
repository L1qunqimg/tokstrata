// 外观相关：风格和图标的配套文件、地层图和战报图的数据。好不好看靠 npm run demo 看。
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { resolveAsset } from '../src/core/assets.js';
import { PROJECT_ROOT } from '../src/core/paths.js';
import { DEFAULTS, mergeSettings } from '../src/core/settings.js';
import { drawPlot } from '../src/renderer/charts/plot.js';
import { bands } from '../src/renderer/charts/strata.js';
import { COL, Data, tokensOf, total } from '../src/renderer/data.js';
import { tokens } from '../src/renderer/format.js';
import { strataSeries } from '../src/renderer/grids.js';
import { annualFacts, annualYear, annualYears, cardSvg } from '../src/renderer/panels/card.js';
import { setLanguage } from '../src/shared/i18n/index.js';
import { drawLists } from '../src/renderer/panels/lists.js';
import { toolIcon } from '../src/renderer/panels/parts.js';
import { quotaPanel } from '../src/renderer/panels/quota.js';
import { sampleSnapshot } from '../src/renderer/sample.js';
import { SKINS } from '../src/shared/skins.js';
import { iconName, TOOL_NAMES } from '../src/shared/tools.js';

const none = { tool: null, model: null, project: null };
/** 一小份自己造的数据：rows 每项是 [第几天, 工具, 项目, token]，hours 每项是 [第几天, 钟点, 工具, token]。 */
const tiny = (days, rows, hours = []) => new Data({
  base: '2026-12-01', now: Date.UTC(2026, 11, days, 8), zone: 'UTC', sessions: [], models: [{ name: 'm', forms: ['m'] }],
  tools: ['claude', 'codex'].map((id) => ({ id, name: id })), projects: ['甲', '乙'].map((name) => ({ kind: null, name, path: name, forms: 1 })),
  rows: rows.map(([day, tool, project, n]) => [day, tool, 0, project, -1, n, 0, 0, 0, 0, 1]), hours: hours.map((hour) => [...hour, 0])
});
const now = Date.UTC(2026, 11, 23, 17);
const data = new Data(sampleSnapshot(now, 210, 'UTC'));

/** 读出某种风格加深浅最后生效的变量，按样式表里的先后叠加。 */
const css = readFileSync(path.join(PROJECT_ROOT, 'src/renderer/styles.css'), 'utf8');
const blocks = [...css.matchAll(/^:root(\[[^{]*)?\s*\{([^}]*)\}/gm)].map(([, on = '', body]) => ({ on, body }));
function variables(skin, theme) {
  const values = {};
  for (const { on, body } of blocks) {
    const wanted = [...on.matchAll(/\[data-(\w+)="(\w+)"\]/g)].map(([, key, value]) => ({ skin, theme })[key] === value);
    if (wanted.every(Boolean)) for (const [, name, value] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) values[name] = value;
  }
  return values;
}
const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.length === 4 ? hex[(i + 1) / 2].repeat(2) : hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** p1 到 p4 写成墨色和底色按比例混合，算出实际的色值。 */
const mixed = (value, v) => { const [, share] = /var\(--ink\) (\d+)%/.exec(value); return `#${[1, 3, 5].map((i) => Math.round((parseInt(v.ink.slice(i, i + 2), 16) * share + parseInt(v.bg.slice(i, i + 2), 16) * (100 - share)) / 100).toString(16).padStart(2, '0')).join('')}`; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('风格', () => {
  const looks = Object.keys(SKINS).flatMap((skin) => ['light', 'dark'].map((theme) => [skin, theme]));
  it('窗口底色和样式表里的一致，不然打开时会闪一下', () => {
    for (const [skin, theme] of looks) assert.equal(variables(skin, theme).bg, SKINS[skin][theme], `${skin} ${theme}`);
  });
  it('文字和底色的对比度不低于 4.5，图形不低于 3', () => {
    for (const [skin, theme] of looks) {
      const v = variables(skin, theme);
      for (const surface of ['bg', 'mid', 'chrome', 'pop']) {
        for (const text of ['ink', 'ink-2']) assert.ok(contrast(v[text], v[surface]) >= 4.5, `${skin} ${theme} ${text}/${surface} ${contrast(v[text], v[surface]).toFixed(2)}`);
      }
      assert.ok(contrast(v.warn, v.bg) >= 4.5, `${skin} ${theme} warn`);
      for (const mark of ['antigravity', 'claude', 'workbuddy', 'codex', 't1', 't2', 't3', 's1', 's2', 's3', 's4', 'other', 'heat']) assert.ok(contrast(v[mark], v.mid) >= 3, `${skin} ${theme} ${mark} ${contrast(v[mark], v.mid).toFixed(2)}`);
      for (const surface of ['bg', 'mid', 'pop']) {
        for (const [name, color] of [['edge', v.edge], ['p1', mixed(v.p1, v)]]) assert.ok(contrast(color, v[surface]) >= 3, `${skin} ${theme} ${name}/${surface} ${contrast(color, v[surface]).toFixed(2)}`);
      }
    }
  });
  it('设置只接受认识的风格，旧设置文件没有这一项时用默认的', () => {
    assert.deepEqual([mergeSettings({}, { skin: 'core' }).skin, mergeSettings({}, { skin: 'neon' }).skin, mergeSettings({ theme: 'dark' }, {}).skin], ['core', DEFAULTS.skin, DEFAULTS.skin]);
  });
});

describe('工具图标', () => {
  const files = readdirSync(path.join(PROJECT_ROOT, 'docs/images/tools')).map((file) => path.parse(file).name);
  it('每个工具要么有图标文件，要么写明没有；每个文件也都用上了', () => {
    const used = Object.keys(TOOL_NAMES).map(iconName).filter(Boolean);
    assert.deepEqual(used.filter((name) => !files.includes(name)), []);
    assert.deepEqual(files.filter((name) => !used.includes(name)), []);
    assert.deepEqual([iconName('bb'), iconName('brand-new')], [null, null]);
  });
  it('图标的网址能找到文件，打包时也带上了', () => {
    const [, src] = /src="([^"]+)"/.exec(toolIcon('gemini'));
    assert.ok(existsSync(resolveAsset(`/${src}`)));
    assert.equal(toolIcon('brand-new'), '');
    const { files: packed } = JSON.parse(readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8')).build;
    assert.ok(packed.includes('docs/images/tools/*.png'));
  });
  it('界面只能读到自己的文件和图标', () => {
    const inside = (name) => path.relative(PROJECT_ROOT, resolveAsset(name)).replaceAll('\\', '/');
    assert.deepEqual([inside('/index.html'), inside('/charts/plot.js'), inside('/shared/zone.js'), inside('/icons/codex.png')], ['src/renderer/index.html', 'src/renderer/charts/plot.js', 'src/shared/zone.js', 'docs/images/tools/codex.png']);
    assert.ok(existsSync(resolveAsset('/icons/codex.png')));
    for (const name of ['/../main/index.js', '/icons/../../../package.json', '/shared/../../data/settings.json', '/icons/..\\..\\..\\package.json']) assert.equal(resolveAsset(name), null, name);
  });
});

describe('地层图', () => {
  /** 最后一天是今天。 */
  const small = (amounts) => tiny(amounts.length, amounts.flatMap((n, day) => (n ? [[day, 0, 0, n]] : [])));
  const state = (range) => ({ filters: none, by: 'tool', metric: 'tokens', ...range });

  it('今天还没过完，不算进平均，不然右端每天早上都会往下掉', () => {
    const [{ values }] = strataSeries(small([1000, 1000, 1000, 1000, 1000, 1000, 10]), state({ from: 0, to: 6 }));
    assert.deepEqual(values, Array(7).fill(1000));
  });
  it('取前后共 7 天的平均，两头按实际天数算，选区外的日子也算进来', () => {
    const own = small([7, 0, 0, 14, 0, 0, 0, 70, 9999]);
    const [{ values }] = strataSeries(own, state({ from: 0, to: 7 }));
    assert.deepEqual(values.map((v) => +v.toFixed(3)), [21 / 4, 21 / 5, 21 / 6, 21 / 7, 84 / 7, 84 / 6, 84 / 5, 70 / 4].map((v) => +v.toFixed(3)));
    assert.deepEqual(strataSeries(own, state({ from: 3, to: 4 }))[0].values, values.slice(3, 5));
  });
  it('各层加起来等于总数的平均，没有用量的层不出现', () => {
    for (const by of ['tool', 'model', 'project']) {
      const range = { from: data.today - 40, to: data.today - 10 };
      const layers = strataSeries(data, state({ ...range, by }));
      const day = range.from + 12;
      const expected = total(data.rowsIn(day - 3, day + 3, none), tokensOf) / 7;
      assert.ok(Math.abs(layers.reduce((sum, { values }) => sum + values[12], 0) - expected) < 1, by);
      assert.ok(layers.every(({ values }) => values.length === 31 && values.some((v) => v > 0)));
    }
    assert.deepEqual(strataSeries(small([0, 0, 0]), state({ from: 0, to: 2 })), []);
  });
  it('上一层的底边正好是下一层的顶边', () => {
    const paths = bands([{ values: [1, 2] }, { values: [3, 1] }], (i) => i * 10, (v) => 100 - v);
    assert.deepEqual(paths, ['M0,99C5,99 5,98 10,98L10,100C5,100 5,100 0,100z', 'M0,96C5,96 5,97 10,97L10,98C5,98 5,99 0,99z']);
  });
});

describe('没有数字可用的时候', () => {
  const plot = (own, range) => {
    const el = { clientWidth: 900, clientHeight: 300, firstChild: { addEventListener() {} } };
    drawPlot(el, {}, { data: own, state: { filters: none, by: 'tool', metric: 'tokens', view: 'trend', ...range }, status: { quotas: {} }, format: String }, () => {});
    return el.innerHTML;
  };
  const axis = (html) => [...html.matchAll(/text-anchor="end">([^<]+)</g)].map(([, text]) => text);

  it('没有用量或没有标价时，图上写明原因，不画 0、1、1、1 的纵轴', () => {
    const own = tiny(10, [[2, 0, 0, 500]]);
    for (const view of ['trend', 'strata']) {
      assert.match(plot(own, { from: 5, to: 9, view }), />这段时间没有用量。</);
      assert.match(plot(own, { from: 0, to: 9, view, metric: 'cost' }), />这里用到的模型都没有标价/);
    }
    assert.deepEqual(axis(plot(own, { from: 5, to: 9 })), []);
  });
  it('当天的小时数据还没到时，先画一根当天的柱子', () => {
    assert.deepEqual(axis(plot(tiny(10, [[9, 0, 0, 400]]), { from: 9, to: 9 })), ['100', '200', '300', '400']);
  });
  it('地层图不算今天，说明里分清是没用过还是没标价', () => {
    const own = (rows) => { const made = tiny(10, rows); made.rows.at(-1)[COL.cost] = 3; return made; };
    assert.match(plot(own([[9, 0, 0, 5]]), { from: 0, to: 9, view: 'strata' }), /今天之前没有用量/);
    assert.match(plot(own([[3, 0, 0, 5], [9, 0, 0, 5]]), { from: 0, to: 9, view: 'strata', metric: 'cost' }), /今天之前用到的模型都没有标价/);
  });
  it('看费用时，上一段用过但没标价的不算新的', () => {
    const own = tiny(10, [[1, 0, 0, 5], [8, 0, 0, 5], [8, 1, 0, 5]]);
    for (const r of own.rows.slice(1)) r[COL.cost] = 3;
    const pane = () => ({ classList: { toggle() {} } }), panes = { tool: pane(), model: pane(), project: pane(), sessions: pane() };
    drawLists(panes, { data: own, state: { from: 5, to: 9, filters: none, by: 'tool', metric: 'cost', view: 'trend', sort: 'cost', query: '' }, status: { progress: { done: 0, total: 0 } }, format: String });
    const marks = Object.fromEntries([...panes.tool.innerHTML.matchAll(/data-k="(\d)"[\s\S]*?class="d num">([^<]*)</g)].map(([, k, mark]) => [k, mark]));
    assert.deepEqual(marks, { 0: '', 1: '新' });
  });
  it('额度没用过或已经用完时，不预测会用到多少', () => {
    const at = Date.UTC(2026, 11, 10, 8), hour = 3_600_000;
    const hint = (used) => quotaPanel(tiny(10, [[9, 0, 0, 5]]), { claude: { status: 'ok', windows: [{ kind: '5h', tool: 'claude', group: null, used, start: at - hour, end: at + 4 * hour }] }, codex: { windows: [] }, antigravity: { status: 'hidden' } }, at).match(/约用到 \d+%/)?.[0];
    assert.deepEqual([hint(0), hint(10), hint(100)], [undefined, '约用到 50%', undefined]);
  });
});

describe('战报图', () => {
  /** 不传 options.withCost 时，走的是战报自己的默认值。 */
  const draw = (range, options = {}, own = data) => cardSvg(
    { data: own, state: { filters: none, by: 'model', metric: 'cost', ...range }, status: { settings: { plans: { claude: 100 } } } },
    { icons: {}, logo: '', colorOf: (name) => `[${name}]`, ...options }
  );
  const words = (svg) => svg.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const ranges = { 今天: { from: data.today, to: data.today }, 一周: { from: data.today - 6, to: data.today }, 全部: { from: 0, to: data.today } };

  it('不带项目名、会话标题和路径，也没有没换掉的变量和坏掉的数字', () => {
    const secrets = [...data.projects.flatMap(({ name, path: where }) => [name, where]), ...data.sessions.map(({ title }) => title)];
    const filters = [none, ...data.projects.map((_, k) => ({ ...none, project: data.key('project', k) })), ...data.models.map((_, k) => ({ ...none, model: data.key('model', k) }))];
    for (const [name, range] of Object.entries(ranges)) for (const filter of filters) {
      if (!data.rowsIn(range.from, range.to, filter).length) continue;
      const svg = draw({ ...range, filters: filter }, { withCost: true });
      assert.deepEqual([...secrets, filter.model].filter((text) => text && svg.includes(text)), [], name);
      assert.doesNotMatch(svg, /var\(|NaN|Infinity|undefined/, name);
    }
  });
  it('默认不显示费用，打开后才有', () => {
    assert.doesNotMatch(draw(ranges.全部), /\$|倍/);
    assert.match(draw(ranges.全部, { withCost: true }), /\$[\d,.]+[\s\S]*倍/);
  });
  it('占比不到 1% 时也是合法的图，不会整张打不开', () => {
    const svg = draw({ from: 0, to: 9 }, {}, tiny(10, [[0, 0, 0, 100_000], [9, 1, 0, 500]]));
    assert.match(svg, /&lt;1%/);
    assert.doesNotMatch(svg, /<(?![/a-z])/);
  });
  it('小时数据没有项目和模型，筛了以后不写钟点，单日也不画小时柱', () => {
    const own = tiny(10, [[9, 0, 0, 1000], [9, 0, 1, 99_000]], [[9, 9, 0, 1000], [9, 20, 0, 99_000]]);
    assert.match(words(draw({ from: 9, to: 9 }, {}, own)), /20:00/);
    const filtered = draw({ from: 9, to: 9, filters: { ...none, project: '甲' } }, {}, own);
    assert.doesNotMatch(words(filtered), /\d:00/);
    assert.equal(filtered.split('<g stroke=')[1].split('</g>')[0].match(/<rect/g).length, 1);
    assert.doesNotMatch(words(draw({ from: 0, to: 9 }, {}, tiny(10, [[9, 0, 0, 1000]]))), /\d:00/, '没有小时数据');
  });
  it('没有会话明细时不写“0 个会话”', () => {
    assert.doesNotMatch(words(draw({ from: 0, to: 9 }, {}, tiny(10, [[8, 0, 0, 5], [9, 0, 0, 5]]))), /个会话/);
  });
  it('工具占比按 token 算', () => {
    const rows = data.rowsIn(0, data.today, none);
    const claude = rows.filter((r) => r[COL.tool] === data.find('tool', 'claude'));
    assert.ok(draw(ranges.全部).includes(`${Math.round((total(claude, tokensOf) / total(rows, tokensOf)) * 100)}%`));
  });
});

describe('年度总结战报图', () => {
  const draw = (state = {}, options = {}, own = data) => cardSvg(
    { data: own, state: { filters: none, by: 'model', metric: 'cost', from: own.today, to: own.today, ...state }, status: { settings: { plans: { claude: 100 } } } },
    { layout: 'annual', icons: {}, logo: '', colorOf: (name) => `[${name}]`, ...options }
  );
  const words = (svg) => svg.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  /** rows 每项是 [日期, 工具, 模型, token]，hours 每项是 [日期, 钟点, 工具, token]。 */
  const TOOLS = ['claude', 'codex', 'antigravity', 'workbuddy', 'cursor', 'gemini'];
  const MODELS = ['opus', 'gpt', 'flash', 'hy', 'auto', 'mini', 'nano', 'tiny'];
  const made = (today, rows, hours = []) => {
    const base = rows.map(([date]) => date).sort()[0];
    const at = (date) => Math.round((Date.parse(date) - Date.parse(base)) / 86_400_000);
    return new Data({
      base, now: Date.parse(`${today}T12:00Z`), zone: 'UTC', sessions: [], models: MODELS.map((name) => ({ name, forms: [name] })), tools: TOOLS.map((id) => ({ id, name: id })),
      projects: [{ kind: null, name: 'secret-proj', path: 'D:/secret-proj', forms: 1 }],
      rows: rows.map(([date, tool, model, n]) => [at(date), tool, model, 0, -1, n, 0, 0, 0, 1, 2]), hours: hours.map(([date, ...rest]) => [at(date), ...rest, 0])
    });
  };
  /** 某一栏里的名字和占比，从上到下。 */
  const column = (svg, x) => [...svg.matchAll(/<text x="(\d+)" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)].filter(([, , y]) => y >= 1000 && y < 1340).map(([, tx, y, text]) => ({ tx: Number(tx), y, text })).filter(({ tx }) => tx === x).map(({ text }) => text);

  it('不带项目名、会话标题和路径，也没有没换掉的变量和坏掉的数字', () => {
    const secrets = [...data.projects.flatMap(({ name, path: where }) => [name, where]), ...data.sessions.map(({ title }) => title)];
    const filters = [none, ...data.projects.map((_, k) => ({ ...none, project: data.key('project', k) })), ...data.models.map((_, k) => ({ ...none, model: data.key('model', k) })), ...data.tools.map(({ id }) => ({ ...none, tool: id }))];
    for (const filter of filters) for (const shown of [true, false]) {
      const svg = draw({ filters: filter }, { withCost: shown, details: shown });
      assert.deepEqual(secrets.filter((text) => text && svg.includes(text)), []);
      assert.doesNotMatch(svg, /var\(|NaN|Infinity|undefined|<(?![/a-z])/);
    }
  });

  it('不管现在选的是哪段时间，都用整年的数据', () => {
    const whole = draw({ from: 0, to: data.today });
    for (const range of [{ from: data.today, to: data.today }, { from: data.today - 6, to: data.today }, { from: 30, to: 60 }]) assert.equal(draw(range), whole);
    assert.match(words(whole), /5 月 28 日 到 12 月 23 日 2026 年度总结/);
    assert.ok(whole.includes(`>${tokens(total(data.rows, tokensOf))}<`));
  });

  it('数据跨年时一次只算一年，默认看选的时间结束的那年', () => {
    const own = made('2026-03-10', [['2025-11-20', 0, 0, 5000], ['2025-12-31', 0, 0, 700], ['2026-01-01', 1, 1, 30], ['2026-03-01', 1, 1, 40]]);
    const state = (from, to) => ({ filters: none, from: own.indexOf(Date.parse(from)), to: own.indexOf(Date.parse(to)) });
    assert.deepEqual(annualYears(own, { filters: none }), [2025, 2026]);
    assert.deepEqual([annualYear(own, state('2025-11-20', '2026-03-10')), annualYear(own, state('2025-12-01', '2025-12-31'))], [2026, 2025]);
    assert.match(words(draw({}, { year: 2025 }, own)), /11 月 20 日 到 12 月 31 日 2025 年度总结 5\.7K/);
    assert.match(words(draw({}, { year: 2026 }, own)), /1 月 1 日 到 3 月 10 日 2026 年度总结 70 /);
    // 按筛选后还有用量的年份给。
    assert.deepEqual(annualYears(own, { filters: { ...none, tool: 'claude' } }), [2025]);
    assert.equal(annualYear(own, { ...state('2026-03-01', '2026-03-10'), filters: { ...none, tool: 'claude' } }), 2025);
  });

  it('一月里默认给去年的，没有去年的才给今年的', () => {
    const both = made('2027-01-04', [['2026-06-01', 0, 0, 10], ['2027-01-02', 0, 0, 10]]);
    const fresh = made('2027-01-04', [['2027-01-02', 0, 0, 10]]);
    assert.deepEqual([both, fresh].map((own) => annualYear(own, { from: own.today, to: own.today, filters: none })), [2026, 2027]);
  });

  it('工具列前三、模型列前六，其余合成“其他”，加起来是全部', () => {
    const own = made('2026-12-20', MODELS.flatMap((_, k) => ['2026-10-05', '2026-12-05'].map((date) => [date, k % TOOLS.length, k, 900 - k * 100])));
    const facts = annualFacts(own, { from: 0, to: own.today, filters: none }, {}, false);
    assert.deepEqual([facts.tools.list.map(({ k }) => k), facts.tools.count], [[0, 1, 2, -1], 6]);
    assert.deepEqual([facts.models.list.map(({ k }) => k), facts.models.count], [[0, 1, 2, 3, 4, 5, -1], 8]);
    for (const { list } of [facts.tools, facts.models]) assert.equal(list.reduce((n, row) => n + row.tokens, 0), facts.sum);
    const svg = draw({}, {}, own);
    assert.deepEqual(column(svg, 122), ['Claude Code', 'Codex', 'Antigravity', '其他工具']);
    assert.deepEqual(column(svg, 568), ['opus', 'gpt', 'flash', 'hy', 'auto', 'mini', '其他模型']);
    assert.match(words(svg), /共 6 个工具[\s\S]*共 8 个模型/);
    // 图、比例条和模型的横条只用工具列表里有的颜色，不然有的颜色找不到名字。
    assert.deepEqual([...svg.matchAll(/y="406"[^>]*fill="([^"]+)"/g)].map(([, color]) => color).sort(), ['[--antigravity]', '[--claude]', '[--codex]', '[--other]']);
    assert.doesNotMatch(svg, /\[--(workbuddy|t\d|s\d)\]/);
  });

  it('只比名额多一个时直接写名字，不写“其他”', () => {
    const own = (n) => made('2026-12-20', Array.from({ length: n }, (_, k) => ['2026-12-05', Math.min(k, 3), k, 900 - k * 100]));
    assert.deepEqual([column(draw({}, {}, own(4)), 122).at(-1), column(draw({}, {}, own(7)), 568).at(-1), column(draw({}, {}, own(8)), 568).at(-1)], ['WorkBuddy', 'nano', '其他模型']);
  });

  it('模型的横条按工具分段', () => {
    const own = made('2026-12-20', [['2026-12-05', 0, 0, 300], ['2026-12-05', 2, 0, 100], ['2026-12-05', 1, 1, 200]]);
    const { models } = annualFacts(own, { from: 0, to: own.today, filters: none }, {}, false);
    assert.deepEqual(models.list.map(({ parts }) => parts), [[['var(--antigravity)', 0.25], ['var(--claude)', 0.75]], [['var(--codex)', 1]]]);
  });

  it('具体日期和占比默认不写，打开后才有', () => {
    const own = made('2026-12-20', [['2026-10-05', 0, 0, 1000], ['2026-12-05', 1, 1, 2000], ['2026-12-06', 1, 1, 500]], [['2026-12-05', 22, 1, 2000]]);
    const exact = [/占 \d+ 天中的/, /12\/5 到 12\/6/, /12 月 5 日/, /占全天/];
    const [off, on] = [draw({}, {}, own), draw({}, { details: true }, own)].map(words);
    for (const text of exact) { assert.doesNotMatch(off, text); assert.match(on, text); }
    // 数字本身都还在。
    for (const text of ['活跃天数 3 天', '最长连续 2 天', '最高一天 2.0K', '最常用的钟点 22:00']) assert.ok(off.includes(text), text);
    // 只有一个月的数据时，图上也不写是哪天最高。
    const month = made('2026-12-10', [['2026-12-01', 0, 0, 100], ['2026-12-06', 1, 1, 300]]);
    assert.doesNotMatch(words(draw({}, {}, month)), /12 月 6 日/);
  });

  it('名字太长时先缩小再截断，不会压到占比', () => {
    const own = made('2026-12-20', [['2026-12-05', 0, 0, 10], ['2026-12-05', 1, 1, 5]]);
    own.models[0].name = 'claude-sonnet-5-6';
    own.models[1].name = 'some-relay/very-long-model-name-with-suffix-20261001-thinking-high';
    const svg = draw({}, {}, own);
    assert.ok(svg.includes('font-size="28" font-weight="400" fill="[--ink]" text-anchor="start">claude-sonnet-5-6<'));
    assert.match(svg, /font-size="20"[^>]*>some-relay\/very-long[^<]*…</);
  });

  it('默认不显示费用，打开后才有', () => {
    assert.doesNotMatch(draw(), /\$|倍/);
    assert.match(draw({}, { withCost: true }), /\$[\d,.]+[\s\S]*倍/);
  });

  it('筛了项目或模型时没有小时数据，改写活跃日均', () => {
    const own = made('2026-12-20', [['2026-10-05', 0, 0, 1000], ['2026-12-05', 1, 1, 2000]], [['2026-10-05', 22, 0, 1000], ['2026-12-05', 22, 1, 2000]]);
    assert.match(words(draw({}, {}, own)), /22:00/);
    const filtered = words(draw({ filters: { ...none, project: 'D:/secret-proj' } }, {}, own));
    assert.doesNotMatch(filtered, /22:00/);
    assert.match(filtered, /活跃日均/);
  });

  it('只有一个月或一天的数据时画柱子，两个月以上画地层', () => {
    assert.match(words(draw({}, { details: true }, made('2026-12-10', [['2026-12-01', 0, 0, 100], ['2026-12-06', 1, 1, 300]]))), /用量分布 峰值 12 月 6 日/);
    const day = draw({}, { details: true }, made('2026-12-10', [['2026-12-10', 0, 0, 100]], [['2026-12-10', 9, 0, 100]]));
    assert.match(words(day), /用量分布 峰值 09:00[\s\S]*00:00 23:00/);
    assert.doesNotMatch(words(day), /到|活跃日均/);
    assert.match(words(draw()), /月度地层 峰值/);
  });

  it('英文版不漏中文', () => {
    setLanguage('en');
    try {
      const svg = draw({}, { withCost: true, details: true }, new Data(sampleSnapshot(now, 210, 'UTC', 'en')));
      assert.doesNotMatch(svg, /[\u4e00-\u9fff]/);
      for (const text of ['2026 YEAR IN REVIEW', 'Top tools', 'Top models', 'Other tools']) assert.ok(words(svg).includes(text), text);
    } finally { setLanguage('zh-CN'); }
  });
});
