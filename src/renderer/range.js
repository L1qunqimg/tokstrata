export const PRESETS = ['today', 'week', 'days30', 'month', 'lastMonth', 'all'];
const MONTHLY = ['month', 'lastMonth'];

/** 快捷范围的起止日期。那段时间比历史开头还早（比如这个月才开始用，点“上月”）时返回 null。 */
export function presetRange(data, id) {
  const { today } = data;
  const [from, to] = {
    today: [today, today], week: [today - 6, today], days30: [today - 29, today],
    month: [data.monthStart(), today], lastMonth: [data.monthStart(-1), data.monthStart() - 1], all: [0, today]
  }[id];
  return to < 0 ? null : [Math.max(0, from), to];
}

/**
 * 往前或往后翻一段，direction 是 -1 或 1。选了“本月”“上月”，或者手动选了一整个月时按月翻，其余按天数翻。
 * 历史开头和今天所在的月份虽然不完整，也当作整月。
 * span 记着是按什么翻的：'month' 或天数。翻到历史开头或今天会被截短，再往回翻时要靠它才知道原来有多长。
 * 返回 { from, to, span }，翻到头时返回 null。
 */
export function stepRange(data, { from, to, preset = null, span = null }, direction) {
  const start = data.date(from);
  const month = (offset) => data.indexOf(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset, 1));
  const whole = to > from && (from === 0 || start.getUTCDate() === 1) && (to === month(1) - 1 || (to === data.today && to < month(1)));
  const unit = span ?? ((preset ? MONTHLY.includes(preset) : whole) ? 'month' : to - from + 1);
  const [a, b] = unit === 'month' ? [month(direction), month(direction + 1) - 1] : direction < 0 ? [from - unit, from - 1] : [to + 1, to + unit];
  return b < 0 || a > data.today ? null : { from: Math.max(0, a), to: Math.min(data.today, b), span: unit };
}
