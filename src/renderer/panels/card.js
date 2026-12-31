import { t } from '../../shared/i18n/index.js';
import { iconName, toolName } from '../../shared/tools.js';
import { bands } from '../charts/strata.js';
import { COL, costOf, groupBy, tokensOf, total } from '../data.js';
import { dollars, esc, isoDate, percent, tokens, two } from '../format.js';
import { calendarDays, strataSeries, streaks } from '../grids.js';
import { payback } from '../plans.js';
import { collectSessions } from './lists.js';

const [W, H, M] = [1080, 1350, 72];
const AH = 1440;
const [BAND_TOP, BAND_BASE] = [450, 850];
const TEXT = "'Segoe UI Variable Text','Segoe UI','Microsoft YaHei UI','PingFang SC',system-ui,sans-serif";
const NUMBER = `Bahnschrift,'DIN Alternate',${TEXT}`;

const visualLen = (s) => [...String(s ?? '')].reduce((n, ch) => n + (/[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1.8 : 1), 0);
const clipVisual = (value, maxLen) => {
  const chars = [...String(value ?? '')];
  let len = 0;
  for (let i = 0; i < chars.length; i++) {
    len += /[\u3000-\u9fff\uff00-\uffef]/.test(chars[i]) ? 1.8 : 1;
    if (len > maxLen) return `${chars.slice(0, Math.max(0, i - 1)).join('')}…`;
  }
  return chars.join('');
};
/** 名字放不下时先缩小字号，还放不下再截断。返回 [字号, 名字]。 */
const fit = (name, width, size) => {
  const room = (s) => width / (s * 0.56);
  const own = Math.max(20, Math.min(size, Math.floor((size * room(size)) / visualLen(name))));
  return [own, clipVisual(name, room(own))];
};
const resolveVars = (svg, colorOf) => svg.replace(/((?:fill|stroke)=")var\((--[\w-]+)\)(")/g, (_, pre, name, post) => `${pre}${colorOf(name)}${post}`);

/** 选中时间里各个钟点的用量：[钟点, 工具, token]。小时数据没有模型和项目，筛了它们就返回空，免得把全部用量当成筛选后的。 */
function hourly(data, { from, to, filters }) {
  if (filters.model !== null || filters.project !== null) return [];
  const only = filters.tool === null ? null : data.find('tool', filters.tool);
  return data.hours
    .filter(([day, hour, tool, v]) => v > 0 && day >= from && day <= to && hour >= 0 && hour < 24 && (only === null || only === tool))
    .map(([, hour, tool, v]) => [hour, tool, v]);
}

/** 战报上的数字。只有总数和工具，不含项目名、会话标题和提问，发出去不会带上隐私。 */
export function cardFacts(data, state, plans, withCost) {
  const own = { ...state, metric: 'tokens', by: 'tool' };
  const rows = data.rowsIn(state.from, state.to, state.filters);
  const sum = total(rows, tokensOf);
  const days = calendarDays(data, own);
  const [busiest] = [...groupBy(hourly(data, state), 0, ([, , v]) => v)].sort((a, b) => b[1] - a[1]);
  const back = withCost ? payback(data, state, plans) : null;
  return {
    sum, days: [...days.values()].filter(Boolean).length, sessions: collectSessions(data, own).length,
    tools: [...groupBy(rows, COL.tool, tokensOf)].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => ({ id: data.tools[k].id, color: data.color('tool', k), share: sum ? v / sum : 0 })),
    facts: [
      // 只有一天时，连续天数和最高一天都是废话，换成消息数。
      ...(state.from === state.to ? [[t('fact.messages'), total(rows, (r) => r[COL.messages]).toLocaleString('en-US')]]
        : [[t('card.streak'), t('fact.days', streaks(data, own).best)], [t('card.peak'), tokens(Math.max(0, ...days.values()))]]),
      ...(busiest ? [[t('card.hour'), `${two(busiest[0])}:00`]] : []),
      ...(withCost ? [[t('card.cost'), dollars(total(rows, costOf))]] : []),
      ...(back ? [[t('card.payback'), t('card.times', back.times.toFixed(1))]] : [])
    ]
  };
}

