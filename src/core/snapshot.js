import { parseRules } from '../shared/model-rules.js';
import { toolName } from '../shared/tools.js';
import { systemZone } from '../shared/zone.js';
import { modelId, nameProjects, projectOf, sessionKey, toolId } from './normalize.js';

function indexer(create) {
  const map = new Map();
  const list = [];
  return {
    list,
    find: (key) => map.get(key),
    at(key, value) { if (!map.has(key)) { map.set(key, list.length); list.push(create(key, value)); } return map.get(key); }
  };
}

const dayNumber = (day) => Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 86_400_000;

/** 子代理可能再派子代理，一直找到最上面的主会话。自己就是主会话，或者主会话没有用量时返回 -1。 */
function rootOf(sessions, k) {
  const seen = new Set([k]);
  let top = k;
  for (;;) {
    const { tool, parent } = sessions.list[top];
    const next = parent ? sessions.find(`${tool}/${sessionKey(parent)}`) : undefined;
    if (next === undefined) return top === k ? -1 : top;
    if (seen.has(next)) return -1;
    seen.add(next);
    top = next;
  }
}

/**
 * 给界面用的紧凑数据。rows 每行依次是：
 * 日期序号、工具、模型、项目、会话（没有明细时为 -1）、新输入、输出、缓存读取、缓存写入、费用、消息数。
 */
export function buildSnapshot(store, { now = Date.now(), home, zone = systemZone(), modelRules = '' } = {}) {
  const usage = store.usage();
  const base = usage[0]?.day ?? null;
  const { rules } = parseRules(modelRules);
  const tools = indexer((id) => ({ id, name: toolName(id) }));
  const models = indexer((name) => ({ name, forms: new Set() }));
  const projects = indexer((key) => ({ key, path: '', forms: new Set() }));
  const sessions = indexer((key, value) => value);
  const offset = base ? dayNumber(base) : 0;
  const merged = new Map();

  const used = [];
  for (const row of usage) {
    const tool = tools.at(toolId(row.client));
    const model = models.at(modelId(row.model, rules));
    models.list[model].forms.add(row.model);
    const { key, path } = projectOf(row.project, home);
    const project = projects.at(key);
    const entry = projects.list[project];
    if (row.project && path) { entry.path ||= path; entry.forms.add(row.project); }
    const session = row.session ? sessions.at(`${tool}/${sessionKey(row.session)}`, { title: '', tool, project, parent: '', logs: new Set() }) : -1;
    if (session >= 0) {
      const entry = sessions.list[session];
      entry.logs.add(row.session);
      entry.title ||= row.title ?? '';
      // parent 是派出它的会话编号。0.2.0 存的是日志文件名，还把续写的文件也记成了子代理，指向自己。
      if (row.parent && sessionKey(row.parent) !== sessionKey(row.session)) entry.parent = row.parent;
      if (key && !projects.list[entry.project].key) entry.project = project;
    }
    used.push({ row, tool, model, project, session });
  }

  // 会话归到哪个项目要全部看完才知道：续写的文件可能后来才有项目名，前面的用量也要跟着归过去。
  for (const { row, tool, model, project, session } of used) {
    const cells = [dayNumber(row.day) - offset, tool, model, session < 0 ? project : sessions.list[session].project, session];
    const id = cells.join();
    const sum = merged.get(id) ?? merged.set(id, [...cells, 0, 0, 0, 0, 0, 0]).get(id);
    [row.input, row.output, row.cacheRead, row.cacheWrite, row.cost, row.messages].forEach((n, i) => { sum[5 + i] += n; });
  }

  const hours = new Map();
  for (const row of base ? store.hours() : []) {
    const cells = [dayNumber(row.day) - offset, row.hour, tools.at(row.client)];
    const sum = hours.get(cells.join()) ?? hours.set(cells.join(), [...cells, 0, 0]).get(cells.join());
    sum[3] += row.tokens;
    sum[4] += row.cost;
  }

  const names = nameProjects(projects.list);
  return {
    base, now, zone,
    syncedAt: Number(store.getMeta('syncedAt')) || null,
    tools: tools.list,
    models: models.list.map(({ name, forms }) => ({ name, forms: [...forms] })),
    projects: projects.list.map((p, i) => ({ ...names[i], path: p.path, forms: p.forms.size })),
    // 文件名以开始时间开头，排在最前面的就是会话最早的那个。
    sessions: sessions.list.map(({ parent, logs, ...session }, k) => { const [id, ...parts] = [...logs].sort(); return { id, ...session, parts, root: rootOf(sessions, k) }; }),
    rows: [...merged.values()],
    hours: [...hours.values()]
  };
}
