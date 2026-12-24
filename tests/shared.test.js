import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { PROJECT_ROOT } from '../src/core/paths.js';
import { LANGUAGES, resolveLanguage } from '../src/shared/i18n/index.js';
import { isZone, offsetLabel, wallTime, zoneDay } from '../src/shared/zone.js';

const iso = (ms) => new Date(ms).toISOString().slice(0, 16);

describe('时区换算', () => {
  const time = Date.UTC(2026, 11, 23, 16, 13);

  it('同一时刻在不同时区是不同的日期', () => {
    assert.equal(iso(wallTime(time, 'America/Los_Angeles')), '2026-12-23T08:13');
    assert.equal(iso(wallTime(time, 'Asia/Shanghai')), '2026-12-24T00:13');
    assert.deepEqual([zoneDay(time, 'America/Los_Angeles'), zoneDay(time, 'Asia/Shanghai')], ['2026-12-23', '2026-12-24']);
  });
  it('夏令时前后的偏移不同', () => {
    assert.equal(offsetLabel(time, 'America/Los_Angeles'), 'UTC−8');
    assert.equal(offsetLabel(Date.UTC(2026, 6, 1), 'America/Los_Angeles'), 'UTC−7');
  });
  it('半小时时区和 UTC 的写法', () => {
    assert.deepEqual([offsetLabel(time, 'Asia/Kolkata'), offsetLabel(time, 'UTC'), offsetLabel(time, 'Asia/Shanghai')], ['UTC+5:30', 'UTC', 'UTC+8']);
  });
  it('只接受地区名，不接受固定偏移', () => {
    assert.deepEqual(['Asia/Shanghai', 'UTC', '+08:00', 'Mars/Base', '', null].map(isZone), [true, true, false, false, false, false]);
  });
});

describe('界面语言', () => {
  const [base, ...others] = Object.entries(LANGUAGES);

  it('每种语言的条目和类型完全一致', () => {
    const shape = (messages) => Object.entries(messages).map(([key, value]) => `${key}:${Array.isArray(value) ? `list${value.length}` : typeof value}`).sort();
    for (const [id, { messages }] of others) assert.deepEqual(shape(messages), shape(base[1].messages), id);
  });
  it('跟随系统时按系统语言选，不支持的用英文', () => {
    assert.deepEqual([resolveLanguage('system', 'zh-TW'), resolveLanguage('system', 'fr'), resolveLanguage('en', 'zh-CN')], ['zh-CN', 'en', 'en']);
  });

  const files = readdirSync(path.join(PROJECT_ROOT, 'src'), { recursive: true }).map(String).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.(js|cjs|html)$/.test(f) && !f.startsWith('shared/i18n/'));
  const source = (file) => readFileSync(path.join(PROJECT_ROOT, 'src', file), 'utf8');

  it('代码里没有写死的中文，文字都在 i18n 里', () => {
    for (const file of files.filter((f) => !f.endsWith('sample.js'))) {
      const code = source(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{(,])\/\/.*$/gm, '$1');
      assert.doesNotMatch(code, /[\u4e00-\u9fff]/, file);
    }
  });
  it('用到的条目都存在', () => {
    const { messages } = base[1];
    for (const file of files) {
      const code = source(file);
      const keys = [...code.matchAll(/\bt\('([\w.-]+)'/g), ...code.matchAll(/data-t(?:-\w+)?="([\w.-]+)"/g)].map((m) => m[1]);
      for (const key of keys) assert.ok(key in messages, `${file} 用到了不存在的 ${key}`);
    }
  });
});
