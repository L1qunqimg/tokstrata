// Cursor 的用量缓存由 tokscale 或 Token Monitor 同步，这里只负责把更新过的那份用上。
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { cursorCaches, takeNewer } from '../src/core/cursor-cache.js';
import { importData } from '../src/core/import.js';
import { openZone } from '../src/core/open.js';
import { dataPaths, zonePaths } from '../src/core/paths.js';

const zone = 'Asia/Shanghai';
const tempDir = () => mkdtempSync(path.join(os.tmpdir(), 'tokstrata-'));
/** 每条用量写成 [时间, token 数]。 */
const cache = (events) => JSON.stringify({ usageEventsDisplay: events.map(([timestamp, inputTokens]) => ({ timestamp: String(timestamp), tokenUsage: { inputTokens } })) });
function write(dir, text, name = 'usage.json') { mkdirSync(path.join(dir, 'cursor-cache'), { recursive: true }); writeFileSync(path.join(dir, 'cursor-cache', name), text); }
const read = (dir, name = 'usage.json') => readFileSync(path.join(dir, 'cursor-cache', name), 'utf8');
const [old, fresh] = [cache([[1000, 5]]), cache([[1000, 5], [2000, 7]])];

describe('Cursor 用量缓存', () => {
  const take = (from, to) => takeNewer(path.join(from, 'cursor-cache'), path.join(to, 'cursor-cache'));

  it('有更新的才换，旧的、坏的、写到一半的都不换', () => {
    const [from, to] = [tempDir(), tempDir()];
    assert.equal(take(from, to), 0);
    write(from, old);
    assert.deepEqual([take(from, to), read(to)], [1, old]);
    write(from, fresh);
    assert.deepEqual([take(from, to), read(to)], [1, fresh]);
    for (const text of [old, '{}', '', fresh.slice(0, 40)]) { write(from, text); assert.deepEqual([take(from, to), read(to)], [0, fresh]); }
    // 最后一条的用量后来补全了。
    const complete = cache([[1000, 5], [2000, 9]]);
    write(from, complete);
    assert.deepEqual([take(from, to), read(to)], [1, complete]);
  });
  it('几个账号各有一个文件，都带上；别的文件不碰', () => {
    const [from, to] = [tempDir(), tempDir()];
    write(from, fresh);
    write(from, old, 'usage.work.json');
    write(from, '不能复制', 'cursor-credentials.json');
    assert.equal(take(from, to), 2);
    assert.equal(read(to, 'usage.work.json'), old);
    assert.ok(!existsSync(path.join(to, 'cursor-cache', 'cursor-credentials.json')));
  });
  it('程序开着的时候缓存更新了，下次刷新就用上，不用重开', async () => {
    const [source, dataDir] = [tempDir(), tempDir()];
    const target = zonePaths(dataDir, zone).tokscale;
    const seen = [];
    const run = async (_binary, args) => { if (args[0] === 'graph') seen.push(existsSync(path.join(target, 'cursor-cache')) ? read(target) : null); return JSON.stringify({ contributions: [] }); };
    const { store, refresh } = openZone(dataDir, zone, { cursor: [path.join(source, 'cursor-cache')], grokLog: '', tokscale: { binary: 'x', run } });
    await refresh();
    write(source, old);
    await refresh();
    write(source, fresh);
    await refresh();
    assert.deepEqual([seen[0], seen.at(-2), seen.at(-1)], [null, old, fresh]);
    assert.equal(read(dataPaths(dataDir).imported), fresh);
    store.close();
  });
  it('再次导入更新过的缓存会生效，各个时区都换上；导入旧的不会盖掉新的', () => {
    const [tokscale, dataDir] = [tempDir(), tempDir()];
    for (const name of [zone, 'UTC']) mkdirSync(zonePaths(dataDir, name).tokscale, { recursive: true });
    write(tokscale, old);
    assert.equal(importData(tokscale, dataDir, zone).caches, 1);
    write(tokscale, fresh);
    assert.equal(importData(tokscale, dataDir, zone).caches, 1);
    write(tokscale, old);
    assert.equal(importData(tokscale, dataDir, zone).caches, 0);
    for (const name of [zone, 'UTC']) assert.equal(read(zonePaths(dataDir, name).tokscale), fresh);
  });
  it('在 tokscale 常用的几个位置找', () => {
    const found = cursorCaches({ home: 'H', env: { TOKSCALE_CONFIG_DIR: 'T', APPDATA: 'A' } });
    assert.deepEqual(found, ['T', path.join('H', '.config', 'tokscale'), path.join('A', 'tokscale')].map((dir) => path.join(dir, 'cursor-cache')));
    assert.equal(cursorCaches({ home: 'H', env: {} }).length, 1);
  });
});
