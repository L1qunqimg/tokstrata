import { t } from '../../shared/i18n/index.js';
import { COL, costOf, DIMS, groupBy, tokensOf, valueOf } from '../data.js';
import { dollars, esc, tokens } from '../format.js';

const LIMIT = 200;
const note = (text) => `<p class="empty">${text}</p>`;
const empty = () => note(`${t('empty.range')} <button data-action="show-all">${t('empty.showAll')}</button>`);

function change(now, before) {
  if (!before) return t('change.new');
  const x = now / before - 1;
  if (x > 9.99) return t('change.tenfold');
  const rounded = Math.round(Math.abs(x) * 100);
  return rounded ? `${x > 0 ? '+' : '−'}${rounded}%` : t('change.same');
}

function hint(data, dim, k) {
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
  const chosen = state.filters[dim] === null ? -1 : data.find(dim, state.filters[dim]);

  el.classList.toggle('nod', !comparable);
  el.innerHTML = ranking.length ? ranking.map(([k, v]) => `
    <button class="row" data-dim="${dim}" data-k="${k}" aria-pressed="${k === chosen}" title="${esc(hint(data, dim, k))}">
      <span>${esc(data.name(dim, k))}</span><span class="num">${state.metric === 'cost' && !v ? t('unpriced') : format(v)}</span><span class="d num">${comparable ? change(v, before.get(k)) : ''}</span>
      <span class="mini" style="width:${Math.max(0.6, (v / max) * 100)}%">${data.seriesOrder('tool').filter((tool) => split.get(k).get(tool) > 0).map((tool) => `<i style="--c:${data.color('tool', tool)};flex:${split.get(k).get(tool)}"></i>`).join('')}</span>
    </button>`).join('') : empty();
}

const SORTS = { last: (s) => s.last * 1e13 + s.tokens, messages: (s) => s.messages, tokens: (s) => s.tokens, cost: (s) => s.cost };

function collectSessions({ data, state }) {
  const result = new Map();
  for (const r of data.rowsIn(state.from, state.to, state.filters)) {
    const k = r[COL.session];
    if (k < 0) continue;
    const s = result.get(k) ?? result.set(k, { k, tokens: 0, cost: 0, messages: 0, last: 0 }).get(k);
    s.tokens += tokensOf(r);
    s.cost += costOf(r);
    s.messages += r[COL.messages];
    s.last = Math.max(s.last, r[COL.day]);
  }
  return [...result.values()];
}

export function drawSessions(el, view) {
  const { data, state } = view;
  const all = collectSessions(view);
  const query = state.query.trim().toLowerCase();
  const matches = query
    ? all.filter(({ k }) => `${data.title(k)} ${data.name('project', data.sessions[k].project)}`.toLowerCase().includes(query))
    : all;
  matches.sort((a, b) => SORTS[state.sort](b) - SORTS[state.sort](a));

  if (!matches.length) {
    const waiting = view.status.progress.done < view.status.progress.total;
    el.innerHTML = query && all.length ? note(t('session.noMatch', esc(state.query))) : waiting ? note(t('session.waiting')) : empty();
    return;
  }
  const head = (key, width, extra = '') => `<th class="r ${extra}" style="width:${width}px"><button data-sort="${key}" aria-pressed="${state.sort === key}">${t(`session.${key}`)}${state.sort === key ? ' ↓' : ''}</button></th>`;
  el.innerHTML = `<table>
    <thead><tr><th>${t('session.count', matches.length)}</th><th class="hide-s" style="width:120px">${t('session.project')}</th>${head('last', 62, 'hide-s')}${head('messages', 66, 'hide-s')}${head('tokens', 80)}${head('cost', 76)}</tr></thead>
    <tbody>${matches.slice(0, LIMIT).map((s) => {
      const { tool, project } = data.sessions[s.k];
      const title = esc(data.title(s.k));
      return `<tr data-session="${s.k}"><td title="${title}"><button><i class="dot" style="--c:${data.color('tool', tool)}"></i><span>${title}</span></button></td>
        <td class="dim hide-s">${esc(data.name('project', project))}</td><td class="r num hide-s">${t('date.short', data.date(s.last))}</td><td class="r num hide-s">${s.messages}</td>
        <td class="r num">${tokens(s.tokens)}</td><td class="r num">${s.cost ? dollars(s.cost) : t('unpriced')}</td></tr>`;
    }).join('')}</tbody></table>${matches.length > LIMIT ? note(t('session.limited', LIMIT)) : ''}`;
}

export function drawLists(elements, view) {
  for (const dim of DIMS) drawRanking(elements[dim], dim, view);
  drawSessions(elements.sessions, view);
}
