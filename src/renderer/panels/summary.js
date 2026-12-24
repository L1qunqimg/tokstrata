import { t } from '../../shared/i18n/index.js';
import { COL, costOf, total, tokensOf, valueOf } from '../data.js';
import { DAY, dollars, percent, tokens } from '../format.js';
import { quotaPanel } from './quota.js';

const PARTS = [['cacheRead', 100], ['cacheWrite', 62], ['input', 42], ['output', 26]];
const shade = (strength) => `color-mix(in srgb, var(--ink) ${strength}%, var(--bg))`;

function comparison({ data, state }, current) {
  const length = state.to - state.from + 1;
  if (state.from - length < 0) return '';
  const before = total(data.rowsIn(state.from - length, state.from - 1, state.filters), valueOf(state.metric));
  if (!before) return '';
  const ratio = current / before;
  const span = t('compare.span', length);
  const change = Math.round(Math.abs(ratio - 1) * 100);
  if (ratio >= 1.5) return t('compare.times', span, ratio.toFixed(1));
  if (!change) return t('compare.same', span);
  return t(ratio > 1 ? 'compare.more' : 'compare.less', span, change);
}

function monthForecast({ data, state, format }, current) {
  const first = data.monthStart();
  if (state.to !== data.today || state.from !== first || !current) return '';
  const elapsed = (data.now - data.date(first)) / DAY;
  return `<br>${t('summary.forecast', format((current / elapsed) * (data.monthStart(1) - first)))}`;
}

export function drawSummary(el, view) {
  const { data, state, status, format } = view;
  const rows = data.rowsIn(state.from, state.to, state.filters);
  const current = total(rows, valueOf(state.metric));
  const allTokens = total(rows, tokensOf);
  const cost = total(rows, costOf);
  const parts = PARTS.map(([field, strength]) => [t(`part.${field}`), total(rows, (r) => r[COL[field]]), shade(strength)]);
  const lead = state.metric === 'cost' ? t('summary.tokens', tokens(allTokens)) : t('summary.cost', dollars(cost));
  const facts = [
    [t('fact.messages'), total(rows, (r) => r[COL.messages]).toLocaleString('en-US')],
    [t('fact.active'), t('fact.days', new Set(rows.map((r) => r[COL.day])).size)],
    [t('fact.cache'), allTokens ? percent(parts[0][1] / allTokens) : '0%'],
    [t('fact.price'), dollars(allTokens ? (cost / allTokens) * 1e6 : 0)]
  ];

  el.innerHTML = `<div class="big"><span class="num">${format(current)}</span><span class="dim">${t(`unit.${state.metric}`)}</span></div>
    <p>${t('summary.sentence', lead, comparison(view, current))}${monthForecast(view, current)}</p>
    <div class="parts" aria-hidden="true">${parts.filter((p) => p[1]).map((p) => `<i style="--c:${p[2]};flex:${p[1]}"></i>`).join('')}</div>
    <div class="kv">
      ${parts.map(([name, n, color]) => `<div><span><i class="dot" style="--c:${color}"></i>${name}</span><span class="num">${tokens(n)}</span></div>`).join('')}
      ${facts.map(([name, text]) => `<div><span>${name}</span><span class="num">${text}</span></div>`).join('')}
    </div>
    ${quotaPanel(data, status.quotas)}`;
}
