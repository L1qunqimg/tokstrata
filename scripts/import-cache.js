// 从已有的 tokscale 配置目录导入历史缓存：npm run import-cache -- <目录>
// 和设置里的“导入旧数据”用的是同一套规则：只复制用量缓存，不碰目录里的登录信息，已有的文件不覆盖，Cursor 的会换成更新的那份。
import { existsSync } from 'node:fs';
import { importCaches } from '../src/core/import.js';
import { resolveDataDir } from '../src/core/paths.js';

const from = process.argv[2];
if (!from || !existsSync(from)) {
  console.error('用法：npm run import-cache -- <tokscale 配置目录>');
  process.exit(1);
}
console.log(`已导入 ${importCaches(from, resolveDataDir())} 个文件，下次刷新时会算进去`);
