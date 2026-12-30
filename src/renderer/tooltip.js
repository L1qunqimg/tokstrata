import { t } from '../shared/i18n/index.js';
import { esc } from './format.js';

/** 用 popover 才能盖在打开的会话详情上面。 */
const box = () => document.getElementById('tip');

export function hideTip() { if (box().matches(':popover-open')) box().hidePopover(); }

export function showTip(event, html) {
  if (!html) { hideTip(); return; }
  const tip = box();
  tip.innerHTML = html;
  if (!tip.matches(':popover-open')) tip.showPopover();
  const { offsetWidth: w, offsetHeight: h } = tip;
  const flip = event.clientX + 16 + w > innerWidth;
  tip.style.left = `${Math.max(8, flip ? event.clientX - 16 - w : event.clientX + 16)}px`;
  tip.style.top = `${Math.min(event.clientY + 14, innerHeight - h - 8)}px`;
}

/** 写在 data-tip 里的几行说明，有好几行时第一行加粗。 */
export const textTip = (el) => (el ? el.dataset.tip.split('\n').map((line, i, all) => (i || all.length === 1 ? `<p>${esc(line)}</p>` : `<div><b>${esc(line)}</b></div>`)).join('') : '');

/** parts: [颜色, 名称, 数值]；note 是标题下面的一行说明。 */
export function tipTable(title, parts, format, note = '') {
  const rows = parts.map(([color, name, value]) => `<div><i class="dot" style="--c:${color}"></i>${esc(name)}<span class="num">${format(value)}</span></div>`);
  if (parts.length > 1) rows.push(`<div class="dim">${t('chart.total')}<span class="num">${format(parts.reduce((sum, p) => sum + p[2], 0))}</span></div>`);
  return `<div><b>${esc(title)}</b></div>${note ? `<p>${esc(note)}</p>` : ''}${rows.join('')}`;
}
