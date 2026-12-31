import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, nativeTheme, net, Notification, protocol, shell } from 'electron';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveAsset } from '../core/assets.js';
import { dataPaths, PROJECT_ROOT, resolveDataDir } from '../core/paths.js';
import { dueAlerts } from '../core/quota/alerts.js';
import { readAntigravityQuota } from '../core/quota/antigravity.js';
import { readClaudeQuota } from '../core/quota/claude.js';
import { PolledQuota } from '../core/quota/polled.js';
import { loadSettings, mergeSettings, saveSettings } from '../core/settings.js';
import { resolveLanguage, setLanguage, t } from '../shared/i18n/index.js';
import { SKINS } from '../shared/skins.js';
import { limitName } from '../shared/tools.js';
import { systemZone, wallTime } from '../shared/zone.js';
import { startEngine } from './engine-client.js';
import { createTray } from './tray.js';

const SOURCE = path.join(PROJECT_ROOT, 'src');
const ORIGIN = 'strata://app';
const USAGE_PAGES = { claude: 'https://claude.ai/settings/usage', codex: 'https://chatgpt.com/codex/settings/usage' };
/** 多久查一次额度，和窗口开没开着、扫日志的间隔都没关系。平时只读几个小文件，联网的来源另有自己的限制。 */
const QUOTA_EVERY = 5 * 60_000;
/** 系统窗口按钮的底是透明的，下面是顶栏还是抽屉就露出什么颜色。 */
const titleBar = () => ({ color: '#00000000', symbolColor: theme() === 'dark' ? '#edf2f3' : '#16232a', height: 47 });

