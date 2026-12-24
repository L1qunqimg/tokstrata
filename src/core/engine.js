import { parentPort, workerData } from 'node:worker_threads';
import { importData } from './import.js';
import { openZone } from './open.js';
import { ClaudeWindow } from './quota/claude-window.js';
import { CodexQuota } from './quota/codex.js';
import { buildSnapshot } from './snapshot.js';
import { readTurns } from './turns/index.js';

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
  snapshot: ({ modelRules }) => buildSnapshot(source.store, { zone, modelRules }),
  turns: ({ tool, id, related, modelRules }) => readTurns(tool, id, { related, modelRules }),
  refresh: () => source.refresh(),
  importData: ({ from }) => { try { return importData(from, dataDir, zone); } finally { source.reset(); } },
  claudeWindow: () => claudeWindow.read(),
  codexQuota: () => codexQuota.read()
};

parentPort.on('message', async ({ id, action, detail = {} }) => {
  try {
    parentPort.postMessage({ id, result: await actions[action](detail) });
  } catch (error) {
    parentPort.postMessage({ id, error: { code: error.code ?? 'unknown', detail: error.message } });
  }
});
