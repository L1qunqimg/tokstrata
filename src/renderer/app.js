import { setLanguage, t } from '../shared/i18n/index.js';
import { offsetLabel } from '../shared/zone.js';
import { bindOverview, drawOverview } from './charts/overview.js';
import { drawPlot } from './charts/plot.js';
import { toCsv } from './csv.js';
import { Data, DIMS, tokensOf, total } from './data.js';
import { clock, dollars, esc, isoDate, tokens } from './format.js';
import { openCard } from './panels/card.js';
import { COLORED, drawLists, drawSessions } from './panels/lists.js';
import { quotaPanel } from './panels/quota.js';
import { openSession } from './panels/session.js';
import { openSettings, rulesNote } from './panels/settings.js';
import { drawSummary } from './panels/summary.js';
import { PRESETS, presetRange, stepRange } from './range.js';
import { sampleBridge } from './sample.js';
import { hideTip, showTip, textTip } from './tooltip.js';

const $ = (id) => document.getElementById(id);
const bridge = window.strata ?? sampleBridge();
const noFilters = () => ({ tool: null, model: null, project: null });

const state = { preset: 'month', from: 0, to: 0, span: null, metric: 'tokens', view: 'trend', by: 'tool', filters: noFilters(), sort: 'tokens', query: '', back: null, resume: null };
/** 下次打开时接着用上次的视图。点进某一天时记的是进去之前的。示例界面不记，截图才每次都一样。 */
if (window.strata) {
  try { Object.assign(state, JSON.parse(localStorage.getItem('view') ?? '{}')); } catch { /* 损坏的本地视图状态直接忽略 */ }
}
const remember = () => { if (window.strata) localStorage.setItem('view', JSON.stringify({ preset: (state.back ?? state).preset ?? 'month', metric: state.metric, view: state.resume ?? state.view, by: state.by, sort: state.metric })); };
let data = new Data({ base: null, now: Date.now(), tools: [], models: [], projects: [], sessions: [], rows: [], hours: [] });
let status = { busy: true, quotas: { claude: { status: 'off', windows: [], estimate: null }, antigravity: { status: 'loading', windows: [] }, codex: { asOf: null, windows: [] } }, progress: { done: 0, total: 0 }, error: null, settings: { plans: {}, modelRules: '' }, language: 'zh-CN', dataDir: '', version: '' };
let refreshing = false;
const busy = () => refreshing || status.busy;

const format = (v) => (state.metric === 'cost' ? dollars(v) : tokens(v));
const view = () => ({ data, state, status, format });
const lists = { tool: $('tools'), model: $('models'), project: $('projects'), sessions: $('sessions') };

const clamp = (day) => Math.max(0, Math.min(data.today, day));

function setRange(a, b, preset = null, span = null) {
  state.from = clamp(Math.min(a, b));
  state.to = clamp(Math.max(a, b));
  Object.assign(state, { preset, span, back: null });
  fitView();
  draw();
}
/** 地层图画不了单独一天：选到一天时先换成走势，离开后再换回来。中途自己换过图就不换了。 */
function fitView() {
  const single = state.from === state.to;
  if (single && state.view === 'strata') Object.assign(state, { view: 'trend', resume: 'strata' });
  else if (!single && state.resume) Object.assign(state, { view: state.resume, resume: null });
}
/** 在图上点进某一天或某一周，留一个回到最初范围的按钮。 */
function drill(a, b) {
  const { from, to, preset, span } = state;
  if (a === from && b === to) return;
  const back = state.back ?? { from, to, preset, span };
  setRange(a, b);
  state.back = back;
}
function goBack() {
  const { from, to, preset, span } = state.back;
  // 快捷范围重新算一遍，中间可能过了零点。
  if (preset && presetRange(data, preset)) usePreset(preset); else setRange(from, to, null, span);
}
function usePreset(id) {
  const range = presetRange(data, id);
  if (range) setRange(...range, id);
}

