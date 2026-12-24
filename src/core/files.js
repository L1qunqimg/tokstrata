import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';

/**
 * 复制整个目录，已存在的文件不覆盖。
 * 不用 fs.cpSync：它在 Windows 上遇到带中文的路径会报 EIO。
 */
export function copyMissing(from, to) {
  if (!existsSync(from)) return 0;
  mkdirSync(to, { recursive: true });
  let copied = 0;
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copied += copyMissing(source, target);
    else if (entry.isFile() && !existsSync(target)) {
      copyFileSync(source, target);
      copied++;
    }
  }
  return copied;
}
