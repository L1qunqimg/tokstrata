/**
 * 时区换算。界面里的日期一律用“墙上时间”：把目标时区的年月日时分当成 UTC 存进 Date，
 * 之后只用 getUTC* 读取。这样结果和电脑自己的时区、夏令时都没有关系。
 */
const formatters = new Map();

function formatter(zone) {
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
    }));
  }
  return formatters.get(zone);
}

export function wallTime(time, zone) {
  const p = Object.fromEntries(formatter(zone).formatToParts(time).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

export const zoneDay = (time, zone) => new Date(wallTime(time, zone)).toISOString().slice(0, 10);

/** 例如 UTC−8、UTC+5:30。有夏令时的地方会随日期变化。 */
export function offsetLabel(time, zone) {
  const minutes = Math.round((wallTime(time, zone) - time) / 60_000);
  if (!minutes) return 'UTC';
  const size = Math.abs(minutes);
  return `UTC${minutes < 0 ? '−' : '+'}${Math.floor(size / 60)}${size % 60 ? `:${String(size % 60).padStart(2, '0')}` : ''}`;
}

export const systemZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export function isZone(zone) {
  // 固定偏移（如 +08:00）能被 Intl 接受，但 tokscale 只认地区名。
  if (typeof zone !== 'string' || !/^[A-Za-z]/.test(zone)) return false;
  try { return Boolean(new Intl.DateTimeFormat('en-US', { timeZone: zone })); } catch { return false; }
}

export const allZones = () => ['UTC', ...Intl.supportedValuesOf('timeZone').filter((zone) => zone !== 'UTC')];
