const LIMIT = 160;

/** 工具自己塞进提问里的内容，不是用户写的，整段去掉。没有收尾标签的一直去到结尾。 */
const INJECTED = /<(system-reminder|side-sessions-event|task-notification|command-message|local-command-\w+|environment_context|recommended_plugins|user_instructions|permissions|external_codex_\w+|ADDITIONAL_METADATA|USER_SETTINGS_CHANGE)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/g;
/** 只包在外面的标签，去掉标签、留下里面的文字。 */
const WRAPPERS = /<\/?(?:USER_REQUEST|command-name|command-args|pasted_content|bash-input|send_user_message_question_reply)\b[^>]*>/g;

/** 从日志里的原文取出用户真正写的那部分，用来当这一轮的标题。取不到时返回空。 */
export function cleanPrompt(text) {
  const own = String(text ?? '').replace(INJECTED, ' ').replace(WRAPPERS, ' ').replace(/\s+/g, ' ').trim();
  if (own.startsWith('# AGENTS.md')) return '';
  return own.length > LIMIT ? `${own.slice(0, LIMIT - 1)}…` : own;
}
