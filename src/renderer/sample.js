// 示例数据：在普通浏览器里打开界面时使用，截图和演示都用它，不含任何真实用量。
import { resolveLanguage } from '../shared/i18n/index.js';
import { isZone, systemZone, wallTime, zoneDay } from '../shared/zone.js';

const DAY = 86_400_000;
const HOUR = DAY / 24;
const TOOLS = [['antigravity', 'Antigravity'], ['claude', 'Claude Code'], ['codex', 'Codex'], ['workbuddy', 'WorkBuddy'], ['cursor', 'Cursor']];
const MODELS = [['gemini-4-neon', 0], ['gemini-4-helium', 0], ['claude-opus-5-6', 1], ['claude-sonnet-5-6', 1], ['gpt-6.1-sol', 2], ['hy4-flash-free', 3], ['auto', 4]];
const PROJECTS = ['weather-app', 'blog', 'api-server', 'photo-sorter', 'docs-site', 'game-jam'];
const TOPICS = ['修复登录跳转', '整理测试用例', '接入天气接口', '重构缓存层', '写部署说明', '排查内存泄漏', '调整首页布局', '升级依赖'];

function random(seed) {
  let x = seed;
  return () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; };
}

export function sampleSnapshot(now = Date.now(), days = 210, zone = systemZone()) {
  const next = random(20261223);
  const sessions = [];
  const rows = [];
  const hours = [];
  for (let day = 0; day < days; day++) {
    if (next() < 0.12) continue;
    const growth = 0.3 + (day / days) * 1.2;
    for (let i = 0, n = 1 + Math.floor(next() * 4); i < n; i++) {
      const model = Math.floor(next() * MODELS.length);
      const tool = MODELS[model][1];
      const project = Math.floor(next() * next() * PROJECTS.length);
      const session = sessions.push({ id: `sample-${sessions.length}`, title: `${TOPICS[Math.floor(next() * TOPICS.length)]}（${PROJECTS[project]}）`, tool, project }) - 1;
      const size = growth * next() * 3e7;
      const cells = [size * 0.05, size * 0.008, size * 0.91, size * 0.032].map(Math.round);
      const cost = tool === 3 ? 0 : size * 6e-7;
      rows.push([day, tool, model, project, session, ...cells, cost, 5 + Math.floor(next() * 120)]);
      hours.push([day, day === days - 1 ? Math.floor(next() * (new Date(wallTime(now, zone)).getUTCHours() + 1)) : (9 + Math.floor(next() * 14)) % 24, tool, Math.round(size), cost]);
    }
  }
  return {
    base: new Date(Date.parse(`${zoneDay(now, zone)}T00:00Z`) - (days - 1) * DAY).toISOString().slice(0, 10), now, zone, syncedAt: now,
    tools: TOOLS.map(([id, name]) => ({ id, name })), models: MODELS.map(([name]) => name),
    projects: PROJECTS.map((name) => ({ kind: null, name, path: `D:/code/${name}`, forms: 1 })), sessions, rows, hours
  };
}

/** 和 preload 暴露的接口形状一致，界面代码不用区分环境。 */
export function sampleBridge() {
  const now = Date.now();
  const limit = (tool, kind, used, left, group = null) => {
    const end = now + left;
    return { id: [tool, group, kind].filter(Boolean).join('-'), tool, kind, group, used, start: end - (kind === '5h' ? DAY / 4.8 : DAY * 7), end };
  };
  const zone = () => (isZone(settings.zone) ? settings.zone : systemZone());
  let settings = { language: 'system', zone: 'system', theme: 'system', refreshMinutes: 5, claudeQuota: true, antigravityQuota: true, alerts: true };
  const status = () => ({
    settings, language: resolveLanguage(settings.language, navigator.language), zone: zone(), systemZone: systemZone(), busy: false, error: null, progress: { done: 0, total: 0 },
    quotas: {
      claude: { status: 'ok', estimate: null, windows: [limit('claude', '5h', 42, 2.2 * HOUR), limit('claude', '7d', 37, DAY * 2.6)] },
      antigravity: { status: 'ok', asOf: now, windows: [limit('antigravity', '5h', 20, 1.3 * HOUR, 'gemini'), limit('antigravity', '7d', 21, DAY * 3.5, 'gemini')] },
      codex: { asOf: now, windows: [limit('codex', '5h', 11, 3.4 * HOUR), limit('codex', '7d', 63, DAY * 1.2)] }
    }
  });
  return {
    platform: 'web',
    snapshot: async () => sampleSnapshot(now, 210, zone()),
    status: async () => status(),
    refresh: async () => {},
    openUsagePage: async () => {},
    settings: async (patch) => { settings = { ...settings, ...patch }; return status(); },
    exportCsv: async (name, text) => {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
      Object.assign(document.createElement('a'), { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return name;
    },
    onChanged() {},
    onStatus() {}
  };
}
