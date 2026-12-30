import { t } from '../shared/i18n/index.js';
import { COL } from './data.js';
import { isoDate } from './format.js';

/** 以 = + - @ 开头的文本会被 Excel 当成公式执行，前面补一个单引号。 */
export function cell(value) {
  if (typeof value === 'number') return String(value);
  const raw = String(value ?? '');
  const text = /^(?:[=+\-@\t\r\n]| +[=+\-@])/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 开头的 BOM 让 Excel 按 UTF-8 打开，中文不会乱码。 */
export function toCsv(data, rows) {
  const lines = rows.map((r) => [
    isoDate(data.date(r[COL.day])), data.name('tool', r[COL.tool]), data.name('model', r[COL.model]), data.name('project', r[COL.project]),
    r[COL.session] < 0 ? '' : data.title(r[COL.session]), ...r.slice(COL.input)
  ].map(cell).join(','));
  return `\ufeff${[t('csv.header').join(','), ...lines].join('\n')}\n`;
}
