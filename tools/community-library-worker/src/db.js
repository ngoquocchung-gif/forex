import { readConfig, localeBudget } from './config.js';
import { dayKey } from './util.js';

export const ACTIVE = ['reserved', 'uploading', 'uploaded'];
export const WORD_AUDIO_KEY = 'shared:word_audio';
export const LESSON_KEY = 'shared:lessons';

export const WRITE_COST = { master: 18, texts: 10, asset: 10, audio: 10, report: 4, reserve: 6 };

export async function loadSettings(db) {
  const out = {};
  try {
    const r = await db.prepare('SELECT key, value FROM library_settings').all();
    for (const row of r.results || []) out[row.key] = row.value;
  } catch (_) {}
  return out;
}

export async function configFor(env) {
  const settings = env.DB ? await loadSettings(env.DB) : {};
  const cfg = readConfig(env, settings);
  cfg.settings = settings;
  return cfg;
}

export function limitFor(cfg, key) {
  if (key === 'total') return { bytes: cfg.EFFECTIVE_BUDGET_BYTES, count: 0 };
  if (key.startsWith('locale:')) return { bytes: localeBudget(cfg, key.slice(7)), count: 0 };
  if (key === WORD_AUDIO_KEY) return { bytes: cfg.WORD_AUDIO_BUDGET_BYTES, count: 0 };
  if (key === LESSON_KEY) return { bytes: cfg.LESSON_BUDGET_BYTES, count: 0 };
  if (key.startsWith('count:')) {
    const [, type, cefr] = key.split(':');
    return { bytes: 0, count: (cfg.QUOTAS[type] && cfg.QUOTAS[type][cefr]) || 0 };
  }
  return { bytes: 0, count: 0 };
}

function upsertLimit(db, cfg, key, now) {
  const l = limitFor(cfg, key);
  return db.prepare(`INSERT INTO library_quota_usage (quota_key, limit_bytes, limit_count, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(quota_key) DO UPDATE SET limit_bytes = excluded.limit_bytes, limit_count = excluded.limit_count
    WHERE limit_bytes <> excluded.limit_bytes OR limit_count <> excluded.limit_count`).bind(key, Math.floor(l.bytes), Math.floor(l.count), now);
}

export async function readRows(db, keys) {
  if (!keys.length) return {};
  const q = `SELECT * FROM library_quota_usage WHERE quota_key IN (${keys.map(() => '?').join(',')})`;
  const r = await db.prepare(q).bind(...keys).all();
  const out = {};
  for (const row of r.results || []) out[row.quota_key] = row;
  return out;
}

export function errorForKey(key, cfg) {
  if (key === 'total' || key === 'd1') return 'quota_full';
  if (key === WORD_AUDIO_KEY) return 'audio_quota_full';
  if (key.startsWith('locale:')) return 'locale_quota_full';
  if (key.startsWith('count:')) return limitFor(cfg, key).count > 0 ? 'level_quota_full' : 'category_quota_full';
  return 'quota_full';
}

function fits(row, cfg, key, bytes, count) {
  const l = limitFor(cfg, key);
  const used = row ? row.used_bytes + row.reserved_bytes : 0;
  const usedN = row ? row.used_count + row.reserved_count : 0;
  if (bytes > 0 && used + bytes > l.bytes) return false;
  if (count > 0 && usedN + count > l.count) return false;
  return true;
}