/** 区间内最长连续活跃段及其起止日期索引。 */
function bestStreakRange(daysMap, from, to) {
  let [best, bestFrom, bestTo] = [0, -1, -1];
  let [run, runStart] = [0, from];
  for (let day = from; day <= to; day++) {
    if (daysMap.get(day) > 0) {
      if (run === 0) runStart = day;
      run++;
      if (run > best) [best, bestFrom, bestTo] = [run, runStart, day];
    } else run = 0;
  }
  return { best, from: bestFrom, to: bestTo };
}

/** 能出年度总结的年份：按现在的筛选有用量的那些年。一点都没有时给今年。 */
export function annualYears(data, { filters }) {
  const years = new Set(data.rowsIn(0, data.today, filters).filter((r) => tokensOf(r) > 0).map((r) => data.date(r[COL.day]).getUTCFullYear()));
  return years.size ? [...years].sort((a, b) => a - b) : [data.date(data.today).getUTCFullYear()];
}

/** 先看哪一年：选的时间结束在哪年就看哪年。一月里今年才刚开头，有去年的就先给去年的。 */
export function annualYear(data, state) {
  const years = annualYears(data, state);
  const now = data.date(data.today);
  const ended = data.date(state.to).getUTCFullYear();
  const wanted = ended === now.getUTCFullYear() && now.getUTCMonth() === 0 ? ended - 1 : ended;
  return years.findLast((year) => year <= wanted) ?? years[0];
}

/** 那一年里有记录的部分。年度总结写着“年度”，所以不管界面上选的是哪段时间，都用整年的。 */
function yearRange(data, year) {
  return { from: Math.max(0, data.indexOf(Date.UTC(year, 0, 1))), to: Math.min(data.today, data.indexOf(Date.UTC(year, 11, 31))) };
}

/** 前 limit 名单独列，剩下的合成一行“其他”。正好多出一个时直接写它的名字，反正都占一行。 */
function leading(rows, dim, limit) {
  const ranked = [...groupBy(rows, COL[dim], tokensOf)].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const sum = ranked.reduce((n, [, v]) => n + v, 0);
  const own = ranked.slice(0, ranked.length > limit + 1 ? limit : limit + 1);
  const rest = ranked.slice(own.length).reduce((n, [, v]) => n + v, 0);
  const list = [...own, ...(rest ? [[-1, rest]] : [])].map(([k, v]) => ({ k, tokens: v, share: v / sum }));
  return { list, count: ranked.length };
}

/** 同一年里从 from 到 to 的每个月，以及各层在那个月的用量。 */
function monthly(data, rows, { from, to }, layerOf) {
  const start = data.date(from);
  const first = start.getUTCMonth();
  const months = Array.from({ length: data.date(to).getUTCMonth() - first + 1 }, (_, i) => ({ date: new Date(Date.UTC(start.getUTCFullYear(), first + i, 1)), total: 0, layers: new Map() }));
  for (const r of rows) {
    const month = months[data.date(r[COL.day]).getUTCMonth() - first];
    const [key, v] = [layerOf(r[COL.tool]), tokensOf(r)];
    month.total += v;
    month.layers.set(key, (month.layers.get(key) ?? 0) + v);
  }
  return months;
}

