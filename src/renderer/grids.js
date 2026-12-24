import { t } from '../shared/i18n/index.js';
import { COL, groupBy, valueOf } from './data.js';

export const mondayFirst = (d) => (d.getUTCDay() + 6) % 7;

/**
 * 作息图的数据。选 7 天以内时一行就是一天；更长时按周几合并，
 * 每行的 days 记着合并了几天，免得把“周四”误看成某个具体日期。
 */
export function rhythmGrid(data, state) {
  const length = state.to - state.from + 1;
  const daily = length <= 7;
  const rows = Array.from({ length: daily ? length : 7 }, (_, i) => {
    // 按周几合并时从周一排起；这里只借用日期来取周几的名称。
    const date = data.date(daily ? state.from + i : i - mondayFirst(data.start));
    const weekday = t('date.weekday', date);
    return {
      label: daily ? `${t('date.short', date)} ${weekday}` : weekday,
      title: daily ? t('date.full', date) : weekday,
      days: daily ? 1 : 0,
      hours: Array(24).fill(0)
    };
  });
  const rowOf = (day) => (daily ? day - state.from : mondayFirst(data.date(day)));
  if (!daily) for (let day = state.from; day <= state.to; day++) rows[rowOf(day)].days++;

  const only = state.filters.tool === null ? null : data.find('tool', state.filters.tool);
  for (const [day, hour, tool, tokens, cost] of data.hours) {
    if (day < state.from || day > state.to || (only !== null && only !== tool)) continue;
    rows[rowOf(day)].hours[hour] += state.metric === 'cost' ? cost : tokens;
  }
  return { daily, length, rows };
}

/** 日历图的数据：只含所选时间内的日子，其余日子不返回，由界面画成空格子。 */
export function calendarDays(data, state) {
  return groupBy(data.rowsIn(state.from, state.to, state.filters), COL.day, valueOf(state.metric));
}

/** 连续有用量的天数：最长的一段，和到最后一天为止的这一段。最后一天可能还没开始用，不算断。 */
export function streaks(days, { from, to }) {
  const used = (day) => days.get(day) > 0;
  let best = 0;
  for (let day = from, run = 0; day <= to; day++) best = Math.max(best, run = used(day) ? run + 1 : 0);
  let end = used(to) ? to : to - 1;
  let current = 0;
  while (end >= from && used(end)) { current++; end--; }
  return { best, current };
}
