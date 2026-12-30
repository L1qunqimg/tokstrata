// 工具的显示名字：tokscale 能读到的工具都要有正式名字，不能把内部编号露给用户。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { toolId } from '../src/core/normalize.js';
import { findBinary } from '../src/core/tokscale.js';
import { TOOL_NAMES, toolName } from '../src/shared/tools.js';

/** 要先用 tokscale 登录或同步才有数据的，我们读不到，见 README 的“暂不支持”。 */
const UNSUPPORTED = ['amp', 'trae', 'warp', 'capy', 'mcode', 'devin-cloud', 'factory-cloud', 'hindsight'];
/** 不是工具，是把别的工具里的用量换个名目归类。 */
const NOT_TOOLS = ['synthetic', '9router'];

/** 只看帮助里的清单，不扫描日志。 */
function clients() {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'tokstrata-'));
  const help = execFileSync(findBinary(), ['graph', '--help'], { encoding: 'utf8', env: { ...process.env, TOKSCALE_CONFIG_DIR: folder }, windowsHide: true });
  rmSync(folder, { recursive: true });
  return /--client <CLIENTS>[^[]*\[possible values: ([^\]]+)\]/.exec(help)[1].split(',').map((name) => name.trim());
}

describe('工具名字', () => {
  it('tokscale 支持的工具都有正式名字；升级后多出来的，要么补名字，要么写进暂不支持', { skip: !findBinary() }, () => {
    const all = clients();
    assert.ok(all.length > 50, `清单没读对：${all}`);
    const missing = all.filter((client) => ![...UNSUPPORTED, ...NOT_TOOLS].includes(client) && !Object.hasOwn(TOOL_NAMES, toolId(client)));
    assert.deepEqual(missing, []);
  });
  it('没有重名，不然界面里分不清', () => {
    const names = Object.values(TOOL_NAMES);
    assert.equal(new Set(names).size, names.length);
  });
  it('README 图标上写的名字和界面里的一致', () => {
    // 这几个在 README 里合成一个图标，界面里分开显示。
    const merged = { Kilo: ['Kilo Code', 'Kilo CLI'], Devin: ['Devin CLI', 'Devin Desktop'] };
    const names = new Set(Object.values(TOOL_NAMES));
    for (const file of ['README.md', 'README.zh-CN.md']) {
      const shown = [...readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').matchAll(/images\/tools\/[^"]+" width="\d+" alt="([^"]+)"/g)].map((match) => match[1]);
      assert.equal(shown.length, 50);
      assert.deepEqual(shown.flatMap((name) => merged[name] ?? [name]).filter((name) => !names.has(name)), [], file);
    }
  });
  it('不认识的工具照样显示编号，不会变成空白', () => { assert.equal(toolName('brand-new'), 'brand-new'); });
});
