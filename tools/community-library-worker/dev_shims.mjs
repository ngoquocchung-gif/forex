import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export function migrations() {
  return fs.readdirSync(path.join(DIR, 'migrations')).filter((f) => f.endsWith('.sql')).sort().map((f) => fs.readFileSync(path.join(DIR, 'migrations', f), 'utf8'));
}

export function createD1(file = ':memory:', opts = {}) {
  const sql = new DatabaseSync(file);
  for (const m of migrations().slice(0, opts.upto ?? Infinity)) sql.exec(m);
  const stats = { reads: 0, writes: 0, queries: 0 };
  const rowsOf = (q) => /^\s*(SELECT|WITH)\b/i.test(q) || /\bRETURNING\b/i.test(q);
  function prepare(q) {
    let args = [];
    const s = {
      _q: q,
      bind(...a) { args = a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)); return s; },
      _exec() {
        stats.queries++;
        const st = sql.prepare(q);
        if (rowsOf(q)) {
          const results = st.all(...args).map((r) => ({ ...r }));
          stats.reads += results.length;
          if (/\bRETURNING\b/i.test(q)) stats.writes += results.length;
          return { results, success: true, meta: { changes: /\bRETURNING\b/i.test(q) ? results.length : 0, size_after: 0 } };
        }
        const r = st.run(...args);
        stats.writes += Number(r.changes);
        return { results: [], success: true, meta: { changes: Number(r.changes), rows_written: Number(r.changes), size_after: 0 } };
      },
      async first() { const r = s._exec(); return (r.results && r.results[0]) || null; },
      async all() { return s._exec(); },
      async run() { return s._exec(); },
    };
    return s;
  }
  return {
    prepare,
    async batch(list) {
      sql.exec('BEGIN');
      try {
        const out = list.map((st) => st._exec());
        sql.exec('COMMIT');
        return out;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw new Error('D1_ERROR: ' + e.message);
      }
    },
    async exec(q) { sql.exec(q); },
    _sql: sql,
    _stats: stats,
  };
}

async function bytesOf(v) {
  if (v == null) return new Uint8Array();
  if (typeof v === 'string') return new TextEncoder().encode(v);
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (typeof v.arrayBuffer === 'function') return new Uint8Array(await v.arrayBuffer());
  if (typeof v.getReader === 'function') {
    const parts = [];
    const r = v.getReader();
    for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); }
    return new Uint8Array(Buffer.concat(parts.map((p) => Buffer.from(p))));
  }
  throw new Error('unsupported body');
}

export function createR2(opts = {}) {
  const store = new Map();
  const ops = { classA: 0, classB: 0, deletes: 0 };
  const clock = opts.clock || (() => Date.now());
  const fail = { put: 0 };
  const view = (key, o, bytes) => ({
    key, size: o.bytes.length, etag: o.etag, httpEtag: '"' + o.etag + '"', uploaded: new Date(o.uploaded), httpMetadata: o.meta,
    body: new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } }),
    async text() { return new TextDecoder().decode(bytes); },
    async json() { return JSON.parse(new TextDecoder().decode(bytes)); },
    async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length); },
  });
  return {
    async put(key, value, o = {}) {
      ops.classA++;
      if (fail.put > 0) { fail.put--; throw new Error('simulated R2 failure'); }
      const bytes = await bytesOf(value);
      if (o.sha256) {
        const h = crypto.createHash('sha256').update(bytes).digest('hex');
        if (h !== o.sha256) throw new Error('The SHA-256 checksum you specified did not match what we received.');
      }
      const etag = crypto.createHash('md5').update(bytes).digest('hex');
      store.set(key, { bytes, meta: o.httpMetadata || {}, uploaded: clock(), etag });
      return { key, size: bytes.length, etag };
    },
    async get(key, o = {}) {
      ops.classB++;
      const obj = store.get(key);
      if (!obj) return null;
      let b = obj.bytes;
      if (o.range) b = b.slice(o.range.offset || 0, (o.range.offset || 0) + (o.range.length || b.length));
      return view(key, obj, b);
    },
    async head(key) {
      ops.classB++;
      const obj = store.get(key);
      return obj ? { key, size: obj.bytes.length, etag: obj.etag, uploaded: new Date(obj.uploaded) } : null;
    },
    async delete(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) { if (store.delete(k)) ops.deletes++; }
    },
    async list(o = {}) {
      ops.classA++;
      const all = [...store.keys()].filter((k) => !o.prefix || k.startsWith(o.prefix)).sort();
      const start = o.cursor ? all.findIndex((k) => k > o.cursor) : 0;
      const from = start < 0 ? all.length : start;
      const limit = o.limit || 1000;
      const page = all.slice(from, from + limit);
      const truncated = from + limit < all.length;
      return { objects: page.map((k) => ({ key: k, size: store.get(k).bytes.length, uploaded: new Date(store.get(k).uploaded) })), truncated, cursor: truncated ? page[page.length - 1] : undefined };
    },
    _store: store,
    _ops: ops,
    _fail: fail,
  };
}
