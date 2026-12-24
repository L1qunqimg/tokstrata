import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { limitWindow } from './windows.js';

// 接口地址、请求头和字段含义参考 Token Monitor（MIT，见 THIRD_PARTY_NOTICES.md）。
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const KINDS = { five_hour: '5h', seven_day: '7d' };

export function parseClaudeUsage(body) {
  return Object.entries(KINDS)
    .map(([key, kind]) => limitWindow({ tool: 'claude', kind, used: body?.[key]?.utilization, end: Date.parse(body?.[key]?.resets_at) })).filter(Boolean);
}

/**
 * 只读取 Claude Code 命令行保存在本机的登录令牌，只发给 Anthropic 官方接口。
 * 令牌不写日志、不存数据库、不传给界面，也不会替用户刷新。
 */
export async function readClaudeQuota({ home = os.homedir(), env = process.env, fetch = globalThis.fetch, now = Date.now() } = {}) {
  let login;
  try {
    const file = path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), '.credentials.json');
    login = JSON.parse(await readFile(file, 'utf8')).claudeAiOauth;
  } catch { /* 没有文件和内容损坏都按没登录处理 */ }
  if (!login?.accessToken) return { status: 'no-login', windows: [] };
  if (login.expiresAt && login.expiresAt <= now) return { status: 'expired', windows: [] };
  try {
    const response = await fetch(USAGE_URL, {
      headers: { authorization: `Bearer ${login.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20', accept: 'application/json' },
      signal: AbortSignal.timeout(12_000)
    });
    if (response.status === 401 || response.status === 403) return { status: 'expired', windows: [] };
    if (!response.ok) return { status: 'error', windows: [] };
    return { status: 'ok', windows: parseClaudeUsage(await response.json()) };
  } catch { return { status: 'error', windows: [] }; }
}
