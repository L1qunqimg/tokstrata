import { t } from '../../shared/i18n/index.js';
import { iconName } from '../../shared/tools.js';
import { esc } from '../format.js';

/** token 的四种成分，用同一种墨色的深浅区分，不和工具的颜色混在一起。缓存读取占九成以上又最便宜，用最淡的一档，免得抢眼。 */
export const PARTS = ['cacheRead', 'cacheWrite', 'input', 'output'].map((field, i) => ({ field, color: `var(--p${i + 1})`, get name() { return t(`part.${field}`); } }));

/** 工具图标，在设置里关掉时由样式隐藏。没有图标的工具返回空。 */
export const toolIcon = (id) => (iconName(id) ? `<img class="tool" src="icons/${iconName(id)}.png" alt="">` : '');

/** 一条横条，按占比分段。items: [颜色, 数值]；share 是整条的长度，0 到 1。 */
export const shareBar = (items, className = 'parts', share = 1) => `<div class="${className}" style="width:${Math.max(0.6, share * 100)}%" aria-hidden="true">${items.filter(([, value]) => value > 0).map(([color, value]) => `<i style="--c:${color};flex:${value}"></i>`).join('')}</div>`;

/** 名称和数值成对排列。items: [名称, 数值, 颜色?] */
export const pairs = (items, className = '') => `<div class="kv ${className}">${items.map(([name, text, color]) => `<div><span>${color ? `<i class="dot" style="--c:${color}"></i>` : ''}${esc(name)}</span><span class="num">${text}</span></div>`).join('')}</div>`;
