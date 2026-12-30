import { t } from '../../shared/i18n/index.js';
import { limitName } from '../../shared/tools.js';
import { COL, tokensOf, total, valueOf } from '../data.js';
import { strata } from './strata.js';
import { axisLabel, DAY, esc, hourRange, niceMax, two } from '../format.js';
import { calendarDays, mondayFirst, rhythmGrid, streaks } from '../grids.js';
import { hideTip, showTip, tipTable } from '../tooltip.js';

export const LEFT = 46;
/** 柱子比这个还窄时，纹理会糊成噪点。 */
const TEXTURE_FROM = 14;
const TEXTURES = 4;
const sum = (map) => [...map.values()].reduce((a, v) => a + v, 0);
const add = (map, k, v) => map.set(k, (map.get(k) ?? 0) + v);

/** 顶端圆角、底部平直的柱子。 */
export function column(x, top, base, width, color, rounded) {
  const h = base - top;
  if (h <= 0) return '';
  const r = rounded ? Math.min(4, width / 2, h) : 0;
  return `<path fill="${color}" d="M${x},${base}V${top + r}q0,${-r} ${r},${-r}H${x + width - r}q${r},0 ${r},${r}V${base}z"/>`;
}

/** 画不出图时，在中间写一句话。 */
export const message = (text, width, height) => ({ body: `<text x="${width / 2}" y="${height / 2}" text-anchor="middle">${text}</text>`, tip: () => '', legend: [] });

/** 按现在的口径没有东西可画时，说明原因；有的话返回 null。 */
export function emptyText({ data, state }) {
  const rows = data.rowsIn(state.from, state.to, state.filters);
  if (total(rows, valueOf(state.metric))) return null;
  return t(total(rows, tokensOf) ? 'empty.unpriced' : 'empty.range');
}