/** 前后翻一段。正好翻到某个快捷范围时，那个按钮也跟着亮起来；7 号的“7 天”和“本月”是同一段，看是按什么翻的。 */
function step(direction) {
  const next = data.rows.length ? stepRange(data, state, direction) : null;
  if (!next) return;
  const { from, to, span } = next;
  const preset = (span === 'month' ? ['month', 'lastMonth'] : ['today', 'week', 'days30']).find((id) => String(presetRange(data, id)) === String([from, to]));
  setRange(from, to, preset, span);
}

/** 固定文字写在 index.html 的 data-t* 属性里，换语言时统一替换。 */
function translatePage() {
  document.documentElement.lang = status.language;
  for (const [attribute, apply] of [
    ['data-t', (el, text) => { el.textContent = text; }],
    ['data-t-label', (el, text) => el.setAttribute('aria-label', text)],
    ['data-t-placeholder', (el, text) => el.setAttribute('placeholder', text)],
    ['data-t-title', (el, text) => el.setAttribute('title', text)]
  ]) for (const el of document.querySelectorAll(`[${attribute}]`)) apply(el, t(el.getAttribute(attribute)));
}

function drawHeader() {
  $('presets').innerHTML = PRESETS.map((id) => `<button data-preset="${id}" aria-pressed="${state.preset === id}"${presetRange(data, id) ? '' : ' disabled'}>${t(`preset.${id}`)}</button>`).join('');
  const [from, to] = [data.date(state.from), data.date(state.to)];
  $('span').textContent = state.from === state.to ? t('date.full', from) : t('date.span', t('date.long', from), t('date.long', to), state.to - state.from + 1);
  $('back').disabled = !stepRange(data, state, -1);
  $('forward').disabled = !stepRange(data, state, 1);
  const { back } = state;
  const backChip = back ? `<button class="chip" data-chip="back">‹ <span>${t('range.return', back.preset ? t(`preset.${back.preset}`) : t('date.between', t('date.long', data.date(back.from)), t('date.long', data.date(back.to))))}</span></button>` : '';
  $('chips').innerHTML = backChip + DIMS.filter((dim) => state.filters[dim] !== null).map((dim) => {
    const k = data.find(dim, state.filters[dim]);
    const name = esc(k < 0 ? state.filters[dim] : data.name(dim, k));
    return `<button class="chip" data-chip="${dim}" aria-label="${t('filter.remove', name)}"><span>${name}</span>✕</button>`;
  }).join('');
  for (const group of ['metric', 'view', 'by']) {
    for (const button of $(group).children) button.setAttribute('aria-pressed', String(button.dataset.v === state[group]));
  }
  $('by').style.visibility = COLORED.includes(state.view) ? '' : 'hidden';
}

const errorText = ({ code, detail }) => (code === 'tokscale-missing' ? t('error.tokscale-missing') : t('error.other', detail));

function drawStatus() {
  const { progress, error } = status;
  $('state').textContent = error ? t('status.failed')
    : progress.done < progress.total ? t('status.details', progress.done, progress.total)
      : busy() ? t('status.refreshing')
        : data.syncedAt ? t('status.updated', clock(data.wall(data.syncedAt)), offsetLabel(data.syncedAt, data.zone)) : '';
  $('state').title = error ? errorText(error) : data.zone;
  $('refresh').disabled = busy();
}

/** 重画会换掉按钮。记住键盘焦点在哪一个上面，画完放回去；数据换过以后序号会变，列表里的就不找了。 */
let painted = null;
function keepFocus(redraw) {
  const el = document.activeElement;
  const holder = el?.closest('[data-preset], [data-dim], [data-sort], [data-session], [data-action], [data-chip]');
  const same = painted === data;
  redraw();
  painted = data;
  if (!holder || el.isConnected || (!same && (holder.dataset.k || holder.dataset.session))) return;
  const again = document.querySelector(Object.entries(holder.dataset).map(([key, value]) => `[data-${key}="${CSS.escape(value)}"]`).join(''));
  (again?.matches('button') ? again : again?.querySelector('button'))?.focus({ preventScroll: true });
}

function paint() {
  hideTip();
  remember();
  keepFocus(drawAll);
}

