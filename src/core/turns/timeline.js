const FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite'];
const valid = (at) => (Number.isFinite(at) ? at : null);

/** 一轮是一次提问，加上它引起的所有回复和工具调用。 */
export class Timeline {
  constructor() { this.turns = []; }

  ask(at, prompt) {
    const time = valid(at);
    this.turns.push({ at: time, end: time, prompt, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, replies: 0, models: new Set(), tools: new Map() });
  }

  /** 日志开头可能没有提问（比如接着旧会话聊），先放一轮没有标题的。 */
  get current() {
    if (!this.turns.length) this.ask(null, '');
    return this.turns.at(-1);
  }

  /** 某个时刻正在进行的那一轮，用来放子代理的用量。比第一轮还早（前面的日志没了）时算进第一轮。 */
  during(time) {
    const at = valid(time);
    if (at === null) return this.current;
    return this.turns.findLast((turn) => turn.at !== null && turn.at <= at) ?? this.turns[0] ?? this.current;
  }

  reply(at, usage, model, turn = this.current) {
    const time = valid(at);
    if (time !== null) {
      turn.at ??= time;
      turn.end = turn.end === null ? time : Math.max(turn.end, time);
    }
    turn.replies++;
    for (const field of FIELDS) turn[field] += usage[field] || 0;
    if (model) turn.models.add(model);
  }

  /** MCP 工具的全名很长，只留最后一段。 */
  tool(name, turn = this.current) {
    const short = String(name || '?').split('__').at(-1);
    turn.tools.set(short, (turn.tools.get(short) ?? 0) + 1);
  }
}
