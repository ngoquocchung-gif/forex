import { CONTENT_TYPES, LEVELS, ASSET_SLOTS, IMAGE_MIME, AUDIO_MIME, RESOURCES, MIN_QUALITY, localeBudgets, localeTier, sumLocaleBudgets } from './config.js';
import { LOCALES, LEARNING_LANGS, TARGET_LOCALES } from './locales.js';
import {
  CORS, json, fail, sha256Hex, canonical, byteLength, randomId, spanishText, isSpanish, simhash, hamming,
  privateHits, allStrings, scriptOk, cleanText, magicOk, hasImageMetadata, dayKey,
} from './util.js';
import {
  ACTIVE, configFor, reserve, commitStmts, freeStmts, release, getReservation, dailyStmt, dailyOk, rateOk,
  idemGet, idemStmt, settingStmt, d1Full, noteD1Size, readRows, limitFor, WORD_AUDIO_KEY, LESSON_KEY,
} from './db.js';
import { reconcile } from './reconcile.js';

const LEARNING = LEARNING_LANGS[0];
const ok = (obj = {}, status = 200, extra = {}) => json({ ok: true, ...obj }, status, extra);

async function identity(request, env) {
  const raw = String(request.headers.get('x-install-id') || '');
  const salt = String(env.INSTALL_SALT || 'vozneli-community-v1');
  const ip = String(request.headers.get('cf-connecting-ip') || '0');
  const install = /^[A-Za-z0-9_-]{16,128}$/.test(raw) ? (await sha256Hex(salt + ':install:' + raw)).slice(0, 32) : '';
  return { install, ip: (await sha256Hex(salt + ':ip:' + ip)).slice(0, 24) };
}

async function readJson(request, max) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len && len > max) return { error: 'too_large' };
  let text;
  try { text = await request.text(); } catch (_) { return { error: 'invalid_request' }; }
  if (byteLength(text) > max) return { error: 'too_large' };
  try { return { body: JSON.parse(text || '{}') }; } catch (_) { return { error: 'invalid_request' }; }
}

async function gate(env, cfg, who, op, now) {
  if (cfg.PAUSED) return fail('paused');
  if (!who.install) return fail('forbidden', { reason: 'install_id' });
  if (await d1Full(env, cfg)) return fail('quota_full', { reason: 'd1' });
  if (!(await dailyOk(env, cfg, now, op))) return fail('daily_limit');
  if (!(await rateOk(env, cfg, who, now))) return fail('rate_limited');
  return null;
}

function idemKey(request, who) {
  const k = String(request.headers.get('idempotency-key') || '');
  return /^[A-Za-z0-9_.:-]{8,80}$/.test(k) && who.install ? who.install + ':' + k : '';
}

async function idempotent(env, request, who, op, now, fn) {
  const key = idemKey(request, who);
  if (key) {
    const hit = await idemGet(env, key);
    if (hit) return new Response(hit.body, { status: hit.status, headers: { 'content-type': 'application/json; charset=utf-8', 'x-idempotent-replay': '1', ...CORS } });
  }
  const res = await fn();
  if (key && [200, 400, 409, 413].includes(res.status)) {
    const body = await res.clone().text();
    try { await idemStmt(env.DB, key, op, res.status, body, now).run(); } catch (_) {}
  }
  return res;
}

const isLocale = (l) => Object.prototype.hasOwnProperty.call(LOCALES, l);
const isRegion = (l) => TARGET_LOCALES.includes(l);
const LESSON_ID = /^es_(mx|es)_[a-f0-9]{24}$/;
const localeKey = (l) => `locale:${l}`;
const countKey = (type, cefr) => `count:${type}:${cefr}`;
const visible = (row) => row && row.status === 'published';
const safeParse = (s, d) => { try { return JSON.parse(s); } catch (_) { return d; } };
const validSha = (s) => /^[a-f0-9]{64}$/.test(String(s || ''));
const textsId = (row, support) => `${row.master_lesson_id}~${support}~v${row.content_version}`;

function lessonPublic(row, extra = {}) {
  return {
    id: row.master_lesson_id, content_type: row.content_type, cefr: row.cefr, target_locale: row.target_locale, learning_lang: row.learning_lang, title: row.title,
    content_version: row.content_version, asset_manifest_version: row.asset_manifest_version, image_count: row.image_count, published_at: row.published_at, ...extra,
  };
}

async function getLesson(env, id) {
  return LESSON_ID.test(id) ? env.DB.prepare('SELECT * FROM master_lessons WHERE master_lesson_id = ? AND learning_lang = ?').bind(id, LEARNING).first() : null;
}

async function r2Text(env, key) {
  const obj = await env.BUCKET.get(key);
  return obj ? obj.text() : null;
}

async function putJson(env, key, text, sha) {
  return env.BUCKET.put(key, text, { httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: 'public, max-age=31536000, immutable' }, sha256: sha });
}

function validateTexts(cfg, support, texts) {
  if (!isLocale(support)) return { error: 'invalid_locale', reason: 'support' };
  if (!texts || typeof texts !== 'object' || Array.isArray(texts)) return { error: 'invalid_content', reason: 'texts' };
  const keys = Object.keys(texts).sort(), values = keys.map((k) => texts[k]);
  if (!keys.length || keys.length > 300 || !keys.every((k) => /^[a-z]+(:[A-Za-z0-9_-]{1,24})?$/.test(k)) || !values.every((v) => typeof v === 'string' && v.trim() && v.length <= 600)) return { error: 'invalid_content', reason: 'texts' };
  const text = canonical(texts);
  if (byteLength(text) > cfg.MAX_TEXTS_BYTES) return { error: 'too_large' };
  const script = scriptOk(support, (LOCALES[support] || {}).script, values, 8);
  if (!script.ok) return { error: 'invalid_content', reason: script.reason };
  const priv = privateHits(values.join('\n'));
  if (priv.length) return { error: 'invalid_content', reason: 'private_data', fields: priv };
  return { support, text, slots: keys.join('|'), title: cleanText(texts.title, 160), summary: cleanText(texts.goal, 300) };
}

function validateLesson(cfg, b) {
  const type = String(b.content_type || ''), cefr = String(b.cefr || '').toUpperCase(), region = String(b.target_locale || ''), content = b.content;
  if (!CONTENT_TYPES[type]) return { error: 'invalid_content', reason: 'content_type' };
  if (!LEVELS.includes(cefr)) return { error: 'invalid_content', reason: 'cefr' };
  if (b.learning_lang !== LEARNING) return { error: 'invalid_locale', reason: 'learning_lang' };
  if (!isRegion(region)) return { error: 'invalid_locale', reason: 'target_locale' };
  if (!content || typeof content !== 'object' || Array.isArray(content) || content.target !== LEARNING || content.targetLocale !== region || content.level !== cefr) return { error: 'invalid_content', reason: 'content' };
  const text = canonical(content);
  if (byteLength(text) > cfg.MAX_MASTER_BYTES) return { error: 'too_large' };
  const spanish = spanishText(content), title = cleanText(content.title && content.title.es, 160);
  if (!title) return { error: 'invalid_content', reason: 'title' };
  if (!isSpanish(spanish)) return { error: 'invalid_content', reason: 'not_spanish' };
  const priv = privateHits(allStrings(content).join('\n'));
  if (priv.length) return { error: 'invalid_content', reason: 'private_data', fields: priv };
  const quality = Math.max(0, Math.min(100, Number(b.quality_score) || 0));
  if (quality < MIN_QUALITY) return { error: 'invalid_content', reason: 'quality' };
  const texts = validateTexts(cfg, String(b.support || ''), b.texts);
  if (texts.error) return texts;
  return { type, cefr, region, text, title, spanish, quality, texts };
}

