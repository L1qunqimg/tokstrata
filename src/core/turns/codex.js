import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rowsWith } from './lines.js';
import { cleanPrompt } from './prompt.js';
import { Timeline } from './timeline.js';

const MARKS = ['"session_meta"', '"token_usage_record"', '"token_count"', '"turn_context"', '"role":"user"', '_call"'];

/** 从别的会话分叉出来时，会先把那边的历史重放一遍，时间都挤在创建后的几毫秒里；真正的回复要好几秒。 */
const REPLAY = 1000;

/** 归档的会话会从 sessions 移到 archived_sessions，编号就是文件名。 */
function findRollout(root, id) {
  for (const folder of ['sessions', 'archived_sessions']) {
    const dir = path.join(root, folder);
    const name = existsSync(dir) && readdirSync(dir, { recursive: true }).map(String).find((file) => path.basename(file).replace(/\.jsonl(\.zst)?$/, '') === id);
    if (name) return path.join(dir, name);
  }
  return null;
}

/** input_tokens 包含缓存，这里拆开，和其他工具一致。 */
function tokens(usage) {
  const cacheRead = usage.cached_input_tokens ?? 0;
  const cacheWrite = usage.cache_write_input_tokens ?? 0;
  return { input: Math.max(0, usage.input_tokens - cacheRead - cacheWrite), output: usage.output_tokens, cacheRead, cacheWrite };
}

export function codexTurns(id, { home = os.homedir(), env = process.env } = {}) {
  const file = findRollout(env.CODEX_HOME || path.join(home, '.codex'), id);
  if (!file) return null;
  const timeline = new Timeline();
  let replayed = null;
  let model = null;
  let total = null;
  let recorded = false;
  let counted = null;
  for (const { type, timestamp, payload = {} } of rowsWith(file, MARKS)) {
    const at = Date.parse(timestamp);
    if (type === 'session_meta') replayed ??= payload.forked_from_id ? at + REPLAY : 0;
    else if (at < replayed) continue;
    else if (type === 'turn_context') model = payload.model ?? model;
    else if (type === 'token_usage_record') {
      // 新版逐次记录，比累计值准。刚升级那一次两种都写了，前面已经算过就跳过。
      const usage = JSON.stringify(tokens(payload.usage));
      if (recorded || usage !== counted) timeline.reply(at, tokens(payload.usage), model);
      recorded = true;
    } else if (payload.type === 'token_count' && payload.info && !recorded) {
      // 同一个累计值可能连着报好几次。
      const sum = JSON.stringify(payload.info.total_token_usage);
      if (sum === total) continue;
      total = sum;
      counted = JSON.stringify(tokens(payload.info.last_token_usage));
      timeline.reply(at, tokens(payload.info.last_token_usage), model);
    } else if (type === 'response_item' && payload.type === 'message' && payload.role === 'user') {
      const prompt = cleanPrompt((payload.content ?? []).map((block) => block.text ?? '').join('\n'));
      if (prompt) timeline.ask(at, prompt);
    } else if (type === 'response_item' && payload.type?.endsWith('_call')) timeline.tool(payload.name ?? payload.type.slice(0, -'_call'.length));
  }
  return timeline.turns;
}
