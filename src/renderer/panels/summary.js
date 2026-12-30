import { t } from '../../shared/i18n/index.js';
import { COL, costOf, groupBy, total, tokensOf, valueOf } from '../data.js';
import { DAY, dollars, percent, tokens } from '../format.js';
import { payback } from '../plans.js';
import { collectSessions } from './lists.js';
import { pairs, PARTS, shareBar } from './parts.js';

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
  // 1 号当天样本太少，乘出来的数没有意义。
  if (elapsed < 1) return '';
  return `<br>${t('summary.forecast', format((current / elapsed) * (data.monthStart(1) - first)))}`;
}

/** 选的时间到今天为止时，单独说今天用了多少。今天还没过完，只在超过平时一整天时才说倍数。 */
function todayLine({ data, state, format }, rows) {
  if (state.to !== data.today || state.from === state.to) return '';
  const byDay = groupBy(rows, COL.day, valueOf(state.metric));
  const used = byDay.get(data.today) ?? 0;
  byDay.delete(data.today);
  const usual = byDay.size ? [...byDay.values()].reduce((a, b) => a + b, 0) / byDay.size : 0;
  return `<p>${t('summary.today', format(used), usual && used / usual >= 1.05 ? (used / usual).toFixed(1) : '')}</p>`;
}

export function drawSummary(el, view) {
  const { data, state, status, format } = view;
  const rows = data.rowsIn(state.from, state.to, state.filters);
  const current = total(rows, valueOf(state.metric));
  const allTokens = total(rows, tokensOf);
  const cost = total(rows, costOf);
  const activeDays = new Set(rows.map((r) => r[COL.day])).size;
  const parts = PARTS.map(({ field, name, color }) => [name, total(rows, (r) => r[COL[field]]), color]);
  const lead = state.metric === 'cost' ? t('summary.tokens', tokens(allTokens)) : t('summary.cost', dollars(cost));
  const back = payback(data, state, status.settings.plans ?? {});

  el.innerHTML = `<div class="big"><span class="num">${format(current)}</span><span class="dim">${t(`unit.${state.metric}`)}</span></div>
    <p>${t('summary.sentence', lead, comparison(view, current))}${monthForecast(view, current)}</p>${todayLine(view, rows)}
    ${shareBar(parts.map(([, value, color]) => [color, value]))}
    ${pairs(parts.map(([name, value, color]) => [name, tokens(value), color]))}
    ${pairs([
      [t('fact.messages'), total(rows, (r) => r[COL.messages]).toLocaleString('en-US')],
      [t('fact.sessions'), collectSessions(data, state).length.toLocaleString('en-US')],
      [t('fact.active'), t('fact.days', activeDays)],
      [t('fact.average'), format(activeDays ? current / activeDays : 0)],
      [t('fact.cache'), allTokens ? percent(parts[0][1] / allTokens) : '0%'],
      [t('fact.price'), dollars(allTokens ? (cost / allTokens) * 1e6 : 0)]
    ])}
    ${back ? `<p class="back" data-tip="${t('payback.note')}">${t('payback.sentence', dollars(back.fee), dollars(back.cost), back.times.toFixed(1))}</p>` : ''}`;
}