async function similar(env, cfg, v, sim) {
  const r = await env.DB.prepare("SELECT master_lesson_id, sim_hex FROM master_lessons WHERE target_locale = ? AND content_type = ? AND cefr = ? AND status IN ('published', 'pending_review', 'hidden')").bind(v.region, v.type, v.cefr).all();
  for (const row of r.results || []) if (hamming(row.sim_hex, sim) <= cfg.SIMHASH_MAX_DISTANCE) return row.master_lesson_id;
  return null;
}

async function publishLesson(env, request, cfg, who, now) {
  const blocked = await gate(env, cfg, who, 'master', now);
  if (blocked) return blocked;
  const { body, error } = await readJson(request, cfg.MAX_MASTER_BYTES + cfg.MAX_TEXTS_BYTES + 16384);
  if (error) return fail(error);
  const v = validateLesson(cfg, body);
  if (v.error) return fail(v.error, { reason: v.reason, fields: v.fields });
  const hash = await sha256Hex(v.text), id = `es_${v.region.slice(3).toLowerCase()}_${hash.slice(0, 24)}`;
  const old = await getLesson(env, id);
  if (old) {
    if (old.status !== 'published') return fail(old.status === 'pending_review' ? 'pending_review' : 'invalid_content', { reason: old.status, id });
    return addTexts(env, cfg, who, now, old, v.texts);
  }
  const sim = simhash(v.spanish), near = await similar(env, cfg, v, sim);
  if (near) return fail('duplicate', { id: near, semantic: true });
  const bytes = byteLength(v.text), extra = byteLength(v.texts.text), rid = randomId('r_');
  const meta = {
    id, type: v.type, cefr: v.cefr, region: v.region, title: v.title, quality: v.quality, hash, sim, support: v.texts.support, slot_hash: await sha256Hex(v.texts.slots), slots: v.texts.slots.split('|').length,
    texts_hash: await sha256Hex(v.texts.text), texts_title: v.texts.title, texts_summary: v.texts.summary, size: bytes, contributor: who.install,
  };
  const key = `lessons/${id}/v1/content.json`, textsKey = `lessons/${id}/v1/texts/${v.texts.support}.json`;
  const r = await reserve(env, cfg, {
    keys: ['total', LESSON_KEY], bytes: bytes + extra, countKey: countKey(v.type, v.cefr),
    reservation: { reservation_id: rid, kind: 'master', state: 'uploading', master_lesson_id: id, support_lang: v.texts.support, slot_key: 'master:' + id, object_key: key, extra_key: textsKey, extra_bytes: extra, install_hash: who.install, meta, sha256: hash, mime_type: 'application/json' },
  }, now);
  if (!r.ok) return fail(r.error, { reason: r.key || 'another_upload' });
  try {
    await putJson(env, key, v.text, hash);
    await putJson(env, textsKey, v.texts.text, meta.texts_hash);
  } catch (_) {
    await removeObjects(env, [key, textsKey]);
    await release(env, await getReservation(env.DB, rid), now);
    return fail('upload_failed');
  }
  await env.DB.prepare("UPDATE library_reservations SET state = 'uploaded', updated_at = ? WHERE reservation_id = ?").bind(now, rid).run();
  return finalizeLesson(env, cfg, await getReservation(env.DB, rid), now);
}

function textsStmts(db, res, x, now) {
  return [
    db.prepare(`INSERT INTO localized_lessons (localization_id, master_lesson_id, support_lang, learning_lang, localized_content_key, source_content_version, translation_version, content_hash, title, summary, size_bytes, quota_keys, status, contributor_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 'published', ?, ?, ?)`).bind(x.lid, x.id, x.support, LEARNING, x.key, x.version, x.hash, x.title, x.summary, x.size, res.quota_keys, x.contributor, now, now),
    db.prepare('INSERT INTO master_search (master_lesson_id, support_lang, body) VALUES (?, ?, ?)').bind(x.id, x.support, [x.title, x.summary, x.spanish].filter(Boolean).join(' ').slice(0, 2000)),
  ];
}

export async function finalizeLesson(env, cfg, res, now) {
  const m = JSON.parse(res.meta || '{}'), db = env.DB;
  const published = { status: 'published', id: m.id, content_version: 1, asset_manifest_version: 0 };
  try {
    const out = await db.batch([
      db.prepare(`INSERT INTO master_lessons (master_lesson_id, seq, content_type, title, cefr, learning_lang, source_support_lang, target_locale, slot_hash, content_version, content_hash, sim_hex, quality_score, object_key, size_bytes, localizable_count, quota_keys, count_key, status, contributor_hash, created_at, published_at, updated_at)
        VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)`).bind(
        m.id, m.type, m.title, m.cefr, LEARNING, m.support, m.region, m.slot_hash, m.hash, m.sim, m.quality, res.object_key, m.size, m.slots, res.quota_keys, res.count_key, m.contributor, now, now, now),
      ...textsStmts(db, res, { lid: `${m.id}~${m.support}~v1`, id: m.id, support: m.support, key: res.extra_key, version: 1, hash: m.texts_hash, title: m.texts_title, summary: m.texts_summary, size: res.extra_bytes, contributor: m.contributor, spanish: m.title }, now),
      ...commitStmts(db, res, Number(res.bytes) || 0, now),
      dailyStmt(db, now, 'master'),
    ]);
    await noteD1Size(env, cfg, out, now);
  } catch (e) {
    if (!/UNIQUE/i.test(String((e && e.message) || e))) return fail('server_error', { reason: 'finalize_pending' });
    await release(env, res, now);
    return fail('duplicate', { id: m.id });
  }
  return ok(published);
}

async function addTexts(env, cfg, who, now, row, v) {
  const lid = textsId(row, v.support);
  const have = await env.DB.prepare("SELECT 1 AS n FROM localized_lessons WHERE master_lesson_id = ? AND support_lang = ? AND source_content_version = ? AND status = 'published'").bind(row.master_lesson_id, v.support, row.content_version).first();
  const now2 = { id: row.master_lesson_id, content_version: row.content_version, asset_manifest_version: row.asset_manifest_version };
  if (have) return fail('duplicate', { ...now2, semantic: false });
  if ((await sha256Hex(v.slots)) !== row.slot_hash) return fail('invalid_content', { reason: 'slots' });
  const size = byteLength(v.text), hash = await sha256Hex(v.text), rid = randomId('r_'), key = `lessons/${row.master_lesson_id}/v${row.content_version}/texts/${v.support}.json`;
  const r = await reserve(env, cfg, {
    keys: ['total', LESSON_KEY], bytes: size,
    reservation: { reservation_id: rid, kind: 'texts', state: 'uploading', master_lesson_id: row.master_lesson_id, support_lang: v.support, slot_key: 'texts:' + lid, object_key: key, install_hash: who.install, sha256: hash, mime_type: 'application/json' },
  }, now);
  if (!r.ok) return fail(r.error, { reason: r.key || 'another_upload' });
  const res = await getReservation(env.DB, rid);
  try { await putJson(env, key, v.text, hash); } catch (_) { await release(env, res, now); return fail('upload_failed'); }
  await env.DB.batch([
    ...textsStmts(env.DB, res, { lid, id: row.master_lesson_id, support: v.support, key, version: row.content_version, hash, title: v.title, summary: v.summary, size, contributor: who.install, spanish: row.title }, now),
    env.DB.prepare('UPDATE master_lessons SET updated_at = ? WHERE master_lesson_id = ?').bind(now, row.master_lesson_id),
    ...commitStmts(env.DB, res, size, now), dailyStmt(env.DB, now, 'texts'),
  ]);
  return ok({ status: 'localized', ...now2 });
}