const installed = app.isPackaged ? app.getPath('userData') : undefined;
const dataDir = resolveDataDir(installed);
if (dataDir !== installed) app.setPath('userData', path.join(dataDir, 'electron'));
const { settings: settingsFile, antigravityQuota: antigravityFile } = dataPaths(dataDir);
protocol.registerSchemesAsPrivileged([{ scheme: 'strata', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const HIDDEN = { status: 'hidden', windows: [] };
const OFF = { status: 'off', windows: [] };
let window = null;
let tray = null;
let quitting = false;
let engine = null;
let settings = loadSettings(settingsFile);
const claudeQuota = new PolledQuota({ read: () => readClaudeQuota(), every: QUOTA_EVERY, manualGap: 30_000 });
const antigravityQuota = new PolledQuota({ file: antigravityFile, read: () => readAntigravityQuota() });
let quotas = {
  claude: { ...(settings.claudeQuota ? claudeQuota.value : OFF), estimate: null },
  antigravity: settings.antigravityQuota ? antigravityQuota.value : HIDDEN,
  codex: { asOf: null, windows: [] }
};
let progress = { done: 0, total: 0 };
let lastError = null;
let lastRefresh = 0;
let lastQuota = 0;
let busy = false;
const sentAlerts = new Set();
/** 没有变量指着的通知会被回收，点击就没反应了，所以留到点过或关掉为止。 */
const shownAlerts = new Set();

const push = (channel, detail) => { if (window && !window.isDestroyed()) window.webContents.send(channel, detail); };
const theme = () => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
const zone = () => (settings.zone === 'system' ? systemZone() : settings.zone);
const language = () => resolveLanguage(settings.language, app.getLocale());
const problem = (error) => (error ? { code: error.code ?? 'unknown', detail: error.message } : null);
const status = () => ({ busy, quotas, progress, error: lastError, settings, language: language(), zone: zone(), systemZone: systemZone(), dataDir, version: app.getVersion() });
const pushStatus = () => push('status', status());
const visible = () => Boolean(window?.isVisible() && !window.isMinimized());

const setQuota = (tool, value) => { quotas = { ...quotas, [tool]: value }; pushStatus(); tray?.update(quotas); };

/** 工作线程出错退出后不会自己恢复，要用它之前看一眼，坏了就重新启动一个。 */
function ensureEngine() { if (engine.dead) openEngine(); }

/** 三家互不等待，谁先查到先显示。 */
async function refreshQuotas(options) {
  ensureEngine();
  lastQuota = Date.now();
  const claude = async () => {
    const estimate = engine.call('claudeWindow').catch(() => null);
    const official = settings.claudeQuota ? await claudeQuota.refresh(options) : OFF;
    // 查询期间可能已经在设置里关掉了，下面的 Antigravity 也一样。
    setQuota('claude', { ...(settings.claudeQuota ? official : OFF), estimate: await estimate });
  };
  const antigravity = async () => {
    if (settings.antigravityQuota) setQuota('antigravity', antigravityQuota.value);
    const value = settings.antigravityQuota ? await antigravityQuota.refresh(options) : HIDDEN;
    setQuota('antigravity', settings.antigravityQuota ? value : HIDDEN);
  };
  const codex = async () => setQuota('codex', await engine.call('codexQuota').catch(() => null) ?? { asOf: null, windows: [] });
  await Promise.all([claude(), antigravity(), codex()]);
  notifyLimits();
}

function notifyLimits() {
  if (!settings.alerts || !Notification.isSupported()) return;
  for (const window of dueAlerts(Object.values(quotas).flatMap((quota) => quota.windows), sentAlerts)) {
    const alert = new Notification({ title: t('alert.title', limitName(window), window.used), body: t('alert.body', new Date(wallTime(window.end, zone()))) });
    shownAlerts.add(alert);
    alert.on('click', () => { shownAlerts.delete(alert); showWindow(); });
    for (const done of ['close', 'failed']) alert.on(done, () => shownAlerts.delete(alert));
    alert.show();
  }
}

const safeName = (name, fallback) => {
  const cleaned = path.basename(String(name ?? '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return !cleaned || cleaned === '.' || cleaned === '..' ? fallback : cleaned;
};

async function refresh(options) {
  ensureEngine();
  const current = engine;
  lastRefresh = Date.now();
  busy = true;
  pushStatus();
  // 额度可能要等很久，不让它拖住用量的刷新状态。
  refreshQuotas(options).catch(() => {});
  const error = await current.call('refresh').then(() => null, (reason) => reason);
  // 等待期间换了时区的话，这次的结果属于旧时区，丢掉。
  if (current !== engine) return;
  lastError = problem(error);
  busy = false;
  pushStatus();
}

function openEngine() {
  engine?.stop();
  progress = { done: 0, total: 0 };
  lastError = null;
  engine = startEngine({ dataDir, zone: zone() }, {
    changed: () => push('changed'),
    progress: (detail) => { progress = detail; pushStatus(); },
    failed: (error) => { lastError = problem(error); pushStatus(); }
  });
}

function paintTitleBar() {
  if (process.platform !== 'darwin') window?.setTitleBarOverlay(titleBar());
}

function createWindow() {
  window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 640, show: false,
    title: 'TokStrata',
    icon: path.join(PROJECT_ROOT, 'assets', 'icon.ico'),
    backgroundColor: SKINS[settings.skin][theme()],
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? {} : { titleBarOverlay: titleBar() }),
    webPreferences: { preload: path.join(SOURCE, 'main', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  window.on('focus', () => { if (!busy && Date.now() - lastRefresh > 60_000) refresh(); });
  // 页面崩溃就重新加载。一分钟内又崩就先不管，免得一直循环，关掉窗口再打开会建一个新的。
  const own = window;
  let reloaded = 0;
  own.webContents.on('render-process-gone', () => {
    if (quitting || Date.now() - reloaded < 60_000) return;
    reloaded = Date.now();
    setTimeout(() => { if (!own.isDestroyed()) own.webContents.reload(); }, 500);
  });
  window.on('close', (event) => {
    if (!settings.background || quitting || window.webContents.isCrashed()) return;
    event.preventDefault();
    window.hide();
  });
  window.on('closed', () => { window = null; });
  // 风格要在第一次画出来之前就知道，不然会闪一下默认的颜色。
  window.loadURL(`${ORIGIN}/index.html?skin=${settings.skin}`);
}

function showWindow() {
  if (!window) { createWindow(); return; }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

/** 打开后台运行时才有托盘图标。 */
function applyBackground() {
  if (settings.background) {
    tray ??= createTray({ open: showWindow, refresh: () => { if (!busy) refresh({ manual: true }); }, quit: () => app.quit() });
    tray.update(quotas);
  } else {
    tray?.destroy();
    tray = null;
  }
}

/** 界面只能读到 src/renderer、src/shared 和工具图标。 */
function handleProtocol() {
  protocol.handle('strata', (request) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url).pathname); } catch { return new Response('Bad request', { status: 400 }); }
    const file = resolveAsset(pathname);
    return file ? net.fetch(pathToFileURL(file).href) : new Response('Not found', { status: 404 });
  });
}

function handleIpc() {
  ipcMain.handle('snapshot', () => { ensureEngine(); return engine.call('snapshot', { modelRules: settings.modelRules }); });
  ipcMain.handle('turns', (_event, { tool, ids } = {}) => {
    ensureEngine();
    if (!Array.isArray(ids) || !ids.length) return { status: 'missing', turns: [] };
    const [id, ...related] = ids.map(String);
    return engine.call('turns', { tool: String(tool), id, related, modelRules: settings.modelRules });
  });
  ipcMain.handle('status', () => status());
  ipcMain.handle('refresh', () => refresh({ manual: true }));
  // 网址写死在主进程里，界面不能指定要打开什么。
  ipcMain.handle('usage-page', (_event, tool) => { if (Object.hasOwn(USAGE_PAGES, tool)) return shell.openExternal(USAGE_PAGES[tool]); });
  ipcMain.handle('data-folder', () => shell.openPath(dataDir));
  ipcMain.handle('import-data', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(window, { title: t('import.title'), properties: ['openDirectory'] });
    if (canceled) return null;
    try {
      ensureEngine();
      const result = await engine.call('importData', { from: filePaths[0] });
      push('changed');
      return result;
    } catch (error) { return { error: problem(error) }; }
  });
  ipcMain.handle('settings', async (_event, patch) => {
    const before = settings;
    settings = mergeSettings(settings, patch);
    saveSettings(settingsFile, settings);
    setLanguage(language());
    if (settings.theme !== before.theme) nativeTheme.themeSource = settings.theme;
    if (settings.skin !== before.skin || settings.theme !== before.theme) window?.setBackgroundColor(SKINS[settings.skin][theme()]);
    if (settings.claudeQuota !== before.claudeQuota || settings.antigravityQuota !== before.antigravityQuota) refreshQuotas().catch(() => {});
    applyBackground();
    if (settings.modelRules !== before.modelRules) push('changed');
    if (zone() !== engine.zone) {
      openEngine();
      push('changed');
      refresh();
    }
    return status();
  });
  ipcMain.handle('export', async (_event, { name, text }) => {
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      defaultPath: path.join(app.getPath('documents'), safeName(name, 'tokstrata.csv')), filters: [{ name: 'CSV', extensions: ['csv'] }]
    });
    if (canceled) return null;
    await writeFile(filePath, String(text), 'utf8');
    return filePath;
  });
  ipcMain.handle('save-image', async (_event, { name, bytes }) => {
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      defaultPath: path.join(app.getPath('pictures'), safeName(name, 'tokstrata.png')), filters: [{ name: 'PNG', extensions: ['png'] }]
    });
    if (canceled) return null;
    await writeFile(filePath, Buffer.from(bytes));
    return filePath;
  });
  ipcMain.handle('copy-image', (_event, bytes) => clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(bytes))));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (!settings.background) app.quit(); });
  app.whenReady().then(() => {
    app.setAppUserModelId('app.tokstrata');
    setLanguage(language());
    openEngine();
    handleProtocol();
    handleIpc();
    nativeTheme.themeSource = settings.theme;
    nativeTheme.on('updated', paintTitleBar);
    createWindow();
    applyBackground();
    refresh();
    // 窗口看不见时不扫日志，那是重活，恢复窗口时 focus 事件会补上；额度一直按自己的间隔查，提醒才能准时。
    setInterval(() => {
      if (!busy && visible() && Date.now() - lastRefresh >= settings.refreshMinutes * 60_000) refresh();
      if (Date.now() - lastQuota >= QUOTA_EVERY) refreshQuotas().catch(() => {});
    }, 30_000);
  });
}
