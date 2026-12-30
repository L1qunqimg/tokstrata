import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isScratch } from '../normalize.js';

const TITLE_TYPES = ['custom-title', 'ai-title', 'summary'];

/** 会话编号到日志文件的对照。 */
export function indexFiles(root) {
  const files = new Map();
  if (!existsSync(root)) return files;
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const name of readdirSync(path.join(root, dir.name))) {
      if (name.endsWith('.jsonl')) files.set(name.slice(0, -6), path.join(root, dir.name, name));
    }
  }
  return files;
}

function lineAt(buffer, position) {
  const start = buffer.lastIndexOf(10, position) + 1;
  const end = buffer.indexOf(10, position);
  try { return JSON.parse(buffer.toString('utf8', start, end < 0 ? buffer.length : end)); } catch { return null; }
}

/**
 * 取聊天所在的文件夹。每一行都带 cwd，执行命令时还会临时变化，所以用最早的那个；
 * 但在临时目录里开始、后来移到真实文件夹的聊天，要按移到的文件夹算。
 */
function folderOf(buffer) {
  const mark = '"cwd":"';
  let first = null;
  for (let i = buffer.indexOf(mark); i >= 0; i = buffer.indexOf(mark, i + mark.length)) {
    const start = i + mark.length;
    // 先粗略看一眼，和已知的临时目录相同就跳过，避免每行都解析。
    if (first && buffer.subarray(start, start + first.raw.length).equals(first.raw)) continue;
    const cwd = lineAt(buffer, i)?.cwd;
    if (!cwd) continue;
    if (!isScratch(cwd)) return cwd;
    first ??= { cwd, raw: Buffer.from(JSON.stringify(cwd).slice(1)) };
  }
  return first?.cwd ?? '';
}

/** 日志可能有几十 MB，直接在字节里定位要的那一行，不逐行解析。 */
export function readTranscript(file) {
  const buffer = readFileSync(file);
  let title = '';
  for (const type of TITLE_TYPES) {
    const mark = `"type":"${type}"`;
    for (let position = buffer.lastIndexOf(mark); position >= 0; position = position > 0 ? buffer.lastIndexOf(mark, position - 1) : -1) {
      const row = lineAt(buffer, position);
      if (row?.type !== type) continue;
      title = row.customTitle ?? row.aiTitle ?? row.title ?? row.summary ?? '';
      if (title) break;
    }
    if (title) break;
  }
  return { title, project: folderOf(buffer) };
}

export function claudeSessions(ids, { home = os.homedir(), env = process.env } = {}) {
  const files = indexFiles(path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects'));
  return ids.map((id) => {
    try { return { id, ...(files.has(id) ? readTranscript(files.get(id)) : {}) }; } catch { return { id }; }
  });
}
