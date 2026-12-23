import { LOCALES } from './locales.js';

export const GB = 1000000000;
export const MB = 1000000;
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const CONTENT_TYPES = {
  lesson: { A1: 2000, A2: 1600, B1: 1200, B2: 800, C1: 400, C2: 200 },
};

export const RESOURCES = { lesson: ['image', 'audio'] };

export const MIN_QUALITY = 50;

export const ASSET_SLOTS = /^cover_image$/;
export const IMAGE_MIME = ['image/webp', 'image/jpeg', 'image/png'];
export const AUDIO_MIME = ['audio/wav', 'audio/ogg', 'audio/webm', 'audio/mpeg', 'audio/mp4'];

export const DEFAULTS = {
  FREE_PLAN_R2_BYTES: 10 * GB,
  LIBRARY_BUDGET_BYTES: 8 * GB,
  OTHER_R2_USAGE_BYTES: 0,
  SAFETY_RESERVE_BYTES: 2 * GB,
  LESSON_BUDGET_BYTES: 1800 * MB,
  LOCALE_BUDGET_MAIN_BYTES: 1100 * MB,
  LOCALE_BUDGET_FULL_BYTES: 200 * MB,
  LOCALE_BUDGET_PARTIAL_BYTES: 30 * MB,
  WORD_AUDIO_BUDGET_BYTES: 250 * MB,
  D1_BUDGET_BYTES: 350 * MB,
  D1_DAILY_WRITE_BUDGET: 80000,
  MAX_MASTER_BYTES: 262144,
  MAX_TEXTS_BYTES: 65536,
  MAX_IMAGE_BYTES: 1500000,
  MAX_AUDIO_BYTES: 15000000,
  MAX_WORD_AUDIO_BYTES: 3000000,
  MAX_TIMELINE_BYTES: 65536,
  RESERVATION_TTL_MS: 15 * 60000,
  INSTALL_WRITES_PER_HOUR: 40,
  IP_WRITES_PER_HOUR: 120,
  INSTALL_WRITES_PER_DAY: 200,
  REPORT_AUTOHIDE: 5,
  SIMHASH_MAX_DISTANCE: 3,
  AUDIT_PAGE: 200,
  WARN_RATIO: 0.85,
};

const num = (v, d) => {
  if (v === undefined || v === null || v === '') return d;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

export function readConfig(env, settings = {}) {
  const c = {};
  for (const [k, d] of Object.entries(DEFAULTS)) c[k] = num(settings[k] !== undefined ? settings[k] : env[k], d);
  if (settings.LIBRARY_BUDGET_BYTES === undefined && env.R2_LIBRARY_BUDGET_BYTES !== undefined) c.LIBRARY_BUDGET_BYTES = num(env.R2_LIBRARY_BUDGET_BYTES, DEFAULTS.LIBRARY_BUDGET_BYTES);
  c.EFFECTIVE_BUDGET_BYTES = Math.max(0, Math.min(c.LIBRARY_BUDGET_BYTES, c.FREE_PLAN_R2_BYTES - c.OTHER_R2_USAGE_BYTES - c.SAFETY_RESERVE_BYTES));
  let quotas = CONTENT_TYPES;
  const raw = settings.CEFR_QUOTAS_JSON || env.CEFR_QUOTAS_JSON;
  if (raw) {
    try {
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      quotas = {};
      for (const [t, lv] of Object.entries(CONTENT_TYPES)) {
        quotas[t] = {};
        for (const l of LEVELS) quotas[t][l] = num(o && o[t] && o[t][l], lv[l]);
      }
    } catch (_) {
      quotas = CONTENT_TYPES;
    }
  }
  c.QUOTAS = quotas;
  let caps = {};
  const rawCaps = settings.LOCALE_CAPS !== undefined ? settings.LOCALE_CAPS : env.LOCALE_CAPS;
  try { caps = typeof rawCaps === 'string' ? JSON.parse(rawCaps) : (rawCaps || {}); } catch (_) { caps = {}; }
  c.LOCALE_CAPS = caps && typeof caps === 'object' ? caps : {};
  c.PAUSED = String(settings.PAUSED || env.LIBRARY_PAUSED || '') === '1';
  return c;
}

export const MAIN_LOCALES = ['vi', 'en'];

export function localeTier(locale) {
  if (MAIN_LOCALES.includes(locale)) return 'main';
  const info = LOCALES[locale];
  if (!info) return '';
  return info.status === 'full' ? 'full' : 'partial';
}

export function localeBudget(c, locale) {
  const own = c.LOCALE_CAPS && c.LOCALE_CAPS[locale];
  if (own !== undefined && own !== null && Number.isFinite(Number(own))) return Math.max(0, Number(own));
  const tier = localeTier(locale);
  if (tier === 'main') return c.LOCALE_BUDGET_MAIN_BYTES;
  if (tier === 'full') return c.LOCALE_BUDGET_FULL_BYTES;
  if (tier === 'partial') return c.LOCALE_BUDGET_PARTIAL_BYTES;
  return 0;
}

export function localeBudgets(c) {
  const out = {};
  for (const l of Object.keys(LOCALES)) out[l] = localeBudget(c, l);
  return out;
}

export function sumLocaleBudgets(c) {
  return Object.values(localeBudgets(c)).reduce((s, n) => s + n, c.LESSON_BUDGET_BYTES + c.WORD_AUDIO_BUDGET_BYTES);
}

export function theoreticalMaxItems(quotas = CONTENT_TYPES) {
  return Object.values(quotas).reduce((s, lv) => s + LEVELS.reduce((a, l) => a + (lv[l] || 0), 0), 0);
}
