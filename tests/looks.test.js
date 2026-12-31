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
import { strataSeries } from '../src/renderer/grids.js';
import { annualFacts, cardSvg } from '../src/renderer/panels/card.js';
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
  const drawAnnual = (range, options = {}, own = data) => cardSvg(
    { data: own, state: { filters: none, by: 'model', metric: 'cost', ...range }, status: { settings: { plans: { claude: 100 } } } },
    { layout: 'annual', icons: {}, logo: '', colorOf: (name) => `[${name}]`, ...options }
  );
  const words = (svg) => svg.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const multiMonth = (base, totalDays, entries, hours = []) => new Data({
    base, now: Date.parse(`${base}T12:00Z`) + (totalDays - 1) * 86_400_000, zone: 'UTC', sessions: [],
    models: [{ name: 'm', forms: ['m'] }],
    tools: ['claude', 'codex', 'antigravity', 'workbuddy'].map((id) => ({ id, name: id })),
    projects: ['secret-proj'].map((name) => ({ kind: null, name, path: `D:/${name}`, forms: 1 })),
    rows: entries.map(([day, tool, n, cost = 1]) => [day, tool, 0, 0, -1, n, 0, 0, 0, cost, 2]),
    hours: hours.map((h) => [...h, 0])
  });

  it('不带项目名、会话标题、路径或筛选模型名，且不含未替换变量或坏数字', () => {
    const secrets = [...data.projects.flatMap(({ name, path: where }) => [name, where]), ...data.sessions.map(({ title }) => title)];
    const ranges = [{ from: data.today, to: data.today }, { from: data.today - 20, to: data.today }, { from: 0, to: data.today }];
    const filters = [none, ...data.projects.map((_, k) => ({ ...none, project: data.key('project', k) })), ...data.models.map((_, k) => ({ ...none, model: data.key('model', k) }))];
    for (const range of ranges) for (const filter of filters) {
      if (!data.rowsIn(range.from, range.to, filter).length) continue;
      const svg = drawAnnual({ ...range, filters: filter }, { withCost: true });
      assert.deepEqual([...secrets, filter.model].filter((text) => text && svg.includes(text)), []);
      assert.doesNotMatch(svg, /var\(|NaN|Infinity|undefined/);
      assert.doesNotMatch(svg, /<(?![/a-z])/);
    }
  });

  it('默认不显示费用与订阅倍数，开启 withCost 后才显示', () => {
    const off = drawAnnual({ from: 0, to: data.today });
    assert.doesNotMatch(off, /\$|倍/);
    const on = drawAnnual({ from: 0, to: data.today }, { withCost: true });
    assert.match(on, /\$[\d,.]+/);
    assert.match(on, /倍/);
  });

  it('全年 12 个月与跨年区间渲染正确，包含月度地层、活跃天数、连击与峰值', () => {
    // 2026 全年 365 天
    const entries = Array.from({ length: 12 }, (_, m) => [m * 30, m < 6 ? 2 : 0, 1000 * (m + 1)]);
    entries.push([1, 2, 1200], [2, 2, 1500]);
    const fullYear = multiMonth('2026-01-01', 365, entries);
    const svg = drawAnnual({ from: 0, to: 364 }, {}, fullYear);
    assert.match(words(svg), /2026 年度总结/);
    assert.match(words(svg), /月度地层/);
    assert.match(words(svg), /14 天/);
    assert.match(words(svg), /3 天/);
    assert.match(svg, /<clipPath id="annual-clip">/);
    assert.doesNotMatch(svg, /var\(|NaN|Infinity|undefined/);

    // 跨年 2025-10 到 2026-03
    const cross = multiMonth('2025-10-01', 180, [[0, 2, 500], [40, 2, 500], [70, 0, 600], [100, 0, 700], [130, 1, 800], [160, 1, 900]]);
    const crossSvg = drawAnnual({ from: 0, to: 179 }, {}, cross);
    assert.match(words(crossSvg), /2025–2026 年度总结/);
    assert.match(words(crossSvg), /25\/10/);
    assert.match(words(crossSvg), /26\/3/);
  });

  it('主力工具演变覆盖单一工具、2-3 段切换与 4 段以上轮换', () => {
    const single = multiMonth('2026-01-01', 90, [[0, 0, 100], [35, 0, 200], [70, 0, 300]]);
    assert.match(annualFacts(single, { from: 0, to: 89, filters: none }, {}, false).evolution.text, /连续 3 个月位居第一/);

    const twoEras = multiMonth('2026-01-01', 120, [[0, 2, 100], [35, 2, 100], [70, 0, 200], [100, 0, 200]]);
    assert.match(annualFacts(twoEras, { from: 0, to: 119, filters: none }, {}, false).evolution.text, /→/);

    const fourEras = multiMonth('2026-01-01', 150, [[0, 0, 100], [35, 1, 100], [70, 2, 100], [100, 0, 100], [130, 3, 100]]);
    assert.match(annualFacts(fourEras, { from: 0, to: 149, filters: none }, {}, false).evolution.text, /登顶月榜/);
  });

  it('筛了项目或模型后不显示最猛时段，自动回退到活跃日均', () => {
    const own = multiMonth('2026-06-01', 60, [[0, 0, 1000], [35, 1, 2000]], [[0, 22, 0, 1000], [35, 22, 1, 2000]]);
    assert.match(words(drawAnnual({ from: 0, to: 59 }, {}, own)), /22:00/);
    const filtered = drawAnnual({ from: 0, to: 59, filters: { ...none, project: 'D:/secret-proj' } }, {}, own);
    assert.doesNotMatch(words(filtered), /22:00/);
    assert.match(words(filtered), /活跃日均/);
  });

  it('单日与单月区间回退为柱状分布，英文版不泄漏中文', () => {
    const oneMonth = multiMonth('2026-12-01', 10, [[0, 0, 100], [5, 1, 300], [9, 2, 200]], [[9, 10, 2, 200]]);
    assert.match(words(drawAnnual({ from: 0, to: 9 }, {}, oneMonth)), /用量分布/);
    assert.match(words(drawAnnual({ from: 9, to: 9 }, {}, oneMonth)), /200/);

    setLanguage('en');
    try {
      const enData = new Data(sampleSnapshot(now, 210, 'UTC', 'en'));
      const enSvg = drawAnnual({ from: 0, to: enData.today }, { withCost: true }, enData);
      assert.doesNotMatch(enSvg, /[\u4e00-\u9fff]/);
      assert.match(words(enSvg), /YEAR IN REVIEW/);
      assert.match(words(enSvg), /Monthly strata/);
      assert.match(words(enSvg), /Lead tool shift/);
    } finally { setLanguage('zh-CN'); }
  });

  it('14 个月跨年刻度不拥挤重叠，长工具名三段演变完整显示', () => {
    const m14 = new Data({
      base: '2025-11-01', now: Date.parse('2025-11-01T12:00Z') + 424 * 86_400_000, zone: 'UTC', sessions: [],
      models: [{ name: 'm', forms: ['m'] }],
      tools: ['copilot', 'dsh', 'antigravity'].map((id) => ({ id, name: id })),
      projects: [{ kind: 'unknown', name: '', path: '', forms: 0 }],
      rows: [
        [0, 0, 500], [35, 0, 500], [70, 0, 500],
        [105, 1, 600], [140, 1, 600], [175, 1, 600],
        [210, 2, 700], [250, 2, 700], [300, 2, 700], [350, 2, 700], [400, 2, 700]
      ].map(([day, tool, n]) => [day, tool, 0, 0, -1, n, 0, 0, 0, 1, 2]),
      hours: []
    });
    for (const lang of ['zh-CN', 'en']) {
      setLanguage(lang);
      const svg = drawAnnual({ from: 0, to: 424 }, {}, m14);
      const xs = [...svg.matchAll(/<text x="([^"]+)" y="902"[^>]*>[^<]+<\/text>/g)].map((m) => Number(m[1]));
      assert.ok(xs.length >= 2, lang);
      for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 95, `${lang} tick gap too small: ${xs[i] - xs[i - 1]}`);
      for (const name of ['GitHub Copilot CLI', 'DeepSeek Harness', 'Antigravity']) assert.ok(svg.includes(name), `${lang} truncated ${name}`);
    }
    setLanguage('zh-CN');
  });

  it('同年头部不重复年份，跨年头部和峰值日期带年份，演变文案区分空档月', () => {
    const sameYear = drawAnnual({ from: 0, to: data.today }, {}, data);
    assert.match(words(sameYear), /5 月 28 日 到 12 月 23 日/);
    assert.doesNotMatch(words(sameYear), /2026 年 5 月 28 日 到 2026 年 12 月 23 日/);

    const twoEras = multiMonth('2026-06-01', 120, [[0, 0, 500], [35, 0, 500], [70, 1, 600], [100, 1, 600]]);
    assert.match(words(drawAnnual({ from: 0, to: 119 }, {}, twoEras)), /6–7 月 Claude Code/);

    const cross = multiMonth('2025-10-01', 180, [[0, 2, 500], [40, 2, 500], [70, 0, 600], [160, 0, 900]]);
    const crossSvg = drawAnnual({ from: 0, to: 179 }, {}, cross);
    assert.match(words(crossSvg), /2025 年 10 月 1 日 到 2026 年 3 月 29 日/);
    assert.match(words(crossSvg), /2026 年 3 月 10 日/);

    const withGap = multiMonth('2026-01-01', 80, [[0, 0, 100], [70, 0, 200]]);
    assert.match(annualFacts(withGap, { from: 0, to: 79, filters: none }, {}, false).evolution.text, /领跑全部 2 个活跃月/);
    setLanguage('en');
    assert.match(annualFacts(withGap, { from: 0, to: 79, filters: none }, {}, false).evolution.text, /led all 2 active months/);
    const contiguous = multiMonth('2026-01-01', 80, [[0, 0, 100], [35, 0, 150], [70, 0, 200]]);
    assert.match(annualFacts(contiguous, { from: 0, to: 79, filters: none }, {}, false).evolution.text, /led all 3 months/);
    setLanguage('zh-CN');
    assert.match(annualFacts(contiguous, { from: 0, to: 79, filters: none }, {}, false).evolution.text, /连续 3 个月位居第一/);
  });

  it('单日不显示多余的活跃日均，且 SVG 不依赖 --track 变量', () => {
    const singleDay = drawAnnual({ from: data.today, to: data.today }, {}, data);
    assert.doesNotMatch(words(singleDay), /活跃日均/);
    setLanguage('en');
    assert.doesNotMatch(words(drawAnnual({ from: data.today, to: data.today }, {}, data)), /\/ active day/);
    setLanguage('zh-CN');

    const strictColor = (name) => {
      if (name === '--track') throw new Error('unexpected --track');
      return '#123456';
    };
    const svg = drawAnnual({ from: 0, to: data.today }, { colorOf: strictColor }, data);
    assert.doesNotMatch(svg, /fill=""/);
  });
});
