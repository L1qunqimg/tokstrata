// 从已有的 tokscale 配置目录导入历史缓存：npm run import-cache -- <目录>
// 只复制用量缓存，不碰目录里的账号凭据；已存在的文件不覆盖。各时区下次刷新时会自动用上。
import { existsSync } from 'node:fs';
import path from 'node:path';
import { copyMissing } from '../src/core/files.js';
import { dataPaths, devDataDir } from '../src/core/paths.js';

const from = process.argv[2];
if (!from || !existsSync(from)) {
  console.error('用法：npm run import-cache -- <tokscale 配置目录>');
  process.exit(1);
}
for (const name of ['antigravity-cache', 'cursor-cache']) {
  const source = path.join(from, name);
  if (!existsSync(source)) {
    console.log(`跳过 ${name}：没有这个目录`);
    continue;
  }
  console.log(`已导入 ${name}，${copyMissing(source, path.join(dataPaths(devDataDir()).imported, name))} 个文件`);
}
