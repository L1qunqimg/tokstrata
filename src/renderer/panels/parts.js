import { t } from '../../shared/i18n/index.js';
import { esc } from '../format.js';

const shade = (strength) => `color-mix(in srgb, var(--ink) ${strength}%, var(--bg))`;

/** token 的四种成分，用同一种墨色的深浅区分，不和工具的颜色混在一起。 */
export const PARTS = [['cacheRead', 100], ['cacheWrite', 62], ['input', 42], ['output', 26]].map(([field, strength]) => ({ field, color: shade(strength), get name() { return t(`part.${field}`); } }));

/** 一条横条，按占比分段。items: [颜色, 数值]；share 是整条的长度，0 到 1。 */
export const shareBar = (items, className = 'parts', share = 1) => `<div class="${className}" style="width:${Math.max(0.6, share * 100)}%" aria-hidden="true">${items.filter(([, value]) => value > 0).map(([color, value]) => `<i style="--c:${color};flex:${value}"></i>`).join('')}</div>`;

/** 名称和数值成对排列。items: [名称, 数值, 颜色?] */
export const pairs = (items, className = '') => `<div class="kv ${className}">${items.map(([name, text, color]) => `<div><span>${color ? `<i class="dot" style="--c:${color}"></i>` : ''}${esc(name)}</span><span class="num">${text}</span></div>`).join('')}</div>`;
