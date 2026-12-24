// 会话逐轮明细：从各工具的本机日志里现读，不存库。
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { zstdCompressSync } from 'node:zlib';
import { cleanPrompt } from '../src/core/turns/prompt.js';
import { readTurns } from '../src/core/turns/index.js';

const tempDir = () => mkdtempSync(path.join(os.tmpdir(), 'tokstrata-'));
const jsonl = (rows) => rows.map((row) => JSON.stringify(row)).join('\n');
const time = (minute) => new Date(Date.UTC(2026, 11, 23, 8, minute)).toISOString();
const brief = ({ turns }) => turns.map((t) => [t.prompt, t.input, t.output, t.cacheRead, t.cacheWrite, t.replies]);

describe('提问的文字', () => {
  it('去掉工具自己塞进来的内容，只留用户写的', () => {
    assert.equal(cleanPrompt('<system-reminder>记得</system-reminder>\n修一下  登录'), '修一下 登录');
    assert.equal(cleanPrompt('<USER_REQUEST>\n加个按钮\n</USER_REQUEST>\n<ADDITIONAL_METADATA>时间</ADDITIONAL_METADATA>'), '加个按钮');
    assert.equal(cleanPrompt('<command-message>compact</command-message><command-name>/compact</command-name><command-args>短一点</command-args>'), '/compact 短一点');
    assert.equal(cleanPrompt('<pasted_content id="3f">报错信息</pasted_content> 怎么修'), '报错信息 怎么修');
  });
  it('整段都是工具塞的就返回空，用户自己写的标签照样保留', () => {
    assert.equal(cleanPrompt('<environment_context><cwd>D:/x</cwd></environment_context>'), '');
    assert.equal(cleanPrompt('# AGENTS.md instructions for D:/x\n规则'), '');
    assert.equal(cleanPrompt('把 <div> 改成 <main>'), '把 <div> 改成 <main>');
  });
  it('太长的只留开头', () => {
    const text = cleanPrompt('长'.repeat(500));
    assert.equal(text.length, 160);
    assert.ok(text.endsWith('…'));
  });
});

describe('Claude Code', () => {
  const user = (minute, content, extra = {}) => ({ type: 'user', timestamp: time(minute), message: { content }, ...extra });
  const reply = (minute, id, output, extra = {}) => ({ type: 'assistant', timestamp: time(minute), message: { id, model: 'claude-opus-5-6', content: [], usage: { input_tokens: 1, output_tokens: output, cache_read_input_tokens: 100, cache_creation_input_tokens: 10 }, ...extra } });
  function home(rows, agents = []) {
    const root = tempDir();
    const dir = path.join(root, '.claude', 'projects', 'p');
    mkdirSync(path.join(dir, 's1', 'subagents'), { recursive: true });
    writeFileSync(path.join(dir, 's1.jsonl'), jsonl(rows));
    if (agents.length) writeFileSync(path.join(dir, 's1', 'subagents', 'agent-a.jsonl'), jsonl(agents));
    return { home: root, env: {} };
  }

  it('按提问分轮；同一条回复会写好几行，只算最后一行的用量', () => {
    const tool = (id, name) => ({ content: [{ type: 'tool_use', id, name }] });
    const result = readTurns('claude', 's1', home([
      user(0, '第一问'), reply(1, 'm1', 3, tool('t1', 'Bash')), reply(1, 'm1', 9, tool('t2', 'mcp__docs__read_page')),
      user(2, [{ type: 'tool_result', content: 'ok' }]), reply(3, 'm2', 4, tool('t3', 'Bash')),
      user(5, [{ type: 'text', text: '第二问' }]), reply(6, 'm3', 7)
    ]));
    assert.equal(result.status, 'ok');
    assert.deepEqual(brief(result), [['第一问', 2, 13, 200, 20, 2], ['第二问', 1, 7, 100, 10, 1]]);
    assert.deepEqual(result.turns[0].tools, [['Bash', 2], ['read_page', 1]]);
    assert.deepEqual(result.turns[0].models, ['claude-opus-5-6']);
    assert.deepEqual([result.turns[0].at, result.turns[0].end].map((t) => new Date(t).toISOString()), [time(0), time(3)]);
  });
  it('后台通知、系统插入的内容和压缩摘要不算新的一轮', () => {
    const result = readTurns('claude', 's1', home([
      user(0, '开始'), reply(1, 'm1', 1), user(2, '<task-notification>完成</task-notification>', { origin: { kind: 'task-notification' } }), reply(3, 'm2', 1),
      user(4, '摘要', { isCompactSummary: true }), user(4, '提示', { isMeta: true }), reply(5, 'm3', 1)
    ]));
    assert.deepEqual(brief(result), [['开始', 3, 3, 300, 30, 3]]);
  });
  it('子代理的用量按时间算进派出它的那一轮', () => {
    const result = readTurns('claude', 's1', home([user(0, '一'), reply(1, 'm1', 1), user(10, '二'), reply(11, 'm2', 1)], [user(2, '子任务', { isSidechain: true }), reply(3, 'a1', 5), reply(12, 'a2', 6)]));
    assert.deepEqual(result.turns.map((t) => [t.prompt, t.output]), [['一', 6], ['二', 7]]);
  });
  it('没有回复的提问不列出来，写坏的行跳过', () => {
    const options = home([user(0, '问了又取消'), user(1, '正式问'), reply(2, 'm1', 1)]);
    const file = path.join(options.home, '.claude', 'projects', 'p', 's1.jsonl');
    writeFileSync(file, `{"type":"assistant","坏\n${jsonl([user(0, '问了又取消'), user(1, '正式问'), reply(2, 'm1', 1)])}\n{"type":"user","mess`);
    assert.deepEqual(readTurns('claude', 's1', options).turns.map((t) => t.prompt), ['正式问']);
  });
});

