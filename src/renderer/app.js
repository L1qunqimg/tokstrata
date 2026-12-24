import { setLanguage, t } from '../shared/i18n/index.js';
import { offsetLabel } from '../shared/zone.js';
import { bindOverview, drawOverview } from './charts/overview.js';
import { drawPlot } from './charts/plot.js';
import { toCsv } from './csv.js';
import { Data, DIMS } from './data.js';
import { clock, dollars, esc, isoDate, tokens } from './format.js';
import { drawLists, drawSessions } from './panels/lists.js';
import { quotaPanel } from './panels/quota.js';
import { openSession } from './panels/session.js';
import { openSettings, rulesNote } from './panels/settings.js';
import { drawSummary } from './panels/summary.js';
import { stepRange } from './range.js';
import { sampleBridge } from './sample.js';

const $ = (id) => document.getElementById(id);
const bridge = window.strata ?? sampleBridge();
const noFilters = () => ({ tool: null, model: null, project: null });

const state = { preset: 'month', from: 0, to: 0, metric: 'tokens', view: 'trend', by: 'tool', filters: noFilters(), sort: 'tokens', query: '' };
let data = new Data({ base: null, now: Date.now(), tools: [], models: [], projects: [], sessions: [], rows: [], hours: [] });
let status = { busy: true, quotas: { claude: { status: 'off', windows: [], estimate: null }, antigravity: { status: 'loading', windows: [] }, codex: { asOf: null, windows: [] } }, progress: { done: 0, total: 0 }, error: null, settings: { plans: {}, modelRules: '' }, language: 'zh-CN', dataDir: '', version: '' };
let refreshing = false;
const busy = () => refreshing || status.busy;

const format = (v) => (state.metric === 'cost' ? dollars(v) : tokens(v));
const view = () => ({ data, state, status, limits: status.quotas.claude.windows, format });
const lists = { tool: $('tools'), model: $('models'), project: $('projects'), sessions: $('sessions') };

const PRESETS = {
  today: () => [data.today, data.today],
  week: () => [data.today - 6, data.today],
  days30: () => [data.today - 29, data.today],
  month: () => [data.monthStart(), data.today],
  lastMonth: () => [data.monthStart(-1), data.monthStart() - 1],
  all: () => [0, data.today]
};

const clamp = (day) => Math.max(0, Math.min(data.today, day));

function setRange(a, b, preset = null) {
  state.from = clamp(Math.min(a, b));
  state.to = clamp(Math.max(a, b));
  state.preset = preset;
  draw();
}
const usePreset = (id) => setRange(...PRESETS[id](), id);

/** 前后翻一段。正好翻到某个快捷范围时，那个按钮也跟着亮起来。 */
function step(direction) {
  const range = data.rows.length ? stepRange(data, state, direction) : null;
  if (!range) return;
  setRange(...range, Object.keys(PRESETS).find((id) => String(PRESETS[id]().map(clamp)) === String(range)) ?? null);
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
  $('presets').innerHTML = Object.keys(PRESETS).map((id) => `<button data-preset="${id}" aria-pressed="${state.preset === id}">${t(`preset.${id}`)}</button>`).join('');
  const [from, to] = [data.date(state.from), data.date(state.to)];
  $('span').textContent = state.from === state.to ? t('date.full', from) : t('date.span', t('date.long', from), t('date.long', to), state.to - state.from + 1);
  $('back').disabled = !stepRange(data, state, -1);
  $('forward').disabled = !stepRange(data, state, 1);
  $('chips').innerHTML = DIMS.filter((dim) => state.filters[dim] !== null).map((dim) => {
    const k = data.find(dim, state.filters[dim]);
    const name = esc(k < 0 ? state.filters[dim] : data.name(dim, k));
    return `<button class="chip" data-chip="${dim}" aria-label="${t('filter.remove', name)}"><span>${name}</span>✕</button>`;
  }).join('');
  for (const group of ['metric', 'view', 'by']) {
    for (const button of $(group).children) button.setAttribute('aria-pressed', String(button.dataset.v === state[group]));
  }
  $('by').style.visibility = state.view === 'trend' ? '' : 'hidden';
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

function paint() {
  drawHeader();
  drawStatus();
  $('welcome').hidden = data.rows.length > 0;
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
  drawPlot($('plot'), $('legend'), view(), setRange);
}

let frame = 0;
function draw() { frame ||= requestAnimationFrame(() => { frame = 0; paint(); }); }

async function reload() {
  const before = data;
  data = new Data(await bridge.snapshot());
  if (state.preset) [state.from, state.to] = PRESETS[state.preset]().map(clamp);
  else {
    // 新读到更早的记录时起点会前移，保持选中的日期不变。
    [state.from, state.to] = [state.from, state.to].map((day) => clamp(data.indexOf(before.date(day))));
  }
  draw();
}

/** 换时区时旧的请求会被取消，属于正常情况，新数据随后就到。 */
const quietly = (promise) => promise.catch(() => {});

function useStatus(next) {
  const translate = next.language !== status.language || !document.documentElement.dataset.theme;
  status = next;
  setLanguage(status.language);
  if (translate) translatePage();
  applyTheme();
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
  document.querySelector(`.row[data-dim="${dim}"][data-k="${k}"]`)?.focus({ preventScroll: true });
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
    if (chip) { state.filters[chip.dataset.chip] = null; draw(); }
  });
  for (const group of ['metric', 'view', 'by']) {
    $(group).addEventListener('click', (e) => {
      if (!e.target.dataset.v) return;
      state[group] = e.target.dataset.v;
      if (group === 'metric' && ['tokens', 'cost'].includes(state.sort)) state.sort = state.metric;
      draw();
    });
  }
  document.querySelector('.low').addEventListener('click', (e) => {
    const row = e.target.closest('.row');
    const sort = e.target.closest('[data-sort]');
    const session = e.target.closest('[data-session]');
    if (row) toggleFilter(row.dataset.dim, Number(row.dataset.k));
    else if (sort) { state.sort = sort.dataset.sort; draw(); } else if (session) openSession($('dialog'), data, Number(session.dataset.session), bridge.turns);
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
  $('settings').addEventListener('click', () => openSettings($('dialog'), data, status));
  $('export').addEventListener('click', () => bridge.exportCsv(
    `tokstrata-${isoDate(data.date(state.from))}-${isoDate(data.date(state.to))}.csv`, toCsv(data, data.rowsIn(state.from, state.to, state.filters))
  ));
  $('dialog').addEventListener('click', (e) => { if (e.target === $('dialog') || e.target.dataset.close !== undefined) $('dialog').close(); });
  $('dialog').addEventListener('change', (e) => changeSetting(e.target));
  bindOverview($('over'), { get: view, setRange, format: (v) => format(v) });
  addEventListener('resize', draw);
}

const darkMode = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const { theme } = status.settings;
  document.documentElement.dataset.theme = theme === 'light' || theme === 'dark' ? theme : darkMode.matches ? 'dark' : 'light';
}

async function start() {
  document.body.classList.toggle('overlay', bridge.platform === 'win32' || bridge.platform === 'linux');
  document.body.classList.toggle('mac', bridge.platform === 'darwin');
  bind();
  darkMode.addEventListener('change', applyTheme);
  bridge.onChanged(() => quietly(reload()));
  bridge.onStatus(useStatus);
  useStatus(await bridge.status());
  await quietly(reload());
  setInterval(draw, 60_000);
}

start();
