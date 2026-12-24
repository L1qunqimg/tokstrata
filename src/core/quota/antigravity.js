import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { limitWindow } from './windows.js';

// 调用方式和版本界限参考 Token Monitor（MIT，见 THIRD_PARTY_NOTICES.md）。
const KINDS = { '5h': '5h', weekly: '7d' };
const ATTEMPTS = 3;

export function findAgy({ env = process.env, home = os.homedir(), platform = process.platform, exists = existsSync } = {}) {
  const dirs = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter((dir) => path.isAbsolute(dir));
  if (platform === 'win32' && env.LOCALAPPDATA) dirs.unshift(path.join(env.LOCALAPPDATA, 'agy', 'bin'));
  dirs.push(path.join(home, '.local', 'bin'));
  if (platform === 'darwin') dirs.push('/opt/homebrew/bin', '/usr/local/bin');
  return dirs.map((dir) => path.join(dir, platform === 'win32' ? 'agy.exe' : 'agy')).find((file) => exists(file)) ?? null;
}

/** 1.1.11 之前的版本会把 /usage 当成对话发给模型，白白消耗额度，所以不调用。 */
export function usageArgs(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!match) return null;
  const [major, minor, patch] = match.slice(1).map(Number);
  const since = (a, b, c) => major > a || (major === a && (minor > b || (minor === b && patch >= c)));
  if (since(1, 5, 22)) return ['usage', '--json'];
  return since(1, 1, 11) ? ['-p', '/usage', '--output-format', 'json', '--log-file', os.devNull] : null;
}

export function parseAgyUsage(text) {
  const report = JSON.parse(text);
  // 有对话轮数说明它被当成了提问，不是额度报告。
  if (report.status !== 'SUCCESS' || report.num_turns || report.conversation_id) return [];
  return (report.command?.data?.groups ?? []).flatMap((group) => {
    const name = /gemini/i.test(group.name) ? 'gemini' : 'other';
    return (group.buckets ?? []).filter((bucket) => !bucket.disabled && typeof bucket.remaining_fraction === 'number')
      .map((bucket) => limitWindow({ tool: 'antigravity', group: name, kind: KINDS[bucket.window], used: (1 - bucket.remaining_fraction) * 100, end: Date.parse(bucket.reset_time) }))
      .filter(Boolean);
  }).sort((a, b) => a.group.localeCompare(b.group) || a.end - a.start - (b.end - b.start));
}

function runAgy(file, args, timeout) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, {
      cwd: os.tmpdir(), env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }, timeout, maxBuffer: 1024 * 1024, windowsHide: true
    }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    child.stdin?.end();
  });
}

/**
 * 用 Antigravity 自己的命令行查额度。登录由它自己管理，这里不接触任何凭据。
 * 每次调用都会启动整个命令行，还可能带起用户配置的 MCP 服务。
 * 正常几秒就有结果，网络不稳时 agy 会一直等下去，所以超时就重来，而不是等更久。
 * 所以要通过 PolledQuota 限制频率，不要直接反复调用。
 */
export async function readAntigravityQuota({ find = findAgy, run = runAgy } = {}) {
  const file = find();
  if (!file) return { status: 'missing', windows: [] };
  try {
    const args = usageArgs(await run(file, ['--version'], 5_000));
    if (!args) return { status: 'old', windows: [] };
    for (let attempt = 1; ; attempt++) {
      try {
        return { status: 'ok', windows: parseAgyUsage(await run(file, args, 15_000)) };
      } catch (error) { if (attempt === ATTEMPTS) throw error; }
    }
  } catch { return { status: 'error', windows: [] }; }
}
