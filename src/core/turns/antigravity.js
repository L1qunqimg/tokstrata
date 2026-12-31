import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rowsWith } from './lines.js';
import { cleanPrompt } from './prompt.js';
import { Timeline } from './timeline.js';

/** 命令行版、编辑器版各有一个 antigravity* 目录。2026 年 9 月以前的日志没有用量字段。 */
export function antigravityTurns(id, { home = os.homedir() } = {}) {
  const root = path.join(home, '.gemini');
  // 编号要拼进路径，只接受 UUID。
  if (!/^[0-9a-f-]{36}$/i.test(id) || !existsSync(root)) return null;
  const file = readdirSync(root).filter((name) => name.startsWith('antigravity'))
    .map((name) => path.join(root, name, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl')).find((name) => existsSync(name));
  if (!file) return null;
  const timeline = new Timeline();
  for (const row of rowsWith(file, ['"USER_INPUT"', '"PLANNER_RESPONSE"', '_tokens"'])) {
    const at = Date.parse(row.created_at);
    if (row.type === 'USER_INPUT') {
      const prompt = cleanPrompt(row.content);
      if (prompt) timeline.ask(at, prompt);
      continue;
    }
    if (row.input_tokens !== undefined || row.output_tokens !== undefined) {
      timeline.reply(at, { input: row.input_tokens, output: row.output_tokens, cacheRead: row.cache_read_tokens }, row.model);
    }
    if (Array.isArray(row.tool_calls)) for (const call of row.tool_calls) if (call?.name) timeline.tool(call.name);
  }
  return timeline.turns;
}
