import { t } from '../shared/i18n/index.js';
import { esc } from './format.js';

const box = () => document.getElementById('tip');

export function hideTip() { box().hidden = true; }

export function showTip(event, html) {
  const tip = box();
  tip.hidden = !html;
  if (!html) return;
  tip.innerHTML = html;
  const { offsetWidth: w, offsetHeight: h } = tip;
  const flip = event.clientX + 16 + w > innerWidth;
  tip.style.left = `${flip ? event.clientX - 16 - w : event.clientX + 16}px`;
  tip.style.top = `${Math.min(event.clientY + 14, innerHeight - h - 8)}px`;
}

/** parts: [颜色, 名称, 数值] */
export function tipTable(title, parts, format) {
  const rows = parts.map(([color, name, value]) => `<div><i class="dot" style="--c:${color}"></i>${esc(name)}<span class="num">${format(value)}</span></div>`);
  if (parts.length > 1) rows.push(`<div class="dim">${t('chart.total')}<span class="num">${format(parts.reduce((sum, p) => sum + p[2], 0))}</span></div>`);
  return `<div><b>${esc(title)}</b></div>${rows.join('')}`;
}
