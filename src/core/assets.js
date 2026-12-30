import path from 'node:path';
import { PROJECT_ROOT } from './paths.js';

const ROOTS = { shared: ['src', 'shared'], icons: ['docs', 'images', 'tools'] };

/** 界面里的网址路径对应磁盘上的哪个文件。/shared/ 和 /icons/ 有自己的文件夹，其余都在 src/renderer。越界的返回 null。 */
export function resolveAsset(name) {
  if (typeof name !== 'string' || name.includes('\0')) return null;
  const [, first, ...rest] = name.split('/');
  const special = Object.hasOwn(ROOTS, first);
  const root = path.join(PROJECT_ROOT, ...(special ? ROOTS[first] : ['src', 'renderer']));
  const file = path.join(root, special ? rest.join('/') : name);
  return file.startsWith(root + path.sep) ? file : null;
}
