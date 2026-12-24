import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { LANGUAGES } from '../shared/i18n/index.js';
import { isZone } from '../shared/zone.js';

export const DEFAULTS = { language: 'system', zone: 'system', theme: 'system', refreshMinutes: 5, claudeQuota: false, antigravityQuota: true, alerts: true };

const VALID = {
  language: (v) => v === 'system' || Object.hasOwn(LANGUAGES, v),
  zone: (v) => v === 'system' || isZone(v),
  theme: (v) => ['system', 'light', 'dark'].includes(v),
  refreshMinutes: (v) => Number.isInteger(v) && v >= 1 && v <= 120,
  claudeQuota: (v) => typeof v === 'boolean',
  antigravityQuota: (v) => typeof v === 'boolean',
  alerts: (v) => typeof v === 'boolean'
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
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
}
