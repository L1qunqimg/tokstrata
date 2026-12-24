/**
 * 往前或往后翻一段，direction 是 -1 或 1。整月按月翻，其余按所选的天数翻。
 * 历史开头和今天所在的月份虽然不完整，也当作整月。翻到头时返回 null。
 */
export function stepRange(data, { from, to }, direction) {
  const start = data.date(from);
  const month = (offset) => data.indexOf(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset, 1));
  const whole = to > from && (from === 0 || start.getUTCDate() === 1) && (to === month(1) - 1 || (to === data.today && to < month(1)));
  const length = to - from + 1;
  const [a, b] = whole ? [month(direction), month(direction + 1) - 1] : [from + direction * length, to + direction * length];
  return b < 0 || a > data.today ? null : [Math.max(0, a), Math.min(data.today, b)];
}
