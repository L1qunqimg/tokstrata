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

const clipText = (value, max = 20) => {
  const s = String(value ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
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

/** 生成从 start 到 end 之间连续的月份列表，跨年时自动带上年份。 */
function monthTimeline(data, rows, from, to) {
  const [start, end] = [data.date(from), data.date(to)];
  const months = [];
  const byKey = new Map();
  let [year, month] = [start.getUTCFullYear(), start.getUTCMonth()];
  const [endYear, endMonth] = [end.getUTCFullYear(), end.getUTCMonth()];
  while (year < endYear || (year === endYear && month <= endMonth)) {
    const key = `${year}-${two(month + 1)}`;
    const date = new Date(Date.UTC(year, month, 1));
    const entry = { year, month, key, date, total: 0, byTool: new Map(), bySeries: new Map(), leader: -1, leaderId: null, leaderColor: null };
    months.push(entry);
    byKey.set(key, entry);
    month++;
    if (month > 11) { month = 0; year++; }
  }
  for (const r of rows) {
    const d = data.date(r[COL.day]);
    const entry = byKey.get(`${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}`);
    if (!entry) continue;
    const v = tokensOf(r);
    if (!(v > 0)) continue;
    const tool = r[COL.tool];
    const series = data.series('tool', tool);
    entry.total += v;
    entry.byTool.set(tool, (entry.byTool.get(tool) ?? 0) + v);
    entry.bySeries.set(series, (entry.bySeries.get(series) ?? 0) + v);
  }
  for (const entry of months) {
    const [top] = [...entry.byTool].sort((a, b) => b[1] - a[1]);
    if (top) {
      entry.leader = top[0];
      entry.leaderId = data.tools[top[0]].id;
      entry.leaderColor = data.color('tool', top[0]);
    }
  }
  return months;
}

/** 年度总结版式的数据：同样只统计总量、月度趋势与工具，绝不含项目名、会话标题或提问。 */
export function annualFacts(data, state, plans, withCost) {
  const own = { ...state, metric: 'tokens', by: 'tool' };
  const rows = data.rowsIn(state.from, state.to, state.filters);
  const sum = total(rows, tokensOf);
  const messages = total(rows, (r) => r[COL.messages]);
  const cacheRead = total(rows, (r) => r[COL.cacheRead]);
  const cacheShare = sum ? cacheRead / sum : 0;
  const spanDays = state.to - state.from + 1;
  const daysMap = calendarDays(data, own);
  const activeDays = [...daysMap.values()].filter((v) => v > 0).length;
  const dailyAvg = activeDays ? sum / activeDays : 0;
  const streak = bestStreakRange(daysMap, state.from, state.to);
  const [peakEntry] = [...daysMap].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const hourRows = hourly(data, state);
  const hourSum = hourRows.reduce((n, [, , v]) => n + v, 0);
  const [busiest] = [...groupBy(hourRows, 0, ([, , v]) => v)].sort((a, b) => b[1] - a[1]);
  const ranked = [...groupBy(rows, COL.tool, tokensOf)].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const tools = ranked.slice(0, 4).map(([k, v]) => ({ id: data.tools[k].id, color: data.color('tool', k), tokens: v, share: sum ? v / sum : 0 }));
  const seriesParts = data.seriesOrder('tool')
    .map((k) => ({ key: k, color: data.color('tool', k), value: rows.filter((r) => data.series('tool', r[COL.tool]) === k).reduce((n, r) => n + tokensOf(r), 0) }))
    .filter(({ value }) => value > 0);
  const months = monthTimeline(data, rows, state.from, state.to);
  const crossYear = months[0].year !== months.at(-1).year;
  const monthLabel = (entry) => (crossYear ? t('date.yearMonth', entry.date) : t('date.month', entry.date));
  const monthlyLayers = data.seriesOrder('tool')
    .map((key) => ({ key, values: months.map((m) => m.bySeries.get(key) ?? 0) }))
    .filter(({ values }) => values.some((v) => v > 0));
  const peakMonth = months.reduce((best, m) => (m.total > (best?.total ?? 0) ? m : best), null);
  const activeMonths = months.filter((m) => m.leader >= 0);
  const eras = [];
  for (const m of activeMonths) {
    const prev = eras.at(-1);
    if (prev && prev.id === m.leaderId) { prev.to = m; prev.count++; }
    else eras.push({ id: m.leaderId, color: m.leaderColor, from: m, to: m, count: 1 });
  }
  const wins = new Map();
  for (const m of activeMonths) wins.set(m.leaderId, (wins.get(m.leaderId) ?? 0) + 1);
  const [topLead] = [...wins].sort((a, b) => b[1] - a[1]);
  let evolutionText = '';
  if (eras.length === 1) evolutionText = t('card.evolveSingle', toolName(eras[0].id), activeMonths.length, months.length);
  else if (eras.length > 1 && eras.length <= 3) evolutionText = eras.map((e) => t('card.evolveSpan', monthLabel(e.from), monthLabel(e.to), toolName(e.id))).join(t('card.evolveJoin'));
  else if (eras.length > 3 && topLead) evolutionText = t('card.evolveMany', toolName(topLead[0]), topLead[1], activeMonths.length, wins.size);
  const cost = withCost ? total(rows, costOf) : 0;
  const back = withCost ? payback(data, state, plans) : null;
  const [fromYear, toYear] = [data.date(state.from).getUTCFullYear(), data.date(state.to).getUTCFullYear()];
  return {
    sum, messages, cacheShare, spanDays, activeDays, dailyAvg,
    yearLabel: fromYear === toYear ? String(fromYear) : `${fromYear}–${toYear}`,
    sessions: collectSessions(data, own).length,
    streak,
    peakDay: peakEntry ? { day: peakEntry[0], value: peakEntry[1] } : null,
    busiestHour: busiest ? { hour: busiest[0], share: hourSum ? busiest[1] / hourSum : 0 } : null,
    tools, totalTools: ranked.length, seriesParts,
    months, crossYear, monthlyLayers, peakMonth,
    evolution: { eras, text: evolutionText },
    cost: withCost ? cost : null,
    perMillion: withCost && sum ? (cost / sum) * 1e6 : null,
    back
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

/** 年度总结中的月度地层图（单月或单日时自动退化为日/小时柱图）。 */
function annualChart(data, state, facts, text) {
  const [x0, x1, top, base] = [M, W - M, 676, 868];
  const chartW = x1 - x0;
  const monthLabel = (entry) => (facts.crossYear ? t('date.yearMonth', entry.date) : t('date.month', entry.date));
  const grids = [0.5, 1].map((f) => `<line x1="${x0}" x2="${x1}" y1="${(base - f * (base - top)).toFixed(1)}" y2="${(base - f * (base - top)).toFixed(1)}" stroke="var(--line)" stroke-width="1.5" stroke-dasharray="6 6"/>`).join('')
    + `<line x1="${x0}" x2="${x1}" y1="${base}" y2="${base}" stroke="var(--line)" stroke-width="2"/>`;

  if (facts.months.length >= 2 && facts.monthlyLayers.length) {
    const n = facts.months.length;
    const step = chartW / (n - 1);
    const max = Math.max(1, ...facts.months.map((m) => m.total));
    const x = (i) => x0 + i * step;
    const y = (v) => base - (v / max) * (base - top);
    const drawn = bands(facts.monthlyLayers, x, y).map((d, j) => `<path fill="${data.color('tool', facts.monthlyLayers[j].key)}" d="${d}"/>`).join('');
    const every = Math.max(1, Math.ceil(n / (facts.crossYear ? 8 : 12)));
    const ticks = facts.months.map((m, i) => {
      const left = n - 1 - i;
      if (left && (i % every !== 0 || left < every)) return '';
      const anchor = i === 0 ? 'start' : !left ? 'end' : 'middle';
      return text(x(i), 902, 21, esc(monthLabel(m)), { font: NUMBER, fill: '--ink-2', anchor });
    }).join('');
    const peakIdx = facts.peakMonth ? facts.months.indexOf(facts.peakMonth) : -1;
    const peakMark = peakIdx >= 0 ? `<line x1="${x(peakIdx)}" x2="${x(peakIdx)}" y1="${y(facts.peakMonth.total)}" y2="${base}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="4 4" opacity=".45"/>
      <circle cx="${x(peakIdx)}" cy="${y(facts.peakMonth.total)}" r="6.5" fill="var(--ink)" stroke="var(--bg)" stroke-width="3"/>` : '';
    const rightNote = facts.peakMonth ? text(x1, 638, 24, esc(t('card.peakMonth', monthLabel(facts.peakMonth), tokens(facts.peakMonth.total))), { fill: '--ink-2', anchor: 'end' }) : '';
    return `${text(x0, 638, 28, esc(t('card.monthlyTitle')), { weight: 600 })}${rightNote}
      ${grids}<clipPath id="annual-clip"><rect x="${x0}" y="${top - 10}" width="${chartW}" height="${base - top + 12}"/></clipPath>
      <g clip-path="url(#annual-clip)" stroke="var(--bg)" stroke-width="2.5" stroke-linejoin="round">${drawn}</g>${peakMark}${ticks}`;
  }

  // 单月或单日：回退为柱状分布
  const n = state.to - state.from + 1;
  const hours = n === 1 ? hourly(data, state) : [];
  const cells = hours.length ? hours : data.rowsIn(state.from, state.to, state.filters).map((r) => [r[COL.day] - state.from, r[COL.tool], tokensOf(r)]);
  const bins = Array.from({ length: hours.length ? 24 : n }, () => new Map());
  for (const [i, tool, v] of cells) bins[i].set(data.series('tool', tool), (bins[i].get(data.series('tool', tool)) ?? 0) + v);
  const max = Math.max(1, ...bins.map((bin) => [...bin.values()].reduce((a, b) => a + b, 0)));
  const y = (v) => base - (v / max) * (base - top);
  const step = chartW / bins.length;
  const barW = Math.min(48, Math.max(6, step * 0.72));
  const bars = bins.map((bin, i) => {
    let sum = 0;
    return data.seriesOrder('tool').filter((k) => bin.has(k)).map((k) => {
      const [bottom, roof] = [y(sum), y(sum += bin.get(k))];
      return `<rect x="${x0 + i * step + (step - barW) / 2}" y="${roof}" width="${barW}" height="${Math.max(1, bottom - roof)}" fill="${data.color('tool', k)}"/>`;
    }).join('');
  }).join('');
  const leftTick = hours.length ? '00:00' : t('date.short', data.date(state.from));
  const rightTick = hours.length ? '23:00' : t('date.short', data.date(state.to));
  const rightNote = facts.peakDay && n > 1 ? text(x1, 638, 24, esc(t('card.peakMonth', t('date.long', data.date(facts.peakDay.day)), tokens(facts.peakDay.value))), { fill: '--ink-2', anchor: 'end' })
    : facts.busiestHour ? text(x1, 638, 24, esc(t('card.peakMonth', `${two(facts.busiestHour.hour)}:00`, percent(facts.busiestHour.share))), { fill: '--ink-2', anchor: 'end' }) : '';
  return `${text(x0, 638, 28, esc(t('card.dailyTitle')), { weight: 600 })}${rightNote}
    ${grids}<g stroke="var(--bg)" stroke-width="1.5">${bars}</g>
    ${text(x0, 902, 21, esc(leftTick), { font: NUMBER, fill: '--ink-2' })}${n > 1 || hours.length ? text(x1, 902, 21, esc(rightTick), { font: NUMBER, fill: '--ink-2', anchor: 'end' }) : ''}`;
}

function renderAnnual({ data, state, status }, { withCost, icons, logo, colorOf }) {
  const facts = annualFacts(data, state, status.settings.plans ?? {}, withCost);
  const [from, to] = [data.date(state.from), data.date(state.to)];
  const period = state.from === state.to
    ? t('date.yearLong', from)
    : facts.crossYear ? t('date.between', t('date.yearLong', from), t('date.yearLong', to)) : t('date.between', t('date.long', from), t('date.long', to));
  const text = (x, y, size, body, { font = TEXT, fill = '--ink', anchor = 'start', weight = 400, spacing = '' } = {}) =>
    `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="var(${fill})" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ''}>${body}</text>`;

  // 顶部比例构成条
  const barW = W - M * 2;
  let cursor = M;
  const compBar = facts.seriesParts.map(({ color, value }, i) => {
    const segW = facts.sum ? (barW * value) / facts.sum : 0;
    const x = cursor;
    cursor += segW;
    const gap = i < facts.seriesParts.length - 1 && segW > 4 ? 2 : 0;
    const w = Math.min(M + barW - x, Math.max(1, segW - gap));
    return `<rect x="${x.toFixed(1)}" y="406" width="${Math.max(0, w).toFixed(1)}" height="12" rx="3" fill="${color}"/>`;
  }).join('');

  // 四格关键里程碑
  const single = state.from === state.to;
  const streakSub = facts.streak.best > 1 ? t('date.between', t('date.short', data.date(facts.streak.from)), t('date.short', data.date(facts.streak.to))) : '';
  const fourthCol = facts.busiestHour
    ? [t('card.hour'), `${two(facts.busiestHour.hour)}:00`, t('card.hourShare', percent(facts.busiestHour.share))]
    : [t('card.dailyAvg'), tokens(facts.dailyAvg), t('card.messagesCount', facts.messages.toLocaleString('en-US'))];
  const stats = single
    ? [
        [t('card.activeDays'), t('fact.days', facts.activeDays), ''],
        [t('fact.messages'), facts.messages.toLocaleString('en-US'), ''],
        [t('fact.cache'), percent(facts.cacheShare), ''],
        fourthCol
      ]
    : [
        [t('card.activeDays'), t('fact.days', facts.activeDays), t('card.activeRate', percent(facts.activeDays / facts.spanDays), facts.spanDays)],
        [t('card.streak'), t('fact.days', facts.streak.best), streakSub],
        [t('card.peak'), facts.peakDay ? tokens(facts.peakDay.value) : '0', facts.peakDay ? t(facts.crossYear ? 'date.yearLong' : 'date.long', data.date(facts.peakDay.day)) : ''],
        fourthCol
      ];
  const colW = barW / 4;
  const statGrid = stats.map(([label, value, sub], i) => {
    const x = M + i * colW + (i ? 20 : 0);
    const divider = i ? `<line x1="${M + i * colW}" x2="${M + i * colW}" y1="466" y2="568" stroke="var(--line)" stroke-width="1.5"/>` : '';
    return `${divider}${text(x, 484, 23, esc(label), { fill: '--ink-2' })}${text(x, 536, 44, esc(value), { font: NUMBER, weight: 600 })}${sub ? text(x, 568, 20, esc(sub), { fill: '--ink-2' }) : ''}`;
  }).join('');

  // Top 4 工具占比
  const leadShare = facts.tools[0]?.share || 1;
  const trackX = 436;
  const trackW = 326;
  const rowPitch = facts.tools.length <= 2 ? 68 : 56;
  const startY = facts.tools.length <= 2 ? 1038 : 1020;
  const toolRows = facts.tools.map(({ id, color, tokens: amount, share }, i) => {
    const y = startY + i * rowPitch;
    const fillW = Math.max(12, (trackW * share) / leadShare);
    const mark = icons[id]
      ? `<image href="${icons[id]}" x="${M}" y="${y - 31}" width="42" height="42"/>`
      : `<rect x="${M + 8}" y="${y - 22}" width="24" height="24" rx="6" fill="${color}"/>`;
    return `${mark}${text(M + 56, y, 30, esc(clipText(toolName(id), 18)))}
      <rect x="${trackX}" y="${y - 16}" width="${trackW}" height="12" rx="6" fill="var(--line)" opacity=".45"/>
      <rect x="${trackX}" y="${y - 16}" width="${fillW.toFixed(1)}" height="12" rx="6" fill="${color}"/>
      ${text(892, y, 26, esc(tokens(amount)), { font: NUMBER, fill: '--ink-2', anchor: 'end' })}
      ${text(W - M, y, 30, esc(percent(share)), { font: NUMBER, anchor: 'end', weight: 600 })}`;
  }).join('');

  // 全年主力工具演变彩带
  const ribbonCount = facts.months.length;
  const ribbonW = ribbonCount > 0 ? barW / ribbonCount : barW;
  const ribbon = facts.months.map((m, i) => {
    const x = M + i * ribbonW;
    const gap = ribbonCount > 1 && i < ribbonCount - 1 ? 3 : 0;
    const w = Math.min(M + barW - x, Math.max(2, ribbonW - gap));
    const fill = m.leaderColor ?? 'var(--line)';
    return `<rect x="${x.toFixed(1)}" y="1272" width="${Math.max(0, w).toFixed(1)}" height="12" rx="3" fill="${fill}"${m.leaderColor ? '' : ' opacity=".55"'}/>`;
  }).join('');
  const evolveLen = visualLen(facts.evolution.text);
  const evolveSize = evolveLen <= 68 ? 25 : evolveLen <= 82 ? 22 : evolveLen <= 96 ? 19 : 17.5;
  const evolveBlock = facts.evolution.text
    ? `<line x1="${M}" x2="${W - M}" y1="1222" y2="1222" stroke="var(--line)" stroke-width="1.5"/>
       ${text(M, 1256, 23, esc(t('card.evolveTitle')), { fill: '--ink-2', weight: 600 })}
       ${ribbon}${text(M, 1322, evolveSize, esc(clipVisual(facts.evolution.text, 106)), { fill: '--ink' })}`
    : '';

  // 底部栏（根据 withCost 切换隐私/费用视图）
  let footer = '';
  if (withCost) {
    const items = [
      [t('card.cost'), dollars(facts.cost)],
      [t('fact.price'), dollars(facts.perMillion ?? 0)],
      ...(facts.back ? [[t('card.payback'), t('card.times', facts.back.times.toFixed(1))]] : [[t('fact.cache'), percent(facts.cacheShare)]])
    ];
    footer = items.map(([label, val], i) => {
      const x = M + i * (barW / 3);
      return `${text(x, 1388, 30, esc(val), { font: NUMBER, weight: 600 })}${text(x, 1418, 21, esc(label), { fill: '--ink-2' })}`;
    }).join('');
  } else {
    footer = `${text(M, 1398, 23, esc(t('card.annualFooter', facts.messages.toLocaleString('en-US'), percent(facts.cacheShare))), { fill: '--ink-2' })}
      ${text(W - M, 1398, 22, esc(facts.yearLabel), { font: NUMBER, fill: '--ink-2', anchor: 'end' })}`;
  }

  return resolveVars(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${AH}" viewBox="0 0 ${W} ${AH}"><rect width="${W}" height="${AH}" fill="var(--bg)"/>
    <svg x="${M}" y="62" width="44" height="44" viewBox="30 28 196 200">${logo}</svg>
    ${text(M + 58, 96, 34, 'TokStrata', { font: NUMBER, weight: 600 })}
    ${text(W - M, 94, 24, esc(period), { fill: '--ink-2', anchor: 'end' })}
    ${text(M, 164, 24, esc(t('card.annualKicker', facts.yearLabel)), { font: NUMBER, fill: '--ink-2', weight: 600, spacing: '2' })}
    ${text(M - 8, 326, 186, `${esc(tokens(facts.sum))}<tspan dx="18" font-family="${TEXT}" font-size="34" font-weight="400" fill="var(--ink-2)">${esc(t('unit.tokens'))}</tspan>`, { font: NUMBER, weight: 600 })}
    ${text(M, 376, 27, esc(t('card.annualLead', facts.activeDays, facts.spanDays, facts.sessions, tokens(facts.dailyAvg))), { fill: '--ink-2' })}
    ${compBar}
    <line x1="${M}" x2="${W - M}" y1="448" y2="448" stroke="var(--line)" stroke-width="1.5"/>
    ${statGrid}
    <line x1="${M}" x2="${W - M}" y1="584" y2="584" stroke="var(--line)" stroke-width="1.5"/>
    ${annualChart(data, state, facts, text)}
    ${text(M, 966, 28, esc(t('card.toolsTitle')), { weight: 600 })}
    ${text(W - M, 966, 24, esc(t('card.toolsCount', facts.totalTools)), { fill: '--ink-2', anchor: 'end' })}
    ${toolRows}
    ${evolveBlock}
    <line x1="${M}" x2="${W - M}" y1="1348" y2="1348" stroke="var(--line)" stroke-width="2"/>
    ${footer}</svg>`, colorOf);
}

/** 拼成一张独立的 SVG。单独成图后读不到页面的样式，所以颜色先换成实际的值，图标由调用的地方转成内嵌数据传进来。 */
export function cardSvg(view, { withCost = false, layout = 'standard', icons, logo, colorOf }) {
  if (layout === 'annual') return renderAnnual(view, { withCost, icons, logo, colorOf });
  const { data, state, status } = view;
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
  const { tools } = cardFacts(data, state, {}, false);
  const files = status.settings.icons ? tools.map(({ id }) => id).filter(iconName) : [];
  const icons = Object.fromEntries(await Promise.all(files.map(async (id) => {
    try {
      const response = await fetch(`icons/${iconName(id)}.png`);
      return [id, response.ok ? await readAsUrl(await response.blob()) : ''];
    } catch { return [id, '']; }
  })));
  const style = getComputedStyle(document.documentElement);
  const logo = document.querySelector('header h1 svg').innerHTML;
  const url = (layout, withCost) => `data:image/svg+xml,${encodeURIComponent(cardSvg(view, { layout, withCost, icons, logo, colorOf: (name) => style.getPropertyValue(name).trim() }))}`;
  let layout = 'standard';

  dialog.dataset.panel = 'card';
  dialog.className = 'card';
  dialog.innerHTML = `<div class="top"><h2>${esc(t('card.title'))}</h2><button class="act" data-close>${esc(t('action.close'))}</button><p>${esc(t('card.note'))}</p></div>
    <div class="body"><div class="seg" role="group" aria-label="${esc(t('card.layout'))}"><button data-layout="standard" aria-pressed="true">${esc(t('card.layoutStandard'))}</button><button data-layout="annual" aria-pressed="false">${esc(t('card.layoutAnnual'))}</button></div>
    <img class="preview" alt="${esc(t('card.title'))}">
    <label class="field"><span>${esc(t('card.withCost'))}</span><input type="checkbox"></label>
    <div class="buttons"><button class="act line" data-save>${esc(t('card.save'))}</button><button class="act line" data-copy>${esc(t('card.copy'))}</button><span class="dim" role="status"></span></div></div>`;
  const [preview, box, done, group] = ['.preview', 'input', '[role="status"]', '.seg'].map((selector) => dialog.querySelector(selector));
  const render = () => { preview.src = url(layout, box.checked); done.textContent = ''; };
  render();
  group.addEventListener('click', (event) => {
    const next = event.target.dataset?.layout;
    if (!next || next === layout) return;
    layout = next;
    for (const button of group.children) button.setAttribute('aria-pressed', String(button.dataset.layout === layout));
    render();
  });
  // 这个开关只管这张图，不是程序设置，不要让它冒泡上去被存起来。
  box.addEventListener('change', (event) => { event.stopPropagation(); render(); });
  const act = (selector, run, success) => dialog.querySelector(selector).addEventListener('click', async () => {
    done.textContent = '';
    // 在对话框里点了取消时返回 null，什么都不用说。
    try { if (await run(await toPng(preview.src)) !== null) done.textContent = t(success); } catch { done.textContent = t('card.failed'); }
  });
  const fileName = () => {
    if (layout === 'annual') {
      const [fy, ty] = [data.date(state.from).getUTCFullYear(), data.date(state.to).getUTCFullYear()];
      return `tokstrata-annual-${fy === ty ? fy : `${fy}-${ty}`}.png`;
    }
    return `tokstrata-${isoDate(data.date(state.from))}-${isoDate(data.date(state.to))}.png`;
  };
  act('[data-save]', (png) => bridge.saveImage(fileName(), png), 'card.saved');
  act('[data-copy]', (png) => bridge.copyImage(png), 'card.copied');
  if (!dialog.open) dialog.showModal();
}