/** 年度总结上的数字，state 的起止要在同一年里。有工具名和模型名，没有项目名、会话标题和提问。 */
export function annualFacts(data, state, plans, withCost) {
  const own = { ...state, metric: 'tokens', by: 'tool' };
  const rows = data.rowsIn(state.from, state.to, state.filters);
  const sum = total(rows, tokensOf);
  const daysMap = calendarDays(data, own);
  const activeDays = [...daysMap.values()].filter((v) => v > 0).length;
  const [peakDay] = [...daysMap].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const hourRows = hourly(data, state);
  const [busiest] = [...groupBy(hourRows, 0, ([, , v]) => v)].sort((a, b) => b[1] - a[1]);

  // 图和比例条的分层跟下面的工具列表一样，每种颜色才都能找到名字。
  const tools = leading(rows, 'tool', 3);
  for (const row of tools.list) row.color = data.color('tool', row.k);
  const layerOf = (tool) => (tools.list.some(({ k }) => k === tool) ? tool : -1);
  const order = data.seriesOrder('tool');
  const place = ({ k }) => (order.includes(k) ? order.indexOf(k) : order.length);
  const layers = [...tools.list].sort((a, b) => place(a) - place(b));
  // 模型的横条按工具分段，和界面上的列表一样，看得出是在哪里用的。
  const models = leading(rows, 'model', 6);
  const named = new Set(models.list.map(({ k }) => k));
  for (const row of models.list) {
    const used = groupBy(rows.filter((r) => (row.k < 0 ? !named.has(r[COL.model]) : r[COL.model] === row.k)).map((r) => [layerOf(r[COL.tool]), tokensOf(r)]), 0, ([, v]) => v);
    row.parts = layers.filter(({ k }) => used.get(k) > 0).map(({ k, color }) => [color, used.get(k) / row.tokens]);
  }
  const months = monthly(data, rows, state, layerOf);
  const cost = withCost ? total(rows, costOf) : null;
  return {
    sum, activeDays, tools, models, layers, layerOf, months, cost,
    year: data.date(state.from).getUTCFullYear(),
    messages: total(rows, (r) => r[COL.messages]),
    cacheShare: sum ? total(rows, (r) => r[COL.cacheRead]) / sum : 0,
    spanDays: state.to - state.from + 1,
    dailyAvg: activeDays ? sum / activeDays : 0,
    sessions: collectSessions(data, own).length,
    streak: bestStreakRange(daysMap, state.from, state.to),
    peakDay: peakDay ? { day: peakDay[0], value: peakDay[1] } : null,
    peakMonth: months.reduce((best, m) => (m.total > (best?.total ?? 0) ? m : best), null),
    busiestHour: busiest ? { hour: busiest[0], share: busiest[1] / hourRows.reduce((n, [, , v]) => n + v, 0) } : null,
    perMillion: withCost && sum ? (cost / sum) * 1e6 : 0,
    back: withCost ? payback(data, state, plans) : null
  };
}

/** 8 天以上画成地层，再短就一天一根柱子，只有一天时尽量一小时一根。 */
function picture(data, state) {
  const own = { ...state, metric: 'tokens', by: 'tool' };
  const n = state.to - state.from + 1;
  const scale = (max) => (v) => BAND_BASE - (v / max) * (BAND_BASE - BAND_TOP);
  const layers = n >= 8 ? strataSeries(data, own) : [];
  if (layers.length) {
    const y = scale(Math.max(1, ...layers[0].values.map((_, i) => layers.reduce((sum, { values }) => sum + values[i], 0))));
    // 两头伸到画面外一点，描边才不会在边上露出一条线。
    return bands(layers, (i) => (i * (W + 8)) / (n - 1) - 4, y).map((d, j) => `<path fill="${data.color('tool', layers[j].key)}" d="${d}"/>`).join('');
  }
  const hours = n === 1 ? hourly(data, state) : [];
  const cells = hours.length ? hours : data.rowsIn(state.from, state.to, state.filters).map((r) => [r[COL.day] - state.from, r[COL.tool], tokensOf(r)]);
  const bins = Array.from({ length: hours.length ? 24 : n }, () => new Map());
  for (const [i, tool, v] of cells) bins[i].set(data.series('tool', tool), (bins[i].get(data.series('tool', tool)) ?? 0) + v);
  const y = scale(Math.max(1, ...bins.map((bin) => [...bin.values()].reduce((a, b) => a + b, 0))));
  const step = (W - M * 2) / bins.length;
  const width = Math.min(120, step * 0.76);
  return bins.map((bin, i) => {
    let sum = 0;
    return data.seriesOrder('tool').filter((k) => bin.has(k)).map((k) => {
      const [bottom, top] = [y(sum), y(sum += bin.get(k))];
      return `<rect x="${M + i * step + (step - width) / 2}" y="${top}" width="${width}" height="${bottom - top}" fill="${data.color('tool', k)}"/>`;
    }).join('');
  }).join('');
}

