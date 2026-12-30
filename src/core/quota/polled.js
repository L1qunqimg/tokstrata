import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MINUTE = 60_000;
/** 调用方的定时器半分钟看一次，差这么点就算到时间了，不然会拖到再下一次。 */
const SLACK = 30_000;

/**
 * 给查询代价高、会限流、偶尔会失败的来源用：限制查询频率，失败时继续用上一次的结果，并且早一点重试。
 * 刷新时间在几小时甚至几天之后，不需要一直查。给了 file 就把结果存下来，下次启动先显示它。
 */
export class PolledQuota {
  constructor({ file = null, read, every = 30 * MINUTE, retry = 5 * MINUTE, manualGap = 2 * MINUTE, now = Date.now }) {
    Object.assign(this, { file, read, every, retry, manualGap, now });
    this.tried = 0;
    this.failed = false;
    this.pause = 0;
    this.running = null;
    this.value = { status: 'loading', windows: [], asOf: null };
    if (file) try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (Array.isArray(saved.windows) && saved.asOf > 0) this.value = { status: 'ok', windows: saved.windows, asOf: saved.asOf };
    } catch { /* 第一次用，还没有存过 */ }
  }

  refresh({ manual = false } = {}) {
    const wait = this.pause || (manual ? this.manualGap : (this.failed ? this.retry : this.every) - SLACK);
    if (!this.running && this.now() - (this.tried || this.value.asOf || 0) < wait) return Promise.resolve(this.value);
    this.running ??= this.#query().finally(() => { this.running = null; });
    return this.running;
  }

  async #query() {
    // asked 是 false 表示还没真的去查（比如没登录），登录后应该马上能查；wait 是对方要求等多久。
    const started = this.now();
    const { asked = true, wait = 0, ...next } = await this.read();
    this.tried = asked ? started : 0;
    this.failed = next.status === 'error';
    this.pause = wait;
    const usable = this.value.windows.some((window) => window.end > this.now());
    if (next.status === 'ok') {
      this.value = { ...next, asOf: this.now() };
      if (this.file) {
        const temp = `${this.file}.${process.pid}.tmp`;
        try {
          mkdirSync(path.dirname(this.file), { recursive: true });
          writeFileSync(temp, JSON.stringify({ windows: next.windows, asOf: this.value.asOf }), 'utf8');
          renameSync(temp, this.file);
        } catch { rmSync(temp, { force: true }); /* 存不下来只影响下次启动时的初始显示 */ }
      }
    } else if (next.status !== 'error' || !usable) this.value = { ...next, asOf: null };
    return this.value;
  }
}
