import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { LANGUAGES } from '../shared/i18n/index.js';
import { SKINS } from '../shared/skins.js';
import { isZone } from '../shared/zone.js';

export const DEFAULTS = {
  language: 'system', zone: 'system', theme: 'system', skin: 'slate', icons: true, refreshMinutes: 5, background: false,
  claudeQuota: false, antigravityQuota: true, alerts: true, modelRules: '', plans: {}
};

/** 月费按工具编号存，单位是美元。 */
const isPlans = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  && Object.entries(v).every(([tool, fee]) => /^[\w-]{1,40}$/.test(tool) && Number.isFinite(fee) && fee > 0 && fee <= 100_000);

const VALID = {
  language: (v) => v === 'system' || Object.hasOwn(LANGUAGES, v),
  zone: (v) => v === 'system' || isZone(v),
  theme: (v) => ['system', 'light', 'dark'].includes(v),
  skin: (v) => Object.hasOwn(SKINS, v),
  icons: (v) => typeof v === 'boolean',
  refreshMinutes: (v) => Number.isInteger(v) && v >= 1 && v <= 120,
  claudeQuota: (v) => typeof v === 'boolean',
  antigravityQuota: (v) => typeof v === 'boolean',
  alerts: (v) => typeof v === 'boolean',
  background: (v) => typeof v === 'boolean',
  modelRules: (v) => typeof v === 'string' && v.length <= 4000,
  plans: isPlans
};

/** 只接受认识的键和合法的值，其余忽略。 */
export function mergeSettings(current, patch) {
  const next = { ...DEFAULTS, ...current };
  for (const [key, value] of Object.entries(patch ?? {})) if (VALID[key]?.(value)) next[key] = value;
  return next;
}

export function loadSettings(file) {
  try { return mergeSettings({}, JSON.parse(readFileSync(file, 'utf8'))); } catch { return { ...DEFAULTS }; }
}

export function saveSettings(file, settings) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
    renameSync(temp, file);
  } finally { rmSync(temp, { force: true }); }
}
