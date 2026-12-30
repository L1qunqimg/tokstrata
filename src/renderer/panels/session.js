import { t } from '../../shared/i18n/index.js';
import { column, stack } from '../charts/plot.js';
import { COL, costOf, groupBy, tokensOf, total } from '../data.js';
import { axisLabel, clock, dollars, duration, esc, niceMax, percent, tokens } from '../format.js';
import { hideTip, showTip, tipTable } from '../tooltip.js';
import { pairs, PARTS, shareBar, toolIcon } from './parts.js';

const WIDTH = 516;
const LEFT = 44;
const sizeOf = (turn) => PARTS.reduce((sum, { field }) => sum + turn[field], 0);

/** 横轴标签最多十来个，多了隔几个标一个。 */
const every = (n) => Math.max(1, Math.ceil(n / 10));

function dailyChart(data, days, tool) {
  const [first, last] = [days[0][0], days.at(-1)[0]];
  const n = Math.max(7, last - first + 1);
  const step = WIDTH / n;
  const bar = Math.min(24, step * 0.7);
  const max = Math.max(...days.map((d) => d[1]));
  const bars = days.map(([day, v]) => column((day - first) * step + (step - bar) / 2, 90 - Math.max(2, (v / max) * 78), 90, bar, data.color('tool', tool), true));
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (i % every(n) ? '' : `<text class="num" x="${(i + 0.5) * step}" y="106" text-anchor="middle">${t('date.short', data.date(first + i))}</text>`));
  return `<svg viewBox="0 0 ${WIDTH} 112" role="img" aria-label="${t('session.daily')}">${bars.join('')}<line class="grid" x2="${WIDTH}" y1="90" y2="90"/>${ticks.join('')}</svg>`;
}

function turnChart(turns) {
  const [top, base] = [8, 116];
  const step = (WIDTH - LEFT) / turns.length;
  const bar = Math.min(24, Math.max(1, step * 0.72));
  const max = niceMax(Math.max(...turns.map(sizeOf)));
  const y = (v) => base - (v / max) * (base - top);
  const out = [0.5, 1].map((f) => `<line class="grid" x1="${LEFT}" x2="${WIDTH}" y1="${y(max * f)}" y2="${y(max * f)}"/><text class="num" x="${LEFT - 8}" y="${y(max * f) + 4}" text-anchor="end">${axisLabel(max * f, 'tokens')}</text>`);
  turns.forEach((_, i) => out.push(`<rect class="hit" data-turn="${i}" x="${LEFT + i * step}" y="0" width="${step}" height="${base}"/>`));
  turns.forEach((turn, i) => {
    const x = LEFT + i * step + (step - bar) / 2;
    out.push(stack(x, bar, y, PARTS.filter(({ field }) => turn[field] > 0).map(({ field, color }) => ({ value: turn[field], color }))));
    // 最后一轮总要标出来，和它挨得太近的那个让位。
    const left = turns.length - 1 - i;
    if (!left || (i % every(turns.length) === 0 && left >= every(turns.length))) out.push(`<text class="num" x="${LEFT + (i + 0.5) * step}" y="133" text-anchor="middle">${i + 1}</text>`);
  });
  out.push(`<line class="grid" x1="${LEFT}" x2="${WIDTH}" y1="${base}" y2="${base}"/>`);
  return `<svg viewBox="0 0 ${WIDTH} 138" role="img" aria-label="${t('turns.title', turns.length)}">${out.join('')}</svg>`;
}

const promptOf = (turn) => turn.prompt || t('turns.untitled');

