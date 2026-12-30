import { t } from '../shared/i18n/index.js';
import { COL, groupBy, tokensOf, valueOf } from './data.js';

const HALF = 3;

/**
 * 地层图的数据：每一层每天取前后共 7 天的平均，去掉一天一天的跳动，看得出谁在变厚、谁在变薄。
 * 选区外的日子也用来算，两头不够 7 天就按实际天数平均。今天还没过完，不算进来，不然右端每天早上都会往下掉。没有用量的层不返回。
 */
export function strataSeries(data, state) {
  const [first, last] = [Math.max(0, state.from - HALF), Math.min(data.today - 1, state.to + HALF)];
  if (last < first) return [];
  const rows = data.rowsIn(first, last, state.filters);
  return data.seriesOrder(state.by).map((key) => {
    const own = groupBy(rows.filter((r) => data.series(state.by, r[COL[state.by]]) === key), COL.day, valueOf(state.metric));
    const values = Array.from({ length: state.to - state.from + 1 }, (_, i) => {
      const [a, b] = [Math.max(first, state.from + i - HALF), Math.min(last, state.from + i + HALF)];
      if (b < a) return 0;
      let sum = 0;
      for (let day = a; day <= b; day++) sum += own.get(day) ?? 0;
      return sum / (b - a + 1);
    });
    return { key, values };
  }).filter(({ values }) => values.some((v) => v > 0));
}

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
    if (day < state.from || day > state.to || hour < 0 || hour > 23 || (only !== null && only !== tool)) continue;
    rows[rowOf(day)].hours[hour] += state.metric === 'cost' ? cost : tokens;
  }
  return { daily, length, rows };
}

/** 日历图的数据：只含所选时间内的日子，其余日子不返回，由界面画成空格子。 */
export function calendarDays(data, state) {
  return groupBy(data.rowsIn(state.from, state.to, state.filters), COL.day, valueOf(state.metric));
}

/**
 * 连续有用量的天数：最长的一段，和到今天为止的这一段。今天可能还没开始用，不算断；看的是过去的时间时没有“现在”，current 是 0。
 * 有没有用一律看 token，没有标价的模型费用是 0，也算用了。
 */
export function streaks(data, { from, to, filters }) {
  const days = groupBy(data.rowsIn(from, to, filters), COL.day, tokensOf);
  const used = (day) => days.get(day) > 0;
  let best = 0;
  for (let day = from, run = 0; day <= to; day++) best = Math.max(best, run = used(day) ? run + 1 : 0);
  let current = 0;
  if (to === data.today) for (let day = used(to) ? to : to - 1; day >= from && used(day); day--) current++;
  return { best, current };
}
