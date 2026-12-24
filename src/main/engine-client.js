import { Worker } from 'node:worker_threads';

const failure = ({ code, detail }) => Object.assign(new Error(detail), { code });

/** 把工作线程包成可以 await 的调用；线程意外退出时让等待中的调用立刻失败。 */
export function startEngine({ dataDir, zone }, on) {
  const worker = new Worker(new URL('../core/engine.js', import.meta.url), { workerData: { dataDir, zone } });
  const waiting = new Map();
  let next = 0;
  let dead = null;

  const close = (error) => {
    dead = error;
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
  };
  const crash = (detail) => {
    if (dead) return;
    close(failure({ code: 'engine', detail }));
    on.failed(dead);
  };

  worker.on('message', ({ id, event, detail, result, error }) => {
    if (dead) return;
    if (event) { on[event]?.(detail); return; }
    const call = waiting.get(id);
    waiting.delete(id);
    if (error) call?.reject(failure(error));
    else call?.resolve(result);
  });
  worker.on('error', (error) => crash(error.message));
  worker.on('exit', (code) => crash(`exit ${code}`));

  return {
    zone,
    get dead() { return dead !== null; },
    call(action, detail) {
      if (dead) return Promise.reject(dead);
      return new Promise((resolve, reject) => {
        waiting.set(++next, { resolve, reject });
        worker.postMessage({ id: next, action, detail });
      });
    },
    stop() {
      close(failure({ code: 'stopped', detail: 'stopped' }));
      return worker.terminate();
    }
  };
}
