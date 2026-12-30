import { LANGUAGES, t } from '../../shared/i18n/index.js';
import { parseRules } from '../../shared/model-rules.js';
import { SKINS } from '../../shared/skins.js';
import { toolName } from '../../shared/tools.js';
import { allZones, offsetLabel } from '../../shared/zone.js';
import { COL, groupBy, tokensOf } from '../data.js';
import { esc } from '../format.js';

const COMMON_ZONES = ['Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'UTC'];
/** 这么多天内用过的工具才列出来填月费。 */
const RECENT_DAYS = 90;

const option = (value, name, current) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(name)}</option>`;

function zoneOptions(current, systemZone) {
  const now = Date.now();
  const place = (zone) => zone.replaceAll('_', ' ');
  return `${option('system', `${t('settings.system')} (${place(systemZone)}, ${offsetLabel(now, systemZone)})`, current)}
    <optgroup label="${t('settings.zoneCommon')}">${COMMON_ZONES.map((zone) => option(zone, `${t(`zone.${zone}`)} (${offsetLabel(now, zone)})`, current)).join('')}</optgroup>
    <optgroup label="${t('settings.zoneAll')}">${allZones().filter((zone) => !COMMON_ZONES.includes(zone)).map((zone) => option(zone, `${place(zone)} (${offsetLabel(now, zone)})`, current)).join('')}</optgroup>`;
}

/** 最近用过的工具按用量排，加上已经填过月费的。 */
function planTools(data, plans) {
  const recent = [...groupBy(data.rowsIn(data.today - RECENT_DAYS, data.today, { tool: null, model: null, project: null }), COL.tool, tokensOf)]
    .sort((a, b) => b[1] - a[1]).map(([k]) => data.tools[k].id);
  return [...new Set([...recent, ...Object.keys(plans)])];
}

export const rulesNote = (text) => {
  const { invalid } = parseRules(text);
  return invalid.length ? t('settings.modelRulesBad', invalid.join(t('list.comma'))) : '';
};

export function openSettings(dialog, data, { settings, systemZone, dataDir, version }) {
  const system = [['system', t('settings.system')]];
  const small = (key) => `<small>${t(`settings.${key}`)}</small>`;
  const field = (key, body, note = '', className = 'field') => `<label class="${className}"><span>${t(`settings.${key}`)}${note && small(note)}</span>${body}</label>`;
  const select = (name, body) => `<select name="${name}">${body}</select>`;
  const choose = (name, list) => select(name, list.map(([value, label]) => option(value, label, settings[name])).join(''));
  const check = (name) => field(name, `<input type="checkbox" name="${name}"${settings[name] ? ' checked' : ''}>`, `${name}Note`);
  const plan = (id) => `<label><span>${esc(toolName(id))}</span><input type="number" data-plan="${esc(id)}" min="0" max="100000" step="any" placeholder="0" value="${settings.plans[id] ?? ''}"></label>`;

  dialog.dataset.panel = 'settings';
  dialog.className = '';
  dialog.innerHTML = `<div class="top"><h2>${t('settings.title')}</h2><button class="act" data-close>${t('action.close')}</button><p>${t('settings.note')}</p></div><div class="body">
    ${field('language', choose('language', [...system, ...Object.entries(LANGUAGES).map(([id, { name }]) => [id, name])]))}
    ${field('zone', select('zone', zoneOptions(settings.zone, systemZone)), 'zoneNote', 'field tall')}
    ${field('theme', choose('theme', [...system, ['light', t('settings.light')], ['dark', t('settings.dark')]]))}
    ${field('skin', choose('skin', Object.keys(SKINS).map((id) => [id, t(`skin.${id}`)])), 'skinNote')}
    ${check('icons')}
    ${field('refresh', choose('refreshMinutes', [1, 5, 15, 60].map((n) => [n, t('settings.every', n)])), 'refreshNote')}
    ${check('background')}
    <h3>${t('settings.limits')}</h3>
    ${check('alerts')}${check('antigravityQuota')}${check('claudeQuota')}
    <h3>${t('settings.counting')}</h3>
    <div class="field tall"><span>${t('settings.plans')}${small('plansNote')}</span><div class="plans">${planTools(data, settings.plans).map(plan).join('')}</div></div>
    <label class="field tall"><span>${t('settings.modelRules')}${small('modelRulesNote')}</span>
      <textarea name="modelRules" rows="4" maxlength="4000" spellcheck="false" placeholder="gpt-5.6-* = gpt-5.6">${esc(settings.modelRules)}</textarea><small class="warn" id="rules-note">${rulesNote(settings.modelRules)}</small></label>
    <h3>${t('settings.data')}</h3>
    <div class="field"><span>${t('settings.folder')}<small class="path">${esc(dataDir)}</small></span><button class="act line" data-action="data-folder">${t('settings.openFolder')}</button></div>
    <div class="field"><span>${t('settings.import')}${small('importNote')}<small class="warn" id="import-note" role="status"></small></span><button class="act line" data-action="import-data">${t('settings.importAction')}</button></div>
    <p class="dim">TokStrata ${esc(version)}</p></div>`;
  if (!dialog.open) dialog.showModal();
}