function drawAll() {
  drawHeader();
  drawStatus();
  $('welcome').hidden = data.rows.length > 0;
  $('card').disabled = !total(data.rowsIn(state.from, state.to, state.filters), tokensOf);
  if (!data.rows.length) {
    $('welcome-text').textContent = status.error ? errorText(status.error) : t(busy() ? 'welcome.loading' : 'welcome.empty');
    return;
  }
  data.focus(state.from, state.to);
  // 额度条的高度会影响下面图表的大小，所以先画。
  $('quota').innerHTML = quotaPanel(data, status.quotas);
  drawOverview($('over'), view());
  drawSummary($('sum'), view());
  drawLists(lists, view());
  drawPlot($('plot'), $('legend'), view(), drill);
}

let frame = 0;
function draw() { frame ||= requestAnimationFrame(() => { frame = 0; paint(); }); }

/** 选中的起止日期。换到没用过的时区时会先来一份空数据，序号这时没有意义，要靠它等有数据了再换算回来。 */
let held = { range: [], back: [] };

async function reload() {
  // 等快照的时候可能又触发了一次，所以拿到以后再看换之前是哪一份。
  const next = new Data(await bridge.snapshot());
  if (data.rows.length) {
    const dates = (range) => (range ? [data.date(range.from), data.date(range.to)] : []);
    held = { range: dates(state), back: dates(state.back) };
  }
  data = next;
  // 新读到更早的记录时起点会前移，保持选中的日期不变。
  const moved = (dates) => dates.map((date) => clamp(data.indexOf(date)));
  if (state.back) [state.back.from, state.back.to] = moved(held.back);
  [state.from, state.to] = state.preset ? presetRange(data, state.preset) ?? [0, 0] : moved(held.range);
  fitView();
  draw();
}

/** 换时区时旧的请求会被取消，属于正常情况，新数据随后就到。 */
const quietly = (promise) => promise.catch(() => {});

let translated = false;
function useStatus(next) {
  const translate = next.language !== status.language || !translated;
  translated = true;
  status = next;
  setLanguage(status.language);
  if (translate) translatePage();
  applyLook(status.settings);
  draw();
}

async function refresh() {
  if (busy()) return;
  refreshing = true;
  drawStatus();
  try { await bridge.refresh(); useStatus(await bridge.status()); } finally { refreshing = false; }
  await quietly(reload());
}

function toggleFilter(dim, k) {
  const key = data.key(dim, k);
  state.filters[dim] = state.filters[dim] === key ? null : key;
  paint();
}

function settingPatch({ name, type, value, checked, dataset }) {
  if (dataset.plan) {
    const { [dataset.plan]: _old, ...plans } = status.settings.plans;
    return { plans: Number(value) > 0 ? { ...plans, [dataset.plan]: Number(value) } : plans };
  }
  return { [name]: type === 'checkbox' ? checked : name === 'refreshMinutes' ? Number(value) : value };
}

async function changeSetting(field) {
  const { name } = field;
  useStatus(await bridge.settings(settingPatch(field)));
  if (name === 'zone' || name === 'modelRules') await quietly(reload());
  if (name === 'modelRules') $('rules-note').textContent = rulesNote(field.value);
  // 换语言后设置窗口本身也要换，重画后把焦点放回原来的选项。
  if (name === 'language') {
    openSettings($('dialog'), data, status);
    $('dialog').querySelector('[name="language"]').focus();
  }
}

async function importOld() {
  const result = await bridge.importData();
  if (!result) return;
  const { days, others, caches, error } = result;
  $('import-note').textContent = !error ? t('import.done', days, others, caches) : ['import-invalid', 'import-same'].includes(error.code) ? t(`import.${error.code}`) : t('import.failed', error.detail);
}

/** 打开着窗口或正在输入时，按键归它们用。 */
function onKey(event) {
  if ($('dialog').open || event.ctrlKey && event.key !== 'r' || event.altKey || event.metaKey) return;
  const typing = event.target.matches?.('input, select, textarea');
  if (event.key === 'F5' || (event.ctrlKey && event.key === 'r')) refresh();
  else if (event.key === 'Escape' && typing) event.target.blur();
  else if (typing) return;
  else if (event.key === 'Escape') { state.filters = noFilters(); draw(); }
  else if (event.key === '/') $('search').focus();
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { if (event.target.dataset?.edge) return; step(event.key === 'ArrowLeft' ? -1 : 1); }
  else return;
  event.preventDefault();
}

