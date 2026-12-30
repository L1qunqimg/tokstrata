import { COL } from './data.js';

/**
 * 所选时间里，订阅费摊到多少、按 API 价折算是它的几倍。
 * 订阅费按天摊，整月正好等于月费，从第一次用这个工具的那个月开始算。
 * 只比较填了月费的工具；筛了模型或项目时订阅费没法拆，返回 null。
 */
export function payback(data, state, plans) {
  if (state.filters.model !== null || state.filters.project !== null) return null;
  let fee = 0;
  let cost = 0;
  for (const [id, monthly] of Object.entries(plans)) {
    if (state.filters.tool !== null && state.filters.tool !== id) continue;
    const tool = data.find('tool', id);
    const rows = data.rows.filter((r) => r[COL.tool] === tool);
    if (!rows.length) continue;
    const first = data.date(rows.reduce((min, r) => Math.min(min, r[COL.day]), Infinity));
    const start = data.indexOf(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
    for (let day = Math.max(state.from, start); day <= state.to; day++) {
      const date = data.date(day);
      fee += monthly / new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    }
    for (const r of rows) if (r[COL.day] >= state.from && r[COL.day] <= state.to) cost += r[COL.cost];
  }
  return fee > 0 ? { fee, cost, times: cost / fee } : null;
}
