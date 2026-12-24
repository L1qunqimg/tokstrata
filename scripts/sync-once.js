// 不开窗口，直接同步一次并打印结果：npm run sync，或 npm run sync -- Asia/Shanghai 指定时区
import { openZone } from '../src/core/open.js';
import { resolveDataDir } from '../src/core/paths.js';
import { buildSnapshot } from '../src/core/snapshot.js';
import { isZone, systemZone } from '../src/shared/zone.js';

const zone = process.argv[2] ?? systemZone();
if (!isZone(zone)) {
  console.error(`不认识的时区：${zone}`);
  process.exit(1);
}
const started = Date.now();
const seconds = () => `${((Date.now() - started) / 1000).toFixed(1)} 秒`;
let first = true;
const { store, refresh, settle } = openZone(resolveDataDir(), zone, {
  onChange: () => {
    if (first) console.log(`${zone} 总览就绪：${seconds()}`);
    first = false;
  },
  onProgress: ({ done, total }) => {
    if (done % 20 === 0 || done === total) console.log(`会话明细 ${done}/${total}，${seconds()}`);
  }
});
await refresh();
await settle();

const snapshot = buildSnapshot(store, { zone });
const sum = (rows) => rows.reduce((n, r) => n + r[5] + r[6] + r[7] + r[8], 0);
const known = snapshot.rows.filter((r) => !snapshot.projects[r[3]].kind);
const cost = snapshot.rows.reduce((n, r) => n + r[9], 0);
console.log(`完成：${seconds()}，${snapshot.rows.length} 行，${snapshot.sessions.length} 个会话，${snapshot.projects.length} 个项目`);
console.log(`共 ${(sum(snapshot.rows) / 1e6).toFixed(1)}M token，$${cost.toFixed(2)}，${((sum(known) / sum(snapshot.rows)) * 100).toFixed(1)}% 能对应到项目`);
const hourly = snapshot.hours.reduce((n, r) => n + r[3], 0);
const gap = Math.abs(hourly / sum(snapshot.rows) - 1) * 100;
console.log(`小时合计 ${(hourly / 1e6).toFixed(1)}M，和每天合计相差 ${gap.toFixed(2)}%${gap > 1 ? '，请检查是否重复计算' : ''}`);
store.close();
