import { t } from './i18n/index.js';

const TOOL_NAMES = {
  antigravity: 'Antigravity', claude: 'Claude Code', codex: 'Codex', workbuddy: 'WorkBuddy',
  cursor: 'Cursor', gemini: 'Gemini CLI', opencode: 'OpenCode', copilot: 'GitHub Copilot',
  kiro: 'Kiro', dsh: 'DeepSeek Harness', qwen: 'Qwen Code', kimi: 'Kimi'
};

export const toolName = (id) => TOOL_NAMES[id] ?? id;

/** 额度窗口的完整名称，通知和图上的标注都用它，例如“Antigravity Gemini 5 小时”。 */
export const limitName = ({ tool, group, kind }) => [toolName(tool), group && t(`quota.group.${group}`), t(`quota.kind.${kind}`)].filter(Boolean).join(' ');