describe('Codex', () => {
  const name = 'rollout-2026-11-08T12-33-10-11111111-1111-7111-8111-111111111111';
  const usage = (input, cached, output) => ({ input_tokens: input, cached_input_tokens: cached, output_tokens: output, reasoning_output_tokens: 1 });
  const ask = (minute, text) => ({ timestamp: time(minute), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
  const count = (minute, last, total) => ({ timestamp: time(minute), type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: last, total_token_usage: { total_tokens: total } } } });
  const record = (minute, value) => ({ timestamp: time(minute), type: 'token_usage_record', payload: { response_id: `r${minute}`, usage: value } });
  const context = (model) => ({ timestamp: time(0), type: 'turn_context', payload: { model } });
  function home(rows, folder = 'sessions') {
    const root = tempDir();
    const dir = path.join(root, '.codex', folder, '2026');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${name}.jsonl.zst`), zstdCompressSync(Buffer.from(jsonl(rows))));
    return { home: root, env: {} };
  }

  it('缓存从输入里分出来；重复上报的累计值只算一次', () => {
    const result = readTurns('codex', name, home([
      context('gpt-6.1-sol'), ask(0, '<environment_context>x</environment_context>'), ask(1, '写首页'),
      { timestamp: time(1), type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch' } },
      count(2, usage(100, 80, 10), 110), count(2, usage(100, 80, 10), 110), ask(3, '改颜色'), count(4, usage(50, 0, 5), 165)
    ]));
    assert.deepEqual(brief(result), [['写首页', 20, 10, 80, 0, 1], ['改颜色', 50, 5, 0, 0, 1]]);
    assert.deepEqual([result.turns[0].models, result.turns[0].tools], [['gpt-6.1-sol'], [['apply_patch', 1]]]);
  });
  it('有逐次记录时以它为准，记录出现之前的仍用累计值', () => {
    const [a, b, c] = [usage(100, 0, 1), usage(200, 0, 2), usage(300, 0, 3)];
    const result = readTurns('codex', name, home([ask(0, '问'), count(1, a, 101), count(2, b, 303), record(2, b), record(3, c), count(3, c, 606), record(4, a)], 'archived_sessions'));
    assert.deepEqual(brief(result), [['问', 700, 7, 0, 0, 4]]);
  });
  it('子代理的用量按时间算进派出它的那一轮，它收到的指令不算提问；续写的文件接在后面', () => {
    const options = home([ask(0, '一'), count(1, usage(100, 0, 1), 101), ask(20, '二'), count(21, usage(200, 0, 2), 303)]);
    const dir = path.join(options.home, '.codex', 'sessions', '2026');
    const [agent, next] = ['rollout-2026-11-08T12-34-00-22222222-2222-7222-8222-222222222222', `rollout-2026-11-09T09-00-00-${name.slice(-36)}_33333333-3333-7333-8333-333333333333`];
    writeFileSync(path.join(dir, `${agent}.jsonl`), jsonl([ask(2, '去查资料'), { timestamp: time(3), type: 'response_item', payload: { type: 'function_call', name: 'web_search' } }, count(4, usage(30, 0, 3), 33)]));
    writeFileSync(path.join(dir, `${next}.jsonl`), jsonl([ask(40, '三'), count(41, usage(400, 0, 4), 404)]));
    const result = readTurns('codex', name, { ...options, related: [agent, next, 'rollout-已经没了'] });
    assert.deepEqual(brief(result), [['一', 130, 4, 0, 0, 2], ['二', 200, 2, 0, 0, 1], ['三', 400, 4, 0, 0, 1]]);
    assert.deepEqual(result.turns[0].tools, [['web_search', 1]]);
  });
  it('续写的文件把前面的内容又抄了一遍时，回复、提问和工具都只算一次', () => {
    const call = { timestamp: time(1), type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'c1' } };
    const options = home([ask(0, '一'), call, record(1, usage(100, 0, 1)), count(1, usage(100, 0, 1), 101)]);
    const next = `rollout-2026-11-09T09-00-00-${name.slice(-36)}_33333333-3333-7333-8333-333333333333`;
    writeFileSync(path.join(options.home, '.codex', 'sessions', '2026', `${next}.jsonl`), jsonl([ask(0, '一'), call, record(1, usage(100, 0, 1)), ask(40, '二'), record(41, usage(20, 0, 2))]));
    const result = readTurns('codex', name, { ...options, related: [next] });
    assert.deepEqual(brief(result), [['一', 100, 1, 0, 0, 1], ['二', 20, 2, 0, 0, 1]]);
    assert.deepEqual(result.turns.map((turn) => turn.tools), [[['shell', 1]], []]);
  });
  it('一个子代理的日志坏了，只少它那一份', () => {
    const options = home([ask(0, '一'), count(1, usage(100, 0, 1), 101)]);
    const agent = 'rollout-2026-11-08T12-34-00-22222222-2222-7222-8222-222222222222';
    writeFileSync(path.join(options.home, '.codex', 'sessions', '2026', `${agent}.jsonl.zst`), '这不是压缩文件');
    assert.deepEqual(brief(readTurns('codex', name, { ...options, related: [agent] })), [['一', 100, 1, 0, 0, 1]]);
  });
  it('最早的日志没了，那段时间的子代理算进剩下的第一轮', () => {
    const options = home([ask(20, '二'), count(21, usage(200, 0, 2), 202), ask(30, '三'), count(31, usage(300, 0, 3), 505)]);
    const agent = 'rollout-2026-11-08T12-34-00-22222222-2222-7222-8222-222222222222';
    writeFileSync(path.join(options.home, '.codex', 'sessions', '2026', `${agent}.jsonl`), jsonl([count(4, usage(30, 0, 3), 33)]));
    assert.deepEqual(brief(readTurns('codex', name, { ...options, related: [agent] })), [['二', 230, 5, 0, 0, 2], ['三', 300, 3, 0, 0, 1]]);
  });
  it('缺了用量的记录跳过，不影响其他轮', () => {
    const result = readTurns('codex', name, home([ask(0, '问'), record(1, usage(100, 0, 1)), { ...record(2), payload: {} }, { timestamp: time(3), type: 'token_usage_record', payload: null }, { ...count(4), payload: { type: 'token_count', info: {} } }]));
    assert.deepEqual([result.status, brief(result)], ['ok', [['问', 100, 1, 0, 0, 1]]]);
    // 逐次记录里没有用量，不能因此把后面的累计值也当成重复的。
    assert.deepEqual(brief(readTurns('codex', name, home([ask(0, '问'), { ...record(1), payload: {} }, count(2, usage(50, 0, 5), 55)]))), [['问', 50, 5, 0, 0, 1]]);
  });
  it('分叉出来的会话会先重放原会话的历史，这部分不算', () => {
    const meta = (extra) => ({ timestamp: time(0), type: 'session_meta', payload: { id: 'x', ...extra } });
    const rows = [ask(0, '原会话的提问'), count(0, usage(900, 0, 9), 909), ask(5, '新提问'), count(6, usage(100, 0, 1), 1010)];
    const forked = readTurns('codex', name, home([meta({ forked_from_id: 'y' }), context('gpt-6.1-sol'), ...rows]));
    assert.deepEqual(brief(forked), [['新提问', 100, 1, 0, 0, 1]]);
    assert.deepEqual(forked.turns[0].models, ['gpt-6.1-sol']);
    assert.equal(readTurns('codex', name, home([meta({}), ...rows])).turns.length, 2);
  });
});

describe('Antigravity', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  function home(rows) {
    const root = tempDir();
    const dir = path.join(root, '.gemini', 'antigravity-ide', 'brain', id, '.system_generated', 'logs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'transcript.jsonl'), jsonl(rows));
    return { home: root, env: {} };
  }
  const ask = (minute, text) => ({ type: 'USER_INPUT', created_at: time(minute), content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>` });

  it('读每次回复自带的用量', () => {
    const result = readTurns('antigravity', id, home([ask(0, '加按钮'), { type: 'PLANNER_RESPONSE', created_at: time(1), model: 'gemini-4-neon', input_tokens: 5, cache_read_tokens: 90, output_tokens: 3, tool_calls: [{ name: 'run_command' }] }, { type: 'GENERIC', created_at: time(2) }]));
    assert.deepEqual(brief(result), [['加按钮', 5, 3, 90, 0, 1]]);
    assert.deepEqual(result.turns[0].tools, [['run_command', 1]]);
  });
  it('旧版日志没有用量字段时说明原因', () => {
    assert.equal(readTurns('antigravity', id, home([ask(0, '问'), { type: 'PLANNER_RESPONSE', created_at: time(1) }])).status, 'no-usage');
  });
});

