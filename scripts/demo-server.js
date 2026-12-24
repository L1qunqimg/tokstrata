// 用示例数据在浏览器里预览界面：npm run demo
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { PROJECT_ROOT } from '../src/core/paths.js';

const SOURCE = path.join(PROJECT_ROOT, 'src');
const PORT = Number(process.env.PORT) || 4173;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

createServer((request, response) => {
  const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const shared = name.startsWith('/shared/');
  const root = path.join(SOURCE, shared ? 'shared' : 'renderer');
  const file = path.normalize(path.join(shared ? SOURCE : root, name === '/' ? 'index.html' : name));
  if (!file.startsWith(root + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': `${TYPES[path.extname(file)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-store' });
  createReadStream(file).pipe(response);
}).listen(PORT, '127.0.0.1', () => console.log(`示例界面：http://127.0.0.1:${PORT}`));
