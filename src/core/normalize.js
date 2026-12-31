import os from 'node:os';

/** Antigravity 的命令行、扩展和旧版会报成不同的 client，这里算同一个工具。 */
export function toolId(client) {
  const first = String(client || 'unknown').split(',')[0].trim();
  return first.startsWith('antigravity') ? 'antigravity' : first;
}

/** Gemini 会把推理档位拼在模型名后面，新版还缩写成 n、h、p，去掉才能合并成同一个模型。 */
const GEMINI_LEVEL = /(-(tiered|high|medium|low|n|h|p))+$/;

/** rules 来自 shared/model-rules.js。写原名或写去掉档位后的名字都能匹配上。 */
export function modelId(model, rules = []) {
  const raw = String(model || 'unknown').trim();
  const name = raw.startsWith('gemini') ? raw.replace(GEMINI_LEVEL, '') : raw;
  return rules.find(({ pattern }) => pattern.test(raw) || pattern.test(name))?.to ?? name;
}

/**
 * 同一个会话的用量记在同一个键下。Codex 的编号是日志文件名，一个会话可能续写成好几个文件，
 * 名字里的第一个 UUID 不变，后面再多带一个；其他工具的编号本来就是一个会话一个。
 */
export const sessionKey = (id) => /^rollout-.*?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/i.exec(id)?.[1] ?? id;

/** Claude 桌面版给“无文件夹”聊天建的临时目录。 */
export const isScratch = (value) => /[\\/]claude-data[\\/].*scratch/i.test(value);

function decode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

/**
 * 同一个目录会以 E:\Blog、e:/Blog、file:///e%3A/Blog 等写法出现。
 * 返回 key 用来合并，path 用来显示；认不出来的返回 key 为空。
 */
export function projectOf(raw, home = os.homedir()) {
  if (!raw) return { key: '', path: '' };
  let value = String(raw);
  if (value.startsWith('file://')) value = decode(value.slice(7).replace(/^localhost(?=\/)/i, '')).replace(/^\/(?=[a-zA-Z]:)/, '');
  value = value.replace(/\\/g, '/').replace(/^\/\/\?\//, '').replace(/\/+$/, '').replace(/\/\.claude\/worktrees\/.*$/, '');
  if (!value) return { key: '', path: '' };
  const windows = /^[a-zA-Z]:/.test(value);
  if (windows) value = value[0].toUpperCase() + value.slice(1);
  const fold = (s) => (windows ? s.toLowerCase() : s);
  if (isScratch(value)) return { key: '~scratch', path: '' };
  if (fold(value) === fold(home.replace(/\\/g, '/').replace(/\/+$/, ''))) return { key: '~home', path: value };
  return { key: fold(value), path: value };
}

const KINDS = { '': 'unknown', '~scratch': 'scratch', '~home': 'home' };

/**
 * 默认显示最后一级目录名；重名或太短时带上上一级。
 * 没有具体目录的几种情况返回 kind，名称由界面按语言决定。
 */
export function nameProjects(projects) {
  const leaf = (key) => key.slice(key.lastIndexOf('/') + 1);
  const count = new Map();
  for (const { key } of projects) count.set(leaf(key), (count.get(leaf(key)) ?? 0) + 1);
  return projects.map(({ key, path }) => {
    if (key in KINDS) return { kind: KINDS[key], name: '' };
    const parts = path.split('/');
    const short = parts.at(-1);
    const unclear = count.get(leaf(key)) > 1 || short.length < 3;
    return { kind: null, name: unclear && parts.length > 2 ? parts.slice(-2).join('/') : short };
  });
}