export async function reserve(env, cfg, plan, now) {
  const db = env.DB;
  const pick = plan.keys, all = [...pick, ...(plan.countKey ? [plan.countKey] : [])];
  for (let attempt = 0; attempt < 2; attempt++) {
    const rows = await readRows(db, all);
    if (plan.countKey && !fits(rows[plan.countKey], cfg, plan.countKey, 0, plan.count || 1)) {
      return { ok: false, error: errorForKey(plan.countKey, cfg), key: plan.countKey };
    }
    const blocking = pick.find((k) => !fits(rows[k], cfg, k, plan.bytes, 0));
    if (blocking) return { ok: false, error: errorForKey(blocking, cfg), key: blocking };
    const stmts = [];
    for (const k of pick) stmts.push(upsertLimit(db, cfg, k, now));
    if (plan.countKey) stmts.push(upsertLimit(db, cfg, plan.countKey, now));
    if (plan.bytes > 0) {
      stmts.push(db.prepare(`UPDATE library_quota_usage SET reserved_bytes = reserved_bytes + ?, updated_at = ? WHERE quota_key IN (${pick.map(() => '?').join(',')})`).bind(plan.bytes, now, ...pick));
    }
    if (plan.countKey) {
      stmts.push(db.prepare('UPDATE library_quota_usage SET reserved_count = reserved_count + ?, updated_at = ? WHERE quota_key = ?').bind(plan.count || 1, now, plan.countKey));
    }
    const r = plan.reservation;
    stmts.push(db.prepare(`INSERT INTO library_reservations (reservation_id, kind, master_lesson_id, support_lang, slot_key, state, bytes, extra_bytes, quota_keys, count_key, object_key, extra_key, mime_type, sha256, meta, install_hash, created_at, updated_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      r.reservation_id, r.kind, r.master_lesson_id || '', r.support_lang || '', r.slot_key || null, r.state || 'reserved', plan.bytes,
      r.extra_bytes || 0, JSON.stringify(pick), plan.countKey || '', r.object_key || '', r.extra_key || '', r.mime_type || '', r.sha256 || '',
      JSON.stringify(r.meta || {}), r.install_hash || '', now, now, now + cfg.RESERVATION_TTL_MS));
    try {
      await db.batch(stmts);
      return { ok: true };
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/library_reservations_slot|UNIQUE constraint failed: library_reservations\.slot_key/i.test(msg)) return { ok: false, error: 'slot_busy' };
      if (!/library_quota_exceeded/.test(msg)) throw e;
    }
  }
  return { ok: false, error: 'quota_full', key: 'total' };
}

const LIVE = "EXISTS (SELECT 1 FROM library_reservations WHERE reservation_id = ? AND state IN ('reserved', 'uploading', 'uploaded'))";

export function commitStmts(db, res, actualBytes, now) {
  const keys = JSON.parse(res.quota_keys || '[]');
  const reserved = Number(res.bytes) || 0;
  const out = [];
  if (keys.length) {
    out.push(db.prepare(`UPDATE library_quota_usage SET reserved_bytes = MAX(0, reserved_bytes - ?), used_bytes = used_bytes + ?, updated_at = ? WHERE quota_key IN (${keys.map(() => '?').join(',')}) AND ${LIVE}`).bind(reserved, actualBytes, now, ...keys, res.reservation_id));
  }
  if (res.count_key) {
    const n = Number((JSON.parse(res.meta || '{}')).count) || 1;
    out.push(db.prepare(`UPDATE library_quota_usage SET reserved_count = MAX(0, reserved_count - ?), used_count = used_count + ?, updated_at = ? WHERE quota_key = ? AND ${LIVE}`).bind(n, n, now, res.count_key, res.reservation_id));
  }
  out.push(db.prepare("UPDATE library_reservations SET state = 'published', updated_at = ? WHERE reservation_id = ? AND state IN ('reserved', 'uploading', 'uploaded')").bind(now, res.reservation_id));
  return out;
}

export function releaseStmts(db, res, now, state = 'released') {
  const keys = JSON.parse(res.quota_keys || '[]');
  const out = [];
  if (keys.length) {
    out.push(db.prepare(`UPDATE library_quota_usage SET reserved_bytes = MAX(0, reserved_bytes - ?), updated_at = ? WHERE quota_key IN (${keys.map(() => '?').join(',')}) AND ${LIVE}`).bind(Number(res.bytes) || 0, now, ...keys, res.reservation_id));
  }
  if (res.count_key) {
    const n = Number((JSON.parse(res.meta || '{}')).count) || 1;
    out.push(db.prepare(`UPDATE library_quota_usage SET reserved_count = MAX(0, reserved_count - ?), updated_at = ? WHERE quota_key = ? AND ${LIVE}`).bind(n, now, res.count_key, res.reservation_id));
  }
  out.push(db.prepare("UPDATE library_reservations SET state = ?, updated_at = ? WHERE reservation_id = ? AND state IN ('reserved', 'uploading', 'uploaded')").bind(state, now, res.reservation_id));
  return out;
}

export function freeStmts(db, quotaKeys, countKey, bytes, now, count = 1) {
  const keys = Array.isArray(quotaKeys) ? quotaKeys : JSON.parse(quotaKeys || '[]');
  const out = [];
  if (keys.length && bytes > 0) {
    out.push(db.prepare(`UPDATE library_quota_usage SET used_bytes = MAX(0, used_bytes - ?), updated_at = ? WHERE quota_key IN (${keys.map(() => '?').join(',')})`).bind(bytes, now, ...keys));
  }
  if (countKey) out.push(db.prepare('UPDATE library_quota_usage SET used_count = MAX(0, used_count - ?), updated_at = ? WHERE quota_key = ?').bind(count, now, countKey));
  return out;
}

export async function release(env, res, now, state = 'released') {
  await env.DB.batch(releaseStmts(env.DB, res, now, state));
}

export async function getReservation(db, id) {
  return db.prepare('SELECT * FROM library_reservations WHERE reservation_id = ?').bind(id).first();
}

export function dailyStmt(db, now, op, bytes = 0) {
  const cost = WRITE_COST[op] || 4;
  const pub = ['master', 'texts'].includes(op) ? 1 : 0;
  const up = ['asset', 'audio'].includes(op) ? 1 : 0;
  return db.prepare(`INSERT INTO library_daily (day, writes, publishes, uploads, upload_bytes) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(day) DO UPDATE SET writes = writes + excluded.writes, publishes = publishes + excluded.publishes, uploads = uploads + excluded.uploads, upload_bytes = upload_bytes + excluded.upload_bytes`)
    .bind(dayKey(now), cost, pub, up, bytes);
}

export async function dailyOk(env, cfg, now, op) {
  const row = await env.DB.prepare('SELECT writes FROM library_daily WHERE day = ?').bind(dayKey(now)).first();
  return ((row && row.writes) || 0) + (WRITE_COST[op] || 4) <= cfg.D1_DAILY_WRITE_BUDGET;
}

export async function rateOk(env, cfg, who, now) {
  if (!who.install) return false;
  const hour = Math.floor(now / 3600000), day = Math.floor(now / 86400000);
  const stmt = (bucket) => env.DB.prepare(`INSERT INTO library_rate (bucket, window_start, hits) VALUES (?, ?, 1)
    ON CONFLICT(bucket) DO UPDATE SET hits = hits + 1 RETURNING hits`).bind(bucket, now);
  const res = await env.DB.batch([stmt(`ih:${who.install}:${hour}`), stmt(`id:${who.install}:${day}`), stmt(`ip:${who.ip}:${hour}`)]);
  const hits = res.map((r) => Number(((r && r.results) || [])[0]?.hits || 0));
  return hits[0] <= cfg.INSTALL_WRITES_PER_HOUR && hits[1] <= cfg.INSTALL_WRITES_PER_DAY && hits[2] <= cfg.IP_WRITES_PER_HOUR;
}

export async function idemGet(env, key) {
  if (!key) return null;
  return env.DB.prepare('SELECT status, body FROM library_idempotency WHERE idem_key = ?').bind(key).first();
}

export function idemStmt(db, key, op, status, body, now) {
  return db.prepare('INSERT OR REPLACE INTO library_idempotency (idem_key, op, status, body, created_at) VALUES (?, ?, ?, ?, ?)').bind(key, op, status, body, now);
}

export function settingStmt(db, key, value, now) {
  return db.prepare('INSERT INTO library_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(key, String(value), now);
}

export async function d1Full(env, cfg) {
  const size = Number(cfg.settings && cfg.settings.d1_size_bytes) || 0;
  return size > cfg.D1_BUDGET_BYTES;
}

export async function noteD1Size(env, cfg, results, now) {
  let size = 0;
  for (const r of results || []) {
    const s = Number(r && r.meta && r.meta.size_after);
    if (Number.isFinite(s) && s > size) size = s;
  }
  if (!size) return;
  const prev = Number(cfg.settings && cfg.settings.d1_size_bytes) || 0;
  if (Math.abs(size - prev) >= 1000000) await settingStmt(env.DB, 'd1_size_bytes', size, now).run();
}
