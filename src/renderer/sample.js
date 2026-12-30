// 示例数据：在普通浏览器里打开界面时使用，截图和演示都用它，不含任何真实用量。
import { resolveLanguage } from '../shared/i18n/index.js';
import { isZone, systemZone, wallTime, zoneDay } from '../shared/zone.js';

const DAY = 86_400_000;
const HOUR = DAY / 24;
const TOOLS = [['antigravity', 'Antigravity'], ['claude', 'Claude Code'], ['codex', 'Codex'], ['workbuddy', 'WorkBuddy'], ['cursor', 'Cursor']];
/** [显示的名字, 工具, 出现的机会, 合并进来的其他写法] */
const MODELS = [
  ['gemini-4-neon', 0, 3, ['gemini-4-neon-high', 'gemini-4-neon-low']], ['gemini-4-helium', 0, 2, ['gemini-4-helium-tiered']], ['claude-opus-5-6', 1, 5], ['claude-sonnet-5-6', 1, 2],
  ['gpt-6.1-sol', 2, 4], ['hy4-flash-free', 3, 1], ['auto', 4, 1]
];
const PROJECTS = ['weather-app', 'blog', 'api-server', 'photo-sorter', 'docs-site', 'game-jam'];
const TOPICS = {
  'zh-CN': ['修复登录跳转', '整理测试用例', '接入天气接口', '重构缓存层', '写部署说明', '排查内存泄漏', '调整首页布局', '升级依赖', '加深色模式', '优化图片加载', '补接口文档', '拆分订单模块'],
  en: ['Fix login redirect', 'Clean up test cases', 'Add weather API', 'Refactor cache layer', 'Write deploy guide', 'Track down memory leak', 'Rework home page layout', 'Upgrade dependencies', 'Add dark mode', 'Speed up image loading', 'Document the API', 'Split the order module']
};
const PROMPTS = {
  'zh-CN': ['先看一下现在是怎么实现的', '按这个思路改，先写测试', '测试没过，看看原因', '边界情况也处理一下', '再跑一遍完整测试', '把刚才的改动整理成一次提交', '这里的命名改得清楚一点', '页面在窄屏上会溢出，修一下'],
  en: ['Show me how this works today', 'Go with that approach, tests first', 'A test is failing, find out why', 'Handle the edge cases too', 'Run the full test suite again', 'Tidy these changes into one commit', 'Make the naming here clearer', 'The page overflows on narrow screens, fix it']
};
const AGENTS = ['Hooke', 'Curie', 'Noether', 'Turing'];
const STEPS = ['Read', 'Edit', 'Bash', 'Grep', 'Write'];
/** 示例里能看每一轮的工具，和真实程序一致。 */
const WITH_TURNS = ['antigravity', 'claude', 'codex'];

function random(seed) {
  let x = seed;
  return () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; };
}

function pickModel(roll) {
  let left = roll * MODELS.reduce((sum, model) => sum + model[2], 0);
  return MODELS.findIndex((model) => (left -= model[2]) < 0);
}

export function sampleSnapshot(now = Date.now(), days = 210, zone = systemZone(), language = 'zh-CN') {
  const next = random(20261223);
  const topics = TOPICS[language];
  const sessions = [];
  const rows = [];
  const hours = [];
  const today = new Date(wallTime(now, zone));
  const spend = (day, tool, model, project, session, size, price) => {
    const cells = [size * 0.045, size * 0.009, size * 0.916, size * 0.03].map(Math.round);
    const cost = tool === 3 ? 0 : size * price;
    rows.push([day, tool, model, project, session, ...cells, cost, 5 + Math.floor(next() * 120)]);
    const hour = day === days - 1 ? Math.floor(next() * (today.getUTCHours() + 1)) : [9, 10, 11, 14, 15, 16, 17, 20, 21, 22][Math.floor(next() * 10)];
    hours.push([day, hour, tool, Math.round(size), cost]);
  };
  for (let day = 0; day < days; day++) {
    // 今天一定有用量；周末少一些，这样作息和日历图才有规律可看。
    const weekend = [0, 6].includes(new Date(+today - (days - 1 - day) * DAY).getUTCDay());
    if (day < days - 1 && next() < (weekend ? 0.45 : 0.08)) continue;
    const growth = (0.35 + (day / days) * 1.1) * (weekend ? 0.6 : 1);
    for (let i = 0, n = 2 + Math.floor(next() * 4); i < n; i++) {
      const model = pickModel(next());
      const tool = MODELS[model][1];
      const project = Math.floor(next() * next() * PROJECTS.length);
      const session = sessions.push({ id: `sample-${sessions.length}`, parts: [], title: topics[Math.floor(next() * topics.length)], tool, project, root: -1 }) - 1;
      const size = growth * (0.15 + next()) * 1.9e7;
      const price = [4.2e-7, 7.5e-7, 3.4e-7, 0, 5e-7][tool];
      spend(day, tool, model, project, session, size, price);
      if (tool === 2 && next() < 0.5) {
        for (let a = 0; a < 1 + Math.floor(next() * 3); a++) {
          const agent = sessions.push({ id: `sample-${sessions.length}`, parts: [], title: AGENTS[a], tool, project, root: session }) - 1;
          spend(day, tool, model, project, agent, size * (0.1 + next() * 0.2), price);
        }
      }
    }
  }
  return {
    base: new Date(Date.parse(`${zoneDay(now, zone)}T00:00Z`) - (days - 1) * DAY).toISOString().slice(0, 10), now, zone, syncedAt: now,
    tools: TOOLS.map(([id, name]) => ({ id, name })), models: MODELS.map(([name, , , forms = []]) => ({ name, forms: [name, ...forms] })),
    projects: PROJECTS.map((name) => ({ kind: null, name, path: `D:/code/${name}`, forms: 1 })), sessions, rows, hours
  };
}

