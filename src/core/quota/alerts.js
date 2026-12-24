export const THRESHOLDS = [80, 95];

/** 每个额度窗口的每一档只提醒一次；窗口重置后 end 会变，自然重新计数。 */
export function dueAlerts(windows, sent, now = Date.now()) {
  const alerts = [];
  for (const window of windows) {
    if (window.end <= now) continue;
    const reached = THRESHOLDS.filter((level) => window.used >= level);
    if (!reached.length) continue;
    const keys = reached.map((level) => `${window.id}:${window.end}:${level}`);
    if (sent.has(keys.at(-1))) continue;
    keys.forEach((key) => sent.add(key));
    alerts.push(window);
  }
  return alerts;
}
