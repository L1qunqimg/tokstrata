import { t } from '../../shared/i18n/index.js';
import { tokensOf, total } from '../data.js';
import { axisLabel, niceMax } from '../format.js';
import { strataSeries } from '../grids.js';
import { tipTable } from '../tooltip.js';
import { emptyText, LEFT, message, texture } from './plot.js';

const TOP = 12;

/** 经过每个点的平滑曲线，不会冲到点的上面或下面去。 */
const curve = (points) => points.slice(1).map(([x, y], i) => {
  const [x0, y0] = points[i];
  const middle = (x0 + x) / 2;
  return `C${middle},${y0} ${middle},${y} ${x},${y}`;
}).join('');

/** 一层一层叠起来的带子，从下往上。layers 是 strataSeries 的结果；x(i)、y(值) 给出位置。返回每层的路径。 */
export function bands(layers, x, y) {
  let floor = layers[0].values.map(() => 0);
  return layers.map(({ values }) => {
    const roof = values.map((v, i) => floor[i] + v);
    const up = roof.map((v, i) => [x(i), y(v)]);
    const down = floor.map((v, i) => [x(i), y(v)]).reverse();
    floor = roof;
    return `M${up[0]}${curve(up)}L${down[0]}${curve(down)}z`;
  });
}

/** 地层图：把走势抹平后叠起来，看各层的厚薄怎么变。 */
export function strata(view, width, height) {
  const { data, state, format } = view;
  const n = state.to - state.from + 1;
  if (n === 1) return message(t('strata.short'), width, height);
  const nothing = emptyText(view);
  if (nothing) return message(nothing, width, height);
  const layers = strataSeries(data, state);
  if (!layers.length) {
    const earlier = total(data.rowsIn(state.from, Math.min(state.to, data.today - 1), state.filters), tokensOf);
    return message(t(earlier ? 'strata.unpriced' : 'strata.today'), width, height);
  }

  const base = height - 24;
  const max = niceMax(Math.max(...layers[0].values.map((_, i) => layers.reduce((sum, { values }) => sum + values[i], 0))));
  const step = (width - LEFT) / (n - 1);
  const x = (i) => LEFT + i * step;
  const y = (v) => base - (v / max) * (base - TOP);
  const order = data.seriesOrder(state.by);
  const every = Math.max(1, Math.ceil(n / 12));
  const out = [0.25, 0.5, 0.75, 1].map((f) => `<line class="grid" x1="${LEFT}" x2="${width}" y1="${y(max * f)}" y2="${y(max * f)}"/>
    <text class="num" x="${LEFT - 8}" y="${y(max * f) + 4}" text-anchor="end">${axisLabel(max * f, state.metric)}</text>`);
  bands(layers, x, y).forEach((d, j) => {
    const { key } = layers[j];
    const shape = `<path fill="${data.color(state.by, key)}" d="${d}"/>`;
    out.push(`<g class="band">${shape}${texture(shape, key === -1 ? -1 : order.indexOf(key))}</g>`);
  });
  out.push(`<line class="grid base" x1="${LEFT}" x2="${width}" y1="${base}" y2="${base}"/>`);
  for (let i = 0; i < n; i++) {
    const [left, right] = [Math.max(LEFT, x(i - 0.5)), Math.min(width, x(i + 0.5))];
    out.push(`<rect class="hit" data-i="${i}" x="${left}" y="${TOP}" width="${right - left}" height="${base - TOP}"/>`);
    if (i % every === 0) out.push(`<text class="num" x="${x(i)}" y="${height - 6}" text-anchor="${i ? (n - 1 - i ? 'middle' : 'end') : 'start'}">${t('date.short', data.date(state.from + i))}</text>`);
  }
  return {
    body: out.join(''),
    tip: (i) => tipTable(t('date.full', data.date(state.from + i)), layers.filter(({ values }) => values[i] > 0).reverse().map(({ key, values }) => [data.color(state.by, key), data.seriesName(state.by, key), values[i]]), format, t('strata.average')),
    pick: (i) => [state.from + i, state.from + i],
    legend: layers.map(({ key }) => [data.color(state.by, key), data.seriesName(state.by, key)])
  };
}
