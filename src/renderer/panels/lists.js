import { t } from '../../shared/i18n/index.js';
import { COL, costOf, DIMS, groupBy, tokensOf, valueOf } from '../data.js';
import { dollars, esc, tokens } from '../format.js';
import { toolIcon } from './parts.js';

/** 会按工具、模型或项目上色的图。 */
export const COLORED = ['trend', 'strata'];
const LIMIT = 200;
const note = (text) => `<p class="empty">${text}</p>`;
const empty = () => note(`${t('empty.range')} <button data-action="show-all">${t('empty.showAll')}</button>`);

function change(now, before) {
  // 0 是上一段用过、但没有标价，不算新的。
  if (!before) return before === 0 ? '' : t('change.new');
  const x = now / before - 1;
  if (x > 9.99) return t('change.tenfold');
  const rounded = Math.round(Math.abs(x) * 100);
  return rounded ? `${x > 0 ? '+' : '−'}${rounded}%` : t('change.same');
}

function hint(data, dim, k) {
  if (dim === 'model') {
    const { name, forms } = data.models[k];
    return forms.length > 1 ? t('model.merged', name, forms) : name;
  }
  if (dim !== 'project') return data.name(dim, k);
  const { path, forms } = data.projects[k];
  const label = path || data.name(dim, k);
  return forms > 1 ? t('project.merged', label, forms) : label;
}

function drawRanking(el, dim, { data, state, format }) {
  const value = valueOf(state.metric);
  const length = state.to - state.from + 1;
  const comparable = state.from - length >= 0;
  const rows = data.rowsIn(state.from, state.to, state.filters, dim);
  const ranking = [...groupBy(rows, COL[dim], value)].sort((a, b) => b[1] - a[1]);
  const before = comparable ? groupBy(data.rowsIn(state.from - length, state.from - 1, state.filters, dim), COL[dim], value) : new Map();
  const max = ranking[0]?.[1] || 1;
  const split = new Map();
  for (const r of rows) {
    const bar = split.get(r[COL[dim]]) ?? split.set(r[COL[dim]], new Map()).get(r[COL[dim]]);
    const tool = data.series('tool', r[COL.tool]);
    bar.set(tool, (bar.get(tool) ?? 0) + value(r));
  }
  // 图按模型或项目上色时，对应的列表也用同一组颜色，才能和图例对上。平时横条按工具分段。
  const matching = dim !== 'tool' && state.by === dim && COLORED.includes(state.view);
  const segments = (k) => (matching ? [[data.color(dim, k), 1]] : data.seriesOrder('tool').filter((tool) => split.get(k).get(tool) > 0).map((tool) => [data.color('tool', tool), split.get(k).get(tool)]));
  const chosen = state.filters[dim] === null ? -1 : data.find(dim, state.filters[dim]);

  el.classList.toggle('nod', !comparable);
  el.innerHTML = ranking.length ? ranking.map(([k, v]) => `
    <button class="row" data-dim="${dim}" data-k="${k}" aria-pressed="${k === chosen}" title="${esc(hint(data, dim, k))}">
      <span>${dim === 'tool' ? toolIcon(data.tools[k].id) : ''}${esc(data.name(dim, k))}</span><span class="num">${state.metric === 'cost' && !v ? t('unpriced') : format(v)}</span><span class="d num">${comparable && (v || state.metric !== 'cost') ? change(v, before.get(k)) : ''}</span>
      <span class="mini" style="width:${Math.max(0.6, (v / max) * 100)}%">${segments(k).map(([color, size]) => `<i style="--c:${color};flex:${size}"></i>`).join('')}</span>
    </button>`).join('') : empty();
}

const SORTS = { last: (s) => s.last * 1e13 + s.tokens, messages: (s) => s.messages, tokens: (s) => s.tokens, cost: (s) => s.cost };

/** 子代理的用量并进派出它的主会话，列表里只留主会话。 */
export function collectSessions(data, state) {
  const result = new Map();
  for (const r of data.rowsIn(state.from, state.to, state.filters)) {
    const own = r[COL.session];
    if (own < 0) continue;
    const { root } = data.sessions[own];
    const k = root < 0 ? own : root;
    const s = result.get(k) ?? result.set(k, { k, tokens: 0, cost: 0, messages: 0, last: 0, agents: new Set(), models: new Set() }).get(k);
    s.tokens += tokensOf(r);
    s.cost += costOf(r);
    s.messages += r[COL.messages];
    s.last = Math.max(s.last, r[COL.day]);
    s.models.add(r[COL.model]);
    if (own !== k) s.agents.add(own);
  }
  return [...result.values()];
}

/** 标题、项目、工具、模型和子代理的名字都能搜，用空格隔开的几个词要同时满足。 */
export function findSessions(data, sessions, query) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return sessions;
  return sessions.filter(({ k, agents, models }) => {
    const { tool, project } = data.sessions[k];
    const text = [data.title(k), data.name('project', project), data.name('tool', tool), ...[...models].map((m) => data.name('model', m)), ...[...agents].map((a) => data.title(a))].join('\n').toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function drawSessions(el, { data, state, status }) {
  const all = collectSessions(data, state);
  const matches = findSessions(data, all, state.query).sort((a, b) => SORTS[state.sort](b) - SORTS[state.sort](a));
  if (!matches.length) {
    const waiting = status.progress.done < status.progress.total;
    el.innerHTML = state.query.trim() && all.length ? note(t('session.noMatch', esc(state.query))) : waiting ? note(t('session.waiting')) : empty();
    return;
  }
  const head = (key, width, extra = '') => `<th class="r ${extra}" style="width:${width}px"><button data-sort="${key}" aria-pressed="${state.sort === key}">${t(`session.${key}`)}${state.sort === key ? ' ↓' : ''}</button></th>`;
  el.innerHTML = `<table>
    <thead><tr><th>${t('session.count', matches.length)}</th><th class="hide-m" style="width:108px">${t('session.project')}</th>${head('last', 58, 'hide-s')}${head('messages', 58, 'hide-s')}${head('tokens', 76)}${head('cost', 76)}</tr></thead>
    <tbody>${matches.slice(0, LIMIT).map((s) => {
      const { tool, project } = data.sessions[s.k];
      const title = esc(data.title(s.k));
      return `<tr data-session="${s.k}"><td title="${title}"><button><i class="dot" style="--c:${data.color('tool', tool)}"></i><span>${title}</span>${s.agents.size ? `<small>${t('session.agents', s.agents.size)}</small>` : ''}</button></td>
        <td class="dim hide-m">${esc(data.name('project', project))}</td><td class="r num hide-s">${t('date.short', data.date(s.last))}</td><td class="r num hide-s">${s.messages}</td>
        <td class="r num">${tokens(s.tokens)}</td><td class="r num">${s.cost ? dollars(s.cost) : t('unpriced')}</td></tr>`;
    }).join('')}</tbody></table>${matches.length > LIMIT ? note(t('session.limited', LIMIT)) : ''}`;
}

export function drawLists(elements, view) {
  for (const dim of DIMS) drawRanking(elements[dim], dim, view);
  drawSessions(elements.sessions, view);
}
