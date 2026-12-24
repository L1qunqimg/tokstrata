const HOUR = 3_600_000;
export const LENGTHS = { '5h': 5 * HOUR, '7d': 168 * HOUR };

/**
 * 各家额度统一成同一种窗口。数据不完整，或者没有刷新时间（通常是还没用过）时返回 null。
 * used 是已用百分比，start 和 end 是毫秒时间戳。
 */
export function limitWindow({ tool, kind, group = null, used, end }) {
  if (used === null || used === undefined || !Number.isFinite(Number(used)) || !(end > 0) || !LENGTHS[kind]) return null;
  return {
    id: [tool, group, kind].filter(Boolean).join('-'), tool, kind, group,
    used: Math.min(100, Math.max(0, Math.round(Number(used)))), start: end - LENGTHS[kind], end
  };
}
