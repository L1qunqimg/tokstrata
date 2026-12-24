import { copyMissing } from './files.js';
import { dataPaths, zonePaths } from './paths.js';
import { Store } from './store.js';
import { Syncer } from './sync.js';
import { Tokscale } from './tokscale.js';

/** 打开某个时区的数据。第一次用这个时区时会新建目录，并让 tokscale 固定按它切分日期。 */
export function openZone(dataDir, zone, { tokscale: options, ...callbacks } = {}) {
  const paths = zonePaths(dataDir, zone);
  const store = new Store(paths.database);
  const tokscale = new Tokscale({ configDir: paths.tokscale, ...options });
  const syncer = new Syncer({ store, tokscale, zone, ...callbacks });
  let prepared = false;
  return {
    store,
    async refresh() {
      if (!prepared) {
        copyMissing(dataPaths(dataDir).imported, paths.tokscale);
        await tokscale.pinZone(zone);
        prepared = true;
      }
      return syncer.refresh();
    }
  };
}
