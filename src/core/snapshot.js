import { systemZone } from '../shared/zone.js';
import { toolName } from '../shared/tools.js';
import { modelId, nameProjects, projectOf, toolId } from './normalize.js';

function indexer(create) {
  const map = new Map();
  const list = [];
  return { list, at(key, value) { if (!map.has(key)) { map.set(key, list.length); list.push(create(key, value)); } return map.get(key); } };
}

const dayNumber = (day) => Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 86_400_000;

/**
 * 给界面用的紧凑数据。rows 每行依次是：
 * 日期序号、工具、模型、项目、会话（没有明细时为 -1）、新输入、输出、缓存读取、缓存写入、费用、消息数。
 */
export function buildSnapshot(store, { now = Date.now(), home, zone = systemZone() } = {}) {
  const usage = store.usage();
  const base = usage[0]?.day ?? null;
  const tools = indexer((id) => ({ id, name: toolName(id) }));
  const models = indexer((id) => id);
  const projects = indexer((key) => ({ key, path: '', forms: new Set() }));
  const sessions = indexer((key, value) => value);
  const offset = base ? dayNumber(base) : 0;
  const merged = new Map();

  for (const row of usage) {
    const tool = tools.at(toolId(row.client));
    const { key, path } = projectOf(row.project, home);
    const project = projects.at(key);
    const entry = projects.list[project];
    if (row.project && path) { entry.path ||= path; entry.forms.add(row.project); }
    const session = row.session
      ? sessions.at(`${tool}/${row.session}`, { id: row.session, title: row.title ?? '', tool, project })
      : -1;
    if (session >= 0 && key && !projects.list[sessions.list[session].project].key) sessions.list[session].project = project;
    const cells = [dayNumber(row.day) - offset, tool, models.at(modelId(row.model)), session < 0 ? project : sessions.list[session].project, session];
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
    models: models.list,
    projects: projects.list.map((p, i) => ({ ...names[i], path: p.path, forms: p.forms.size })),
    sessions: sessions.list,
    rows: [...merged.values()],
    hours: [...hours.values()]
  };
}
