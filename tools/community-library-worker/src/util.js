export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
  'access-control-allow-headers': 'content-type, x-install-id, idempotency-key, authorization, if-none-match',
  'access-control-expose-headers': 'etag',
  'access-control-max-age': '86400',
};

export function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...extra },
  });
}

export const STATUS = {
  duplicate: 409,
  already_filled: 409,
  version_conflict: 409,
  slot_busy: 409,
  published: 200,
  quota_full: 507,
  category_quota_full: 507,
  level_quota_full: 507,
  locale_quota_full: 507,
  audio_quota_full: 507,
  invalid_content: 400,
  invalid_locale: 400,
  invalid_request: 400,
  too_large: 413,
  pending_review: 409,
  not_found: 404,
  forbidden: 403,
  rate_limited: 429,
  daily_limit: 429,
  upload_failed: 502,
  paused: 503,
  server_error: 500,
};

export function fail(error, extra = {}) {
  return json({ ok: false, error, ...extra }, STATUS[error] || 400);
}

const enc = new TextEncoder();

export async function sha256Hex(data) {
  const buf = typeof data === 'string' ? enc.encode(data) : data;
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  }
  return JSON.stringify(v === undefined ? null : v);
}

export const byteLength = (s) => enc.encode(s).length;

export function randomId(prefix = '') {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return prefix + [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function spanishText(doc) {
  const parts = [doc.title && doc.title.es, doc.goal && doc.goal.es];
  for (const s of doc.segments || []) if (s.kind === 'dialogue') parts.push(s.text);
  for (const w of doc.glossary || []) parts.push(w.text);
  for (const i of Object.values(doc.items || {})) parts.push(...(i.choices || []), i.model, ...(i.accept || []));
  for (const n of Object.values((doc.roleplay && doc.roleplay.nodes) || {})) parts.push(n.say);
  return parts.filter((x) => typeof x === 'string').join(' ');
}

const COMMON = {
  es: 'no a o si ha el la los las un una de del que y en es por para con su se lo al como más pero muy sí mi me te le hay está están estoy soy qué cómo dónde cuánto cuándo quién este esta esto usted gracias favor buenos buenas días tardes hola aquí también quiero quisiera puedo tengo tiene son vale claro bien',
  en: 'the an and of to in is are was were it you your i my we she they this that these those for with on at be have do does did not can could would should will what where when how who which please thanks thank hello yes there here from about just want need like okay sure',
};
const BAG = Object.fromEntries(Object.entries(COMMON).map(([k, v]) => [k, new Set(v.split(' '))]));

export function isSpanish(text) {
  const words = String(text || '').toLowerCase().normalize('NFC').match(/[\p{L}]+/gu) || [];
  const n = (k) => words.filter((w) => BAG[k].has(w)).length;
  return words.length >= 20 && n('es') >= words.length * 0.12 && n('es') > n('en') * 3;
}

const STOP = new Set('el la los las un una de del que y en es por para con su se lo al a o no me te le sí si'.split(' '));

function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

export function simhash(text) {
  const words = String(text || '').toLowerCase().normalize('NFC').match(/[\p{L}]{2,}/gu) || [];
  const toks = words.filter((w) => !STOP.has(w));
  const feats = new Map();
  for (let i = 0; i < toks.length; i++) {
    const f = i + 1 < toks.length ? toks[i] + ' ' + toks[i + 1] : toks[i];
    feats.set(f, (feats.get(f) || 0) + 1);
    feats.set(toks[i], (feats.get(toks[i]) || 0) + 1);
  }
  const v = new Array(64).fill(0);
  for (const [f, w] of feats) {
    const hi = fnv(f, 2166136261), lo = fnv(f, 84696351);
    for (let b = 0; b < 32; b++) {
      v[b] += (hi >>> b) & 1 ? w : -w;
      v[32 + b] += (lo >>> b) & 1 ? w : -w;
    }
  }
  let hi = 0, lo = 0;
  for (let b = 0; b < 32; b++) { if (v[b] > 0) hi |= (1 << b); if (v[32 + b] > 0) lo |= (1 << b); }
  return (hi >>> 0).toString(16).padStart(8, '0') + (lo >>> 0).toString(16).padStart(8, '0');
}

export function hamming(a, b) {
  if (!a || !b || a.length !== 16 || b.length !== 16) return 64;
  let d = 0;
  for (let i = 0; i < 16; i += 8) {
    let x = (parseInt(a.slice(i, i + 8), 16) ^ parseInt(b.slice(i, i + 8), 16)) >>> 0;
    while (x) { x &= x - 1; d++; }
  }
  return d;
}

const PRIVATE = [
  ['email', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i],
  ['api_key', /AIza[0-9A-Za-z_\-]{20,}/],
  ['api_key', /\bsk-[A-Za-z0-9]{20,}/],
  ['api_key', /\bgsk_[A-Za-z0-9]{20,}/],
  ['token', /\b(?:bearer|token|access_token|api[_-]?key)\s*[:=]\s*[A-Za-z0-9._\-]{16,}/i],
  ['url_secret', /[?&](?:key|token|sig|signature)=[A-Za-z0-9._\-]{12,}/i],
];

export function privateHits(text) {
  const t = String(text || '');
  const hits = [];
  for (const [name, rx] of PRIVATE) {
    const all = t.match(new RegExp(rx.source, rx.flags.includes('g') ? rx.flags : rx.flags + 'g')) || [];
    if (name === 'email' && all.every((m) => /@(?:[\w-]+\.)*(?:example\.(?:com|net|org)|[\w-]+\.(?:example|test|invalid))$/i.test(m))) continue;
    if (all.length) hits.push(name);
  }
  return [...new Set(hits)];
}

export function allStrings(doc) {
  const out = [];
  const walk = (v) => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(doc);
  return out;
}

const SCRIPT = {
  Jpan: /[぀-ヿ一-鿿]/,
  Kore: /[가-힯ᄀ-ᇿ]/,
  Hans: /[一-鿿]/,
  Hant: /[一-鿿]/,
  Arab: /[؀-ۿݐ-ݿ]/,
  Hebr: /[֐-׿]/,
  Cyrl: /[Ѐ-ӿ]/,
  Thai: /[฀-๿]/,
  Deva: /[ऀ-ॿ]/,
  Beng: /[ঀ-৿]/,
  Grek: /[Ͱ-Ͽ]/,
};

const VI_MARKS = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;

export function scriptOk(locale, script, values, minLen = 4) {
  const list = values.filter((v) => typeof v === 'string' && v.trim().length >= minLen);
  if (!list.length) return { ok: false, reason: 'empty' };
  const rx = SCRIPT[script] || (locale === 'zh-Hans' || locale === 'zh-Hant' ? SCRIPT.Hans : null);
  if (rx) {
    const hit = list.filter((v) => rx.test(v)).length;
    if (hit / list.length < 0.6) return { ok: false, reason: 'wrong_script' };
  }
  const vi = list.filter((v) => VI_MARKS.test(v)).length / list.length;
  if (locale === 'vi' ? vi < 0.5 : vi > 0.2) return { ok: false, reason: 'mixed_language' };
  return { ok: true };
}

export function dayKey(now) {
  return new Date(now).toISOString().slice(0, 10);
}

export function cleanText(v, max = 200) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function magicOk(mime, bytes) {
  const b = bytes;
  if (!b || b.length < 12) return false;
  const s = (i, str) => [...str].every((c, j) => b[i + j] === c.charCodeAt(0));
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === 'image/png') return b[0] === 0x89 && s(1, 'PNG');
  if (mime === 'image/webp') return s(0, 'RIFF') && s(8, 'WEBP');
  if (mime === 'audio/wav') return s(0, 'RIFF') && s(8, 'WAVE');
  if (mime === 'audio/ogg') return s(0, 'OggS');
  if (mime === 'audio/webm') return b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
  if (mime === 'audio/mpeg') return s(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
  if (mime === 'audio/mp4') return s(4, 'ftyp');
  return false;
}

export function hasImageMetadata(mime, bytes) {
  const n = bytes.length;
  const find = (str) => {
    const c = [...str].map((x) => x.charCodeAt(0));
    outer: for (let i = 0; i + c.length <= n; i++) {
      for (let j = 0; j < c.length; j++) if (bytes[i + j] !== c[j]) continue outer;
      return true;
    }
    return false;
  };
  if (mime === 'image/jpeg') return find('Exif\u0000\u0000') || find('http://ns.adobe.com/xap/');
  if (mime === 'image/webp') return find('EXIF') || find('XMP ');
  if (mime === 'image/png') return find('eXIf') || find('iTXtXML:com.adobe.xmp');
  return false;
}