async function postTexts(env, request, cfg, who, now, id) {
  const blocked = await gate(env, cfg, who, 'texts', now);
  if (blocked) return blocked;
  const row = await getLesson(env, id);
  if (!visible(row)) return fail('not_found');
  const { body, error } = await readJson(request, cfg.MAX_TEXTS_BYTES + 4096);
  if (error) return fail(error);
  if (Number(body.content_version) !== row.content_version) return fail('version_conflict', { content_version: row.content_version });
  const v = validateTexts(cfg, String(body.support || ''), body.texts);
  return v.error ? fail(v.error, { reason: v.reason, fields: v.fields }) : addTexts(env, cfg, who, now, row, v);
}

async function withdraw(env, who, now, id) {
  const row = await getLesson(env, id);
  if (!who.install || !visible(row)) return fail('not_found');
  if (row.contributor_hash !== who.install) return fail('forbidden', { reason: 'not_owner' });
  await env.DB.batch([
    env.DB.prepare("UPDATE master_lessons SET status = 'hidden', updated_at = ? WHERE master_lesson_id = ?").bind(now, id),
    env.DB.prepare("INSERT INTO library_moderation_log (action, target_type, target_id, actor, created_at) VALUES ('withdraw', 'master', ?, 'contributor', ?)").bind(id, now),
  ]);
  return ok({ status: 'hidden' });
}