/** 只有“岩芯”风格显示纹理，由样式控制。前四种颜色各有一种，其余没有。 */
export const texture = (shape, index) => (index >= 0 && index < TEXTURES ? shape.replace(/fill="[^"]+"/, `class="tex" fill="url(#tex${index + 1})"`) : '');

/** 一根堆叠柱，segments 从下往上排：{ value, color, index }。太薄的段不留缝，不然顶上会碎成一排细线。 */
export function stack(x, width, y, segments) {
  let sum = 0;
  return segments.map(({ value, color, index = -1 }, j) => {
    const [bottom, top] = [y(sum), y(sum += value)];
    const last = j === segments.length - 1;
    const base = bottom - (j && width > 6 && bottom - top > 4 ? 2 : 0);
    const shape = column(x, Math.min(base - (last ? 1 : 0), top), base, width, color, last);
    return shape + (width >= TEXTURE_FROM ? texture(shape, index) : '');
  }).join('');
}

function hourlyBins({ data, state }) {
  const bins = Array.from({ length: 24 }, (_, h) => ({ title: hourRange(h), tick: h % 6 ? '' : `${two(h)}:00`, parts: new Map() }));
  const only = state.filters.tool === null ? -1 : data.find('tool', state.filters.tool);
  for (const [day, hour, tool, tokens, cost] of data.hours) {
    if (day === state.from && hour >= 0 && hour < 24 && (only < 0 || only === tool)) add(bins[hour].parts, data.series('tool', tool), state.metric === 'cost' ? cost : tokens);
  }
  return { bins, unit: DAY / 24, start: +data.date(state.from) };
}

/**
 * 图上标哪个额度窗口：筛了工具就标它的，没筛时标 Claude 的。单日图标 5 小时，其余标每周；同时有几组时标用得最多的。
 */
function limitShown({ data, state, status }, kind) {
  const id = state.filters.tool ?? 'claude';
  const [window] = (status.quotas[id]?.windows ?? []).filter((w) => w.kind === kind && w.end > Date.now()).sort((a, b) => b.used - a.used);
  const tool = data.find('tool', id);
  return window && tool >= 0 ? { ...window, color: data.color('tool', tool) } : null;
}

function dailyBins({ data, state }, weekly) {
  const length = state.to - state.from + 1;
  const size = length > 120 ? 7 : 1;
  const first = state.from - (size === 7 ? mondayFirst(data.date(state.from)) : 0);
  // 选区到今天为止时，把横轴延长到每周额度重置那天，能看出还剩多久。
  const tail = weekly && size === 1 && state.to === data.today && length <= 45 ? Math.max(0, data.indexOf(data.wall(weekly.end)) - data.today) : 0;
  const n = Math.ceil((state.to + tail - first + 1) / size);
  const every = Math.max(1, Math.ceil(n / 12));
  const bins = Array.from({ length: n }, (_, i) => {
    const from = Math.max(state.from, first + i * size);
    const to = Math.min(state.to, first + i * size + size - 1);
    const date = data.date(first + i * size);
    const title = size === 1 ? t('date.full', date) : t('date.span', t('date.long', data.date(from)), t('date.long', data.date(to)), to - from + 1);
    return { from, to, title, partial: to - from + 1 < size, tick: i % every ? '' : t('date.short', date), parts: new Map() };
  });
  const value = valueOf(state.metric);
  for (const r of data.rowsIn(state.from, state.to, state.filters)) add(bins[Math.floor((r[0] - first) / size)].parts, data.series(state.by, r[COL[state.by]]), value(r));
  return { bins, unit: size * DAY, start: +data.date(first) };
}

/** 一条横条标出额度窗口从哪天到哪天。横轴是日期，所以不在这里画用掉的百分比，会被看成日期。 */
function quotaLane(data, window, { x, right, base }) {
  const from = Math.max(LEFT, x(+data.wall(window.start)));
  const to = Math.min(right, x(+data.wall(window.end)));
  if (to <= from) return '';
  const atEnd = from > right * 0.6;
  return `<g fill="${window.color}"><rect x="${from}" y="18" width="${to - from}" height="${base - 18}" opacity=".07"/><rect x="${from}" y="18" width="${to - from}" height="3" rx="1.5"/></g>
    <text class="strong" x="${atEnd ? to : from}" y="10" text-anchor="${atEnd ? 'end' : 'start'}">${esc(t('quota.lane', limitName(window), 100 - window.used))}</text>`;
}

function trend(view, width, height) {
  const { data, state, format } = view;
  const { filters, metric } = state;
  const nothing = emptyText(view);
  if (nothing) return message(nothing, width, height);
  const hourly = state.from === state.to && state.by === 'tool' && filters.model === null && filters.project === null ? hourlyBins(view) : null;
  // 每天第一次刷新时，总量先到，小时数据晚一步，这时先画一根当天的柱子。
  const single = hourly?.bins.some((bin) => sum(bin.parts) > 0);
  const limit = limitShown(view, single ? '5h' : '7d');
  const { bins, unit, start } = single ? hourly : dailyBins(view, limit);
  const live = state.to === data.today && unit <= DAY;
  // 顶上只在要画额度条时才留位置。
  const top = live && limit ? 34 : 12;
  const base = height - 24;
  const step = (width - LEFT) / bins.length;
  const bar = Math.min(24, Math.max(2, step * 0.72));
  const order = data.seriesOrder(state.by);
  const max = niceMax(Math.max(...bins.map((b) => sum(b.parts))));
  const y = (v) => base - (v / max) * (base - top);
  const x = (time) => LEFT + ((time - start) / unit) * step;
  const out = [];

  for (const f of [0.25, 0.5, 0.75, 1]) {
    out.push(`<line class="grid" x1="${LEFT}" x2="${width}" y1="${y(max * f)}" y2="${y(max * f)}"/>
      <text class="num" x="${LEFT - 8}" y="${y(max * f) + 4}" text-anchor="end">${axisLabel(max * f, metric)}</text>`);
  }
  out.push(`<line class="grid base" x1="${LEFT}" x2="${width}" y1="${base}" y2="${base}"/>`);

  if (live && limit) out.push(quotaLane(data, limit, { x, right: width, base }));
  // 感应区垫在柱子下面，悬停时不会盖住柱子的颜色。柱子本身不接鼠标，见 styles.css。
  bins.forEach((_, i) => out.push(`<rect class="hit" data-i="${i}" x="${LEFT + i * step}" y="${top - 8}" width="${step}" height="${base - top + 8}"/>`));

  bins.forEach((bin, i) => {
    const segments = order.filter((k) => bin.parts.get(k) > 0).map((k) => ({ value: bin.parts.get(k), color: data.color(state.by, k), index: k === -1 ? -1 : order.indexOf(k) }));
    const drawn = stack(LEFT + i * step + (step - bar) / 2, bar, y, segments);
    // 按周合并时，首尾不满 7 天的画淡一些，免得看成用量骤降。
    out.push(bin.partial ? `<g opacity=".5">${drawn}</g>` : drawn);
    if (bin.tick) out.push(`<text class="num" x="${LEFT + (i + 0.5) * step}" y="${height - 6}" text-anchor="middle">${bin.tick}</text>`);
  });
  // 两次刷新之间这条线也要跟着走；过了零点还没刷新时停在今天末尾。
  const now = x(Math.min(+data.wall(Date.now()), +data.date(data.today + 1)));
  if (live && bins.length > 1) out.push(`<line class="now" x1="${now}" x2="${now}" y1="${top - 8}" y2="${base}"/>`);

  return {
    body: out.join(''),
    tip(i) {
      const keys = order.filter((k) => bins[i].parts.get(k) > 0).reverse();
      return keys.length ? tipTable(bins[i].title, keys.map((k) => [data.color(state.by, k), data.seriesName(state.by, k), bins[i].parts.get(k)]), format) : '';
    },
    pick(i) { if (bins[i].from <= data.today) return [bins[i].from, bins[i].to]; return null; },
    legend: order.filter((k) => bins.some((b) => b.parts.get(k))).map((k) => [data.color(state.by, k), data.seriesName(state.by, k)])
  };
}

/** 深浅表示用量。只看某个工具时用它自己的颜色，和别处一致；看全部时用 --heat。 */
function shades(data, state) {
  const tool = state.filters.tool === null ? -1 : data.find('tool', state.filters.tool);
  const hue = tool >= 0 && data.series('tool', tool) >= 0 ? data.color('tool', tool) : 'var(--heat)';
  return (f) => (f > 0 ? `color-mix(in srgb, ${hue} ${Math.round(12 + 78 * Math.sqrt(f))}%, var(--bg))` : 'var(--press)');
}

const scale = (shade, zero = `style="background:${shade(0)}"`) => `<span class="scale">${t('scale.less')}<i ${zero}></i>${[0.1, 0.35, 0.65, 1].map((f) => `<i style="background:${shade(f)}"></i>`).join('')}${t('scale.more')}</span>`;

function rhythm({ data, state, format }, width, height) {
  const { daily, length, rows } = rhythmGrid(data, state);
  const left = daily ? 78 : LEFT;
  const w = (width - left) / 24;
  const h = Math.min(40, (height - 28) / rows.length);
  const max = Math.max(1e-9, ...rows.flatMap((row) => row.hours));
  const shade = shades(data, state);
  const out = [];
  rows.forEach((row, r) => {
    out.push(`<text x="${left - 10}" y="${r * h + h / 2 + 4}" text-anchor="end">${row.label}</text>`);
    row.hours.forEach((v, hour) => out.push(`<rect data-i="${r * 24 + hour}" x="${left + hour * w}" y="${r * h}" width="${Math.max(1, w - 4)}" height="${Math.max(1, h - 4)}" rx="4" ${v ? `fill="${shade(v / max)}"` : 'class="none"'}/>`));
  });
  for (let hour = 0; hour < 24; hour += 3) out.push(`<text class="num" x="${left + hour * w}" y="${rows.length * h + 18}">${two(hour)}:00</text>`);
  const partial = state.filters.model !== null || state.filters.project !== null;
  return {
    body: out.join(''),
    tip(i) {
      const row = rows[Math.floor(i / 24)];
      const hour = i % 24;
      const name = daily ? t('chart.usage') : t('rhythm.sum', row.days, row.label);
      return row.hours[hour] ? tipTable(`${row.title} ${hourRange(hour)}`, [[shade(1), name, row.hours[hour]]], format) : '';
    },
    note: `${scale(shade, 'class="none"')}<span>${[daily ? t('rhythm.daily') : t('rhythm.weekly', length), partial ? t('rhythm.partial') : ''].join(' ').trim()}</span>`
  };
}

/** 格子再小就看不清了。 */
const CELL = 9;

function calendar({ data, state, format }, width, height) {
  const shift = mondayFirst(data.start);
  const all = Math.ceil((data.today + 1 + shift) / 7);
  // 历史太长、一屏放不下时，只画到所选时间末尾为止的这些周。
  const weeks = Math.min(all, Math.max(1, Math.floor((width - LEFT) / CELL)));
  const skip = Math.min(all - weeks, Math.max(0, Math.floor((state.to + shift) / 7) - weeks + 1));
  const size = Math.min(34, (width - LEFT) / weeks, (height - 30) / 7);
  const gap = size > 16 ? 4 : 2;
  const shade = shades(data, state);
  const days = calendarDays(data, state);
  const max = Math.max(1e-9, ...days.values());
  const peak = [...days].reduce((best, day) => (day[1] > best[1] ? day : best), [-1, 0]);
  const { best, current } = streaks(data, state);
  const inRange = (i) => i >= state.from && i <= state.to;
  const out = [];
  let month = -1;
  for (let i = Math.max(0, skip * 7 - shift); i <= Math.min(data.today, (skip + weeks) * 7 - shift - 1); i++) {
    const week = Math.floor((i + shift) / 7) - skip;
    const row = (i + shift) % 7;
    const date = data.date(i);
    if (row === 0 && date.getUTCMonth() !== month) {
      month = date.getUTCMonth();
      out.push(`<text x="${LEFT + week * size}" y="12">${t('date.month', date)}</text>`);
    }
    const look = inRange(i) ? `class="cell" fill="${shade((days.get(i) ?? 0) / max)}"` : 'class="cell out"';
    out.push(`<rect ${look} data-i="${i}" x="${LEFT + week * size}" y="${22 + row * size}" width="${Math.max(1, size - gap)}" height="${Math.max(1, size - gap)}" rx="${gap}"/>`);
  }
  for (const row of [0, 2, 4, 6]) out.push(`<text x="${LEFT - 10}" y="${22 + row * size + size / 2 + 3}" text-anchor="end">${t('date.weekday', data.date(row - shift + 7))}</text>`);
  return {
    body: out.join(''),
    tip(i) {
      const title = t('date.full', data.date(i));
      if (!inRange(i)) return `<div><b>${title}</b></div><div class="dim">${t('calendar.outside')}</div>`;
      return tipTable(title, [[shade(1), t(days.get(i) ? 'chart.usage' : 'chart.noUsage'), days.get(i) ?? 0]], format);
    },
    pick: (i) => [i, i],
    note: `${scale(shade)}<span>${[peak[0] < 0 ? '' : t('calendar.peak', t('date.full', data.date(peak[0])), format(peak[1])), t('calendar.streak', best, current), t('calendar.note'), weeks < all ? t('calendar.cut', weeks) : ''].join(' ').trim()}</span>`
  };
}

const VIEWS = { trend, strata, rhythm, calendar };

export function drawPlot(el, legend, view, setRange, settled = false) {
  const { clientWidth: width, clientHeight: height } = el;
  const chart = VIEWS[view.state.view](view, width, height);
  el.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${t(`chart.${view.state.view}`)}">${chart.body}</svg>`;
  const svg = el.firstChild;
  const index = (event) => (event.target.dataset.i === undefined ? null : Number(event.target.dataset.i));
  svg.addEventListener('pointermove', (event) => { const i = index(event); showTip(event, i === null ? '' : chart.tip(i)); });
  svg.addEventListener('pointerleave', hideTip);
  svg.addEventListener('click', (event) => {
    const i = index(event);
    const range = i === null ? null : chart.pick?.(i);
    if (range) { hideTip(); setRange(...range); }
  });
  legend.innerHTML = chart.legend
    ? chart.legend.map(([color, name]) => `<span><i class="dot" style="--c:${color}"></i>${esc(name)}</span>`).join('')
    : chart.note;
  // 图例有几行会影响图的高度。高度变了就再画一次，不然整张图会被等比缩小。
  if (!settled && el.clientHeight !== height) drawPlot(el, legend, view, setRange, true);
}
