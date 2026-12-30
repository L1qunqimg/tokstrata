import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sessionKey } from '../normalize.js';
import { rowsWith } from './lines.js';
import { cleanPrompt } from './prompt.js';
import { Timeline } from './timeline.js';

const MARKS = ['"session_meta"', '"token_usage_record"', '"token_count"', '"turn_context"', '"role":"user"', '_call"'];

/** 从别的会话分叉出来时，会先把那边的历史重放一遍，时间都挤在创建后的几毫秒里；真正的回复要好几秒。 */
const REPLAY = 1000;

/** 编号就是文件名。归档的会话会从 sessions 移到 archived_sessions。 */
function rollouts(root) {
  const files = new Map();
  for (const folder of ['archived_sessions', 'sessions']) {
    const dir = path.join(root, folder);
    for (const name of existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String) : []) {
      if (/\.jsonl(\.zst)?$/.test(name)) files.set(path.basename(name).replace(/\.jsonl(\.zst)?$/, ''), path.join(dir, name));
    }
  }
  return files;
}

/** input_tokens 包含缓存，这里拆开，和其他工具一致。 */
function tokens(usage) {
  if (!usage) return null;
  const cacheRead = usage.cached_input_tokens ?? 0;
  const cacheWrite = usage.cache_write_input_tokens ?? 0;
  return { input: Math.max(0, (usage.input_tokens ?? 0) - cacheRead - cacheWrite), output: usage.output_tokens ?? 0, cacheRead, cacheWrite };
}

/** 依次给出一个日志里的提问、回复和工具调用。seen 是前面的日志里已经出现过的，续写的文件可能会把它们再抄一遍。 */
function* events(file, seen) {
  const mine = new Set();
  const fresh = (key) => { mine.add(key); return !seen.has(key); };
  let replayed = null;
  let model = null;
  let total = null;
  let recorded = false;
  let counted = null;
  for (const { type, timestamp, payload } of rowsWith(file, MARKS)) {
    if (!payload) continue;
    const at = Date.parse(timestamp);
    if (type === 'session_meta') replayed ??= payload.forked_from_id ? at + REPLAY : 0;
    // 重放的部分只用来知道模型，提问和用量都是原会话的。
    else if (type === 'turn_context') model = payload.model ?? model;
    else if (at < replayed) continue;
    else if (type === 'token_usage_record') {
      // 新版逐次记录，比累计值准。刚升级那一次两种都写了，前面已经算过就跳过。
      const usage = tokens(payload.usage);
      if (!usage) continue;
      if (fresh(payload.response_id ?? `${timestamp}/${JSON.stringify(usage)}`) && (recorded || JSON.stringify(usage) !== counted)) yield { at, usage, model };
      recorded = true;
    } else if (payload.type === 'token_count' && payload.info && !recorded) {
      // 同一个累计值可能连着报好几次。
      const sum = JSON.stringify(payload.info.total_token_usage);
      const usage = tokens(payload.info.last_token_usage);
      if (sum === total || !usage) continue;
      total = sum;
      counted = JSON.stringify(usage);
      if (fresh(`${timestamp}/${sum}`)) yield { at, usage, model };
    } else if (type === 'response_item' && payload.type === 'message' && payload.role === 'user') {
      const content = typeof payload.content === 'string' ? payload.content : Array.isArray(payload.content) ? payload.content.map((block) => block?.text ?? '').join('\n') : '';
      const prompt = cleanPrompt(content);
      if (prompt && fresh(`${timestamp}/${prompt}`)) yield { at, prompt };
    } else if (type === 'response_item' && payload.type?.endsWith('_call')) {
      const tool = payload.name ?? payload.type.slice(0, -'_call'.length);
      if (fresh(`${timestamp}/${payload.call_id ?? tool}`)) yield { at, tool };
    }
  }
  for (const key of mine) seen.add(key);
}

/**
 * related 是列表里并进这个会话的其他日志。续写的文件是同一个会话，按时间接在一起；
 * 子代理的用量算进它工作时主会话的那一轮，和 Claude 的做法一样。
 */
export function codexTurns(id, { related = [], home = os.homedir(), env = process.env } = {}) {
  const files = rollouts(env.CODEX_HOME || path.join(home, '.codex'));
  // 文件名以开始时间开头，按名字排就是按时间排。
  const names = [...new Set([id, ...related])];
  const [own, agents] = [true, false].map((same) => names.filter((name) => (sessionKey(name) === sessionKey(id)) === same).sort());
  const seen = new Set();
  // 哪个日志没了、坏了，只少它那一份，不影响其他的。
  const read = (list) => list.flatMap((name) => {
    const file = files.get(name);
    if (!file) return [];
    try { return [[...events(file, seen)]]; } catch { return []; }
  });
  const mine = read(own);
  if (!mine.length) return null;
  const timeline = new Timeline();
  for (const { at, prompt, usage, model, tool } of mine.flat()) {
    if (prompt) timeline.ask(at, prompt);
    else if (usage) timeline.reply(at, usage, model);
    else timeline.tool(tool);
  }
  for (const { at, usage, model, tool } of read(agents).flat()) {
    const turn = timeline.during(at);
    if (usage) timeline.reply(at, usage, model, turn);
    else if (tool) timeline.tool(tool, turn);
  }
  return timeline.turns;
}