/** 把会话总量（包括子代理的）随机拆成若干轮，加起来正好等于总量。 */
export function sampleTurns(snapshot, tool, ids, language = 'zh-CN') {
  if (!WITH_TURNS.includes(tool)) return { status: 'unsupported', turns: [] };
  const family = ids.map((id) => snapshot.sessions.findIndex((session) => session.id === id));
  const [k] = family;
  const rows = snapshot.rows.filter((row) => family.includes(row[4]));
  const next = random(k * 7919 + 17);
  const n = 6 + Math.floor(next() * 18);
  // 越往后上下文越长，中间压缩一次，和真实会话的样子接近。
  const weights = Array.from({ length: n }, (_, i) => (0.25 + next()) * (1 + ((i % Math.ceil(n * 0.6)) / n) * 3));
  const all = weights.reduce((a, b) => a + b, 0);
  const totals = { input: 5, output: 6, cacheRead: 7, cacheWrite: 8 };
  let at = Date.parse(`${snapshot.base}T00:00Z`) + rows[0][0] * DAY + 18 * HOUR;
  const turns = weights.map((weight, i) => {
    const start = at;
    const took = (1 + next() * 9) * 60_000;
    at += took + next() * 15 * 60_000;
    const tools = STEPS.slice(0, 2 + Math.floor(next() * 4)).map((name) => [name, 1 + Math.floor(next() * 14)]).sort((a, b) => b[1] - a[1]);
    return { at: start, end: start + took, prompt: PROMPTS[language][(i + k) % PROMPTS[language].length], replies: 2 + Math.floor(next() * 20), models: [snapshot.models[rows[0][2]].name], tools, weight: weight / all };
  });
  for (const [field, column] of Object.entries(totals)) {
    const total = rows.reduce((sum, row) => sum + row[column], 0);
    let left = total;
    turns.forEach((turn, i) => { turn[field] = i === n - 1 ? left : Math.min(left, Math.round(total * turn.weight)); left -= turn[field]; });
  }
  return { status: 'ok', turns: turns.map(({ weight, ...turn }) => turn) };
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/** 和 preload 暴露的接口形状一致，界面代码不用区分环境。网址后面加 ?language=en&theme=light&skin=core 可以指定显示方式。 */
export function sampleBridge() {
  const now = Date.now();
  const limit = (tool, kind, used, left, group = null) => {
    const end = now + left;
    return { id: [tool, group, kind].filter(Boolean).join('-'), tool, kind, group, used, start: end - (kind === '5h' ? DAY / 4.8 : DAY * 7), end };
  };
  const query = new URLSearchParams(location.search);
  let settings = {
    language: query.get('language') ?? 'system', zone: 'system', theme: query.get('theme') ?? 'system', skin: query.get('skin') ?? 'slate', icons: query.get('icons') !== 'off', refreshMinutes: 5, background: true,
    claudeQuota: true, antigravityQuota: true, alerts: true, modelRules: '', plans: { claude: 100, codex: 20, antigravity: 20 }
  };
  const zone = () => (isZone(settings.zone) ? settings.zone : systemZone());
  const language = () => resolveLanguage(settings.language, navigator.language);
  const snapshot = () => sampleSnapshot(now, 210, zone(), language());
  const status = () => ({
    settings, language: language(), zone: zone(), systemZone: systemZone(), busy: false, error: null, progress: { done: 0, total: 0 }, dataDir: 'C:\\Users\\me\\AppData\\Roaming\\TokStrata', version: 'demo',
    quotas: {
      claude: { status: 'ok', estimate: null, windows: [limit('claude', '5h', 71, 2.2 * HOUR), limit('claude', '7d', 37, DAY * 2.6)] },
      antigravity: { status: 'ok', asOf: now, windows: [limit('antigravity', '5h', 20, 1.3 * HOUR, 'gemini'), limit('antigravity', '7d', 21, DAY * 3.5, 'gemini')] },
      codex: { asOf: now, windows: [limit('codex', '5h', 11, 3.4 * HOUR), limit('codex', '7d', 63, DAY * 1.2)] }
    }
  });
  return {
    platform: 'web',
    snapshot: async () => snapshot(),
    status: async () => status(),
    refresh: async () => {},
    turns: async (tool, ids) => sampleTurns(snapshot(), tool, ids, language()),
    openUsagePage: async () => {},
    openDataFolder: async () => {},
    importData: async () => ({ days: 0, others: 0, caches: 0 }),
    settings: async (patch) => { settings = { ...settings, ...patch }; return status(); },
    exportCsv: async (name, text) => download(name, new Blob([text], { type: 'text/csv' })),
    saveImage: async (name, bytes) => download(name, new Blob([bytes], { type: 'image/png' })),
    copyImage: (bytes) => navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]),
    onChanged() {},
    onStatus() {}
  };
}
