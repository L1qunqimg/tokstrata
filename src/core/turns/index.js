import { parseRules } from '../../shared/model-rules.js';
import { modelId } from '../normalize.js';
import { antigravityTurns } from './antigravity.js';
import { claudeTurns } from './claude.js';
import { codexTurns } from './codex.js';

/** 新增一个工具：写一个同样签名的函数，找不到日志时返回 null，在这里登记。 */
const READERS = { claude: claudeTurns, codex: codexTurns, antigravity: antigravityTurns };

/**
 * 某个会话每一轮用了多少，打开会话详情时现读日志，不存数据库。
 * related 是并进这个会话的其他日志编号，只有子代理和续写另存文件的工具（Codex）用得到。
 * status：ok；missing 日志已经没了；no-usage 日志里没写用量；unsupported 这个工具还不支持。
 */
export function readTurns(tool, id, { modelRules = '', ...options } = {}) {
  if (!Object.hasOwn(READERS, tool)) return { status: 'unsupported', turns: [] };
  let turns = null;
  try { turns = READERS[tool](id, options); } catch { /* 文件正在写入或被删掉，当作读不到 */ }
  if (!turns) return { status: 'missing', turns: [] };
  const { rules } = parseRules(modelRules);
  const used = turns.filter((turn) => turn.replies).map((turn) => ({
    ...turn,
    models: [...new Set([...turn.models].map((model) => modelId(model, rules)))],
    tools: [...turn.tools].sort((a, b) => b[1] - a[1])
  }));
  return { status: used.length ? 'ok' : 'no-usage', turns: used };
}