function turnRow(data, turn, i, max) {
  const valid = Number.isFinite(turn.at);
  const start = valid ? data.wall(turn.at) : null;
  const took = !valid || !Number.isFinite(turn.end) || turn.end - turn.at < 60_000 ? t('turns.short') : duration(turn.end - turn.at);
  return `<details class="turn" data-turn="${i}"><summary>
      <span class="num dim">${i + 1}</span><span class="${turn.prompt ? '' : 'dim'}">${esc(promptOf(turn))}</span><span class="num">${tokens(sizeOf(turn))}</span>
      ${shareBar(PARTS.map(({ field, color }) => [color, turn[field]]), 'mini', sizeOf(turn) / max)}
    </summary>
    ${pairs(PARTS.map(({ field, name, color }) => [name, tokens(turn[field]), color]))}
    <p class="dim">${t('turns.detail', start ? `${t('date.long', start)} ${clock(start)}` : '', turn.replies, took, esc(turn.models.join(t('list.comma'))))}</p>
    ${turn.tools.length ? `<p class="dim">${t('turns.tools', turn.tools.map(([name, n]) => `${esc(name)} ${n}`))}</p>` : ''}
  </details>`;
}

/** 所有轮加起来，每种工具各调用了多少次。 */
function toolCalls(turns) {
  const calls = groupBy(turns.flatMap((turn) => turn.tools), 0, ([, n]) => n);
  if (!calls.size) return '';
  return `<p class="dim">${t('turns.tools', [...calls].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${esc(name)} ${n}`))}</p>`;
}

/** whole 是这个会话的总量，hasAgents 表示有子代理。 */
function showTurns(box, data, { status, turns }, { whole, hasAgents }) {
  if (status !== 'ok') {
    box.innerHTML = `<h3>${t('turns.heading')}</h3><p class="dim">${t(`turns.${status}`)}</p>`;
    return;
  }
  const max = Math.max(...turns.map(sizeOf));
  const list = (order) => {
    const items = turns.map((turn, i) => ({ turn, i }));
    if (order === 'size') items.sort((a, b) => sizeOf(b.turn) - sizeOf(a.turn));
    return items.map(({ turn, i }) => turnRow(data, turn, i, max)).join('');
  };
  const button = (order, pressed) => `<button data-order="${order}" aria-pressed="${pressed}">${t(`turns.${order}`)}</button>`;
  // 日志可能被清理掉一部分，差得多时说明一下。正在进行的会话会比库里的新，不算差。
  const gap = whole - total(turns, sizeOf);
  const notes = [hasAgents && t('turns.agents'), gap > whole * 0.02 && t('turns.gap', tokens(gap))].filter(Boolean);
  box.innerHTML = `<h3>${t('turns.title', turns.length)}</h3>${notes.map((text) => `<p class="dim">${text}</p>`).join('')}${turnChart(turns)}${toolCalls(turns)}
    <div class="seg" role="group" aria-label="${t('turns.order')}">${button('time', true)}${button('size', false)}</div><div class="turns">${list('time')}</div>`;

  const svg = box.querySelector('svg');
  const indexOf = (event) => (event.target.dataset.turn === undefined ? null : Number(event.target.dataset.turn));
  svg.addEventListener('pointermove', (event) => {
    const i = indexOf(event);
    if (i === null) { hideTip(); return; }
    const start = Number.isFinite(turns[i].at) ? data.wall(turns[i].at) : null;
    showTip(event, tipTable(t('turns.nth', i + 1, start ? `${t('date.short', start)} ${clock(start)}` : ''), PARTS.filter(({ field }) => turns[i][field]).map(({ field, name, color }) => [color, name, turns[i][field]]), tokens, promptOf(turns[i])));
  });
  svg.addEventListener('pointerleave', hideTip);
  // 点柱子跳到下面那一轮并展开。
  svg.addEventListener('click', (event) => {
    const i = indexOf(event);
    if (i === null) return;
    hideTip();
    const row = box.querySelector(`details[data-turn="${i}"]`);
    row.open = true;
    row.scrollIntoView({ block: 'center' });
    row.querySelector('summary').focus({ preventScroll: true });
  });
  box.querySelector('.seg').addEventListener('click', (event) => {
    const { order } = event.target.dataset;
    if (!order) return;
    for (const item of event.currentTarget.children) item.setAttribute('aria-pressed', String(item === event.target));
    box.querySelector('.turns').innerHTML = list(order);
  });
}

/** loadTurns(工具编号, 日志编号列表) 现读日志，要等一会儿，所以先显示已经有的部分。 */
export function openSession(dialog, view, k, loadTurns) {
  const { data, state } = view;
  const { tool, project, root } = data.sessions[k];
  const family = data.family(k);
  const mine = (r) => family.includes(r[COL.session]);
  const rows = data.rows.filter(mine);
  const sum = total(rows, tokensOf);
  // 列表里的数字跟着时间和筛选走，这里是整个会话，不一样时要说明。
  const listed = total(data.rowsIn(state.from, state.to, state.filters).filter(mine), tokensOf);
  const cost = total(rows, costOf);
  const days = [...groupBy(rows, COL.day, tokensOf)].sort((a, b) => a[0] - b[0]);
  const [from, to] = [days[0][0], days.at(-1)[0]].map((day) => t('date.long', data.date(day)));
  const parts = PARTS.map(({ field, name, color }) => [name, total(rows, (r) => r[COL[field]]), color]);
  const share = (list) => list.sort((a, b) => b[1] - a[1]).map(([name, v]) => [name, t('session.share', tokens(v), percent(v / sum))]);
  const bySession = groupBy(rows, COL.session, tokensOf);
  const agents = family.slice(1).sort((a, b) => bySession.get(b) - bySession.get(a));

  dialog.dataset.panel = 'session';
  dialog.className = 'wide';
  dialog.innerHTML = `<div class="top"><h2>${esc(data.title(k))}</h2><button class="act" data-close>${t('action.close')}</button>
    <p>${toolIcon(data.tools[tool].id)}${t('session.meta', esc(data.name('tool', tool)), esc(data.name('project', project)), from === to ? from : t('date.between', from, to))}</p></div><div class="body">
    ${root < 0 ? '' : `<p>${t('session.parent')} <button class="link" data-open="${root}">${esc(data.title(root))}</button></p>`}
    <div class="big"><span class="num">${tokens(sum)}</span><span class="dim">${t('unit.tokens')}</span></div>
    <p class="dim">${t('session.summary', cost ? dollars(cost) : '', total(rows, (r) => r[COL.messages]))}</p>${listed < sum ? `<p class="dim">${t('session.whole')}</p>` : ''}
    ${shareBar(parts.map(([, value, color]) => [color, value]))}${pairs(parts.map(([name, value, color]) => [name, tokens(value), color]))}
    ${days.length > 1 ? `<h3>${t('session.daily')}</h3>${dailyChart(data, days, tool)}` : ''}
    <h3>${t('session.models')}</h3>${pairs(share([...groupBy(rows, COL.model, tokensOf)].map(([m, v]) => [data.name('model', m), v])), 'one')}
    ${agents.length ? `<h3>${t('session.agentList', agents.length)}</h3><p class="dim">${t('session.agentNote')}</p>${agents.map((a) => `<button class="agent" data-open="${a}"><span>${esc(data.title(a))}</span><span class="num">${tokens(bySession.get(a))}</span><i class="arrow"></i></button>`).join('')}` : ''}
    <section class="turnbox" aria-live="polite"><h3>${t('turns.heading')}</h3><p class="dim">${t('turns.loading')}</p></section></div>`;
  // 序号只在这份数据里有效，所以跳转也用这份数据，不管期间有没有刷新。
  for (const button of dialog.querySelectorAll('[data-open]')) button.addEventListener('click', () => openSession(dialog, view, Number(button.dataset.open), loadTurns));
  if (!dialog.open) dialog.showModal();
  const box = dialog.querySelector('.turnbox');
  loadTurns(data.tools[tool].id, data.logs(k)).catch(() => ({ status: 'missing', turns: [] }))
    .then((result) => { if (box.isConnected) showTurns(box, data, result, { whole: sum, hasAgents: agents.length > 0 }); });
}
