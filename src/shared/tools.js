import { t } from './i18n/index.js';

/** 键是 tokscale 的来源编号，Antigravity 的几个来源在 toolId 里已经合成一个。漏了哪个，tests/tools.test.js 会报出来。 */
export const TOOL_NAMES = {
  antigravity: 'Antigravity', claude: 'Claude Code', codex: 'Codex', workbuddy: 'WorkBuddy',
  cursor: 'Cursor', grok: 'Grok Build', dsh: 'DeepSeek Harness', opencode: 'OpenCode', kiro: 'Kiro',
  gemini: 'Gemini CLI', copilot: 'GitHub Copilot CLI', qwen: 'Qwen Code', kimi: 'Kimi', cline: 'Cline', roocode: 'Roo Code',
  kilocode: 'Kilo Code', kilo: 'Kilo CLI', zed: 'Zed', droid: 'Factory Droid', 'devin-cli': 'Devin CLI', 'devin-desktop': 'Devin Desktop',
  junie: 'Junie', openclaw: 'OpenClaw', hermes: 'Hermes Agent', goose: 'Goose', crush: 'Crush', augment: 'Augment Code',
  vibe: 'Mistral Vibe', micode: 'MiMo Code', 'micode-desktop': 'Xiaomi MiMo AI', zcode: 'ZCode', qoder: 'Qoder', codebuddy: 'CodeBuddy',
  cherrystudio: 'Cherry Studio', lmstudio: 'LM Studio', unsloth: 'Unsloth Studio', muse: 'Muse Code', commandcode: 'Command Code',
  opencodereview: 'OpenCodeReview', pi: 'Pi', omp: 'Oh My Pi', senpi: 'Senpi', 'prime-agent': 'Prime Agent', codebuff: 'Codebuff',
  freebuff: 'Freebuff', mux: 'Mux', jcode: 'Jcode', fx: 'fx', reasonix: 'Reasonix', proma: 'Proma', raven: 'Raven', aside: 'Aside',
  empryo: 'Empryo', gjc: 'Gajae-Code', kimchi: 'Kimchi', bb: 'BB'
};

export const toolName = (id) => TOOL_NAMES[id] ?? id;

/** 图标在 docs/images/tools/，文件名和编号不一样的写在这里，还没有图标的写 null。 */
const ICONS = {
  dsh: 'deepseek-harness', grok: 'grok-build', gemini: 'gemini-cli', 'devin-cli': 'devin', 'devin-desktop': 'devin', kilocode: 'kilo',
  vibe: 'mistral-vibe', micode: 'mimo', 'micode-desktop': 'mimo', cherrystudio: 'cherry-studio', lmstudio: 'lm-studio', commandcode: 'command-code',
  gjc: null, kimchi: null, bb: null
};
/** 图标的文件名，不带扩展名。没有图标或不认识的工具返回 null。 */
export const iconName = (id) => (!Object.hasOwn(TOOL_NAMES, id) ? null : Object.hasOwn(ICONS, id) ? ICONS[id] : id);

/** 额度窗口的完整名称，通知和图上的标注都用它，例如“Antigravity Gemini 5 小时”。 */
export const limitName = ({ tool, group, kind }) => [toolName(tool), group && t(`quota.group.${group}`), t(`quota.kind.${kind}`)].filter(Boolean).join(' ');
