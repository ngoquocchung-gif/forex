import { configFor, release, settingStmt } from './db.js';
import { finalizeLesson } from './worker.js';

const DAY = 86400000;

const SOURCES = [
  "SELECT object_key AS k FROM master_lessons WHERE status <> 'removed' AND object_key IN ",
  "SELECT localized_content_key AS k FROM localized_lessons WHERE status = 'published' AND localized_content_key IN ",
  "SELECT object_key AS k FROM master_assets WHERE status = 'published' AND object_key IN ",
  "SELECT object_key AS k FROM localized_audio WHERE status = 'published' AND object_key IN ",
  "SELECT timeline_key AS k FROM localized_audio WHERE status = 'published' AND timeline_key IN ",
  "SELECT object_key AS k FROM word_audio WHERE status = 'published' AND object_key IN ",
];

async function referenced(env, keys) {
  const refs = new Set();
  const active = await env.DB.prepare("SELECT object_key, extra_key FROM library_reservations WHERE state IN ('reserved', 'uploading', 'uploaded')").all();
  for (const r of active.results || []) { refs.add(r.object_key); refs.add(r.extra_key); }
  for (let i = 0; i < keys.length; i += 90) {
    const part = keys.slice(i, i + 90);
    for (const q of SOURCES) for (const row of (await env.DB.prepare(q + `(${part.map(() => '?').join(',')})`).bind(...part).all()).results || []) refs.add(row.k);
  }
  return refs;
}

async function accountR2Usage(env, now) {
  const token = String(env.CF_API_TOKEN || ''), account = String(env.CF_ACCOUNT_ID || '');
  if (!token || !account) return null;
  const query = 'query($a: string!, $s: Time!, $e: Time!) { viewer { accounts(filter: {accountTag: $a}) { r2StorageAdaptiveGroups(limit: 1000, filter: {datetime_geq: $s, datetime_leq: $e}, orderBy: [datetime_DESC]) { max { payloadSize metadataSize } dimensions { bucketName datetime } } } } }';
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { a: account, s: new Date(now - 2 * DAY).toISOString(), e: new Date(now).toISOString() } }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const groups = (((((data || {}).data || {}).viewer || {}).accounts || [])[0] || {}).r2StorageAdaptiveGroups || [];
  const latest = {};
  for (const g of groups) {
    const b = g.dimensions && g.dimensions.bucketName;
    if (b && !latest[b]) latest[b] = (Number(g.max && g.max.payloadSize) || 0) + (Number(g.max && g.max.metadataSize) || 0);
  }
  const mine = String(env.BUCKET_NAME || 'vozneli-community-library');
  const other = Object.entries(latest).filter(([b]) => b !== mine).reduce((s, [, v]) => s + v, 0);
  return { other, buckets: latest };
}

export async function reconcile(env, now, opts = {}) {
  const out = { expired: 0, finalized: 0, purged: 0, audited: 0, orphans_deleted: 0, measured_bytes: null, drift_bytes: null, other_r2_usage_bytes: null };
  if (!env.DB || !env.BUCKET) return out;
  const cfg = await configFor(env);
  const due = await env.DB.prepare("SELECT * FROM library_reservations WHERE state IN ('reserved', 'uploading', 'uploaded') AND expires_at < ? ORDER BY expires_at LIMIT 40").bind(now).all();
  for (const res of due.results || []) {
    if (res.state === 'uploaded' && res.kind === 'master' && res.object_key) {
      const both = (await env.BUCKET.head(res.object_key)) && (await env.BUCKET.head(res.extra_key));
      if (both) {
        const r = await finalizeLesson(env, cfg, res, now);
        if (r.status === 200) { out.finalized++; continue; }
      }
    }
    const keys = [res.object_key, res.extra_key].filter(Boolean);
    if (keys.length) { try { await env.BUCKET.delete(keys); } catch (_) {} }
    await release(env, res, now, 'expired');
    out.expired++;
  }
  const p = await env.DB.batch([
    env.DB.prepare('DELETE FROM library_idempotency WHERE created_at < ?').bind(now - 2 * DAY),
    env.DB.prepare('DELETE FROM library_rate WHERE window_start < ?').bind(now - 2 * DAY),
    env.DB.prepare("DELETE FROM library_reservations WHERE state IN ('published', 'released', 'expired') AND updated_at < ?").bind(now - 7 * DAY),
  ]);
  out.purged = p.reduce((s, r) => s + ((r && r.meta && r.meta.changes) || 0), 0);
  const cursor = cfg.settings.audit_cursor || undefined;
  const listed = await env.BUCKET.list({ cursor, limit: Math.max(10, Math.min(500, cfg.AUDIT_PAGE)) });
  const objects = listed.objects || [];
  out.audited = objects.length;
  const refs = await referenced(env, objects.map((o) => o.key));
  const orphans = objects.filter((o) => !refs.has(o.key) && now - new Date(o.uploaded).getTime() > DAY).map((o) => o.key);
  if (orphans.length) {
    try { await env.BUCKET.delete(orphans); out.orphans_deleted = orphans.length; } catch (_) {}
    await env.DB.prepare("INSERT INTO library_moderation_log (action, target_type, target_id, note, actor, created_at) VALUES ('orphan_deleted', 'object', ?, ?, 'reconcile', ?)").bind(orphans[0], `count=${orphans.length}`, now).run();
  }
  const pageBytes = objects.filter((o) => !orphans.includes(o.key)).reduce((s, o) => s + (Number(o.size) || 0), 0);
  const sum = (Number(cfg.settings.audit_sum) || 0) + pageBytes;
  const stmts = [];
  if (listed.truncated && listed.cursor) {
    stmts.push(settingStmt(env.DB, 'audit_cursor', listed.cursor, now), settingStmt(env.DB, 'audit_sum', sum, now));
  } else {
    const total = await env.DB.prepare("SELECT used_bytes FROM library_quota_usage WHERE quota_key = 'total'").first();
    const counted = Number(total && total.used_bytes) || 0;
    out.measured_bytes = sum;
    out.drift_bytes = sum - counted;
    stmts.push(settingStmt(env.DB, 'audit_cursor', '', now), settingStmt(env.DB, 'audit_sum', 0, now), settingStmt(env.DB, 'r2_measured_bytes', sum, now), settingStmt(env.DB, 'r2_drift_bytes', sum - counted, now));
    if (sum > counted && total) stmts.push(env.DB.prepare("UPDATE library_quota_usage SET used_bytes = ?, updated_at = ? WHERE quota_key = 'total'").bind(sum, now));
  }
  const lastCf = Number(cfg.settings.cf_usage_at) || 0;
  if (opts.force || now - lastCf > 6 * 3600000) {
    try {
      const u = await accountR2Usage(env, now);
      if (u) {
        out.other_r2_usage_bytes = u.other;
        const floor = Number(env.OTHER_R2_USAGE_BYTES) || 0;
        stmts.push(settingStmt(env.DB, 'OTHER_R2_USAGE_BYTES', Math.max(floor, Math.ceil(u.other)), now));
      }
      stmts.push(settingStmt(env.DB, 'cf_usage_at', now, now));
    } catch (_) {}
  }
  if (stmts.length) await env.DB.batch(stmts);
  return out;
}
