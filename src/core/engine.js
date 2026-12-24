import { parentPort, workerData } from 'node:worker_threads';
import { openZone } from './open.js';
import { ClaudeWindow } from './quota/claude-window.js';
import { CodexQuota } from './quota/codex.js';
import { buildSnapshot } from './snapshot.js';

// 读日志和写数据库都是同步的重活，放在工作线程里，窗口才不会卡。
const { dataDir, zone } = workerData;
const send = (event, detail) => parentPort.postMessage({ event, detail });
const source = openZone(dataDir, zone, {
  onChange: () => send('changed'),
  onProgress: (progress) => send('progress', progress)
});

const claudeWindow = new ClaudeWindow();
const codexQuota = new CodexQuota();

const actions = {
  snapshot: () => buildSnapshot(source.store, { zone }),
  refresh: () => source.refresh(),
  claudeWindow: () => claudeWindow.read(),
  codexQuota: () => codexQuota.read()
};

parentPort.on('message', async ({ id, action }) => {
  try {
    parentPort.postMessage({ id, result: await actions[action]() });
  } catch (error) {
    parentPort.postMessage({ id, error: { code: error.code ?? 'unknown', detail: error.message } });
  }
});
