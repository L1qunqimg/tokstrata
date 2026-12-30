import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Cursor 的 Grok Build 不走 Cursor 的用量记录，服务器查不到，会话库里也没有 token 数。
 * 但它的运行日志每次请求记一行用量，这里转成 tokscale 能读的 Cursor 缓存，费用、时区和小时都由 tokscale 照常算。
 * 日志里没有会话编号，所以只有用量，对不上是哪个会话。
 */
export const grokBuildLog = (home = os.homedir()) => path.join(home, '.grok', 'agent-host-daemon', 'daemon.log');

const NAME = 'usage.grok-build.json';
const LINE = /^(\S+Z) \w+\s+Setting token details for client token ring meta=\{(.*)\}/;

function parse(line) {
  const [, time, meta] = LINE.exec(line) ?? [];
  const model = /\bmodelName: "([^"]+)"/.exec(meta)?.[1];
  const timestamp = Date.parse(time);
  if (!model || !timestamp) return null;
  const [input, outputTokens, cacheReadTokens, cacheWriteTokens] = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'].map((name) => Number(new RegExp(`\\b${name}: (\\d+)`).exec(meta)?.[1] ?? 0));
  // 日志里的输入包含缓存，Cursor 的缓存格式不包含。
  const inputTokens = Math.max(0, input - cacheReadTokens - cacheWriteTokens);
  return { usageEventId: `grok-build-${timestamp}-${input}-${outputTokens}`, timestamp: String(timestamp), model, tokenUsage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } };
}

const readEvents = (file) => { try { const list = JSON.parse(readFileSync(file, 'utf8')).usageEventsDisplay; return Array.isArray(list) ? list : []; } catch { return []; } };
const dayOf = ({ timestamp }) => {
  const ms = Number(timestamp) || Date.parse(timestamp);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
};

/** 先写到旁边再换过去，免得读到半个文件。内容没变就不写。 */
function save(file, events) {
  const text = JSON.stringify({ totalUsageEventsCount: events.length, usageEventsDisplay: events });
  try { if (readFileSync(file, 'utf8') === text) return; } catch { /* 还没有这个文件 */ }
  const temp = `${file}.${process.pid}.tmp`;
  mkdirSync(path.dirname(file), { recursive: true });
  try { writeFileSync(temp, text, 'utf8'); renameSync(temp, file); } finally { rmSync(temp, { force: true }); }
}

export class GrokBuild {
  /** archive 存着见过的全部用量，日志被清理以后还在。 */
  constructor({ log, archive }) {
    Object.assign(this, { log, archive, offset: 0 });
    this.events = new Map(readEvents(archive).map((event) => [event.usageEventId, event]));
  }

  /** 从上次读到的地方接着读，只读写完整的行。日志变短说明重新开始了，从头读。 */
  #read() {
    let file;
    try { file = openSync(this.log, 'r'); } catch { return; }
    try {
      const { size } = fstatSync(file);
      if (size < this.offset) this.offset = 0;
      if (size === this.offset) return;
      const buffer = Buffer.alloc(size - this.offset);
      const length = readSync(file, buffer, 0, buffer.length, this.offset);
      const end = buffer.subarray(0, length).lastIndexOf(10) + 1;
      this.offset += end;
      for (const line of buffer.toString('utf8', 0, end).split('\n')) {
        const event = parse(line);
        if (event) this.events.set(event.usageEventId, event);
      }
    } finally { closeSync(file); }
  }

  /** 读新增的用量，写进 target 这个 tokscale 缓存目录。Cursor 自己的缓存里已经有用量的日子就用它的，免得算两次。 */
  update(target) {
    this.#read();
    if (!this.events.size) return;
    const events = [...this.events.values()].sort((a, b) => a.timestamp - b.timestamp);
    save(this.archive, events);
    mkdirSync(target, { recursive: true });
    const others = readdirSync(target).filter((name) => /^usage.*\.json$/.test(name) && name !== NAME);
    const taken = new Set(others.flatMap((name) => readEvents(path.join(target, name)).map(dayOf).filter(Boolean)));
    save(path.join(target, NAME), events.filter((event) => { const day = dayOf(event); return day && !taken.has(day); }));
  }
}