/** 年度总结中间的图：每个月叠成地层；只有一个月或一天的数据时，改画每天或每小时的柱子，details 决定写不写是哪天最高。 */
function annualChart(data, state, facts, text, details) {
  const [x0, x1, top, base] = [M, W - M, 676, 868];
  const chartW = x1 - x0;
  const heading = (title, note) => `${text(x0, 638, 28, esc(title), { weight: 600 })}${note ? text(x1, 638, 24, esc(note), { fill: '--ink-2', anchor: 'end' }) : ''}`;
  const grids = [0.5, 1].map((f) => base - f * (base - top)).map((y) => `<line x1="${x0}" x2="${x1}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="1.5" stroke-dasharray="6 6"/>`).join('')
    + `<line x1="${x0}" x2="${x1}" y1="${base}" y2="${base}" stroke="var(--line)" stroke-width="2"/>`;

  if (facts.months.length > 1 && facts.layers.length) {
    const last = facts.months.length - 1;
    const x = (i) => x0 + (i * chartW) / last;
    const y = (v) => base - (v / facts.peakMonth.total) * (base - top);
    const drawn = bands(facts.layers.map(({ k }) => ({ values: facts.months.map(({ layers }) => layers.get(k) ?? 0) })), x, y).map((d, i) => `<path fill="${facts.layers[i].color}" d="${d}"/>`).join('');
    const ticks = facts.months.map(({ date }, i) => text(x(i), 902, 21, esc(t('date.month', date)), { font: NUMBER, fill: '--ink-2', anchor: i ? (i < last ? 'middle' : 'end') : 'start' })).join('');
    const peak = x(facts.months.indexOf(facts.peakMonth));
    return `${heading(t('card.monthlyTitle'), t('card.peakMonth', t('date.month', facts.peakMonth.date), tokens(facts.peakMonth.total)))}
      ${grids}<clipPath id="annual-clip"><rect x="${x0}" y="${top - 10}" width="${chartW}" height="${base - top + 12}"/></clipPath>
      <g clip-path="url(#annual-clip)" stroke="var(--bg)" stroke-width="2.5" stroke-linejoin="round">${drawn}</g>
      <line x1="${peak}" x2="${peak}" y1="${top}" y2="${base}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="4 4" opacity=".45"/>
      <circle cx="${peak}" cy="${top}" r="6.5" fill="var(--ink)" stroke="var(--bg)" stroke-width="3"/>${ticks}`;
  }

  const n = state.to - state.from + 1;
  const hours = n === 1 ? hourly(data, state) : [];
  const cells = hours.length ? hours : data.rowsIn(state.from, state.to, state.filters).map((r) => [r[COL.day] - state.from, r[COL.tool], tokensOf(r)]);
  const bins = Array.from({ length: hours.length ? 24 : n }, () => new Map());
  for (const [i, tool, v] of cells) bins[i].set(facts.layerOf(tool), (bins[i].get(facts.layerOf(tool)) ?? 0) + v);
  const max = Math.max(1, ...bins.map((bin) => [...bin.values()].reduce((a, b) => a + b, 0)));
  const y = (v) => base - (v / max) * (base - top);
  const step = chartW / bins.length;
  const barW = Math.min(48, step * 0.72);
  const bars = bins.map((bin, i) => {
    let sum = 0;
    return facts.layers.filter(({ k }) => bin.has(k)).map(({ k, color }) => {
      const [bottom, roof] = [y(sum), y(sum += bin.get(k))];
      return `<rect x="${x0 + i * step + (step - barW) / 2}" y="${roof}" width="${barW}" height="${Math.max(1, bottom - roof)}" fill="${color}"/>`;
    }).join('');
  }).join('');
  const [left, right] = hours.length ? ['00:00', '23:00'] : [t('date.short', data.date(state.from)), n > 1 ? t('date.short', data.date(state.to)) : ''];
  const note = !details ? '' : n > 1 && facts.peakDay ? t('card.peakMonth', t('date.long', data.date(facts.peakDay.day)), tokens(facts.peakDay.value))
    : facts.busiestHour ? t('card.peakMonth', `${two(facts.busiestHour.hour)}:00`, percent(facts.busiestHour.share)) : '';
  return `${heading(t('card.dailyTitle'), note)}
    ${grids}<g stroke="var(--bg)" stroke-width="1.5">${bars}</g>
    ${text(x0, 902, 21, esc(left), { font: NUMBER, fill: '--ink-2' })}${right ? text(x1, 902, 21, esc(right), { font: NUMBER, fill: '--ink-2', anchor: 'end' }) : ''}`;
}

