// 用示例数据给 README 截图，中英文各一套：npm run screenshots
// 界面改了就重跑一次，图片存到 docs/images/<语言>/。里面没有真实用量。
import { app, BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../src/core/paths.js';

const PORT = 4179;
const [WIDTH, HEIGHT] = [1440, 900];
const click = (selector) => `document.querySelector(${JSON.stringify(selector)}).click();`;

/** 每张图：深浅、风格、要先做的操作、截哪一块（不写就是整个窗口）。 */
const SHOTS = {
  'overview-dark': { theme: 'dark' },
  'overview-light': { theme: 'light' },
  'style-core': { theme: 'light', skin: 'core' },
  'style-ink': { theme: 'dark', skin: 'ink', run: click('#by [data-v="model"]') },
  strata: { theme: 'dark', run: click('[data-preset="all"]') + click('#view [data-v="strata"]'), area: '.chart' },
  card: { theme: 'dark', run: click('[data-preset="all"]') + 'await settle();' + click('#card') + 'await settle();', area: '.preview' },
  turns: { theme: 'dark', run: click('#sessions tbody tr'), area: 'dialog' },
  rhythm: { theme: 'dark', run: click('[data-preset="days30"]') + click('#view [data-v="rhythm"]'), area: '.chart' },
  calendar: { theme: 'dark', run: click('[data-preset="all"]') + click('#view [data-v="calendar"]') + click('#tools .row'), area: '.chart' }
};

async function capture(window, language, name, { theme, skin = 'slate', run = '', area }) {
  await window.loadURL(`http://127.0.0.1:${PORT}/?language=${language}&theme=${theme}&skin=${skin}`);
  const rect = await window.webContents.executeJavaScript(`(async () => {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
    while (!document.querySelector('#sessions tbody tr')) await settle();
    ${run}
    await settle();
    document.activeElement.blur();
    const { x, y, width, height } = document.querySelector(${JSON.stringify(area ?? 'html')}).getBoundingClientRect();
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(Math.min(height, innerHeight)) };
  })()`);
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  const file = path.join(PROJECT_ROOT, 'docs', 'images', language, `${name}.png`);
  mkdirSync(path.dirname(file), { recursive: true });
  const image = (await window.webContents.capturePage(rect)).toPNG();
  writeFileSync(file, image);
  console.log(`${path.relative(PROJECT_ROOT, file)}  ${Math.round(image.length / 1024)} KB`);
}

async function build() {
  process.env.PORT = String(PORT);
  await import('./demo-server.js');
  // 离屏渲染：不弹窗口，也不会因为窗口看不见而停止重画。
  const window = new BrowserWindow({ width: WIDTH, height: HEIGHT, useContentSize: true, show: false, webPreferences: { offscreen: { deviceScaleFactor: 1.5 } } });
  for (const language of ['en', 'zh-CN']) for (const [name, shot] of Object.entries(SHOTS)) await capture(window, language, name, shot);
  app.quit();
}

app.whenReady().then(build).catch((error) => { console.error(error); app.exit(1); });
