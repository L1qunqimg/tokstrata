import { t } from '../../shared/i18n/index.js';
import { COL, groupBy, valueOf } from '../data.js';
import { hideTip, showTip, tipTable } from '../tooltip.js';

const PAD = 20;
const HEIGHT = 104;
const TOP = 12;
const BASE = 82;

const svg = (tag, attrs, body = '') => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}>${body}</${tag}>`;

export function drawOverview(el, { data, state }) {
  const width = Math.max(1, el.clientWidth - PAD * 2);
  const days = Math.max(1, data.today + 1);
  const step = width / days;
  const value = valueOf(state.metric);
  const byDay = new Map();
  for (const r of data.rowsIn(0, data.today, state.filters)) {
    const bucket = byDay.get(r[0]) ?? byDay.set(r[0], new Map()).get(r[0]);
    const k = data.series('tool', r[COL.tool]);
    bucket.set(k, (bucket.get(k) ?? 0) + value(r));
  }
  const max = Math.max(1e-9, ...[...byDay.values()].map((b) => [...b.values()].reduce((a, v) => a + v, 0)));
  const parts = [];
  for (const [day, bucket] of byDay) {
    let y = BASE;
    for (const k of data.seriesOrder('tool')) {
      if (!bucket.get(k)) continue;
      const h = (bucket.get(k) / max) * (BASE - TOP);
      y -= h;
      parts.push(svg('rect', { x: day * step, y, width: Math.min(24, Math.max(1, step - 1.6)), height: h, fill: data.color('tool', k) }));
    }
  }
  for (let i = 1; i <= data.today; i++) {
    if (data.date(i).getUTCDate() === 1) parts.push(svg('text', { x: i * step, y: 99 }, t('date.month', data.date(i))));
  }

  const x0 = state.from * step - 1;
  const x1 = (state.to + 1) * step;
  parts.push(
    svg('rect', { class: 'veil', x: 0, y: 6, width: Math.max(0, x0), height: BASE - 6 }),
    svg('rect', { class: 'veil', x: x1, y: 6, width: Math.max(0, width - x1), height: BASE - 6 }),
    svg('line', { class: 'grid', x2: width, y1: BASE, y2: BASE }),
    svg('rect', { class: 'frame', x: x0, y: 6, width: Math.max(3, x1 - x0), height: BASE - 6, rx: 4 })
  );
  for (const [edge, x, label] of [['from', x0, t('overview.from')], ['to', x1, t('overview.to')]]) {
    parts.push(svg('rect', {
      class: 'grip', 'data-edge': edge, tabindex: 0, role: 'slider', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': data.today,
      'aria-valuenow': state[edge], 'aria-valuetext': t('date.long', data.date(state[edge])), x: x - 3, y: 30, width: 6, height: 28, rx: 3
    }));
  }
  const focused = document.activeElement?.dataset?.edge;
  el.innerHTML = `<svg height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}">${parts.join('')}</svg>`;
  if (focused) el.querySelector(`[data-edge="${focused}"]`).focus();
}

/** 空白处拖动新建选区，选区内拖动平移，两端手柄调整，双击看全部。 */
export function bindOverview(el, { get, setRange, format }) {
  let drag = null;
  const dayAt = (event) => {
    const { data } = get();
    const x = event.clientX - el.getBoundingClientRect().left - PAD;
    return Math.max(0, Math.min(data.today, Math.floor((x / (el.clientWidth - PAD * 2)) * (data.today + 1))));
  };

  el.addEventListener('pointerdown', (event) => {
    const { data, state } = get();
    const day = dayAt(event);
    const edge = event.target.dataset?.edge;
    el.setPointerCapture(event.pointerId);
    if (edge) drag = { type: 'edge', anchor: edge === 'from' ? state.to : state.from };
    else if (day >= state.from && day <= state.to && state.to - state.from < data.today) drag = { type: 'move', day, from: state.from, length: state.to - state.from };
    else drag = { type: 'new', anchor: day, x: event.clientX };
  });

  el.addEventListener('pointermove', (event) => {
    const { data, state } = get();
    const day = dayAt(event);
    if (!drag) {
      const parts = [...groupBy(data.rowsIn(day, day, state.filters), COL.tool, valueOf(state.metric))]
        .sort((a, b) => b[1] - a[1]).map(([k, v]) => [data.color('tool', k), data.name('tool', k), v]);
      showTip(event, tipTable(t('date.full', data.date(day)), parts, format));
      return;
    }
    hideTip();
    if (drag.type === 'move') {
      const from = Math.max(0, Math.min(data.today - drag.length, drag.from + day - drag.day));
      setRange(from, from + drag.length);
    } else if (drag.type === 'edge' || Math.abs(event.clientX - drag.x) > 3) setRange(drag.anchor, day);
  });

  el.addEventListener('pointerup', (event) => {
    if (drag?.type === 'new' && Math.abs(event.clientX - drag.x) <= 3) setRange(drag.anchor, drag.anchor);
    drag = null;
  });
  el.addEventListener('pointercancel', () => { drag = null; });
  el.addEventListener('pointerleave', hideTip);
  el.addEventListener('dblclick', () => setRange(0, get().data.today));
  el.addEventListener('keydown', (event) => {
    const { data, state } = get();
    const edge = event.target.dataset?.edge;
    const delta = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!edge || !delta) return;
    event.preventDefault();
    const next = { from: state.from, to: state.to, [edge]: state[edge] + delta };
    if (next.from >= 0 && next.from <= next.to && next.to <= data.today) setRange(next.from, next.to);
  });
}
