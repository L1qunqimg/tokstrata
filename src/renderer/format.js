import { t } from '../shared/i18n/index.js';

export const DAY = 86_400_000;

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** 会话标题和路径来自外部日志，拼进 HTML 之前必须转义。 */
export const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

export const two = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => d.toISOString().slice(0, 10);
export const clock = (d) => `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
export const hourRange = (hour) => t('date.between', `${two(hour)}:00`, `${two(hour + 1)}:00`);
export const percent = (x) => (x > 0 && x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`);

export function tokens(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

export const dollars = (c) => `$${c >= 1000 ? Math.round(c).toLocaleString('en-US') : c.toFixed(2)}`;

export function axisLabel(value, metric) {
  if (metric === 'cost') return value < 1 ? `$${+value.toPrecision(3)}` : `$${(+value.toFixed(2)).toLocaleString('en-US')}`;
  for (const [unit, suffix] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (value >= unit) return `${+(value / unit).toFixed(2)}${suffix}`;
  return tokens(value);
}

/** 坐标轴上限取整。档位要够密，最高的柱子才不会只占半张图；分成四格后每格也得是整齐的数。 */
export function niceMax(value) {
  if (!(value > 0)) return 1;
  const unit = 10 ** Math.floor(Math.log10(value));
  return [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].map((k) => k * unit).find((k) => k >= value * 0.999);
}

export function duration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return t('date.duration', Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60);
}
