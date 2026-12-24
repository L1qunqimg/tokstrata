import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MINUTE = 60_000;

/**
 * 给查询代价高、偶尔会失败的来源用：限制查询频率，把结果存到文件，
 * 失败时继续用上一次的结果，并且早一点重试。刷新时间在几小时甚至几天之后，不需要一直查。
 */
export class PolledQuota {
  constructor({ file, read, every = 30 * MINUTE, retry = 5 * MINUTE, manualGap = 2 * MINUTE, now = Date.now }) {
    Object.assign(this, { file, read, every, retry, manualGap, now });
    this.tried = 0;
    this.failed = false;
    this.running = null;
    this.value = { status: 'loading', windows: [], asOf: null };
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (Array.isArray(saved.windows) && saved.asOf > 0) this.value = { status: 'ok', windows: saved.windows, asOf: saved.asOf };
    } catch { /* 第一次用，还没有存过 */ }
  }

  refresh({ manual = false } = {}) {
    const wait = manual ? this.manualGap : this.failed ? this.retry : this.every;
    if (!this.running && this.now() - Math.max(this.tried, this.value.asOf ?? 0) < wait) return Promise.resolve(this.value);
    this.running ??= this.#query().finally(() => { this.running = null; });
    return this.running;
  }

  async #query() {
    const next = await this.read();
    this.tried = this.now();
    this.failed = next.status === 'error';
    const usable = this.value.windows.some((window) => window.end > this.now());
    if (next.status === 'ok') {
      this.value = { ...next, asOf: this.now() };
      try {
        mkdirSync(path.dirname(this.file), { recursive: true });
        writeFileSync(this.file, JSON.stringify({ windows: next.windows, asOf: this.value.asOf }), 'utf8');
      } catch { /* 存不下来只影响下次启动时的初始显示 */ }
    } else if (next.status !== 'error' || !usable) this.value = { ...next, asOf: null };
    return this.value;
  }
}
