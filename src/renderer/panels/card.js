import { t } from '../../shared/i18n/index.js';
import { iconName, toolName } from '../../shared/tools.js';
import { bands } from '../charts/strata.js';
import { COL, costOf, groupBy, tokensOf, total } from '../data.js';
import { dollars, esc, isoDate, percent, tokens, two } from '../format.js';
import { calendarDays, strataSeries, streaks } from '../grids.js';
import { payback } from '../plans.js';
import { collectSessions } from './lists.js';

const [W, H, M] = [1080, 1350, 72];
const [BAND_TOP, BAND_BASE] = [450, 850];
const TEXT = "'Segoe UI Variable Text','Segoe UI','Microsoft YaHei UI','PingFang SC',system-ui,sans-serif";
const NUMBER = `Bahnschrift,'DIN Alternate',${TEXT}`;

/** 选中时间里各个钟点的用量：[钟点, 工具, token]。小时数据没有模型和项目，筛了它们就返回空，免得把全部用量当成筛选后的。 */
function hourly(data, { from, to, filters }) {
  if (filters.model !== null || filters.project !== null) return [];
  const only = filters.tool === null ? null : data.find('tool', filters.tool);
  return data.hours.filter(([day, , tool, v]) => v > 0 && day >= from && day <= to && (only === null || only === tool)).map(([, hour, tool, v]) => [hour, tool, v]);
}

/** 战报上的数字。只有总数和工具，不含项目名、会话标题和提问，发出去不会带上隐私。 */
export function cardFacts(data, state, plans, withCost) {
  const own = { ...state, metric: 'tokens', by: 'tool' };
  const rows = data.rowsIn(state.from, state.to, state.filters);
  const sum = total(rows, tokensOf);
  const days = calendarDays(data, own);
  const [busiest] = [...groupBy(hourly(data, state), 0, ([, , v]) => v)].sort((a, b) => b[1] - a[1]);
  const back = withCost ? payback(data, state, plans) : null;
  return {
    sum, days: [...days.values()].filter(Boolean).length, sessions: collectSessions(data, own).length,
    tools: [...groupBy(rows, COL.tool, tokensOf)].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => ({ id: data.tools[k].id, color: data.color('tool', k), share: v / sum })),
    facts: [
      // 只有一天时，连续天数和最高一天都是废话，换成消息数。
      ...(state.from === state.to ? [[t('fact.messages'), total(rows, (r) => r[COL.messages]).toLocaleString('en-US')]]
        : [[t('card.streak'), t('fact.days', streaks(data, own).best)], [t('card.peak'), tokens(Math.max(0, ...days.values()))]]),
      ...(busiest ? [[t('card.hour'), `${two(busiest[0])}:00`]] : []),
      ...(withCost ? [[t('card.cost'), dollars(total(rows, costOf))]] : []),
      ...(back ? [[t('card.payback'), t('card.times', back.times.toFixed(1))]] : [])
    ]
  };
}

/** 8 天以上画成地层，再短就一天一根柱子，只有一天时尽量一小时一根。 */
function picture(data, state) {
  const own = { ...state, metric: 'tokens', by: 'tool' };
  const n = state.to - state.from + 1;
  const scale = (max) => (v) => BAND_BASE - (v / max) * (BAND_BASE - BAND_TOP);
  const layers = n >= 8 ? strataSeries(data, own) : [];
  if (layers.length) {
    const y = scale(Math.max(...layers[0].values.map((_, i) => layers.reduce((sum, { values }) => sum + values[i], 0))));
    // 两头伸到画面外一点，描边才不会在边上露出一条线。
    return bands(layers, (i) => (i * (W + 8)) / (n - 1) - 4, y).map((d, j) => `<path fill="${data.color('tool', layers[j].key)}" d="${d}"/>`).join('');
  }
  const hours = n === 1 ? hourly(data, state) : [];
  const cells = hours.length ? hours : data.rowsIn(state.from, state.to, state.filters).map((r) => [r[COL.day] - state.from, r[COL.tool], tokensOf(r)]);
  const bins = Array.from({ length: hours.length ? 24 : n }, () => new Map());
  for (const [i, tool, v] of cells) bins[i].set(data.series('tool', tool), (bins[i].get(data.series('tool', tool)) ?? 0) + v);
  const y = scale(Math.max(1, ...bins.map((bin) => [...bin.values()].reduce((a, b) => a + b, 0))));
  const step = (W - M * 2) / bins.length;
  const width = Math.min(120, step * 0.76);
  return bins.map((bin, i) => {
    let sum = 0;
    return data.seriesOrder('tool').filter((k) => bin.has(k)).map((k) => {
      const [bottom, top] = [y(sum), y(sum += bin.get(k))];
      return `<rect x="${M + i * step + (step - width) / 2}" y="${top}" width="${width}" height="${bottom - top}" fill="${data.color('tool', k)}"/>`;
    }).join('');
  }).join('');
}

