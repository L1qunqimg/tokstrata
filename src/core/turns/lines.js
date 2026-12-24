import { readFileSync } from 'node:fs';
import { zstdDecompressSync } from 'node:zlib';

/**
 * 逐行读日志，只解析含有指定文字的行。会话日志可能有几百 MB，
 * 整个转成字符串会超过长度上限，所以在字节里找，用到哪行才解码哪行。
 */
export function* rowsWith(file, marks) {
  const raw = readFileSync(file);
  const buffer = file.endsWith('.zst') ? zstdDecompressSync(raw) : raw;
  for (let start = 0; start < buffer.length;) {
    const next = buffer.indexOf(10, start);
    const end = next < 0 ? buffer.length : next;
    const line = buffer.subarray(start, end);
    start = end + 1;
    if (!marks.some((mark) => line.includes(mark))) continue;
    let row = null;
    try { row = JSON.parse(line.toString('utf8')); } catch { /* 写坏了，或最后一行还没写完 */ }
    if (row) yield row;
  }
}
