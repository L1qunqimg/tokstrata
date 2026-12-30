import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { indexFiles } from '../sources/claude.js';
import { rowsWith } from './lines.js';
import { cleanPrompt } from './prompt.js';
import { Timeline } from './timeline.js';

const MARKS = ['"type":"assistant"', '"type":"user"'];
const tokens = (usage) => ({ input: usage.input_tokens, output: usage.output_tokens, cacheRead: usage.cache_read_input_tokens, cacheWrite: usage.cache_creation_input_tokens });
const plain = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.filter((block) => block?.type === 'text').map((block) => block.text ?? '').join('\n') : '');

/** 后台任务完成、别的会话发来的消息都会以 user 的身份出现，但不是用户在提问。 */
const typed = (row) => !row.isMeta && !row.isSidechain && !row.isCompactSummary && (!row.origin?.kind || row.origin.kind === 'human');

/** 同一条回复会分成几行写，每行都带用量，最后一行才是完整的；工具调用则分散在各行里。 */
function collect(file, seen, { onAsk = () => {}, turnOf }) {
  const replies = new Map();
  for (const row of rowsWith(file, MARKS)) {
    const at = Date.parse(row.timestamp);
    if (row.type === 'user') {
      const prompt = typed(row) ? cleanPrompt(plain(row.message?.content)) : '';
      if (prompt) onAsk(at, prompt);
    } else if (row.type === 'assistant' && row.message?.usage) {
      const { model, usage, content } = row.message;
      const id = row.message.id ?? row.uuid ?? Symbol();
      if (seen.has(id)) continue;
      const reply = replies.get(id) ?? replies.set(id, { turn: turnOf(at), tools: new Map() }).get(id);
      Object.assign(reply, { at, model, usage });
      if (Array.isArray(content)) for (const block of content) if (block?.type === 'tool_use') reply.tools.set(block.id, block.name);
    }
  }
  for (const id of replies.keys()) seen.add(id);
  return replies.values();
}

function agentFiles(file) {
  const dir = path.join(file.slice(0, -'.jsonl'.length), 'subagents');
  return existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((name) => name.endsWith('.jsonl')).map((name) => path.join(dir, name)) : [];
}

export function claudeTurns(id, { home = os.homedir(), env = process.env } = {}) {
  const file = indexFiles(path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects')).get(id);
  if (!file) return null;
  const timeline = new Timeline();
  const seen = new Set();
  const add = (replies) => {
    for (const { at, model, usage, tools, turn } of replies) {
      timeline.reply(at, tokens(usage), model === '<synthetic>' ? null : model, turn);
      for (const name of tools.values()) timeline.tool(name, turn);
    }
  };
  add(collect(file, seen, { onAsk: (at, prompt) => timeline.ask(at, prompt), turnOf: () => timeline.current }));
  for (const agent of agentFiles(file)) {
    try { add(collect(agent, seen, { turnOf: (at) => timeline.during(at) })); } catch { /* 单个子代理日志损坏不影响主会话 */ }
  }
  return timeline.turns;
}
