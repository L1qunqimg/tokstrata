import { t } from '../shared/i18n/index.js';
import { systemZone, wallTime } from '../shared/zone.js';
import { DAY } from './format.js';

export const COL = { day: 0, tool: 1, model: 2, project: 3, session: 4, input: 5, output: 6, cacheRead: 7, cacheWrite: 8, cost: 9, messages: 10 };
export const DIMS = ['tool', 'model', 'project'];

const TOOL_COLORS = ['antigravity', 'claude', 'workbuddy', 'codex'];
const SERIES_COLORS = ['--s1', '--s2', '--s3', '--s4'];

export const tokensOf = (r) => r[COL.input] + r[COL.output] + r[COL.cacheRead] + r[COL.cacheWrite];
export const costOf = (r) => r[COL.cost];
export const valueOf = (metric) => (metric === 'cost' ? costOf : tokensOf);
export const total = (rows, value) => rows.reduce((sum, r) => sum + value(r), 0);

export function groupBy(rows, column, value) {
  const result = new Map();
  for (const r of rows) result.set(r[column], (result.get(r[column]) ?? 0) + value(r));
  return result;
}

/** 对快照的只读封装：日期换算、筛选、名称和颜色都从这里取。日期都是墙上时间，见 shared/zone.js。 */
export class Data {
  constructor(snapshot) {
    Object.assign(this, snapshot);
    this.zone = snapshot.zone ?? systemZone();
    this.now = this.wall(snapshot.now);
    this.start = new Date(snapshot.base ? Date.parse(`${snapshot.base}T00:00Z`) : Math.floor(this.now / DAY) * DAY);
    this.today = this.indexOf(this.now);
    this.focus(0, this.today);
  }

  /** 真实时刻换成所选时区的墙上时间。 */
  wall(time) { return new Date(wallTime(time, this.zone)); }
  date(index) { return new Date(+this.start + index * DAY); }
  indexOf(date) { return Math.floor((date - this.start) / DAY); }
  /** 本月为 0，上月为 -1；返回那个月 1 号的序号。 */
  monthStart(offset = 0) { return this.indexOf(new Date(Date.UTC(this.now.getUTCFullYear(), this.now.getUTCMonth() + offset, 1))); }

  /** 模型和项目取这段时间的前四名配色。只看时间、不看筛选，所以点筛选时颜色不会变。 */
  focus(from, to) {
    const rows = this.rows.filter((r) => r[0] >= from && r[0] <= to);
    this.top = { model: this.#leaders('model', rows), project: this.#leaders('project', rows) };
  }

  #leaders(dim, rows) {
    return [...groupBy(rows, COL[dim], tokensOf)]
      .filter(([k]) => dim !== 'project' || !this.projects[k].kind)
      .sort((a, b) => b[1] - a[1]).slice(0, SERIES_COLORS.length).map(([k]) => k);
  }

  name(dim, k) {
    if (dim === 'tool') return this.tools[k].name;
    if (dim === 'model') return this.models[k].name;
    const { kind, name } = this.projects[k];
    return kind ? t(`project.${kind}`) : name;
  }

  title(k) { return this.sessions[k].title || t('session.unnamed', this.sessions[k].id.slice(-8)); }

  /** 会话自己，加上它派出去的子代理。 */
  family(k) { return [k, ...this.sessions.flatMap(({ root }, i) => (root === k ? [i] : []))]; }

  /** 读逐轮明细要用的日志编号：自己的在最前面，后面是续写的文件和子代理。 */
  logs(k) { return this.family(k).flatMap((i) => [this.sessions[i].id, ...this.sessions[i].parts]); }

  /** 每次刷新后序号会变，筛选条件用这个稳定的键保存；它和界面语言无关。 */
  key(dim, k) {
    if (dim === 'tool') return this.tools[k].id;
    if (dim === 'model') return this.models[k].name;
    return this.projects[k].kind ?? this.projects[k].path;
  }

  find(dim, key) { return { tool: this.tools, model: this.models, project: this.projects }[dim].findIndex((_, k) => this.key(dim, k) === key); }

  rowsIn(from, to, filters, except) {
    const checks = DIMS.filter((d) => d !== except && filters[d] !== null).map((d) => [COL[d], this.find(d, filters[d])]);
    return this.rows.filter((r) => r[0] >= from && r[0] <= to && checks.every(([column, k]) => r[column] === k));
  }

  /** 没有固定颜色的都归到 -1，画图时合成“其他”。 */
  series(dim, k) {
    const known = dim === 'tool' ? TOOL_COLORS.includes(this.tools[k].id) : this.top[dim].includes(k);
    return known ? k : -1;
  }

  seriesOrder(dim) {
    const known = dim === 'tool' ? TOOL_COLORS.map((id) => this.tools.findIndex((tool) => tool.id === id)).filter((k) => k >= 0) : this.top[dim];
    return [...known, -1];
  }

  seriesName(dim, k) { return k === -1 ? t(`other.${dim}`) : this.name(dim, k); }

  color(dim, k) {
    if (k === -1 || this.series(dim, k) === -1) return 'var(--other)';
    return dim === 'tool' ? `var(--${this.tools[k].id})` : `var(${SERIES_COLORS[this.top[dim].indexOf(k)]})`;
  }
}
