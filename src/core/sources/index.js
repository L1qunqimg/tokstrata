import { toolId } from '../normalize.js';
import { antigravitySessions } from './antigravity.js';
import { claudeSessions } from './claude.js';
import { codexSessions } from './codex.js';
import { workbuddySessions } from './workbuddy.js';

/** 新增一个工具的标题和项目来源：写一个同样签名的函数，在这里登记。 */
const READERS = { claude: claudeSessions, codex: codexSessions, antigravity: antigravitySessions, workbuddy: workbuddySessions };

const tidy = (title) => String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 96);

export function describeSessions(sessions, options) {
  const groups = Map.groupBy(sessions, (s) => toolId(s.client));
  const result = [];
  for (const [tool, list] of groups) {
    const read = READERS[tool];
    let rows = [];
    try { rows = read ? read([...new Set(list.map((s) => s.id))], options) : []; } catch { rows = []; }
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const { client, id } of list) {
      const row = byId.get(id);
      result.push({ client, id, title: tidy(row?.title), project: row?.project ?? '', parent: row?.parent ?? '' });
    }
  }
  return result;
}
