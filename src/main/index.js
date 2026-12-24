import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, Notification, protocol, shell } from 'electron';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { dataPaths, devDataDir, PROJECT_ROOT } from '../core/paths.js';
import { dueAlerts } from '../core/quota/alerts.js';
import { readAntigravityQuota } from '../core/quota/antigravity.js';
import { readClaudeQuota } from '../core/quota/claude.js';
import { PolledQuota } from '../core/quota/polled.js';
import { loadSettings, mergeSettings, saveSettings } from '../core/settings.js';
import { resolveLanguage, setLanguage, t } from '../shared/i18n/index.js';
import { limitName } from '../shared/tools.js';
import { systemZone, wallTime } from '../shared/zone.js';
import { startEngine } from './engine-client.js';

const SOURCE = path.join(PROJECT_ROOT, 'src');
const ORIGIN = 'strata://app';
const USAGE_PAGES = { claude: 'https://claude.ai/settings/usage', codex: 'https://chatgpt.com/codex/settings/usage' };
const TITLE_BAR = { light: { color: '#e8eef0', symbolColor: '#16232a' }, dark: { color: '#1a2125', symbolColor: '#edf2f3' } };

if (!app.isPackaged) app.setPath('userData', path.join(devDataDir(), 'electron'));
const dataDir = app.isPackaged ? app.getPath('userData') : devDataDir();
const { settings: settingsFile, antigravityQuota: antigravityFile } = dataPaths(dataDir);
protocol.registerSchemesAsPrivileged([{ scheme: 'strata', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const HIDDEN = { status: 'hidden', windows: [] };
let window = null;
let engine = null;
let settings = loadSettings(settingsFile);
const antigravityQuota = new PolledQuota({ file: antigravityFile, read: () => readAntigravityQuota() });
let quotas = {
  claude: { status: settings.claudeQuota ? 'loading' : 'off', windows: [], estimate: null },
  antigravity: settings.antigravityQuota ? antigravityQuota.value : HIDDEN,
  codex: { asOf: null, windows: [] }
};
let progress = { done: 0, total: 0 };
let lastError = null;
let lastRefresh = 0;
let busy = false;
const sentAlerts = new Set();

const push = (channel, detail) => window?.webContents.send(channel, detail);
const theme = () => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
const zone = () => (settings.zone === 'system' ? systemZone() : settings.zone);
const language = () => resolveLanguage(settings.language, app.getLocale());
const problem = (error) => (error ? { code: error.code ?? 'unknown', detail: error.message } : null);
const status = () => ({ busy, quotas, progress, error: lastError, settings, language: language(), zone: zone(), systemZone: systemZone() });
const pushStatus = () => push('status', status());

const setQuota = (tool, value) => { quotas = { ...quotas, [tool]: value }; pushStatus(); };

/** 三家互不等待，谁先查到先显示。 */
async function refreshQuotas(options) {
  const claude = async () => {
    const official = settings.claudeQuota ? readClaudeQuota() : { status: 'off', windows: [] };
    const estimate = engine.call('claudeWindow').catch(() => null);
    setQuota('claude', { ...await official, estimate: await estimate });
  };
  const antigravity = async () => {
    if (settings.antigravityQuota) setQuota('antigravity', antigravityQuota.value);
    const value = settings.antigravityQuota ? await antigravityQuota.refresh(options) : HIDDEN;
    // 查询要几秒到几十秒，期间可能已经在设置里关掉了。
    setQuota('antigravity', settings.antigravityQuota ? value : HIDDEN);
  };
  const codex = async () => setQuota('codex', await engine.call('codexQuota').catch(() => null) ?? { asOf: null, windows: [] });
  await Promise.all([claude(), antigravity(), codex()]);
  notifyLimits();
}

function notifyLimits() {
  if (!settings.alerts || !Notification.isSupported()) return;
  for (const window of dueAlerts(Object.values(quotas).flatMap((quota) => quota.windows), sentAlerts)) {
    new Notification({ title: t('alert.title', limitName(window), window.used), body: t('alert.body', new Date(wallTime(window.end, zone()))) }).show();
  }
}

async function refresh(options) {
  const current = engine;
  lastRefresh = Date.now();
  busy = true;
  pushStatus();
  // 额度可能要等很久，不让它拖住用量的刷新状态。
  refreshQuotas(options);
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
  if (process.platform !== 'darwin') window?.setTitleBarOverlay({ ...TITLE_BAR[theme()], height: 47 });
}

function createWindow() {
  window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 640, show: false,
    title: 'TokStrata',
    backgroundColor: theme() === 'dark' ? '#20282d' : '#f4f7f8',
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? {} : { titleBarOverlay: { ...TITLE_BAR[theme()], height: 47 } }),
    webPreferences: { preload: path.join(SOURCE, 'main', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  window.on('focus', () => { if (!busy && Date.now() - lastRefresh > 60_000) refresh(); });
  window.on('closed', () => { window = null; });
  window.loadURL(`${ORIGIN}/index.html`);
}

/** 界面只能读到 src/renderer 和 src/shared 里的文件。 */
function handleProtocol() {
  protocol.handle('strata', (request) => {
    const name = decodeURIComponent(new URL(request.url).pathname);
    const shared = name.startsWith('/shared/');
    const root = path.join(SOURCE, shared ? 'shared' : 'renderer');
    const file = path.normalize(path.join(shared ? SOURCE : root, name));
    if (!file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });
}

function handleIpc() {
  ipcMain.handle('snapshot', () => engine.call('snapshot'));
  ipcMain.handle('status', () => status());
  ipcMain.handle('refresh', () => refresh({ manual: true }));
  // 网址写死在主进程里，界面不能指定要打开什么。
  ipcMain.handle('usage-page', (_event, tool) => { if (Object.hasOwn(USAGE_PAGES, tool)) return shell.openExternal(USAGE_PAGES[tool]); });
  ipcMain.handle('settings', async (_event, patch) => {
    const before = settings;
    settings = mergeSettings(settings, patch);
    saveSettings(settingsFile, settings);
    setLanguage(language());
    if (settings.theme !== before.theme) nativeTheme.themeSource = settings.theme;
    if (settings.claudeQuota !== before.claudeQuota || settings.antigravityQuota !== before.antigravityQuota) refreshQuotas();
    if (zone() !== engine.zone) {
      openEngine();
      push('changed');
      refresh();
    }
    return status();
  });
  ipcMain.handle('export', async (_event, { name, text }) => {
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      defaultPath: path.join(app.getPath('documents'), path.basename(String(name))), filters: [{ name: 'CSV', extensions: ['csv'] }]
    });
    if (canceled) return null;
    await writeFile(filePath, String(text), 'utf8');
    return filePath;
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.focus(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    app.setAppUserModelId('app.tokstrata');
    setLanguage(language());
    openEngine();
    handleProtocol();
    handleIpc();
    nativeTheme.themeSource = settings.theme;
    nativeTheme.on('updated', paintTitleBar);
    createWindow();
    refresh();
    // 最小化时不扫日志，恢复窗口时 focus 事件会补上。
    setInterval(() => {
      if (window && !busy && !window.isMinimized() && Date.now() - lastRefresh >= settings.refreshMinutes * 60_000) refresh();
    }, 30_000);
  });
}
