import { t } from '../../shared/i18n/index.js';
import { limitName, toolName } from '../../shared/tools.js';
import { COL } from '../data.js';
import { duration, esc } from '../format.js';
import { toolIcon } from './parts.js';

const TOOLS = ['claude', 'antigravity', 'codex'];
/** 有官方用量网页的工具；网址写在主进程里。 */
const PAGES = ['claude', 'codex'];
const RECENT_DAYS = 90;

/** 照现在的速度会在刷新前用完的话，返回大约用完的时刻。窗口刚开始的一小段波动太大，不预测。 */
export function runsOutAt({ used, start, end }, now) {
  const passed = now - start;
  if (used <= 0 || used >= 100 || passed < (end - start) * 0.05) return null;
  const at = start + (passed * 100) / used;
  return at < end ? at : null;
}

const when = (data, time, now) => t('quota.when', data.indexOf(data.wall(time)) === data.indexOf(data.wall(now)), data.wall(time));

/** 同一个工具有几组额度时都写上组名，免得没写名字的那组被当成总计。只有 Gemini 一组时不用写。 */
function officialRows(data, live, now, source) {
  const several = new Set(live.map((w) => w.group)).size > 1;
  return live.map((w) => officialRow(data, w, now, source, w.group && (several || w.group !== 'gemini') ? t(`quota.group.${w.group}`) : '')).join('');
}

function officialRow(data, window, now, source, group) {
  const elapsed = Math.min(1, Math.max(0, (now - window.start) / (window.end - window.start)));
  const time = when(data, window.end, now);
  const early = runsOutAt(window, now);
  const pace = elapsed > 0.05 && window.used > 0 && window.used < 100 ? Math.round(window.used / elapsed) : null;
  const forecast = pace === null ? '' : t('quota.forecast', pace);
  const hint = [t('quota.resets', time, duration(window.end - now)), forecast, source].filter(Boolean).join('\n');
  return `<div class="limit" data-tip="${esc(hint)}">
    <span>${group} ${t(`quota.kind.${window.kind}`)}</span>
    <div class="meter" role="meter" aria-label="${esc(t('quota.used', limitName(window)))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${window.used}" aria-valuetext="${esc(`${window.used}%${forecast && `, ${forecast}`}`)}"><i class="next" style="width:${Math.min(100, pace ?? 0)}%"></i><i style="width:${window.used}%"></i></div>
    <span class="num">${t('quota.left', 100 - window.used)}</span>
    ${early ? `<span class="num warn">${t('quota.early', when(data, early, now))}</span>` : `<span class="num dim">${t('quota.at', time)}</span>`}</div>`;
}

function estimateRow(data, window, now) {
  const elapsed = Math.max(0, Math.min(100, ((now - window.start) / (window.end - window.start)) * 100));
  const time = when(data, window.end, now);
  const hint = `${t('quota.resets', time, duration(window.end - now))}\n${t('quota.estimateNote')}`;
  return `<div class="limit guess" data-tip="${esc(hint)}">
    <span>${t('quota.kind.5h')}</span>
    <div class="meter" role="meter" aria-label="${t('quota.elapsed')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(elapsed)}"><i style="width:${elapsed}%"></i></div>
    <span class="dim">${t('quota.estimate')}</span><span class="num">${t('quota.at', t('quota.about', time))}</span></div>`;
}

const note = (text) => `<p>${text}</p>`;

const BODY = {
  claude(data, { status, windows, asOf, estimate }, now) {
    const live = windows.filter((w) => w.end > now);
    if (live.length) return officialRows(data, live, now, asOf ? t('quota.claudeNote', when(data, asOf, now)) : '');
    const guess = estimate && estimate.end > now ? estimateRow(data, estimate, now) : note(t('quota.idle'));
    // 只有打开了自动查询又没查到时，才需要说明原因。
    return guess + (['off', 'ok'].includes(status) ? '' : note(t(`quota.${status}`)));
  },
  antigravity(data, { status, windows, asOf }, now) {
    const live = windows.filter((w) => w.end > now);
    if (live.length) return officialRows(data, live, now, t('quota.antigravityNote', when(data, asOf, now)));
    return note(t(status === 'ok' ? 'quota.full' : `quota.antigravity.${status}`));
  },
  codex(data, { asOf, windows }, now) {
    if (!asOf) return note(t('quota.codex.none'));
    const live = windows.filter((w) => w.end > now);
    return live.length ? officialRows(data, live, now, t('quota.codexNote')) : note(t('quota.refreshed', data.wall(asOf)));
  }
};

/** 每个最近用过的工具一块，按最后使用的日期排。 */
export function quotaPanel(data, quotas, now = Date.now()) {
  const last = new Map();
  for (const r of data.rows) last.set(r[COL.tool], Math.max(last.get(r[COL.tool]) ?? 0, r[COL.day]));
  const lastDay = (id) => last.get(data.find('tool', id)) ?? -1;
  return TOOLS.filter((id) => lastDay(id) >= 0 && data.today - lastDay(id) <= RECENT_DAYS && quotas[id].status !== 'hidden')
    .sort((a, b) => lastDay(b) - lastDay(a) || TOOLS.indexOf(a) - TOOLS.indexOf(b))
    .map((id) => `<section class="tool-limits" style="--c:var(--${id})">
      <h2>${toolIcon(id)}<i class="dot"></i>${toolName(id)}${PAGES.includes(id) ? `<button data-action="usage-page" data-tool="${id}" title="${t('quota.open')}" aria-label="${t('quota.openLabel', toolName(id))}">↗</button>` : ''}</h2>
      <div class="limits">${BODY[id](data, quotas[id], now)}</div></section>`).join('');
}
