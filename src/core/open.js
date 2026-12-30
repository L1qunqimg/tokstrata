import path from 'node:path';
import { cursorCaches, takeNewer } from './cursor-cache.js';
import { copyMissing } from './files.js';
import { GrokBuild, grokBuildLog } from './grok-build.js';
import { dataPaths, zonePaths } from './paths.js';
import { Store } from './store.js';
import { Syncer } from './sync.js';
import { Tokscale } from './tokscale.js';

/** 打开某个时区的数据。第一次用这个时区时会新建目录，并让 tokscale 固定按它切分日期。 */
export function openZone(dataDir, zone, { tokscale: options, cursor = cursorCaches(), grokLog = grokBuildLog(), ...callbacks } = {}) {
  const paths = zonePaths(dataDir, zone);
  const { imported } = dataPaths(dataDir);
  const store = new Store(paths.database);
  const tokscale = new Tokscale({ configDir: paths.tokscale, ...options });
  const syncer = new Syncer({ store, tokscale, zone, ...callbacks });
  const grokBuild = new GrokBuild({ log: grokLog, archive: path.join(dataDir, 'grok-build.json') });
  let prepared = false;
  let pending = null;
  const run = async () => {
    if (!prepared) {
      copyMissing(imported, paths.tokscale);
      await tokscale.pinZone(zone);
      prepared = true;
    }
    if (!syncer.running) {
      const shared = path.join(imported, 'cursor-cache');
      for (const from of cursor) takeNewer(from, shared);
      const target = path.join(paths.tokscale, 'cursor-cache');
      takeNewer(shared, target);
      // 读不了就先用上次的，不耽误别的工具。
      try { grokBuild.update(target); } catch { /* 下次刷新再试 */ }
    }
    return syncer.refresh();
  };
  return {
    store,
    refresh() {
      pending ??= run().finally(() => { pending = null; });
      return pending;
    },
    /** 导入之后调用。 */
    reset() { syncer.reset(); },
    /** 给只跑一次就退出的脚本用：等后台的价格更新结束，拿到新价格就再核对一遍。 */
    async settle() {
      await syncer.pricing;
      if (store.getMeta('pricedAt') !== store.getMeta('pricesChecked')) await syncer.refresh();
    }
  };
}
