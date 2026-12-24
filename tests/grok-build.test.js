// Cursor 的 Grok Build 把每次请求的用量写在自己的运行日志里，转成 tokscale 能读的 Cursor 缓存。
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { GrokBuild } from '../src/core/grok-build.js';
import { openZone } from '../src/core/open.js';
import { zonePaths } from '../src/core/paths.js';

const tempDir = () => mkdtempSync(path.join(os.tmpdir(), 'tokstrata-'));
const line = (time, { model = 'grok-4.7', input = 100, output = 5, read = 60, write = 10 } = {}) =>
  `${time} DEBUG Setting token details for client token ring meta={module_version: "static", loop: "local_loop", action: "userMessageAction", modelName: "${model}", usedTokens: ${input + output}, maxTokens: 256000, inputTokens: ${input}, outputTokens: ${output}, cacheReadTokens: ${read}, cacheWriteTokens: ${write}}\n`;
const other = '2026-12-23T15:17:09.975Z INFO  nal.tool_call.success meta={modelName: "grok-4.7", harnessToolName: "Glob"}\n';
const [one, two, three] = ['2026-12-23T15:17:10.012Z', '2026-12-23T15:17:12.386Z', '2026-12-24T08:00:00.000Z'];

function setup() {
  const dir = tempDir();
  const files = { log: path.join(dir, 'daemon.log'), archive: path.join(dir, 'data', 'grok-build.json') };
  const target = path.join(dir, 'cursor-cache');
  const read = () => { const file = path.join(target, 'usage.grok-build.json'); return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).usageEventsDisplay : null; };
  return { ...files, target, read, start: () => new GrokBuild(files), times: () => read().map((e) => new Date(Number(e.timestamp)).toISOString()) };
}

describe('Grok Build 的用量', () => {
  it('每次请求一条，输入要减掉缓存，别的日志行不管', () => {
    const { log, target, read, start } = setup();
    writeFileSync(log, `agent-host-daemon entered at 452.6ms\n${other}${line(one)}${other}`);
    start().update(target);
    const [event, ...rest] = read();
    assert.deepEqual([rest.length, event.timestamp, event.model, event.tokenUsage], [0, String(Date.parse(one)), 'grok-4.7', { inputTokens: 30, outputTokens: 5, cacheReadTokens: 60, cacheWriteTokens: 10 }]);
  });
  it('没装的时候什么也不写', () => {
    const { target, archive, start } = setup();
    start().update(target);
    assert.ok(!existsSync(target) && !existsSync(archive));
  });
  it('接着往下读，写到一半的行等它写完，重开也不会重复', () => {
    const { log, target, times, start } = setup();
    writeFileSync(log, line(one) + line(two).slice(0, 80));
    const reader = start();
    reader.update(target);
    assert.deepEqual(times(), [one]);
    appendFileSync(log, line(two).slice(80));
    reader.update(target);
    reader.update(target);
    assert.deepEqual(times(), [one, two]);
    start().update(target);
    assert.deepEqual(times(), [one, two]);
  });
  it('日志被清理或者重新开始后，以前的还在', () => {
    const { log, target, times, start } = setup();
    writeFileSync(log, line(one) + line(two));
    const reader = start();
    reader.update(target);
    writeFileSync(log, line(three));
    reader.update(target);
    assert.deepEqual(times(), [one, two, three]);
    start().update(target);
    assert.deepEqual(times(), [one, two, three]);
  });
  it('Cursor 自己的缓存里有了那天的用量，就用它的，不算两次', () => {
    const { log, target, times, start } = setup();
    writeFileSync(log, line(one) + line(three));
    mkdirSync(target);
    writeFileSync(path.join(target, 'usage.json'), JSON.stringify({ usageEventsDisplay: [{ timestamp: String(Date.parse(two)), tokenUsage: { inputTokens: 1 } }] }));
    start().update(target);
    assert.deepEqual(times(), [three]);
  });
  it('刷新时会带上，存档坏了也不影响刷新', async () => {
    const { log, archive } = setup();
    const dataDir = path.dirname(archive);
    mkdirSync(dataDir);
    writeFileSync(archive, '坏文件');
    writeFileSync(log, line(one));
    const { store, refresh } = openZone(dataDir, 'UTC', { cursor: [], grokLog: log, tokscale: { binary: 'x', run: async () => JSON.stringify({ contributions: [] }) } });
    await refresh();
    store.close();
    assert.ok(existsSync(path.join(zonePaths(dataDir, 'UTC').tokscale, 'cursor-cache', 'usage.grok-build.json')));
  });
});