function renderAnnual({ data, state, status }, { withCost, details, icons, logo, colorOf }) {
  const facts = annualFacts(data, state, status.settings.plans ?? {}, withCost);
  const single = state.from === state.to;
  const [from, to] = [state.from, state.to].map((day) => t('date.long', data.date(day)));
  const text = (x, y, size, body, { font = TEXT, fill = '--ink', anchor = 'start', weight = 400, spacing = '' } = {}) =>
    `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="var(${fill})" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ''}>${body}</text>`;
  const rule = (y, width = 1.5) => `<line x1="${M}" x2="${W - M}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="${width}"/>`;
  const barW = W - M * 2;

  // 大数字下面的比例条，颜色对应下面的工具列表。
  let cursor = M;
  const composition = facts.layers.map(({ color, share }, i) => {
    const x = cursor;
    cursor += barW * share;
    return `<rect x="${x.toFixed(1)}" y="406" width="${Math.max(1, barW * share - (i < facts.layers.length - 1 ? 2 : 0)).toFixed(1)}" height="12" rx="3" fill="${color}"/>`;
  }).join('');

  const last = facts.busiestHour
    ? [t('card.hour'), `${two(facts.busiestHour.hour)}:00`, t('card.hourShare', percent(facts.busiestHour.share))]
    : [t('card.dailyAvg'), tokens(facts.dailyAvg), t('card.messagesCount', facts.messages.toLocaleString('en-US'))];
  const active = [t('card.activeDays'), t('fact.days', facts.activeDays)];
  const { streak, peakDay } = facts;
  const stats = single
    ? [[...active, ''], [t('fact.messages'), facts.messages.toLocaleString('en-US'), ''], [t('fact.cache'), percent(facts.cacheShare), ''], last]
    : [
      [...active, t('card.activeRate', percent(facts.activeDays / facts.spanDays), facts.spanDays)],
      [t('card.streak'), t('fact.days', streak.best), streak.best > 1 ? t('date.between', ...[streak.from, streak.to].map((day) => t('date.short', data.date(day)))) : ''],
      [t('card.peak'), tokens(peakDay?.value ?? 0), peakDay ? t('date.long', data.date(peakDay.day)) : ''],
      last
    ];
  // 每项下面的小字写着具体日期和占比，有人不想公开，所以默认不写，这时上下居中。
  const drop = details ? 0 : 13;
  const statGrid = stats.map(([label, value, sub], i) => {
    const line = M + (i * barW) / 4;
    const x = line + (i ? 20 : 0);
    return `${i ? `<line x1="${line}" x2="${line}" y1="466" y2="568" stroke="var(--line)" stroke-width="1.5"/>` : ''}${text(x, 484 + drop, 23, esc(label), { fill: '--ink-2' })}${text(x, 536 + drop, 44, esc(value), { font: NUMBER, weight: 600 })}${details && sub ? text(x, 568, 20, esc(sub), { fill: '--ink-2' }) : ''}`;
  }).join('');

  // 左边工具，右边模型，上下对齐。超过四行时改用矮一点的行，用量挪到占比前面。
  const column = 440;
  const ranking = ({ list }, x, title, count, nameOf, markOf) => {
    const most = Math.max(...list.map(({ share }) => share));
    const short = list.length > 4;
    const [top, tall, size, thick, length] = short ? [1012, 8, 25, 6, column] : [1022, 18, 28, 10, 330];
    const pitch = Math.min(short ? 70 : 110, (1312 - top - tall - thick) / Math.max(1, list.length - 1));
    return `${text(x, 966, 28, esc(title), { weight: 600 })}${text(x + column, 966, 24, esc(count), { fill: '--ink-2', anchor: 'end' })}${list.map((row, i) => {
      const y = top + i * pitch;
      const mark = markOf?.(row, y) ?? '';
      const indent = mark ? 50 : 0;
      const [own, name] = fit(nameOf(row.k), column - indent - (short ? 160 : 84), size);
      const bar = (width, body) => `<rect x="${x}" y="${(y + tall).toFixed(1)}" width="${width.toFixed(1)}" height="${thick}" rx="${thick / 2}" ${body}/>`;
      const width = Math.max(thick, (length * row.share) / most);
      const id = `bar-${x}-${i}`;
      let from = x;
      const parts = (row.parts ?? [[row.color, 1]]).map(([color, share]) => { const left = from; from += width * share; return `<rect x="${left.toFixed(1)}" y="${(y + tall).toFixed(1)}" width="${(width * share).toFixed(1)}" height="${thick}" fill="${color}"/>`; }).join('');
      return `${mark}${text(x + indent, y, own, esc(name))}${text(x + column, y, size, esc(percent(row.share)), { font: NUMBER, anchor: 'end', weight: 600 })}
        ${text(x + column - (short ? 68 : 0), short ? y : y + 30, 21, esc(tokens(row.tokens)), { font: NUMBER, fill: '--ink-2', anchor: 'end' })}
        ${bar(length, 'fill="var(--line)" opacity=".45"')}<clipPath id="${id}">${bar(width, '')}</clipPath><g clip-path="url(#${id})">${parts}</g>`;
    }).join('')}`;
  };
  const toolMark = ({ k, color }, y) => {
    const icon = k >= 0 && icons[data.tools[k].id];
    return icon ? `<image href="${icon}" x="${M}" y="${y - 29}" width="38" height="38"/>` : `<rect x="${M + 8}" y="${y - 21}" width="22" height="22" rx="6" fill="${color}"/>`;
  };
  const toolList = ranking(facts.tools, M, t('card.toolsTitle'), t('card.toolsCount', facts.tools.count), (k) => (k < 0 ? t('other.tool') : toolName(data.tools[k].id)), toolMark);
  const modelList = ranking(facts.models, W - M - column, t('card.modelsTitle'), t('card.modelsCount', facts.models.count), (k) => data.seriesName('model', k));

  const footer = withCost
    ? [
        [t('card.cost'), dollars(facts.cost)], [t('fact.price'), dollars(facts.perMillion)],
        facts.back ? [t('card.payback'), t('card.times', facts.back.times.toFixed(1))] : [t('fact.cache'), percent(facts.cacheShare)]
      ].map(([label, value], i) => `${text(M + (i * barW) / 3, 1388, 30, esc(value), { font: NUMBER, weight: 600 })}${text(M + (i * barW) / 3, 1418, 21, esc(label), { fill: '--ink-2' })}`).join('')
    : `${text(M, 1398, 23, esc(t('card.annualFooter', facts.messages.toLocaleString('en-US'), percent(facts.cacheShare))), { fill: '--ink-2' })}${text(W - M, 1398, 22, facts.year, { font: NUMBER, fill: '--ink-2', anchor: 'end' })}`;

  return resolveVars(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${AH}" viewBox="0 0 ${W} ${AH}"><rect width="${W}" height="${AH}" fill="var(--bg)"/>
    <svg x="${M}" y="62" width="44" height="44" viewBox="30 28 196 200">${logo}</svg>
    ${text(M + 58, 96, 34, 'TokStrata', { font: NUMBER, weight: 600 })}
    ${text(W - M, 94, 24, esc(single ? from : t('date.between', from, to)), { fill: '--ink-2', anchor: 'end' })}
    ${text(M, 164, 24, esc(t('card.annualKicker', facts.year)), { font: NUMBER, fill: '--ink-2', weight: 600, spacing: '2' })}
    ${text(M - 8, 326, 186, `${esc(tokens(facts.sum))}<tspan dx="18" font-family="${TEXT}" font-size="34" font-weight="400" fill="var(--ink-2)">${esc(t('unit.tokens'))}</tspan>`, { font: NUMBER, weight: 600 })}
    ${text(M, 376, 27, esc(t('card.annualLead', facts.activeDays, facts.spanDays, facts.sessions, tokens(facts.dailyAvg))), { fill: '--ink-2' })}
    ${composition}${rule(448)}${statGrid}${rule(584)}
    ${annualChart(data, state, facts, text, details)}
    ${toolList}${modelList}
    ${rule(1348, 2)}${footer}</svg>`, colorOf);
}

/** 拼成一张独立的 SVG。单独成图后读不到页面的样式，所以颜色先换成实际的值，图标由调用的地方转成内嵌数据传进来。 */
export function cardSvg(view, { withCost = false, details = false, layout = 'standard', year, icons, logo, colorOf }) {
  const { data, state, status } = view;
  if (layout === 'annual') return renderAnnual({ data, status, state: { ...state, ...yearRange(data, year ?? annualYear(data, state)) } }, { withCost, details, icons, logo, colorOf });
  const { sum, days, sessions, tools, facts } = cardFacts(data, state, status.settings.plans ?? {}, withCost);
  const [from, to] = [data.date(state.from), data.date(state.to)];
  const period = state.from === state.to ? t('date.full', from) : t('date.between', t('date.long', from), t('date.long', to));
  const text = (x, y, size, body, { font = TEXT, fill = '--ink', anchor = 'start', weight = 400 } = {}) => `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="var(${fill})" text-anchor="${anchor}">${body}</text>`;
  const bar = 380;
  const leadShare = tools[0]?.share || 1;
  const rows = tools.map(({ id, color, share }, i) => {
    const y = 940 + i * 66;
    return `${icons[id] ? `<image href="${icons[id]}" x="${M}" y="${y - 34}" width="48" height="48"/>` : `<rect x="${M + 12}" y="${y - 22}" width="24" height="24" rx="6" fill="${color}"/>`}
      ${text(M + 66, y, 32, esc(toolName(id)))}<rect x="${W - M - 110 - bar}" y="${y - 18}" width="${Math.max(14, (bar * share) / leadShare)}" height="14" rx="7" fill="${color}"/>${text(W - M, y, 34, esc(percent(share)), { font: NUMBER, anchor: 'end' })}`;
  });
  const columns = facts.map(([name, value], i) => {
    const x = M + (i * (W - M * 2)) / Math.max(3, facts.length);
    return text(x, 1262, 46, esc(value), { font: NUMBER }) + text(x, 1300, 24, esc(name), { fill: '--ink-2' });
  });
  return resolveVars(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="var(--bg)"/>
    <svg x="${M}" y="66" width="44" height="44" viewBox="30 28 196 200">${logo}</svg>${text(M + 58, 102, 36, 'TokStrata', { font: NUMBER, weight: 600 })}${text(W - M, 100, 28, esc(period), { fill: '--ink-2', anchor: 'end' })}
    ${text(M - 8, 318, 200, `${esc(tokens(sum))}<tspan dx="20" font-family="${TEXT}" font-size="36" fill="var(--ink-2)">${esc(t('unit.tokens'))}</tspan>`, { font: NUMBER })}${text(M, 384, 32, esc(t('card.lead', days, sessions)), { fill: '--ink-2' })}
    <g stroke="var(--bg)" stroke-width="3" stroke-linejoin="round">${picture(data, state)}</g>
    ${rows.join('')}<path d="M${M} 1200H${W - M}" stroke="var(--line)" stroke-width="2"/>${columns.join('')}</svg>`, colorOf);
}

const readAsUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function toPng(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = new OffscreenCanvas(image.naturalWidth || W, image.naturalHeight || H);
  canvas.getContext('2d').drawImage(image, 0, 0);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

export async function openCard(dialog, view, bridge) {
  const { data, state, status } = view;
  const files = status.settings.icons ? data.tools.map(({ id }) => id).filter(iconName) : [];
  const icons = Object.fromEntries(await Promise.all(files.map(async (id) => {
    try {
      const response = await fetch(`icons/${iconName(id)}.png`);
      return [id, response.ok ? await readAsUrl(await response.blob()) : ''];
    } catch { return [id, '']; }
  })));
  const style = getComputedStyle(document.documentElement);
  const logo = document.querySelector('header h1 svg').innerHTML;
  const years = annualYears(data, state);
  let [layout, year] = ['standard', annualYear(data, state)];
  const url = (shown) => `data:image/svg+xml,${encodeURIComponent(cardSvg(view, { layout, year, ...shown, icons, logo, colorOf: (name) => style.getPropertyValue(name).trim() }))}`;
  const choices = (name, label, list) => `<div class="seg" role="group" data-choice="${name}" aria-label="${esc(label)}">${list.map(([value, body]) => `<button data-value="${value}">${esc(body)}</button>`).join('')}</div>`;

  dialog.dataset.panel = 'card';
  dialog.className = 'card';
  dialog.innerHTML = `<div class="top"><h2>${esc(t('card.title'))}</h2><button class="act" data-close>${esc(t('action.close'))}</button><p></p></div>
    <div class="body"><div class="choices">${choices('layout', t('card.layout'), [['standard', t('card.layoutStandard')], ['annual', t('card.layoutAnnual')]])}${choices('year', t('card.year'), years.map((value) => [value, value]))}</div>
    <img class="preview" alt="${esc(t('card.title'))}">
    ${['withCost', 'details'].map((name) => `<label class="field"><span>${esc(t(`card.${name}`))}</span><input type="checkbox" name="${name}"></label>`).join('')}
    <div class="buttons"><button class="act line" data-save>${esc(t('card.save'))}</button><button class="act line" data-copy>${esc(t('card.copy'))}</button><span class="dim" role="status"></span></div></div>`;
  const [note, preview, done] = ['.top p', '.preview', '[role="status"]'].map((selector) => dialog.querySelector(selector));
  const boxes = [...dialog.querySelectorAll('input')];
  const render = () => {
    const annual = layout === 'annual';
    for (const button of dialog.querySelectorAll('[data-value]')) button.setAttribute('aria-pressed', String([layout, String(year)].includes(button.dataset.value)));
    // 只有一年可选时不用显示年份按钮。
    dialog.querySelector('[data-choice="year"]').hidden = !annual || years.length < 2;
    note.textContent = annual ? t('card.annualNote', year) : t('card.note');
    // 标准战报上本来就没有这些小字。
    boxes.find(({ name }) => name === 'details').parentElement.hidden = !annual;
    preview.src = url(Object.fromEntries(boxes.map(({ name, checked }) => [name, checked])));
    done.textContent = '';
  };
  render();
  dialog.querySelector('.choices').addEventListener('click', ({ target }) => {
    const { value } = target.dataset;
    if (!value) return;
    if (target.parentElement.dataset.choice === 'year') year = Number(value);
    else layout = value;
    render();
  });
  // 这两个开关只管这张图，不是程序设置，不要让它们冒泡上去被存起来。
  for (const box of boxes) box.addEventListener('change', (event) => { event.stopPropagation(); render(); });
  const act = (selector, run, success) => dialog.querySelector(selector).addEventListener('click', async () => {
    done.textContent = '';
    // 在对话框里点了取消时返回 null，什么都不用说。
    try { if (await run(await toPng(preview.src)) !== null) done.textContent = t(success); } catch { done.textContent = t('card.failed'); }
  });
  const fileName = () => (layout === 'annual' ? `tokstrata-annual-${year}.png` : `tokstrata-${isoDate(data.date(state.from))}-${isoDate(data.date(state.to))}.png`);
  act('[data-save]', (png) => bridge.saveImage(fileName(), png), 'card.saved');
  act('[data-copy]', (png) => bridge.copyImage(png), 'card.copied');
  if (!dialog.open) dialog.showModal();
}
