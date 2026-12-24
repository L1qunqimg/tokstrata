import { LANGUAGES, t } from '../../shared/i18n/index.js';
import { allZones, offsetLabel } from '../../shared/zone.js';
import { column } from '../charts/plot.js';
import { COL, costOf, groupBy, tokensOf, total } from '../data.js';
import { dollars, esc, percent, tokens } from '../format.js';

const pairs = (list) => list.map(([name, text]) => `<div><span>${esc(name)}</span><span class="num">${text}</span></div>`).join('');

function dailyChart(data, days, tool) {
  const width = 396;
  const first = days[0][0];
  const last = days.at(-1)[0];
  const n = Math.max(7, last - first + 1);
  const step = width / n;
  const bar = Math.min(24, step * 0.7);
  const max = Math.max(...days.map((d) => d[1]));
  const bars = days.map(([day, v]) => {
    const x = (day - first) * step + (step - bar) / 2;
    const label = n <= 12 ? `<text class="num" x="${x + bar / 2}" y="106" text-anchor="middle">${t('date.short', data.date(day))}</text>` : '';
    return column(x, 90 - Math.max(2, (v / max) * 78), 90, bar, data.color('tool', tool), true) + label;
  });
  const ends = n > 12 ? `<text class="num" y="106">${t('date.short', data.date(first))}</text><text class="num" x="${width}" y="106" text-anchor="end">${t('date.short', data.date(last))}</text>` : '';
  return `<svg viewBox="0 0 ${width} 112" height="112" role="img" aria-label="${t('session.daily')}">${bars.join('')}<line class="grid" x2="${width}" y1="90" y2="90"/>${ends}</svg>`;
}

export function openSession(dialog, data, k) {
  const { tool, project } = data.sessions[k];
  const rows = data.rows.filter((r) => r[COL.session] === k);
  const sum = total(rows, tokensOf);
  const cost = total(rows, costOf);
  const days = [...groupBy(rows, COL.day, tokensOf)].sort((a, b) => a[0] - b[0]);
  const from = t('date.long', data.date(days[0][0]));
  const to = t('date.long', data.date(days.at(-1)[0]));
  const field = (name) => tokens(total(rows, (r) => r[COL[name]]));

  dialog.innerHTML = `<div class="top"><h2>${esc(data.title(k))}</h2><button class="act" data-close>${t('action.close')}</button></div>
    <p>${t('session.meta', esc(data.name('tool', tool)), esc(data.name('project', project)), from === to ? from : t('date.between', from, to))}</p>
    <div class="big"><span class="num">${tokens(sum)}</span><span class="dim">${t('unit.tokens')}</span></div>
    <p class="dim">${t('session.summary', cost ? dollars(cost) : '', total(rows, (r) => r[COL.messages]))}</p>
    <h3>${t('session.daily')}</h3>${dailyChart(data, days, tool)}
    <h3>${t('session.parts')}</h3><div class="kv">${pairs(['cacheRead', 'cacheWrite', 'input', 'output'].map((name) => [t(`part.${name}`), field(name)]))}</div>
    <h3>${t('session.models')}</h3><div class="kv one">${pairs([...groupBy(rows, COL.model, tokensOf)].sort((a, b) => b[1] - a[1]).map(([m, v]) => [data.models[m], t('session.share', tokens(v), percent(v / sum))]))}</div>`;
  dialog.showModal();
}

const COMMON_ZONES = ['Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'UTC'];

const option = (value, name, current) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(name)}</option>`;

function zoneOptions(current, systemZone) {
  const now = Date.now();
  const place = (zone) => zone.replaceAll('_', ' ');
  return `${option('system', `${t('settings.system')} (${place(systemZone)}, ${offsetLabel(now, systemZone)})`, current)}
    <optgroup label="${t('settings.zoneCommon')}">${COMMON_ZONES.map((zone) => option(zone, `${t(`zone.${zone}`)} (${offsetLabel(now, zone)})`, current)).join('')}</optgroup>
    <optgroup label="${t('settings.zoneAll')}">${allZones().filter((zone) => !COMMON_ZONES.includes(zone)).map((zone) => option(zone, `${place(zone)} (${offsetLabel(now, zone)})`, current)).join('')}</optgroup>`;
}

export function openSettings(dialog, { settings, systemZone }) {
  const system = [['system', t('settings.system')]];
  const field = (name, key, body) => `<label class="field"><span>${t(`settings.${key}`)}${name}</span>${body}</label>`;
  const small = (key) => `<small>${t(`settings.${key}`)}</small>`;
  const select = (name, body) => `<select name="${name}">${body}</select>`;
  const choose = (name, list) => select(name, list.map(([value, label]) => option(value, label, settings[name])).join(''));
  const check = (name) => field(small(`${name}Note`), name, `<input type="checkbox" name="${name}"${settings[name] ? ' checked' : ''}>`);

  dialog.innerHTML = `<div class="top"><h2>${t('settings.title')}</h2><button class="act" data-close>${t('action.close')}</button></div><p>${t('settings.note')}</p>
    ${field('', 'language', choose('language', [...system, ...Object.entries(LANGUAGES).map(([id, { name }]) => [id, name])]))}
    ${field(small('zoneNote'), 'zone', select('zone', zoneOptions(settings.zone, systemZone)))}
    ${field('', 'theme', choose('theme', [...system, ['light', t('settings.light')], ['dark', t('settings.dark')]]))}
    ${field(small('refreshNote'), 'refresh', choose('refreshMinutes', [1, 5, 15, 60].map((n) => [n, t('settings.every', n)])))}
    ${check('antigravityQuota')}${check('claudeQuota')}${check('alerts')}`;
  if (!dialog.open) dialog.showModal();
}