function ftsQuery(q) {
  const toks = String(q || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];
  return toks.slice(0, 6).map((t) => '"' + t.replace(/"/g, '') + '"*').join(' ');
}

const AUDIO_N = "(SELECT COUNT(*) FROM localized_audio a WHERE a.master_lesson_id = m.master_lesson_id AND a.support_lang = ? AND a.status = 'published')";

async function search(env, url) {
  const p = url.searchParams, support = p.get('support') || '', region = p.get('region') || '';
  if (!isLocale(support)) return fail('invalid_locale', { reason: 'support' });
  if (!isRegion(region)) return fail('invalid_locale', { reason: 'region' });
  const limit = Math.max(1, Math.min(30, Number(p.get('limit')) || 20));
  const where = ["m.status = 'published'", 'm.learning_lang = ?', 'm.target_locale = ?'], args = [LEARNING, region];
  const cefr = (p.get('cefr') || '').toUpperCase();
  if (cefr) { if (!LEVELS.includes(cefr)) return fail('invalid_request', { reason: 'cefr' }); where.push('m.cefr = ?'); args.push(cefr); }
  const fts = ftsQuery(p.get('q'));
  if (fts) { where.push('m.master_lesson_id IN (SELECT master_lesson_id FROM master_search WHERE master_search MATCH ?)'); args.push(fts); }
  if (p.get('has_image') === '1') where.push('m.image_count > 0');
  if (p.get('has_audio') === '1') { where.push(AUDIO_N + ' > 0'); args.push(support); }
  if (p.get('ready') === '1') { where.push("EXISTS (SELECT 1 FROM localized_lessons l WHERE l.master_lesson_id = m.master_lesson_id AND l.support_lang = ? AND l.status = 'published')"); args.push(support); }
  const [ts, cid] = String(p.get('cursor') || '').split('~');
  if (Number(ts) && LESSON_ID.test(cid || '')) { where.push('(m.published_at < ? OR (m.published_at = ? AND m.master_lesson_id < ?))'); args.push(Number(ts), Number(ts), cid); }
  const r = await env.DB.prepare(`SELECT m.*, ${AUDIO_N} AS audio_n, l.title AS l_title, l.summary AS l_summary,
      (SELECT s.asset_id FROM master_assets s WHERE s.master_lesson_id = m.master_lesson_id AND s.status = 'published' ORDER BY s.created_at LIMIT 1) AS cover_id
    FROM master_lessons m LEFT JOIN localized_lessons l ON l.master_lesson_id = m.master_lesson_id AND l.support_lang = ? AND l.source_content_version = m.content_version AND l.status = 'published'
    WHERE ${where.join(' AND ')} ORDER BY m.published_at DESC, m.master_lesson_id DESC LIMIT ?`).bind(support, support, ...args, limit + 1).all();
  const rows = r.results || [];
  const items = rows.slice(0, limit).map((row) => lessonPublic(row, {
    local_title: row.l_title || '', local_goal: row.l_summary || '', has_texts: row.l_title !== null, has_audio: row.audio_n > 0, cover_url: row.cover_id ? `/v1/library/blob/asset/${row.cover_id}` : '',
  }));
  const last = rows.length > limit ? items[items.length - 1] : null;
  return ok({ items, next_cursor: last ? `${last.published_at}~${last.id}` : null });
}

async function manifest(env, row, support) {
  const id = row.master_lesson_id;
  const assets = await env.DB.prepare("SELECT asset_id, asset_slot, mime_type, size_bytes, content_hash FROM master_assets WHERE master_lesson_id = ? AND status = 'published' ORDER BY asset_slot").bind(id).all();
  const audio = await env.DB.prepare("SELECT audio_id, target_locale, audio_script_hash AS text_hash, voice_profile, tts_model_version AS voice_version, mime_type, size_bytes, timeline_bytes, duration_ms, content_hash FROM localized_audio WHERE master_lesson_id = ? AND support_lang = ? AND status = 'published' ORDER BY created_at DESC LIMIT 5").bind(id, support).all();
  const supports = await env.DB.prepare("SELECT support_lang FROM localized_lessons WHERE master_lesson_id = ? AND source_content_version = ? AND status = 'published' ORDER BY created_at, rowid").bind(id, row.content_version).all();
  return {
    lesson: lessonPublic(row), supports: (supports.results || []).map((x) => x.support_lang),
    assets: (assets.results || []).map((x) => ({ ...x, url: `/v1/library/blob/asset/${x.asset_id}` })),
    audio: (audio.results || []).map((x) => ({ ...x, voice_profile: safeParse(x.voice_profile, {}), url: `/v1/library/blob/audio/${x.audio_id}`, timeline_url: x.timeline_bytes ? `/v1/library/blob/timeline/${x.audio_id}` : '' })),
  };
}

async function lessonDetail(env, request, url, id) {
  const row = await getLesson(env, id);
  if (!visible(row)) return fail(row && row.status === 'pending_review' ? 'pending_review' : 'not_found');
  const want = url.searchParams.get('support') || '';
  if (!isLocale(want)) return fail('invalid_locale', { reason: 'support' });
  const m = await manifest(env, row, want);
  const etag = '"' + (await sha256Hex([row.content_version, row.asset_manifest_version, want, m.supports.join(), m.audio.map((x) => x.audio_id).join()].join('|'))).slice(0, 24) + '"';
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { etag, ...CORS } });
  if (url.searchParams.get('content') === '0') return ok(m, 200, { etag });
  const support = m.supports.includes(want) ? want : m.supports.includes('en') ? 'en' : m.supports[0] || '';
  const content = await r2Text(env, row.object_key), texts = support ? await r2Text(env, `lessons/${id}/v${row.content_version}/texts/${support}.json`) : null;
  if (content == null || texts == null) return fail('not_found', { reason: 'object' });
  return new Response(`{"ok":true,"manifest":${JSON.stringify(m)},"support":${JSON.stringify(support)},"content":${content},"texts":${texts}}`,
    { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', etag, ...CORS } });
}

async function reserveAsset(env, request, cfg, who, now, id) {
  const blocked = await gate(env, cfg, who, 'reserve', now);
  if (blocked) return blocked;
  const row = await getLesson(env, id);
  if (!visible(row)) return fail('not_found');
  const { body, error } = await readJson(request, 4096);
  if (error) return fail(error);
  const slot = String(body.asset_slot || ''), mime = String(body.mime_type || ''), size = Math.floor(Number(body.size_bytes) || 0), version = Number(body.asset_manifest_version);
  if (!ASSET_SLOTS.test(slot)) return fail('invalid_request', { reason: 'asset_slot' });
  if (!IMAGE_MIME.includes(mime)) return fail('invalid_content', { reason: 'mime_type' });
  if (size < 512) return fail('invalid_content', { reason: 'size' });
  if (size > cfg.MAX_IMAGE_BYTES) return fail('too_large');
  if (!validSha(body.sha256)) return fail('invalid_request', { reason: 'sha256' });
  const filled = await env.DB.prepare("SELECT asset_id FROM master_assets WHERE master_lesson_id = ? AND asset_slot = ? AND status = 'published'").bind(id, slot).first();
  if (filled) return fail('already_filled', { asset_manifest_version: row.asset_manifest_version });
  if (version !== row.asset_manifest_version) return fail('version_conflict', { asset_manifest_version: row.asset_manifest_version });
  const assetId = randomId('a_'), ext = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }[mime], rid = randomId('r_');
  const r = await reserve(env, cfg, {
    keys: ['total', LESSON_KEY], bytes: size,
    reservation: { reservation_id: rid, kind: 'asset', master_lesson_id: id, slot_key: `asset:${id}:${slot}`, install_hash: who.install, object_key: `lessons/${id}/assets/${slot}/${assetId}.${ext}`, mime_type: mime, sha256: body.sha256,
      meta: { asset_id: assetId, slot, version, contributor: who.install } },
  }, now);
  if (!r.ok) return fail(r.error, { reason: r.key || 'another_upload' });
  return ok({ status: 'reserved', reservation_id: rid, upload_url: `/v1/library/upload/${rid}`, expires_at: now + cfg.RESERVATION_TTL_MS });
}

async function contributeAsset(env, request, cfg, who, now, id) {
  const blocked = await gate(env, cfg, who, 'asset', now);
  if (blocked) return blocked;
  const { body, error } = await readJson(request, 2048);
  if (error) return fail(error);
  const res = await getReservation(env.DB, String(body.reservation_id || ''));
  if (!res || res.kind !== 'asset' || res.master_lesson_id !== id || res.install_hash !== who.install) return fail('not_found');
  if (res.state !== 'uploaded') return fail('invalid_request', { reason: 'state', state: res.state });
  const drop = async (code, extra) => { await removeObjects(env, [res.object_key]); await release(env, res, now); return fail(code, extra); };
  const row = await getLesson(env, id), m = JSON.parse(res.meta || '{}'), db = env.DB;
  if (!visible(row)) return drop('not_found');
  if (row.asset_manifest_version !== m.version) return drop('version_conflict', { asset_manifest_version: row.asset_manifest_version });
  try {
    await db.batch([
      db.prepare(`INSERT INTO master_assets (asset_id, master_lesson_id, asset_type, asset_slot, object_key, mime_type, size_bytes, content_hash, version, quota_keys, status, contributor_hash, created_at)
        VALUES (?, ?, 'image', ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)`).bind(m.asset_id, id, m.slot, res.object_key, res.mime_type, res.bytes, res.sha256, m.version + 1, res.quota_keys, m.contributor, now),
      db.prepare('UPDATE master_lessons SET image_count = image_count + 1, asset_manifest_version = asset_manifest_version + 1, updated_at = ? WHERE master_lesson_id = ?').bind(now, id),
      ...commitStmts(db, res, Number(res.bytes) || 0, now), dailyStmt(db, now, 'asset', Number(res.bytes) || 0),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String((e && e.message) || e))) return drop('already_filled', { asset_manifest_version: (await getLesson(env, id)).asset_manifest_version });
    return fail('server_error', { reason: 'finalize_pending' });
  }
  return ok({ status: 'published', asset_id: m.asset_id, asset_manifest_version: m.version + 1 });
}

async function upload(env, request, cfg, who, now, rid) {
  if (cfg.PAUSED) return fail('paused');
  if (!who.install) return fail('forbidden');
  const res = await getReservation(env.DB, rid);
  if (!res || res.install_hash !== who.install) return fail('not_found');
  if (res.state !== 'reserved') return fail(res.state === 'uploaded' ? 'duplicate' : 'invalid_request', { reason: 'state', state: res.state });
  if (res.expires_at < now) return fail('invalid_request', { reason: 'expired' });
  const len = Number(request.headers.get('content-length') || 0);
  const expect = res.kind === 'audio' ? Number(safeParse(res.meta, {}).size) : Number(res.bytes);
  if (len !== expect) return fail('invalid_request', { reason: 'size_mismatch' });
  const ctype = String(request.headers.get('content-type') || '').split(';')[0].trim();
  if (ctype !== res.mime_type) return fail('invalid_content', { reason: 'mime_type' });
  const claim = await env.DB.prepare("UPDATE library_reservations SET state = 'uploading', updated_at = ? WHERE reservation_id = ? AND state = 'reserved'").bind(now, rid).run();
  if (!((claim.meta && claim.meta.changes) > 0)) return fail('slot_busy', { reason: 'state' });
  try {
    await env.BUCKET.put(res.object_key, request.body, { httpMetadata: { contentType: res.mime_type, cacheControl: 'public, max-age=31536000, immutable' }, sha256: res.sha256 });
  } catch (e) {
    await env.DB.prepare("UPDATE library_reservations SET state = 'reserved', updated_at = ? WHERE reservation_id = ?").bind(now, rid).run();
    return fail('upload_failed', { reason: 'checksum_or_storage' });
  }
  const head = await env.BUCKET.get(res.object_key, { range: { offset: 0, length: res.kind === 'asset' ? 65536 : 16 } });
  const bytes = head ? new Uint8Array(await head.arrayBuffer()) : new Uint8Array();
  const bad = !magicOk(res.mime_type, bytes) ? 'format' : (res.kind === 'asset' && hasImageMetadata(res.mime_type, bytes) ? 'metadata' : '');
  if (bad) {
    try { await env.BUCKET.delete(res.object_key); } catch (_) {}
    await release(env, res, now);
    return fail('invalid_content', { reason: bad });
  }
  await env.DB.prepare("UPDATE library_reservations SET state = 'uploaded', updated_at = ? WHERE reservation_id = ?").bind(now, rid).run();
  return ok({ status: 'uploaded', reservation_id: rid });
}

async function cancelUpload(env, cfg, who, now, rid) {
  const res = await getReservation(env.DB, rid);
  if (!res || res.install_hash !== who.install) return fail('not_found');
  if (!ACTIVE.includes(res.state)) return ok({ status: res.state });
  try { await env.BUCKET.delete([res.object_key, res.extra_key].filter(Boolean)); } catch (_) {}
  await release(env, res, now);
  return ok({ status: 'released' });
}

async function reserveAudio(env, request, cfg, who, now, id, support) {
  if (!isLocale(support)) return fail('invalid_locale');
  const blocked = await gate(env, cfg, who, 'reserve', now);
  if (blocked) return blocked;
  const row = await getLesson(env, id);
  if (!visible(row)) return fail('not_found');
  const { body, error } = await readJson(request, 8192);
  if (error) return fail(error);
  if (body.target_locale !== row.target_locale) return fail('invalid_locale', { reason: 'target_locale' });
  const texts = await env.DB.prepare('SELECT localization_id FROM localized_lessons WHERE localization_id = ?').bind(textsId(row, support)).first();
  if (!texts) return fail('invalid_locale', { reason: 'support' });
  const voice = body.voice_profile && typeof body.voice_profile === 'object' ? canonical(body.voice_profile) : '', model = cleanText(body.voice_version, 80), mime = String(body.mime_type || '');
  if (!/^[a-f0-9]{16,64}$/.test(String(body.text_hash || ''))) return fail('invalid_request', { reason: 'text_hash' });
  if (!voice || byteLength(voice) > 2048) return fail('invalid_request', { reason: 'voice_profile' });
  if (!model) return fail('invalid_request', { reason: 'voice_version' });
  if (!AUDIO_MIME.includes(mime)) return fail('invalid_content', { reason: 'mime_type' });
  const size = Math.floor(Number(body.size_bytes) || 0), tl = Math.floor(Number(body.timeline_bytes) || 0);
  if (size < 1024) return fail('invalid_content', { reason: 'size' });
  if (size > cfg.MAX_AUDIO_BYTES || tl > cfg.MAX_TIMELINE_BYTES) return fail('too_large');
  if (tl < 2) return fail('invalid_content', { reason: 'timeline' });
  if (!validSha(body.sha256)) return fail('invalid_request', { reason: 'sha256' });
  const cacheKey = await sha256Hex(canonical({ id, support, region: row.target_locale, text: body.text_hash, voice, model }));
  const have = await env.DB.prepare("SELECT audio_id FROM localized_audio WHERE cache_key = ? AND status = 'published'").bind(cacheKey).first();
  if (have) return fail('duplicate', { audio_id: have.audio_id });
  const audioId = randomId('au_'), ext = { 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' }[mime], dir = `lessons/${id}/audio/${support}/${cacheKey.slice(0, 24)}`, rid = randomId('r_');
  const r = await reserve(env, cfg, {
    keys: ['total', localeKey(support)], bytes: size + tl,
    reservation: { reservation_id: rid, kind: 'audio', master_lesson_id: id, support_lang: support, slot_key: 'audio:' + cacheKey, install_hash: who.install,
      object_key: `${dir}/audio.${ext}`, extra_key: `${dir}/timeline.json`, extra_bytes: tl, mime_type: mime, sha256: body.sha256,
      meta: { audio_id: audioId, lid: texts.localization_id, region: row.target_locale, text: body.text_hash, voice, model, cache_key: cacheKey, duration_ms: Math.max(0, Math.floor(Number(body.duration_ms) || 0)), size, contributor: who.install } },
  }, now);
  if (!r.ok) return fail(r.error, { reason: r.key || 'another_upload' });
  return ok({ status: 'reserved', reservation_id: rid, upload_url: `/v1/library/upload/${rid}`, expires_at: now + cfg.RESERVATION_TTL_MS });
}

async function publishAudio(env, request, cfg, who, now, id, support) {
  const blocked = await gate(env, cfg, who, 'audio', now);
  if (blocked) return blocked;
  const { body, error } = await readJson(request, cfg.MAX_TIMELINE_BYTES + 4096);
  if (error) return fail(error);
  const res = await getReservation(env.DB, String(body.reservation_id || ''));
  if (!res || res.kind !== 'audio' || res.master_lesson_id !== id || res.support_lang !== support || res.install_hash !== who.install) return fail('not_found');
  if (res.state !== 'uploaded') return fail('invalid_request', { reason: 'state', state: res.state });
  const m = JSON.parse(res.meta || '{}'), db = env.DB, tl = body.timeline;
  const drop = async (code, reason) => { await removeObjects(env, [res.object_key, res.extra_key]); await release(env, res, now); return fail(code, { reason }); };
  const text = JSON.stringify(tl || {}), bytes = byteLength(text);
  if (!tl || !Array.isArray(tl.segments) || tl.hash !== m.text || bytes > Number(res.extra_bytes)) return drop('invalid_content', 'timeline');
  if (!visible(await getLesson(env, id))) return drop('not_found');
  try { await putJson(env, res.extra_key, text, await sha256Hex(text)); } catch (_) { return fail('upload_failed', { reason: 'timeline' }); }
  const actual = (Number(m.size) || 0) + bytes;
  try {
    await db.batch([
      db.prepare(`INSERT INTO localized_audio (audio_id, master_lesson_id, support_lang, learning_lang, target_locale, localization_id, audio_script_hash, voice_profile, tts_model_version, cache_key, object_key, timeline_key, mime_type, size_bytes, timeline_bytes, duration_ms, content_hash, quota_keys, status, contributor_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)`).bind(
        m.audio_id, id, support, LEARNING, m.region, m.lid, m.text, m.voice, m.model, m.cache_key, res.object_key, res.extra_key, res.mime_type, m.size, bytes, m.duration_ms, res.sha256, res.quota_keys, m.contributor, now),
      ...commitStmts(db, res, actual, now), dailyStmt(db, now, 'audio', actual),
    ]);
  } catch (e) {
    if (!/UNIQUE/i.test(String((e && e.message) || e))) return fail('server_error', { reason: 'finalize_pending' });
    await release(env, res, now);
    return fail('duplicate', { reason: 'cache_key' });
  }
  return ok({ status: 'published', audio_id: m.audio_id });
}

async function blob(env, request, kind, id) {
  const joined = (table, key, mime, idCol) => env.DB.prepare(`SELECT a.${key} AS k, ${mime} AS mime, a.content_hash AS h FROM ${table} a JOIN master_lessons m ON m.master_lesson_id = a.master_lesson_id WHERE a.${idCol} = ? AND a.status = 'published' AND m.status = 'published'`).bind(id).first();
  let row = null;
  if (kind === 'asset') row = await joined('master_assets', 'object_key', 'a.mime_type', 'asset_id');
  else if (kind === 'audio') row = await joined('localized_audio', 'object_key', 'a.mime_type', 'audio_id');
  else if (kind === 'timeline') row = await joined('localized_audio', 'timeline_key', "'application/json'", 'audio_id');
  else if (kind === 'wordaudio' && WORD_KEY.test(id)) row = await env.DB.prepare("SELECT object_key AS k, mime_type AS mime, content_hash AS h FROM word_audio WHERE audio_key = ? AND status = 'published'").bind(id).first();
  if (!row) return fail('not_found');
  const etag = `"${String(row.h).slice(0, 24)}${kind === 'timeline' ? 't' : ''}"`;
  const headers = { 'content-type': row.mime, 'cache-control': 'public, max-age=31536000, immutable', etag, ...CORS };
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const obj = await env.BUCKET.get(row.k);
  if (!obj) return fail('not_found', { reason: 'object' });
  if (obj.size) headers['content-length'] = String(obj.size);
  return new Response(obj.body, { status: 200, headers });
}

const WORD_KEY = /^d(\d{2})-(es-MX|es-ES)-([A-Za-z]{2,20})-([0-9a-f]{12})$/;
const WORD_ID = /^w-[a-z0-9-]{1,48}$/;
const WORD_AUDIO = { maxWords: 30, maxMs: 180000, ext: { 'audio/ogg': 'ogg', 'audio/wav': 'wav' } };

function wordAudioPublic(row) {
  return {
    key: row.audio_key, day: row.plan_day, target_locale: row.accent, word_ids: safeParse(row.word_ids, []), segs: safeParse(row.segs, []), voice: row.voice,
    mime_type: row.mime_type, size_bytes: row.size_bytes, duration_ms: row.duration_ms, content_hash: row.content_hash, url: `/v1/library/blob/wordaudio/${row.audio_key}`,
  };
}

async function getWordAudio(env, key) {
  return env.DB.prepare("SELECT * FROM word_audio WHERE audio_key = ? AND status = 'published'").bind(key).first();
}

async function wordAudioDetail(env, key) {
  if (!WORD_KEY.test(key)) return fail('invalid_request', { reason: 'key' });
  const row = await getWordAudio(env, key);
  return row ? ok({ audio: wordAudioPublic(row) }) : fail('not_found');
}

async function validWordAudio(cfg, key, b) {
  const mk = WORD_KEY.exec(key);
  if (!mk || Number(mk[1]) < 1) return { error: 'invalid_request', reason: 'key' };
  const ids = Array.isArray(b.word_ids) ? b.word_ids.map(String) : [], source = String(b.source || '');
  if (!ids.length || ids.length > WORD_AUDIO.maxWords || !ids.every((x) => WORD_ID.test(x)) || new Set(ids).size !== ids.length) return { error: 'invalid_content', reason: 'word_ids' };
  if (source.length > 8000 || (await sha256Hex(source)).slice(0, 12) !== mk[4] || !ids.every((x) => source.includes(x))) return { error: 'invalid_content', reason: 'key_mismatch' };
  const dur = Math.floor(Number(b.duration_ms) || 0);
  if (dur < 1000 || dur > WORD_AUDIO.maxMs) return { error: 'invalid_content', reason: 'duration_ms' };
  const segs = Array.isArray(b.segs) ? b.segs : [];
  let last = -1;
  const good = segs.length === ids.length && segs.every((sg) => {
    if (!Array.isArray(sg) || sg.length !== 2 || !sg.every(Number.isInteger) || sg[0] < last || sg[1] - sg[0] < 60 || sg[1] - sg[0] > 4000 || sg[1] > dur + 50) return false;
    last = sg[1];
    return true;
  });
  if (!good) return { error: 'invalid_content', reason: 'segs' };
  const mime = String(b.mime_type || ''), size = Math.floor(Number(b.size_bytes) || 0);
  if (!WORD_AUDIO.ext[mime]) return { error: 'invalid_content', reason: 'mime_type' };
  if (size < 1024) return { error: 'invalid_content', reason: 'size' };
  if (size > cfg.MAX_WORD_AUDIO_BYTES) return { error: 'too_large' };
  if (!validSha(b.sha256)) return { error: 'invalid_request', reason: 'sha256' };
  return { day: Number(mk[1]), region: mk[2], voice: mk[3], ids, segs, dur, mime, size };
}

async function reserveWordAudio(env, request, cfg, who, now, key) {
  const blocked = await gate(env, cfg, who, 'reserve', now);
  if (blocked) return blocked;
  const { body, error } = await readJson(request, 32768);
  if (error) return fail(error);
  const v = await validWordAudio(cfg, key, body);
  if (v.error) return fail(v.error, { reason: v.reason });
  if (await getWordAudio(env, key)) return fail('duplicate', { key });
  const rid = randomId('r_');
  const r = await reserve(env, cfg, {
    keys: ['total', WORD_AUDIO_KEY], bytes: v.size,
    reservation: { reservation_id: rid, kind: 'wordaudio', slot_key: 'wordaudio:' + key, install_hash: who.install, object_key: `word-audio/${v.region}/${key}.${WORD_AUDIO.ext[v.mime]}`, mime_type: v.mime, sha256: body.sha256,
      meta: { day: v.day, region: v.region, voice: v.voice, ids: v.ids, segs: v.segs, duration_ms: v.dur, size: v.size, contributor: who.install } },
  }, now);
  if (!r.ok) return fail(r.error, { reason: r.key || 'another_upload' });
  return ok({ status: 'reserved', reservation_id: rid, upload_url: `/v1/library/upload/${rid}`, expires_at: now + cfg.RESERVATION_TTL_MS });
}

async function publishWordAudio(env, request, cfg, who, now, key) {
  const blocked = await gate(env, cfg, who, 'audio', now);
  if (blocked) return blocked;
  const { body, error } = await readJson(request, 2048);
  if (error) return fail(error);
  const res = await getReservation(env.DB, String(body.reservation_id || ''));
  if (!res || res.kind !== 'wordaudio' || res.slot_key !== 'wordaudio:' + key || res.install_hash !== who.install) return fail('not_found');
  if (res.state !== 'uploaded') return fail('invalid_request', { reason: 'state', state: res.state });
  const m = JSON.parse(res.meta || '{}'), db = env.DB;
  try {
    await db.batch([
      db.prepare(`INSERT OR REPLACE INTO word_audio (audio_key, plan_day, accent, learning_lang, word_ids, segs, voice, object_key, mime_type, size_bytes, duration_ms, content_hash, quota_keys, status, contributor_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)`).bind(key, m.day, m.region, LEARNING, JSON.stringify(m.ids), JSON.stringify(m.segs), m.voice, res.object_key, res.mime_type, m.size, m.duration_ms, res.sha256, res.quota_keys, m.contributor, now),
      ...commitStmts(db, res, Number(m.size) || 0, now), dailyStmt(db, now, 'audio', Number(m.size) || 0),
    ]);
  } catch (_) {
    return fail('server_error', { reason: 'finalize_pending' });
  }
  return ok({ status: 'published', key });
}

async function report(env, request, cfg, who, now) {
  if (!who.install) return fail('forbidden');
  if (!(await rateOk(env, cfg, who, now))) return fail('rate_limited');
  const { body, error } = await readJson(request, 4096);
  if (error) return fail(error);
  const tt = String(body.target_type || '');
  if (!['master', 'asset', 'audio', 'texts', 'word_audio'].includes(tt)) return fail('invalid_request', { reason: 'target_type' });
  const tid = cleanText(body.target_id, 160);
  const mid = cleanText(body.master_lesson_id || (tt === 'master' ? tid : ''), 100);
  const reason = String(body.reason || '');
  if (!['wrong', 'inappropriate', 'copyright', 'private', 'bad_translation', 'bad_audio', 'bad_image', 'other'].includes(reason)) return fail('invalid_request', { reason: 'reason' });
  const loc = isLocale(body.support_lang || '') ? body.support_lang : '';
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO library_reports (target_type, target_id, master_lesson_id, support_lang, reason, note, reporter_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(tt, tid, mid, loc, reason, cleanText(body.note, 300), who.install, now).run();
  let status = 'received';
  if ((ins.meta && ins.meta.changes) > 0 && mid) {
    await env.DB.prepare('UPDATE master_lessons SET reports = reports + 1 WHERE master_lesson_id = ?').bind(mid).run();
    const n = await env.DB.prepare("SELECT COUNT(DISTINCT reporter_hash) AS n FROM library_reports WHERE master_lesson_id = ? AND status = 'open'").bind(mid).first();
    if ((n && n.n) >= cfg.REPORT_AUTOHIDE) {
      const ch = await env.DB.prepare("UPDATE master_lessons SET status = 'pending_review', updated_at = ? WHERE master_lesson_id = ? AND status = 'published'").bind(now, mid).run();
      if ((ch.meta && ch.meta.changes) > 0) {
        await env.DB.prepare("INSERT INTO library_moderation_log (action, target_type, target_id, note, actor, created_at) VALUES ('auto_hide', 'master', ?, ?, 'reports', ?)").bind(mid, `reports=${n.n}`, now).run();
        status = 'pending_review';
      }
    }
  }
  return ok({ status });
}

async function quotaView(env, cfg) {
  const budgets = localeBudgets(cfg), shared = ['total', LESSON_KEY, WORD_AUDIO_KEY], locales = Object.keys(budgets).map(localeKey);
  const counts = Object.keys(CONTENT_TYPES).flatMap((t) => LEVELS.map((l) => countKey(t, l)));
  const rows = await readRows(env.DB, shared.concat(locales, counts));
  const view = (k) => {
    const r = rows[k] || {}, lim = limitFor(cfg, k), used = (r.used_bytes || 0) + (r.reserved_bytes || 0), n = (r.used_count || 0) + (r.reserved_count || 0);
    return lim.count ? { used: n, limit: lim.count, full: n >= lim.count } : { used_bytes: r.used_bytes || 0, reserved_bytes: r.reserved_bytes || 0, limit_bytes: lim.bytes, warn: used >= lim.bytes * cfg.WARN_RATIO, full: used >= lim.bytes };
  };
  return {
    budget: { free_plan_bytes: cfg.FREE_PLAN_R2_BYTES, other_r2_usage_bytes: cfg.OTHER_R2_USAGE_BYTES, effective_budget_bytes: cfg.EFFECTIVE_BUDGET_BYTES, planned_bytes: sumLocaleBudgets(cfg) },
    total: view('total'), lessons: view(LESSON_KEY), word_audio: view(WORD_AUDIO_KEY), paused: cfg.PAUSED,
    locales: Object.fromEntries(Object.keys(budgets).map((l) => [l, { tier: localeTier(l), ...view(localeKey(l)) }])),
    levels: Object.fromEntries(Object.keys(CONTENT_TYPES).map((t) => [t, Object.fromEntries(LEVELS.map((l) => [l, view(countKey(t, l))]))])),
  };
}

function configView(cfg) {
  return ok({
    service: 'vozneli-community-library', learning_langs: LEARNING_LANGS, target_locales: TARGET_LOCALES, content_types: Object.keys(CONTENT_TYPES), resources: RESOURCES, levels: LEVELS,
    limits: { max_master_bytes: cfg.MAX_MASTER_BYTES, max_image_bytes: cfg.MAX_IMAGE_BYTES, max_audio_bytes: cfg.MAX_AUDIO_BYTES, max_word_audio_bytes: cfg.MAX_WORD_AUDIO_BYTES }, paused: cfg.PAUSED,
  }, 200, { 'cache-control': 'public, max-age=3600' });
}

async function isAdmin(request, env) {
  const token = String(env.ADMIN_TOKEN || '');
  if (token.length < 24) return false;
  const got = String(request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (got.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < token.length; i++) diff |= token.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

async function removeObjects(env, keys) {
  const list = keys.filter(Boolean);
  for (let i = 0; i < list.length; i += 900) {
    try { await env.BUCKET.delete(list.slice(i, i + 900)); } catch (_) {}
  }
}

async function removeLesson(env, row, now) {
  const db = env.DB, id = row.master_lesson_id, keys = [row.object_key], stmts = [db.prepare("UPDATE master_lessons SET status = 'removed', updated_at = ? WHERE master_lesson_id = ?").bind(now, id), ...freeStmts(db, row.quota_keys, row.count_key, row.size_bytes, now)];
  let freed = row.size_bytes;
  for (const [table, idCol, cols] of [['localized_lessons', 'localization_id', ['localized_content_key']], ['master_assets', 'asset_id', ['object_key']], ['localized_audio', 'audio_id', ['object_key', 'timeline_key']]]) {
    const r = await db.prepare(`SELECT * FROM ${table} WHERE master_lesson_id = ? AND status = 'published'`).bind(id).all();
    for (const x of r.results || []) {
      const size = x.size_bytes + (x.timeline_bytes || 0);
      stmts.push(db.prepare(`UPDATE ${table} SET status = 'removed' WHERE ${idCol} = ?`).bind(x[idCol]), ...freeStmts(db, x.quota_keys, '', size, now));
      keys.push(...cols.map((c) => x[c])); freed += size;
    }
  }
  stmts.push(db.prepare('DELETE FROM master_search WHERE master_lesson_id = ?').bind(id));
  await db.batch(stmts);
  await removeObjects(env, keys);
  return freed;
}

const REMOVABLE = {
  asset: ['master_assets', 'asset_id', ['object_key']], audio: ['localized_audio', 'audio_id', ['object_key', 'timeline_key']],
  texts: ['localized_lessons', 'localization_id', ['localized_content_key']], word_audio: ['word_audio', 'audio_key', ['object_key']],
};

async function moderate(env, request, now) {
  const { body, error } = await readJson(request, 4096);
  if (error) return fail(error);
  const action = String(body.action || ''), type = String(body.target_type || ''), id = String(body.target_id || ''), db = env.DB;
  let freed = 0, status = 'removed';
  if (type === 'master') {
    const row = await getLesson(env, id);
    if (!row) return fail('not_found');
    if (!['hide', 'restore', 'remove'].includes(action)) return fail('invalid_request', { reason: 'action' });
    if (row.status !== 'removed') {
      if (action === 'remove') freed = await removeLesson(env, row, now);
      else { status = action === 'hide' ? 'hidden' : 'published'; await db.prepare('UPDATE master_lessons SET status = ?, updated_at = ? WHERE master_lesson_id = ?').bind(status, now, id).run(); }
      if (action !== 'hide') await db.prepare("UPDATE library_reports SET status = ? WHERE master_lesson_id = ? AND status = 'open'").bind(action === 'remove' ? 'resolved' : 'dismissed', id).run();
    }
  } else if (REMOVABLE[type]) {
    if (action !== 'remove') return fail('invalid_request', { reason: 'action' });
    const [table, idCol, cols] = REMOVABLE[type];
    const x = await db.prepare(`SELECT * FROM ${table} WHERE ${idCol} = ? AND status = 'published'`).bind(id).first();
    if (!x) return fail('not_found');
    freed = x.size_bytes + (x.timeline_bytes || 0);
    const stmts = [db.prepare(`UPDATE ${table} SET status = 'removed' WHERE ${idCol} = ?`).bind(id), ...freeStmts(db, x.quota_keys, '', freed, now)];
    if (type === 'asset') stmts.push(db.prepare('UPDATE master_lessons SET image_count = MAX(0, image_count - 1), asset_manifest_version = asset_manifest_version + 1, updated_at = ? WHERE master_lesson_id = ?').bind(now, x.master_lesson_id));
    if (type === 'texts') stmts.push(db.prepare('DELETE FROM localized_lessons WHERE localization_id = ?').bind(id), db.prepare('DELETE FROM master_search WHERE master_lesson_id = ? AND support_lang = ?').bind(x.master_lesson_id, x.support_lang));
    await db.batch(stmts);
    await removeObjects(env, cols.map((c) => x[c]));
  } else return fail('invalid_request', { reason: 'target_type' });
  await db.prepare('INSERT INTO library_moderation_log (action, target_type, target_id, note, actor, bytes_freed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(action, type, id, cleanText(body.note, 300), 'admin', freed, now).run();
  return ok({ status, bytes_freed: freed });
}

const SETTABLE = ['OTHER_R2_USAGE_BYTES', 'LIBRARY_BUDGET_BYTES', 'LESSON_BUDGET_BYTES', 'WORD_AUDIO_BUDGET_BYTES', 'SAFETY_RESERVE_BYTES', 'LOCALE_BUDGET_MAIN_BYTES', 'LOCALE_BUDGET_FULL_BYTES', 'LOCALE_BUDGET_PARTIAL_BYTES', 'D1_DAILY_WRITE_BUDGET', 'LOCALE_CAPS', 'PAUSED', 'CEFR_QUOTAS_JSON'];

async function adminSettings(env, request, now) {
  const { body, error } = await readJson(request, 16384);
  if (error) return fail(error);
  const stmts = [];
  for (const [k, v] of Object.entries(body || {})) {
    if (!SETTABLE.includes(k)) return fail('invalid_request', { reason: 'key', key: k });
    if (['LOCALE_CAPS', 'CEFR_QUOTAS_JSON'].includes(k)) {
      const text = typeof v === 'string' ? v : JSON.stringify(v);
      try { JSON.parse(text); } catch (_) { return fail('invalid_request', { reason: 'json', key: k }); }
      stmts.push(settingStmt(env.DB, k, text, now));
    } else if (k === 'PAUSED') stmts.push(settingStmt(env.DB, k, v ? '1' : '0', now));
    else {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) return fail('invalid_request', { reason: 'number', key: k });
      stmts.push(settingStmt(env.DB, k, Math.floor(n), now));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  const cfg = await configFor(env);
  return ok({ effective_budget_bytes: cfg.EFFECTIVE_BUDGET_BYTES, locale_budgets_bytes: sumLocaleBudgets(cfg), settings: cfg.settings });
}

async function adminUsage(env, cfg, now) {
  const data = await quotaView(env, cfg);
  const daily = await env.DB.prepare('SELECT * FROM library_daily ORDER BY day DESC LIMIT 14').all();
  const stats = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM master_lessons WHERE status = 'published') AS lessons, (SELECT COUNT(*) FROM localized_lessons WHERE status = 'published') AS texts, (SELECT COUNT(*) FROM master_assets WHERE status = 'published') AS images, (SELECT COUNT(*) FROM localized_audio WHERE status = 'published') AS audio, (SELECT COUNT(*) FROM word_audio WHERE status = 'published') AS word_audio, (SELECT COUNT(*) FROM library_reservations WHERE state IN ('reserved', 'uploading', 'uploaded')) AS active_reservations, (SELECT COUNT(*) FROM library_reports WHERE status = 'open') AS open_reports").first();
  const today = (daily.results || []).find((d) => d.day === dayKey(now)) || { writes: 0 }, d1 = Number(cfg.settings.d1_size_bytes) || 0, warnings = [];
  if (data.total.warn) warnings.push('r2_total_near_limit');
  if (data.lessons.warn) warnings.push('lessons_near_limit');
  for (const [l, v] of Object.entries(data.locales)) if (v.warn) warnings.push('locale_near_limit:' + l);
  if (sumLocaleBudgets(cfg) > cfg.EFFECTIVE_BUDGET_BYTES) warnings.push('locale_budgets_exceed_total');
  if (today.writes >= cfg.D1_DAILY_WRITE_BUDGET * cfg.WARN_RATIO) warnings.push('d1_writes_near_daily_budget');
  if (d1 >= cfg.D1_BUDGET_BYTES * cfg.WARN_RATIO) warnings.push('d1_size_near_budget');
  return ok({ ...data, stats, daily: daily.results || [], d1_size_bytes: d1, d1_budget_bytes: cfg.D1_BUDGET_BYTES, r2_measured_bytes: Number(cfg.settings.r2_measured_bytes) || null, r2_drift_bytes: Number(cfg.settings.r2_drift_bytes) || 0, warnings });
}

async function adminReports(env, url) {
  const st = url.searchParams.get('status') || 'open';
  const r = await env.DB.prepare('SELECT * FROM library_reports WHERE status = ? ORDER BY created_at DESC LIMIT 100').bind(st).all();
  return ok({ reports: r.results || [] });
}

export async function handle(request, env, now = Date.now()) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const url = new URL(request.url), path = url.pathname.replace(/\/+$/, '') || '/', m = request.method;
  if (path === '/' || path === '/health') return ok({ service: 'vozneli-community-library', db: !!env.DB, bucket: !!env.BUCKET, salt: !!env.INSTALL_SALT, admin: String(env.ADMIN_TOKEN || '').length >= 24 });
  if (!env.DB || !env.BUCKET) return fail('server_error', { reason: 'bindings' });
  const cfg = await configFor(env), who = await identity(request, env), seg = path.split('/').filter(Boolean).map(decodeURIComponent);
  if (seg[0] === 'v1' && seg[1] === 'admin') {
    if (!(await isAdmin(request, env))) return fail('forbidden');
    if (m === 'GET' && seg[2] === 'usage') return adminUsage(env, cfg, now);
    if (m === 'GET' && seg[2] === 'reports') return adminReports(env, url);
    if (m === 'POST' && seg[2] === 'settings') return adminSettings(env, request, now);
    if (m === 'POST' && seg[2] === 'moderate') return moderate(env, request, now);
    if (m === 'POST' && seg[2] === 'reconcile') return ok(await reconcile(env, now, { force: true }));
    return fail('not_found');
  }
  if (seg[0] !== 'v1' || seg[1] !== 'library') return fail('not_found');
  const s = seg.slice(2), n = s.length, once = (op, fn) => idempotent(env, request, who, op, now, fn);
  if (m === 'GET') {
    if (s[0] === 'config' && n === 1) return configView(cfg);
    if (s[0] === 'quota' && n === 1) return ok(await quotaView(env, cfg));
    if (s[0] === 'lessons' && n === 1) return search(env, url);
    if (s[0] === 'lessons' && n === 2) return lessonDetail(env, request, url, s[1]);
    if (s[0] === 'blob' && n === 3) return blob(env, request, s[1], s[2]);
    if (s[0] === 'wordaudio' && n === 2) return wordAudioDetail(env, s[1]);
    return fail('not_found');
  }
  if (m === 'PUT' && s[0] === 'upload' && n === 2) return upload(env, request, cfg, who, now, s[1]);
  if (m !== 'POST') return fail('not_found');
  if (s[0] === 'upload' && s[2] === 'cancel' && n === 3) return cancelUpload(env, cfg, who, now, s[1]);
  if (s[0] === 'report' && n === 1) return report(env, request, cfg, who, now);
  if (s[0] === 'wordaudio' && s[2] === 'reserve' && n === 3) return once('word_audio_reserve', () => reserveWordAudio(env, request, cfg, who, now, s[1]));
  if (s[0] === 'wordaudio' && s[2] === 'publish' && n === 3) return once('word_audio', () => publishWordAudio(env, request, cfg, who, now, s[1]));
  if (s[0] !== 'lessons') return fail('not_found');
  if (n === 1) return once('master', () => publishLesson(env, request, cfg, who, now));
  if (s[2] === 'texts' && n === 3) return once('texts', () => postTexts(env, request, cfg, who, now, s[1]));
  if (s[2] === 'withdraw' && n === 3) return withdraw(env, who, now, s[1]);
  if (s[2] === 'assets' && s[3] === 'reserve' && n === 4) return once('asset_reserve', () => reserveAsset(env, request, cfg, who, now, s[1]));
  if (s[2] === 'assets' && s[3] === 'contribute' && n === 4) return once('asset', () => contributeAsset(env, request, cfg, who, now, s[1]));
  if (s[2] === 'audio' && s[4] === 'reserve' && n === 5) return once('audio_reserve', () => reserveAudio(env, request, cfg, who, now, s[1], s[3]));
  if (s[2] === 'audio' && s[4] === 'publish' && n === 5) return once('audio', () => publishAudio(env, request, cfg, who, now, s[1], s[3]));
  return fail('not_found');
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env, Date.now());
    } catch (e) {
      return fail(/D1_ERROR|daily|limit exceeded/i.test(String((e && e.message) || e)) ? 'daily_limit' : 'server_error');
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(reconcile(env, Date.now(), {}).catch(() => null));
  },
};