function bind() {
  $('presets').addEventListener('click', (e) => { if (e.target.dataset.preset) usePreset(e.target.dataset.preset); });
  $('chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-chip]');
    if (chip?.dataset.chip === 'back') goBack();
    else if (chip) { state.filters[chip.dataset.chip] = null; draw(); }
  });
  for (const group of ['metric', 'view', 'by']) {
    $(group).addEventListener('click', (e) => {
      if (!e.target.dataset.v) return;
      state[group] = e.target.dataset.v;
      if (group === 'view') state.resume = null;
      if (group === 'metric' && ['tokens', 'cost'].includes(state.sort)) state.sort = state.metric;
      draw();
    });
  }
  document.querySelector('.low').addEventListener('click', (e) => {
    const row = e.target.closest('.row');
    const sort = e.target.closest('[data-sort]');
    const session = e.target.closest('[data-session]');
    if (row) toggleFilter(row.dataset.dim, Number(row.dataset.k));
    else if (sort) { state.sort = sort.dataset.sort; draw(); } else if (session) openSession($('dialog'), view(), Number(session.dataset.session), bridge.turns);
  });
  document.addEventListener('click', (e) => {
    const { action, tool } = e.target.dataset ?? {};
    if (action === 'show-all') { state.filters = noFilters(); usePreset('all'); }
    if (action === 'usage-page') bridge.openUsagePage(tool);
    if (action === 'data-folder') bridge.openDataFolder();
    if (action === 'import-data') importOld();
  });
  $('search').addEventListener('input', (e) => { state.query = e.target.value; drawSessions(lists.sessions, view()); });
  $('back').addEventListener('click', () => step(-1));
  $('forward').addEventListener('click', () => step(1));
  document.addEventListener('keydown', onKey);
  $('refresh').addEventListener('click', refresh);
  for (const id of ['quota', 'sum']) {
    $(id).addEventListener('pointermove', (e) => showTip(e, textTip(e.target.closest('[data-tip]'))));
    $(id).addEventListener('pointerleave', hideTip);
  }
  $('card').addEventListener('click', () => openCard($('dialog'), { ...view(), state: structuredClone(state) }, bridge));
  $('settings').addEventListener('click', () => openSettings($('dialog'), data, status));
  $('export').addEventListener('click', () => bridge.exportCsv(
    `tokstrata-${isoDate(data.date(state.from))}-${isoDate(data.date(state.to))}.csv`, toCsv(data, data.rowsIn(state.from, state.to, state.filters))
  ));
  $('dialog').addEventListener('click', (e) => { if (e.target === $('dialog') || e.target.dataset.close !== undefined) $('dialog').close(); });
  $('dialog').addEventListener('change', (e) => { if ($('dialog').dataset.panel === 'settings') changeSetting(e.target); });
  bindOverview($('over'), { get: view, setRange, format: (v) => format(v) });
  addEventListener('resize', draw);
}

const darkMode = matchMedia('(prefers-color-scheme: dark)');
function applyLook({ theme, skin, icons }) {
  Object.assign(document.documentElement.dataset, { theme: theme === 'light' || theme === 'dark' ? theme : darkMode.matches ? 'dark' : 'light', skin, icons: icons ? 'on' : 'off' });
}

async function start() {
  // 设置要等一会儿才读到，先按系统深浅和网址里的风格画，不然会闪一下浅色。
  applyLook({ theme: 'system', skin: new URLSearchParams(location.search).get('skin') ?? 'slate', icons: true });
  document.body.classList.toggle('overlay', bridge.platform === 'win32' || bridge.platform === 'linux');
  document.body.classList.toggle('mac', bridge.platform === 'darwin');
  bind();
  darkMode.addEventListener('change', () => applyLook(status.settings));
  bridge.onChanged(() => quietly(reload()));
  bridge.onStatus(useStatus);
  useStatus(await bridge.status());
  await quietly(reload());
  setInterval(draw, 60_000);
}

start();