/** 拼成一张独立的 SVG。单独成图后读不到页面的样式，所以颜色先换成实际的值，图标由调用的地方转成内嵌数据传进来。 */
export function cardSvg({ data, state, status }, { withCost = false, icons, logo, colorOf }) {
  const { sum, days, sessions, tools, facts } = cardFacts(data, state, status.settings.plans ?? {}, withCost);
  const [from, to] = [data.date(state.from), data.date(state.to)];
  const period = state.from === state.to ? t('date.full', from) : t('date.between', t('date.long', from), t('date.long', to));
  const text = (x, y, size, body, { font = TEXT, fill = '--ink', anchor = 'start', weight = 400 } = {}) => `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="var(${fill})" text-anchor="${anchor}">${body}</text>`;
  const bar = 380;
  const rows = tools.map(({ id, color, share }, i) => {
    const y = 940 + i * 66;
    return `${icons[id] ? `<image href="${icons[id]}" x="${M}" y="${y - 34}" width="48" height="48"/>` : `<rect x="${M + 12}" y="${y - 22}" width="24" height="24" rx="6" fill="${color}"/>`}
      ${text(M + 66, y, 32, esc(toolName(id)))}<rect x="${W - M - 110 - bar}" y="${y - 18}" width="${Math.max(14, (bar * share) / tools[0].share)}" height="14" rx="7" fill="${color}"/>${text(W - M, y, 34, esc(percent(share)), { font: NUMBER, anchor: 'end' })}`;
  });
  const columns = facts.map(([name, value], i) => {
    const x = M + (i * (W - M * 2)) / Math.max(3, facts.length);
    return text(x, 1262, 46, esc(value), { font: NUMBER }) + text(x, 1300, 24, esc(name), { fill: '--ink-2' });
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="var(--bg)"/>
    <svg x="${M}" y="66" width="44" height="44" viewBox="30 28 196 200">${logo}</svg>${text(M + 58, 102, 36, 'TokStrata', { font: NUMBER, weight: 600 })}${text(W - M, 100, 28, esc(period), { fill: '--ink-2', anchor: 'end' })}
    ${text(M - 8, 318, 200, `${tokens(sum)}<tspan dx="20" font-family="${TEXT}" font-size="36" fill="var(--ink-2)">${t('unit.tokens')}</tspan>`, { font: NUMBER })}${text(M, 384, 32, esc(t('card.lead', days, sessions)), { fill: '--ink-2' })}
    <g stroke="var(--bg)" stroke-width="3" stroke-linejoin="round">${picture(data, state)}</g>
    ${rows.join('')}<path d="M${M} 1200H${W - M}" stroke="var(--line)" stroke-width="2"/>${columns.join('')}</svg>`.replace(/var\((--[\w-]+)\)/g, (_, name) => colorOf(name));
}

const readAsUrl = (blob) => new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(blob); });

async function toPng(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = new OffscreenCanvas(W, H);
  canvas.getContext('2d').drawImage(image, 0, 0);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

export async function openCard(dialog, view, bridge) {
  const { data, state, status } = view;
  const { tools } = cardFacts(data, state, {}, false);
  const files = status.settings.icons ? tools.map(({ id }) => id).filter(iconName) : [];
  const icons = Object.fromEntries(await Promise.all(files.map(async (id) => [id, await readAsUrl(await (await fetch(`icons/${iconName(id)}.png`)).blob())])));
  const style = getComputedStyle(document.documentElement);
  const logo = document.querySelector('header h1 svg').innerHTML;
  const url = (withCost) => `data:image/svg+xml,${encodeURIComponent(cardSvg(view, { withCost, icons, logo, colorOf: (name) => style.getPropertyValue(name).trim() }))}`;

  dialog.className = 'card';
  dialog.innerHTML = `<div class="top"><h2>${t('card.title')}</h2><button class="act" data-close>${t('action.close')}</button><p>${t('card.note')}</p></div>
    <div class="body"><img class="preview" alt="${t('card.title')}">
    <label class="field"><span>${t('card.withCost')}</span><input type="checkbox"></label>
    <div class="buttons"><button class="act line" data-save>${t('card.save')}</button><button class="act line" data-copy>${t('card.copy')}</button><span class="dim" role="status"></span></div></div>`;
  const [preview, box, done] = ['.preview', 'input', '[role="status"]'].map((selector) => dialog.querySelector(selector));
  preview.src = url();
  // 这个开关只管这张图，不是程序设置，不要让它冒泡上去被存起来。
  box.addEventListener('change', (event) => { event.stopPropagation(); preview.src = url(box.checked); done.textContent = ''; });
  const act = (selector, run, success) => dialog.querySelector(selector).addEventListener('click', async () => {
    done.textContent = '';
    // 在对话框里点了取消时返回 null，什么都不用说。
    try { if (await run(await toPng(preview.src)) !== null) done.textContent = t(success); } catch { done.textContent = t('card.failed'); }
  });
  act('[data-save]', (png) => bridge.saveImage(`tokstrata-${isoDate(data.date(state.from))}-${isoDate(data.date(state.to))}.png`, png), 'card.saved');
  act('[data-copy]', (png) => bridge.copyImage(png), 'card.copied');
  if (!dialog.open) dialog.showModal();
}