describe('读不到的时候', () => {
  it('日志已经没了、工具不支持，都返回状态而不是报错', () => {
    const options = { home: tempDir(), env: {} };
    for (const tool of ['claude', 'codex', 'antigravity']) assert.deepEqual(readTurns(tool, '11111111-1111-4111-8111-111111111111', options), { status: 'missing', turns: [] });
    assert.deepEqual(readTurns('cursor', 'x', options), { status: 'unsupported', turns: [] });
  });
  it('编号里带路径时不会读到别处的文件', () => {
    const root = tempDir();
    const logs = path.join(root, 'outside', '.system_generated', 'logs');
    mkdirSync(logs, { recursive: true });
    mkdirSync(path.join(root, '.gemini', 'antigravity', 'brain'), { recursive: true });
    writeFileSync(path.join(logs, 'transcript.jsonl'), jsonl([{ type: 'PLANNER_RESPONSE', created_at: time(1), input_tokens: 5, output_tokens: 5 }]));
    assert.equal(readTurns('antigravity', '../../../outside', { home: root, env: {} }).status, 'missing');
  });
  it('模型名按合并规则显示', () => {
    const root = tempDir();
    const dir = path.join(root, '.claude', 'projects', 'p');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 's.jsonl'), jsonl([{ type: 'assistant', timestamp: time(1), message: { id: 'a', model: 'claude-opus-5-6', content: [], usage: { output_tokens: 1 } } }]));
    assert.deepEqual(readTurns('claude', 's', { home: root, env: {}, modelRules: 'claude-opus-* = Opus' }).turns[0].models, ['Opus']);
  });
});
