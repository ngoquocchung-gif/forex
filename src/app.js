'use strict';
(function () {
  const Lx = (k, v) => window.AppI18n.t(k, v);
  Lx.map = (o) => window.AppI18n.lazy(o);
  const BUILD = '__BUILD__';
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const redactSecrets = (t) => String(t == null ? '' : t)
    .replace(/(AIza[0-9A-Za-z_\-]{8,}|AQ\.[0-9A-Za-z_\-.]{8,})/g, '[API key]')
    .replace(/([?&](?:key|access_token|token)=)[^&\s"']+/gi, '$1[API key]')
    .replace(/(Bearer\s+)[0-9A-Za-z_\-.]{8,}/gi, '$1[hidden]');
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const plugin = (name) => { try { return (Cap && Cap.Plugins && Cap.Plugins[name]) || (Cap && Cap.registerPlugin ? Cap.registerPlugin(name) : null); } catch (_) { return null; } };

  let toastTimer = null;
  function toast(text, ms = 2600) {
    const t = $('toast'); t.textContent = text; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }
  let dlgPending = null;
  function settleDialog() { if (dlgPending) { const f = dlgPending; dlgPending = null; f(); } }
  let sheetOnClose = null;
  function runSheetOnClose() { const f = sheetOnClose; sheetOnClose = null; if (f) { try { f(); } catch (e) { console.warn('[sheet]', e); } } }
  function sheet(html, onMount, opts) {
    settleDialog(); runSheetOnClose();
    opts = opts || {};
    const s = $('sheet'), card = $('sheetCard');
    card.className = 'sheet-card' + (opts.cls ? ' ' + opts.cls : ''); card.dataset.kind = opts.kind || '';
    card.innerHTML = html; s.hidden = false; card.scrollTop = 0;
    if (window.Ads) window.Ads.block('sheet', true);
    s.onclick = (e) => { if (e.target === s) closeSheet(); };
    card.querySelectorAll('[data-sheet-close]').forEach((b) => { b.onclick = () => closeSheet(); });
    sheetOnClose = opts.onClose || null;
    if (onMount) onMount(card);
  }
  function closeSheet() {
    settleDialog(); $('sheet').hidden = true; $('sheetCard').innerHTML = ''; $('sheetCard').className = 'sheet-card'; $('sheetCard').dataset.kind = '';
    if (window.Ads) window.Ads.block('sheet', false);
    runSheetOnClose();
  }
  const sheetHead = (icon, k, title, sub) => `<div class="vh-head sh-head"><span class="ri lg" style="--k:${k}"><svg class="ic"><use href="#${icon}"/></svg></span><span class="rt"><h2>${title}</h2>${sub ? `<small>${sub}</small>` : ''}</span><button class="icon sh-x" type="button" data-sheet-close aria-label="${Lx('app.sheet_head.dong')}"><svg class="ic"><use href="#i-close"/></svg></button></div>`;
  function alertBox(text) {
    sheet(`<div class="body" style="white-space:pre-wrap;font-size:16px;margin:6px 0 14px">${esc(text)}</div><button class="btn pri" id="okBtn">OK</button>`, (c) => { c.querySelector('#okBtn').onclick = closeSheet; });
  }
  function dialog(p) {
    p = p || {};
    return new Promise((resolve) => {
      const btns = (Array.isArray(p.buttons) && p.buttons.length ? p.buttons : [{ id: 'ok', type: 'ok' }]).slice(0, 3);
      const label = (b) => b.text || ({ ok: 'OK', close: Lx('app.dialog.dong'), cancel: Lx('app.dialog.huy'), destructive: Lx('app.dialog.xoa') }[b.type] || 'OK');
      const idOf = (b) => (b.id != null && b.id !== '' ? String(b.id) : (b.type === 'cancel' || b.type === 'close' ? 'cancel' : 'ok'));
      const cls = (b) => (b.type === 'destructive' ? 'btn danger' : b.type === 'cancel' || b.type === 'close' ? 'btn' : 'btn pri');
      let done = false;
      const finish = (id) => { if (done) return; done = true; dlgPending = null; closeSheet(); resolve(id); };
      sheet(`${p.title ? `<h2>${esc(p.title)}</h2>` : ''}<div class="body" style="white-space:pre-wrap;font-size:16px;margin:6px 0 14px">${esc(p.message || '')}</div>
        <div class="btnrow">${btns.map((b, i) => `<button class="${cls(b)}" data-dlg="${i}">${esc(label(b))}</button>`).join('')}</div>`, (c) => {
        c.querySelectorAll('[data-dlg]').forEach((el) => { el.onclick = () => finish(idOf(btns[Number(el.dataset.dlg)])); });
        $('sheet').onclick = (e) => { if (e.target === $('sheet')) finish(p.dismiss || 'cancel'); };
      });
      dlgPending = () => finish(p.dismiss || 'cancel');
    });
  }
  function friendlyGeminiError(status, body) {
    let msg = '', st = '', reasons = '';
    try {
      const d = typeof body === 'string' ? (/^\s*\{/.test(body) ? JSON.parse(body) : { error: { message: body } }) : (body || {});
      const e = (d && d.error) || d || {};
      msg = String(e.message || ''); st = String(e.status || '');
      reasons = (Array.isArray(e.details) ? e.details : []).map((x) => (x && x.reason) || '').join(' ');
    } catch (_) { msg = String(body || ''); }
    const all = msg + ' ' + st + ' ' + reasons, s = Number(status) || 0;
    if (!s) return navigator.onLine === false ? Lx('app.friendly_gemini_error.ban_dang_offline_bat_wi_fi') : Lx('app.friendly_gemini_error.khong_ket_noi_duoc_may_chu');
    if (/API_KEY_INVALID|API key not valid|API key expired|invalid api key/i.test(all)) {
      return /expired/i.test(all) ? Lx('app.friendly_gemini_error.api_key_da_het_han_tao')
        : Lx('app.friendly_gemini_error.api_key_khong_dung_kiem_tra');
    }
    if (/location is not supported|User location|unsupported_location/i.test(all)) return Lx('app.friendly_gemini_error.ai_cua_google_chua_ho_tro');
    if (s === 401) return Lx('app.friendly_gemini_error.key_khong_co_quyen_dung_ai');
    if (s === 403) {
      if (/SERVICE_DISABLED|has not been used|is disabled|not been enabled/i.test(all)) return Lx('app.friendly_gemini_error.project_cua_key_chua_bat_generative');
      if (/suspend|CONSUMER_SUSPENDED/i.test(all)) return Lx('app.friendly_gemini_error.key_hoac_project_da_bi_google');
      if (/BLOCKED|referer|restrict|not authorized/i.test(all)) return Lx('app.friendly_gemini_error.key_dang_bi_gioi_han_chan');
      return Lx('app.friendly_gemini_error.google_tu_choi_quyen_truy_cap');
    }
    if (s === 404) return Lx('app.friendly_gemini_error.model_nay_khong_con_duoc_cung');
    if (s === 429) return Lx('app.friendly_gemini_error.key_dang_cham_gioi_han_toc');
    if (s >= 500 && s <= 504) return Lx('app.friendly_gemini_error.may_chu_ai_cua_google_dang');
    if (s === 400) return Lx('app.friendly_gemini_error.yeu_cau_gui_toi_ai_khong');
    return Lx('app.friendly_gemini_error.loi_ai_http');
  }
  function blockOffline(what) {
    if (navigator.onLine !== false) return false;
    alertBox(Lx('app.block_offline.ban_dang_offline_can_mang_de', { what: what }));
    return true;
  }
  async function checkGeminiKey(key, timeoutMs = 15000) {
    if (navigator.onLine === false) return { ok: false, status: 0, message: friendlyGeminiError(0, '') };
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key }, signal: ctl.signal });
      if (r.ok) return { ok: true, status: r.status, message: Lx('app.check_gemini_key.dung_duoc') };
      return { ok: false, status: r.status, message: friendlyGeminiError(r.status, await r.text().catch(() => '')) };
    } catch (e) { return { ok: false, status: 0, message: friendlyGeminiError(0, String((e && e.message) || e)) }; }
    finally { clearTimeout(timer); }
  }
  const fmtBytes = (n) => { n = Number(n) || 0; return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'; };

  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
  };
  function appKeys() {
    let gemini = [];
    try { gemini = JSON.parse(localStorage.getItem('english_coach_gemini_keys') || '[]'); } catch (_) {}
    if (!Array.isArray(gemini)) gemini = [];
    const single = localStorage.getItem('english_coach_gemini_key');
    if (single && !gemini.includes(single)) gemini.push(single);
    gemini = gemini.slice(0, 3);
    return { gemini, groq: LS.get('app_groq_keys', []), cloudflare: LS.get('app_cloudflare', []), first_name: LS.get('app_name', Lx('app.app_keys.ban')) };
  }
  function keyBannerHtml() {
    return `<div class="kb-head"><span class="kb-ico"><svg class="ic"><use href="#i-key"/></svg></span>
      <span class="kb-tx">${Lx('app.key_banner_html.chua_co_api_key')}<small>${Lx('app.key_banner_html.why')}</small></span></div>
      <div class="kb-act"><button class="btn btn-primary btn-sm" type="button" data-kb="enter"><svg class="ic sm"><use href="#i-key"/></svg><span>${Lx('app.key_banner_html.nhap_api_key')}</span></button><button class="btn btn-soft btn-sm" type="button" data-kb="guide"><svg class="ic sm"><use href="#i-help"/></svg><span>${Lx('app.render_settings.cach_lay_key')}</span></button></div>`;
  }
  function renderKeyBanners() {
    const none = !appKeys().gemini.length;
    document.querySelectorAll('[data-keyban]').forEach((el) => {
      el.hidden = !none;
      if (!none || el.dataset.kbDone) return;
      el.innerHTML = keyBannerHtml(); el.dataset.kbDone = '1';
      el.querySelectorAll('[data-kb]').forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          const k = b.dataset.kb;
          if (k === 'enter') KeySheet.open();
          else openGuide('key');
        };
      });
    });
  }
  window.addEventListener('storage', () => renderKeyBanners());

  let lastKeysJson = '';
  function pushKeys(force) {
    try { renderKeyBanners(); } catch (_) {}
    try { if (window.AppPersist) window.AppPersist.saveKeys(appKeys()); } catch (_) {}
    if (!Server.worker) return;
    const k = appKeys(); const j = JSON.stringify(k);
    if (!force && j === lastKeysJson) return;
    lastKeysJson = j; Server.send({ type: 'keys', keys: k });
  }
  window.addEventListener('storage', () => pushKeys());
  setInterval(() => pushKeys(), 30000);

  const RPC_TIMEOUT = { call: 60000, http: 180000, update: 300000 };
  const CALL_TIMEOUT = { import_db: 180000, export_db: 120000, models_refresh: 120000, test_image: 180000 };
  const HTTP_LONG = /\/api\/(?:vip\/|v6\/s\/(?:chat\/turn|elaborate|sentence|pron|placement)|v6\/word\/[^/]+\/enrich|lesson|writing|speaking|listening|teacher|voice|translat|transcri|tts|ai\b|image|generate|create|grade|analy)/i;
  function httpTimeout(req) { return HTTP_LONG.test(String((req && (req.path || req.url)) || '')) ? 300000 : 0; }
  const Server = {
    worker: null, ready: false, seq: 0, waits: new Map(),
    start() {
      this.worker = new Worker('worker.js?v=' + BUILD);
      this.worker.onmessage = (e) => this.onMessage(e.data);
      this.worker.onerror = (e) => { if (this.ready) this.crashed('Worker: ' + (e.message || e)); else bootError('Worker: ' + (e.message || e)); };
      const tz = -new Date().getTimezoneOffset() / 60;
      this.send({ type: 'boot', build: BUILD, keys: appKeys(), tz_offset: LS.get('app_tz_offset', 7) ?? tz, lang: Lang.state(), strings: { local_error: Lx('app.boot.local_error') } });
      lastKeysJson = JSON.stringify(appKeys());
    },
    send(msg, transfer) { if (!this.worker) throw new Error(Lx('app.server.gia_su_dang_dung_bam_khoi')); this.worker.postMessage(msg, transfer || []); },
    rpc(type, payload, transfer, timeoutMs) {
      const id = ++this.seq; payload.type = type; payload.id = id;
      const ms = Math.max(1000, Number(timeoutMs) || RPC_TIMEOUT[type] || 180000);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (!this.waits.delete(id)) return;
          reject(new Error(Lx('app.server.gia_su_chua_tra_loi_sau', { ms: Math.round(ms / 1000) })));
        }, ms);
        const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
        this.waits.set(id, { resolve: done(resolve), reject: done(reject) });
        try { this.send(payload, transfer); } catch (e) { this.waits.delete(id); clearTimeout(timer); reject(e); }
      });
    },
    update(update, bytes, timeoutMs) { return this.rpc('update', { update, bytes: bytes || null }, bytes ? [bytes.buffer] : [], timeoutMs); },
    http(req, body, timeoutMs) { return this.rpc('http', { req, body: body || null }, body ? [body.buffer] : [], timeoutMs || httpTimeout(req)); },
    call(fn, bytes, arg, timeoutMs) { return this.rpc('call', { fn, bytes: bytes || null, arg: arg || null }, bytes ? [bytes.buffer] : [], timeoutMs || CALL_TIMEOUT[fn]); },
    crashes: [],
    crashed(why) {
      console.error('[worker] crashed:', why);
      const err = new Error(Lx('app.server.gia_su_gap_loi_va_dang'));
      for (const w of this.waits.values()) { try { w.reject(err); } catch (e) {  } }
      this.waits.clear();
      this.ready = false;
      try { this.worker && this.worker.terminate(); } catch (e) {  }
      this.worker = null;
      const now = Date.now();
      this.crashes = this.crashes.filter((t) => now - t < 10 * 60 * 1000);
      if (this.crashes.length < 2) {
        this.crashes.push(now);
        UI.status(Lx('app.server.dang_khoi_dong_lai_gia_su')); toast(Lx('app.server.gia_su_gap_loi_dang_khoi'));
        this.start();
        return;
      }
      UI.status(Lx('app.server.gia_su_dang_dung'));
      sheet(`<h2>${Lx('app.server.gia_su_gap_loi_khoi_dong')}</h2>
        <div class="note">${Lx('app.server.phan_xu_ly_cua_gia_su')}</div>
        <div class="note" style="opacity:.7;font-size:12px">${esc(String(why || '').slice(0, 300))}</div>
        <button class="btn pri" id="wRestart" style="width:100%;margin-top:10px">${Lx('app.server.khoi_dong_lai')}</button>`, (c) => {
        c.querySelector('#wRestart').onclick = () => { closeSheet(); UI.status(Lx('app.server.dang_khoi_dong_lai_gia_su')); this.start(); };
      });
    },
    onMessage(m) {
      if (m.type === 'progress') { if (m.ms != null) console.log(`[boot] step ${m.step}: ${m.ms} ms`); const txt = Lx('app.boot.step_' + m.step); $('bootBar').style.width = (m.step * 18) + '%'; $('bootText').textContent = txt; if (!Server.ready) UI.status(txt.toLowerCase()); return; }
      if (m.type === 'ready') { console.log(`[boot] ready: ${m.ms} ms`); this.ready = true; onReady(m); return; }
      if (m.type === 'fatal') { if (this.ready) this.crashed(m.error); else bootError(m.error); return; }
      if (m.type === 'log') {
        const text = redactSecrets(m.text);
        (m.level === 'error' ? console.error : console.log)('[py]', text);
        const e = text.match(/ - (?:ERROR|CRITICAL) - (.+)$/);
        if (e) Chat.noteError(e[1]);
        return;
      }
      if (m.type === 'chat') { Chat.fromBot(m); return; }
      if (m.type === 'models') { Models.set(m.snapshot); return; }
      if (m.type === 'dirty') return;
      if (m.type === 'bridge') { Bridge.handle(m); return; }
      const w = this.waits.get(m.id);
      if (!w) return;
      this.waits.delete(m.id);
      if (m.error) w.reject(new Error(m.error));
      else if (m.type === 'http_res') w.resolve({ meta: m.meta, body: m.body });
      else if (m.type === 'call_res') w.resolve({ result: m.result, bytes: m.bytes });
      else w.resolve(m.result);
    },
  };

  const Models = {
    snap: LS.get('app_models_snapshot', null),
    okSeen: new Set(),
    set(s) {
      if (!s || !s.categories) return;
      this.snap = s; LS.set('app_models_snapshot', s);
    },
    pick(cat, profile) {
      const c = this.snap && this.snap.categories && this.snap.categories[cat];
      if (!c) return null;
      const l = c[profile] || c[c.default] || c.newest;
      return Array.isArray(l) && l.length ? l.slice() : null;
    },
    info(m) { return (this.snap && this.snap.info && this.snap.info[m]) || null; },
    report(model, ok, status, category, message) {
      if (!model || !Server.ready) return;
      if (ok) { if (this.okSeen.has(model)) return; this.okSeen.add(model); }
      Server.call('models_report', null, { model: String(model), ok: !!ok, status: Number(status) || 0, category: category || '', message: String(message || '').slice(0, 300) }).catch(() => {});
    },
    async refresh() { const r = await Server.call('models_refresh'); if (r && r.result) this.set(r.result); return r && r.result; },
  };

  const AIUsageJS = {
    KEY: 'app_ai_usage_js',
    day(ts) { const d = new Date(ts || Date.now()); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
    count(feature, model, ok) {
      try {
        const all = LS.get(this.KEY, {}) || {}; const day = this.day();
        const k = String(feature || 'webapp').slice(0, 40) + '|' + String(model || '-').slice(0, 80);
        const row = (all[day] = all[day] || {}); const v = row[k] || [0, 0]; v[ok ? 0 : 1]++; row[k] = v;
        const keep = Object.keys(all).sort().slice(-14); const out = {}; keep.forEach((d) => { out[d] = all[d]; });
        LS.set(this.KEY, out);
      } catch (e) {  }
    },
    rows(days = 7) {
      const all = LS.get(this.KEY, {}) || {}; const since = this.day(Date.now() - (days - 1) * 86400000); const out = [];
      for (const [day, row] of Object.entries(all)) if (day >= since) for (const [k, v] of Object.entries(row)) { const [feature, model] = k.split('|'); out.push({ day, feature, model, ok: v[0] || 0, fail: v[1] || 0, src: 'webapp' }); }
      return out;
    },
  };

  function bootError(err) {
    $('boot').hidden = false; $('bootErr').hidden = false; $('bootErr').textContent = String(err);
    $('bootText').textContent = Lx('app.boot_error.khong_khoi_dong_duoc_hay_dong');
  }

  const Store = {
    db: null,
    open() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open('english_ai_tutor_chat', 1);
        req.onupgradeneeded = () => { const s = req.result.createObjectStore('msgs', { keyPath: 'id' }); s.createIndex('date', 'date'); };
        req.onsuccess = () => { this.db = req.result; resolve(); };
        req.onerror = () => reject(req.error);
      });
    },
    put(m) { return new Promise((res) => { const tx = this.db.transaction('msgs', 'readwrite'); tx.objectStore('msgs').put(m); tx.oncomplete = res; tx.onerror = res; }); },
    del(id) { return new Promise((res) => { const tx = this.db.transaction('msgs', 'readwrite'); tx.objectStore('msgs').delete(id); tx.oncomplete = res; tx.onerror = res; }); },
    get(id) { return new Promise((res) => { const r = this.db.transaction('msgs').objectStore('msgs').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); },
    all() { return new Promise((res) => { const r = this.db.transaction('msgs').objectStore('msgs').index('date').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => res([]); }); },
  };

  const ALLOWED = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', INS: 'u', S: 's', STRIKE: 's', DEL: 's', CODE: 'code', PRE: 'pre', A: 'a', BLOCKQUOTE: 'blockquote', SPAN: 'span', BR: 'br' };
  function sanitizeHtml(src) {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(src).replace(/\r/g, '');
    const walk = (node, out) => {
      for (const ch of Array.from(node.childNodes)) {
        if (ch.nodeType === 3) { out.appendChild(document.createTextNode(ch.nodeValue)); continue; }
        if (ch.nodeType !== 1) continue;
        const tag = ALLOWED[ch.tagName];
        if (!tag) { walk(ch, out); continue; }
        const el = document.createElement(tag);
        if (tag === 'a') { const href = ch.getAttribute('href') || ''; if (/^(https?:|mailto:)/i.test(href)) { el.href = href; el.target = '_blank'; el.rel = 'noopener'; } }
        walk(ch, el); out.appendChild(el);
      }
    };
    const frag = document.createDocumentFragment(); walk(tpl.content, frag);
    const div = document.createElement('div'); div.appendChild(frag); return div.innerHTML;
  }
  function markdown(src) {
    let s = esc(src);
    const blocks = [];
    s = s.replace(/```(?:[a-z]*\n)?([\s\S]*?)```/g, (_, c) => { blocks.push('<pre>' + c + '</pre>'); return '\u0000' + (blocks.length - 1) + '\u0000'; });
    s = s.replace(/`([^`\n]+)`/g, (_, c) => { blocks.push('<code>' + c + '</code>'); return '\u0000' + (blocks.length - 1) + '\u0000'; });
    s = s.replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\*\*([^*\n][^*]*?)\*\*/g, '<b>$1</b>');
    s = s.replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
    s = s.replace(/(^|[\s(>])_([^_\n]+)_(?=[\s.,!?:;)<]|$)/gm, '$1<i>$2</i>');
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[Number(i)]);
    return s;
  }
  function formatMsg(text, mode) {
    if (text == null) return '';
    const m = String(mode || '').toLowerCase();
    if (m === 'html') return sanitizeHtml(text);
    if (m === 'markdown' || m === 'markdownv2') return markdown(m === 'markdownv2' ? String(text).replace(/\\([_*\[\]()~`>#+\-=|{}.!])/g, '$1') : text);
    return esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  }
  const timeOf = (d) => window.AppI18n.fmt.time(d || Date.now() / 1000);
  const dayOf = (d) => window.AppI18n.fmt.date(d || Date.now() / 1000, { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });

  let currentAudio = null;
  function player(blob, opts = {}) {
    const wrap = document.createElement('div'); wrap.className = 'aplayer' + (opts.mini ? ' mini' : '');
    const url = URL.createObjectURL(blob);
    const a = new Audio(); a.preload = 'metadata'; a.src = url;
    const rates = [1, 0.75, 1.25, 1.5];
    let ri = 0;
    const N = opts.mini ? 18 : 34; let seed = (blob.size || 7) % 9973;
    const bars = Array.from({ length: N }, (_, i) => { seed = (seed * 9301 + 49297) % 233280; const r = seed / 233280; return Math.round(22 + 70 * Math.abs(Math.sin(i * 0.55 + r * 3)) * (0.55 + r * 0.45)); });
    wrap.innerHTML = `${opts.title ? `<div class="atitle"><span>🎧</span>${esc(opts.title)}</div>` : ''}<div class="arow"><button class="pb" aria-label="${Lx('app.player.phat')}">▶</button><div class="wave">${bars.map((h) => `<i style="height:${h}%"></i>`).join('')}</div><div class="aside"><span class="t">0:00</span>${opts.mini ? '' : '<button class="spd">1x</button>'}</div></div>`;
    const pb = wrap.querySelector('.pb'), wave = wrap.querySelector('.wave'), ticks = [...wave.children], t = wrap.querySelector('.t'), spd = wrap.querySelector('.spd');
    const fmt = (x) => isFinite(x) ? `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}` : '0:00';
    const upd = () => { const p = a.duration ? a.currentTime / a.duration : 0; const k = Math.round(p * N); ticks.forEach((x, i) => x.classList.toggle('on', i < k)); t.textContent = a.currentTime ? fmt(a.currentTime) : fmt(a.duration); };
    a.onloadedmetadata = upd; a.ontimeupdate = upd;
    a.onplay = () => { pb.textContent = '❚❚'; wrap.classList.add('playing'); }; a.onpause = () => { pb.textContent = '▶'; wrap.classList.remove('playing'); };
    a.onended = () => { pb.textContent = '▶'; wrap.classList.remove('playing'); a.currentTime = 0; upd(); };
    pb.onclick = () => { if (a.paused) { if (currentAudio && currentAudio !== a) currentAudio.pause(); currentAudio = a; a.play().catch((e) => toast(Lx('app.player.khong_phat_duoc_audio', { message: e.message }))); } else a.pause(); };
    if (spd) spd.onclick = () => { ri = (ri + 1) % rates.length; a.playbackRate = rates[ri]; spd.textContent = rates[ri] + 'x'; };
    wave.onclick = (e) => { const r = wave.getBoundingClientRect(); if (a.duration) a.currentTime = ((e.clientX - r.left) / r.width) * a.duration; };
    return wrap;
  }

  const LESSON_URL = '/webapp/hoc-homnay?tab=mine';
  const SKILL_PAGES = Lx.map({ 'menu:speaking': ['/webapp/speaking', '@@app.skill_pages.luyen_noi'], 'menu:listening': ['/webapp/listening', '@@app.skill_pages.luyen_nghe'],
    'menu:writing': ['/webapp/writing', '@@app.skill_pages.luyen_viet'], 'menu:quiz': ['/webapp/quiz', '@@app.skill_pages.kiem_tra'],
    'menu:chat': ['/webapp/vip?teacher=1&tab=chat', '@@app.skill_pages.gap_giao_vien'], 'menu:roleplay': ['/webapp/vip?teacher=1&tab=roleplay', '@@app.skill_pages.gap_giao_vien'] });
  const IN_ACTIVITY = /^(quizanswer:|listening:(ans|question|replay|transcript):|rv:(show|ok|hint|no):|vocab:(answer|audio):|grammar:(answer|audio):|v6:(g|show|audio|listaudio|pt|pc)\b|speak:(retry|voicehelp)|chat:tts)/;
  const ads = () => window.Ads;

  const isMainMenu = (m) => {
    const kb = m && m.reply_markup && m.reply_markup.inline_keyboard; if (!kb) return false;
    const cbs = kb.flat().map((b) => b.callback_data || '');
    return ['menu:vocab', 'menu:grammar', 'menu:listening', 'menu:quiz'].every((c) => cbs.includes(c));
  };
  const plainText = (m) => String((m.kind === 'text' ? m.text : m.caption) || '').replace(/<[^>]+>/g, '').replace(/\*\*|[*_`]/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const niceTitle = (m) => {
    const raw = (m.kind === 'text' ? m.text : m.caption) || '';
    const first = formatMsg(raw, m.parse_mode).split('\n').find((x) => Pretty.text(x).trim());
    if (!first) return { emo: { audio: '🎧', voice: '🔊', photo: '🖼️', document: '📎' }[m.kind] || '📄', title: titleOf(m) };
    const T = Pretty.parseTitle(first);
    return { emo: T.emo, title: (T.title || titleOf(m)) + (T.sub ? ' · ' + T.sub : '') };
  };
  const titleOf = (m) => {
    const t = (plainText(m).split('\n').find((x) => x.trim()) || '').trim();
    if (t) return t.slice(0, 90);
    return { audio: Lx('app.title_of.audio_bai_hoc'), voice: Lx('app.title_of.giong_doc'), photo: Lx('app.title_of.hinh_anh'), document: Lx('app.title_of.tep') }[m.kind] || Lx('app.title_of.tin_nhan');
  };

  const Chat = {
    msgs: [], byId: new Map(), screen: [], awaiting: 0, cbWait: new Map(), unseen: [], edited: new Set(), seq: 0, outputs: 0, errs: [], lastUpdate: null,
    noteError(text) {
      if (!this.awaiting) return;
      this.errs.push(String(text).replace(/^\[[^\]]+\]\s*/, '').replace(/^[\w -]*(callback )?failed[^:]*:\s*/i, ''));
    },
    async load() {
      this.msgs = await Store.all();
      this.msgs.sort((a, b) => (a.date - b.date) || (String(a.id) < String(b.id) ? -1 : 1));
      for (const m of this.msgs) this.byId.set(m.id, m);
      this.screen = LS.get('app_screen', []).filter((id) => this.byId.has(id));
      this.unseen = LS.get('app_unseen', []).filter((id) => this.byId.has(id));
    },
    save() { LS.set('app_screen', this.screen.slice(-40)); LS.set('app_unseen', this.unseen.slice(-10)); },
    async add(m) { this.msgs.push(m); this.byId.set(m.id, m); await Store.put(m); },
    place(msg) {
      if (this.awaiting && (msg.kind === 'audio' || msg.kind === 'voice') && Pretty.isCaptionOnly(msg)) Lesson.autoplay = msg.id;
      if (this.awaiting) {
        if (!this.screen.includes(msg.id)) this.screen.push(msg.id);
        this.save(); Lesson.render(msg.id);
        if (UI.view !== 'lesson' && !WebApp.isOpen()) UI.show('lesson');
      } else if (UI.view === 'lesson' && !WebApp.isOpen()) {
        if (!this.screen.includes(msg.id)) this.screen.push(msg.id);
        this.save(); Lesson.render(msg.id);
      } else {
        if (!this.unseen.includes(msg.id)) this.unseen.push(msg.id);
        this.save(); $('lessonDot').hidden = false; Home.renderInbox();
      }
    },
    async fromBot(ev) {
      if (ev.op === 'send' || ev.op === 'edit') { this.outputs++; Lesson.error = null; }
      if (ev.op === 'send' || (ev.op === 'edit' && !this.byId.has(ev.msg.id))) {
        const msg = { ...ev.msg, from: 'bot', run: this.awaiting ? this.seq : undefined };
        if (ev.bytes && ev.bytes.length) msg.blob = new Blob([ev.bytes], { type: ev.msg.mime || 'application/octet-stream' });
        await this.add(msg);
        if (ads()) ads().observe(msg);
        if (isMainMenu(msg)) { this.toHome(); return; }
        this.place(msg);
      } else if (ev.op === 'edit') {
        const old = this.byId.get(ev.msg.id) || {};
        const msg = { ...old, ...ev.msg, from: 'bot', blob: old.blob, run: this.awaiting ? this.seq : old.run };
        this.edited.add(msg.id);
        this.byId.set(msg.id, msg); const i = this.msgs.findIndex((x) => x.id === msg.id); if (i >= 0) this.msgs[i] = msg;
        await Store.put(msg);
        if (ads()) ads().observe(msg);
        if (isMainMenu(msg)) { this.screen = this.screen.filter((x) => x !== msg.id); this.save(); this.toHome(); return; }
        if (this.screen.includes(msg.id)) Lesson.replace(msg);
        else this.place(msg);
      } else if (ev.op === 'delete') {
        this.byId.delete(ev.id); this.msgs = this.msgs.filter((x) => x.id !== ev.id); await Store.del(ev.id);
        this.screen = this.screen.filter((x) => x !== ev.id); this.unseen = this.unseen.filter((x) => x !== ev.id); this.save();
        const el = document.querySelector(`[data-id="${ev.id}"]`); if (el) el.remove();
      } else if (ev.op === 'cb_answer') {
        const btn = this.cbWait.get(ev.cb_id); if (btn) btn.classList.remove('busy');
        if (ev.alert && ev.text) this.outputs++;
        if (ev.text) { (window.__cbTexts = window.__cbTexts || []).push(ev.text); if (ev.alert) alertBox(ev.text); else UI.flash(ev.text); }
      }
    },
    toHome() { if (this.awaiting || UI.view === 'lesson') UI.show('home'); Home.refresh(); },
    async run(update, opts = {}) {
      if (!this.awaiting) { this.seq++; this.outputs = 0; this.errs = []; }
      this.lastUpdate = { update, bytes: opts.bytes ? opts.bytes.slice() : null };
      Lesson.error = null;
      this.awaiting++; Lesson.render(); UI.status(Lx('app.chat.gia_su_dang_soan_bai'));
      try {
        const r = await Server.update(update, opts.bytes);
        window.__lastRun = r;
        if (r && r.ok === false) this.errs.push(r.error || Lx('app.chat.loi_xu_ly'));
      } catch (e) { this.errs.push(e.message || String(e)); }
      finally {
        this.awaiting = Math.max(0, this.awaiting - 1);
        if (!this.awaiting) {
          UI.status('');
          if (!this.outputs && this.errs.length) { Lesson.error = { text: this.errs[this.errs.length - 1], last: this.lastUpdate }; if (UI.view !== 'lesson') UI.show('lesson'); }
          else if (!this.outputs && (update.kind === 'message' || update.kind === 'voice') && !String(update.text || '').startsWith('/')) Lesson.error = { info: true, voice: update.kind === 'voice' };
          if (/lichtu|guitu|v6:p|notif/.test(update.data || update.text || '')) Notify.refresh();
        }
        Lesson.render();
      }
    },
    retry(last) {
      if (!last) return;
      const u = { ...last.update };
      if (u.cb_id) u.cb_id = 'cb' + Date.now();
      return this.run(u, { bytes: last.bytes });
    },
    async tile(data) {
      if (ads()) await ads().beforeAction('nav');
      if (data === 'menu:lesson') { WebApp.open(LESSON_URL, Lx('app.chat.bai_hoc_ai')); return; }
      if (SKILL_PAGES[data]) { WebApp.open(SKILL_PAGES[data][0], SKILL_PAGES[data][1]); return; }
      this.screen = []; this.save(); UI.show('lesson');
      await this.run({ kind: 'tile', data, cb_id: 'cb' + Date.now() });
    },
    async command(cmd) {
      if (ads()) await ads().beforeAction('nav');
      this.screen = []; this.save(); UI.show('lesson');
      await this.run({ kind: 'message', text: cmd });
    },
    async press(m, b, btn) {
      if (b.url) { openExternal(b.url); return; }
      if (b.web_app) { await navAd(b.web_app); WebApp.open(b.web_app, b.text); return; }
      if (b.callback_data == null) return;
      if (ads()) await ads().beforeAction(IN_ACTIVITY.test(b.callback_data) ? 'answer' : 'nav');
      if (b.callback_data === 'menu:lesson') { WebApp.open(LESSON_URL, Lx('app.chat.bai_hoc_ai')); return; }
      if (SKILL_PAGES[b.callback_data]) { WebApp.open(SKILL_PAGES[b.callback_data][0], SKILL_PAGES[b.callback_data][1]); return; }
      if (b.callback_data === 'menu:home') { UI.show('home'); }
      else {
        const at = this.screen.indexOf(m.id);
        this.screen = at >= 0 ? this.screen.slice(at) : [m.id];
        this.save(); if (UI.view !== 'lesson') UI.show('lesson');
      }
      const cb = 'cb' + Date.now() + Math.random().toString(36).slice(2, 6);
      const nav = !IN_ACTIVITY.test(b.callback_data);
      this.edited.delete(m.id);
      btn.classList.add('busy'); this.cbWait.set(cb, btn);
      await this.run({ kind: 'callback', data: b.callback_data, message_id: m.id, cb_id: cb });
      btn.classList.remove('busy'); this.cbWait.delete(cb);
      if (nav && !this.edited.has(m.id) && this.screen.length > 1 && this.screen[this.screen.length - 1] !== m.id) {
        this.screen = this.screen.filter((x) => x !== m.id); this.save(); Lesson.render();
      }
    },
    async sendText(text) {
      text = String(text || '').trim(); if (!text) return;
      if (ads()) await ads().beforeAction(text.startsWith('/') ? 'nav' : 'answer');
      if (text.startsWith('/')) { await this.command(text); return; }
      const m = { id: 'u' + Date.now(), from: 'me', kind: 'text', text, date: Date.now() / 1000 };
      await this.add(m); this.screen.push(m.id); this.save(); UI.show('lesson'); Lesson.render(m.id);
      await this.run({ kind: 'message', text });
    },
    async sendVoice(wav, seconds) {
      Answer.open = false;
      const m = { id: 'u' + Date.now(), from: 'me', kind: 'voice', blob: new Blob([wav], { type: 'audio/wav' }), date: Date.now() / 1000, duration: seconds };
      await this.add(m); this.screen.push(m.id); this.save(); UI.show('lesson'); Lesson.render(m.id);
      UI.status(Lx('app.chat.gia_su_dang_nghe_ban_noi'));
      await this.run({ kind: 'voice', duration: Math.round(seconds) }, { bytes: new Uint8Array(wav) });
    },
    openMessage(id) {
      this.screen = [id]; this.unseen = this.unseen.filter((x) => x !== id); this.save();
      $('lessonDot').hidden = !this.unseen.length;
      UI.show('lesson'); Lesson.render(); $('vLesson').scrollTop = 0;
    },
  };

  const TIPS = Lx.map(['@@app.tips.meo_noi_to_cau_vi_du', '@@app.tips.meo_on_lai_dung_luc_sap', '@@app.tips.meo_dung_so_sai_gia_su',
    '@@app.tips.meo_hoc_15_phut_moi_ngay', '@@app.tips.meo_nghe_lai_bai_2_3']);
  const Lesson = {
    ctx: null, wants: false, quiet: false, autoplay: null,
    context() {
      return this.ctx || (this.ctx = { format: formatMsg, press: (m, b, el) => Chat.press(m, b, el), player: (blob, title) => player(blob, { title }), zoom });
    },
    meChip(m) {
      const d = document.createElement('div'); d.className = 'mine'; d.dataset.id = m.id;
      if (m.kind === 'voice' && m.blob) { d.innerHTML = Lx('app.lesson.ban_da_noi'); const p = player(m.blob, { mini: true }); d.appendChild(p); }
      else d.innerHTML = `<span class="ml">${Lx('app.lesson.ban_tra_loi')}</span><span class="mt">${esc(m.text)}</span>`;
      return d;
    },
    audioCard(m) {
      const d = document.createElement('div'); d.className = 'pcard-audio'; d.dataset.id = m.id;
      d.appendChild(player(m.blob, { title: Pretty.audioTitle(m) || (m.kind === 'voice' ? Lx('app.lesson.nghe_mau') : Lx('app.lesson.audio_bai_hoc')) }));
      return d;
    },
    collapsed(m) {
      const d = document.createElement('div'); d.className = 'pold'; d.dataset.id = m.id;
      const s = Pretty.summary(m, this.context());
      s.onclick = () => { const f = Pretty.full(m, this.context()); f.el.classList.add('expanded'); d.replaceWith(f.el); f.el.dataset.id = m.id; };
      d.appendChild(s);
      if (m.blob && (m.kind === 'audio' || m.kind === 'voice')) d.appendChild(player(m.blob, { title: Pretty.audioTitle(m) || Lx('app.lesson.audio_bai_hoc') }));
      return d;
    },
    render(focusId) {
      const box = $('screen'); box.innerHTML = '';
      const items = Chat.screen.map((id) => Chat.byId.get(id)).filter(Boolean);
      let focus = -1;
      items.forEach((m, i) => { if (m.from !== 'me' && !Pretty.isCaptionOnly(m) && ((m.kind === 'text' ? m.text : m.caption) || m.kind === 'photo')) focus = i; });
      let info = null;
      const lastBot = [...items].reverse().find((m) => m.from !== 'me');
      const curRun = lastBot && lastBot.run;
      let title = '';
      items.forEach((m, i) => {
        let node;
        if (i > focus && info && m.from !== 'me' && Pretty.isCaptionOnly(m) && m.blob) {
          const a = this.audioCard(m); const at = info.el.querySelector('.choices,.segs,.pacts,.pgrid,.pnav');
          if (at) at.before(a); else info.el.appendChild(a);
          if (this.autoplay === m.id) { this.autoplay = null; const pb = a.querySelector('.pb'); setTimeout(() => pb && pb.click(), 120); }
          return;
        }
        if (m.from === 'me') node = this.meChip(m);
        else if (i === focus) { info = Pretty.full(m, this.context()); node = info.el; node.dataset.id = m.id; node.classList.add('focus'); if (info.title) title = info.title; }
        else if (curRun != null && m.run === curRun && !Pretty.isCaptionOnly(m)) {
          const f = Pretty.full(m, this.context()); node = f.el; node.dataset.id = m.id; if (f.title) title = f.title;
        }
        else if (Pretty.isCaptionOnly(m) && m.blob) node = this.audioCard(m);
        else node = this.collapsed(m);
        box.appendChild(node);
      });
      if (this.error && !Chat.awaiting) box.appendChild(this.errorCard(this.error));
      if (info && !Chat.awaiting) {
        const rl = document.createElement('button'); rl.className = 'repline'; rl.textContent = Lx('app.lesson.bao_cao_noi_dung_ai_khong');
        rl.onclick = () => Report.open('lesson'); box.appendChild(rl);
      }
      if (Chat.awaiting) {
        const sk = document.createElement('div'); sk.className = 'thinking';
        sk.innerHTML = `<div class="orb"><i></i><i></i><i></i></div><b>${esc($('status').textContent || Lx('app.lesson.gia_su_dang_chuan_bi'))}</b><span class="muted">${esc(TIPS[Math.floor(Date.now() / 7000) % TIPS.length])}</span>`;
        box.appendChild(sk);
      }
      $('empty').hidden = !!(items.length || Chat.awaiting || this.error);
      if (UI.view === 'lesson') {
        $('viewTitle').textContent = title || (this.error ? (this.error.info ? Lx('app.lesson.bai_hoc') : Lx('app.lesson.chua_lam_duoc')) : Lx('app.lesson.bai_hoc'));
        const pr = $('topProg'); pr.hidden = !(info && info.prog);
        if (info && info.prog) pr.firstElementChild.style.width = Math.round(info.prog.cur / Math.max(1, info.prog.total) * 100) + '%';
      }
      this.wants = !!(info && info.wantsInput) || (!info && !Chat.awaiting && items.length > 0);
      this.quiet = !!(info && (info.menu || info.choices));
      Answer.sync();
      const target = focusId != null ? box.querySelector(`[data-id="${CSS.escape(String(focusId))}"]`) : null;
      const errEl = box.querySelector('.perr');
      const goal = errEl || (info && info.el) || target;
      if (Chat.awaiting && !focusId) requestAnimationFrame(() => { const v = $('vLesson'); v.scrollTo({ top: v.scrollHeight, behavior: 'smooth' }); });
      else if (goal) requestAnimationFrame(() => { const v = $('vLesson'); v.scrollTo({ top: Math.max(0, goal.offsetTop - 8), behavior: 'smooth' }); });
    },
    replace(m) { this.render(m.id); },
    error: null,
    infoCard(err) {
      const focus = document.querySelector('#screen .pscreen.focus');
      const speak = focus && focus.dataset.theme === 'pink';
      const d = document.createElement('div'); d.className = 'perr info';
      d.innerHTML = `<div class="pe-ico">💡</div>${Lx('app.lesson.gia_su_khong_cham_cau_tra')}
        <p>${speak && !err.voice ? Lx('app.lesson.bai_noi_duoc_cham_bang_giong') : Lx('app.lesson.hay_chon_mot_nut_trong_bai')}</p>
        <div class="pe-act"><button class="pbtn primary pe-chat"><span class="bi">💬</span><span>${Lx('app.lesson.gap_giao_vien')}</span></button><button class="pbtn pe-live"><span class="bi">🎙️</span><span class="bl">${Lx('app.lesson.hoi_thoai_live')}</span></button></div>`;
      d.querySelector('.pe-chat').onclick = () => { this.error = null; WebApp.open(SKILL_PAGES['menu:chat'][0], SKILL_PAGES['menu:chat'][1]); };
      d.querySelector('.pe-live').onclick = () => { this.error = null; WebApp.open('/webapp/voice', Lx('app.lesson.hoi_thoai_live')); };
      return d;
    },
    errorCard(err) {
      if (err.info) return this.infoCard(err);
      const t = String(err.text || '').replace(/(AIza[0-9A-Za-z_\-]{8,}|AQ\.[0-9A-Za-z_\-.]{8,})/g, '[API key]').replace(/([?&]key=)[^&\s"']+/g, '$1[API key]');
      let why = Lx('app.lesson.gia_su_gap_loi_khi_xu');
      let key = false;
      if (/429|quota|RESOURCE_EXHAUSTED|rate.?limit|hết lượt/i.test(t)) why = Lx('app.lesson.api_key_dang_cham_gioi_han');
      else if (/quá tải|overloaded|503|UNAVAILABLE|high demand/i.test(t)) why = Lx('app.lesson.may_chu_ai_cua_google_dang');
      else if (/api.?key|API_KEY|401|403|PERMISSION|not valid|invalid.*key|chưa có key|thiếu key/i.test(t)) { why = Lx('app.lesson.api_key_chua_dung_hoac_chua'); key = true; }
      else if (/fetch|network|mạng|timed? ?out|timeout|ECONN|offline|connection/i.test(t)) why = Lx('app.lesson.khong_ket_noi_duoc_toi_google');
      else if (/không tìm được|no unique|unique|empty|rỗng|json|parse|trùng/i.test(t)) why = Lx('app.lesson.ai_tra_ve_noi_dung_chua');
      const d = document.createElement('div'); d.className = 'perr';
      d.innerHTML = `<div class="pe-ico">😕</div>${Lx('app.lesson.chua_lam_duoc_viec_nay')}<p>${esc(why)}</p><details><summary>${Lx('app.lesson.chi_tiet_loi')}</summary><code>${esc(t.slice(0, 400))}</code></details>
        <div class="pe-act"><button class="pbtn primary pe-retry"><span class="bi">↻</span><span>${Lx('app.lesson.thu_lai')}</span></button>${key ? Lx('app.lesson.nhap_api_key_cach_lay_key') : ''}</div>`;
      d.querySelector('.pe-retry').onclick = () => { this.error = null; Chat.retry(err.last); };
      const k = d.querySelector('.pe-key'); if (k) k.onclick = () => KeySheet.open();
      const h = d.querySelector('.pe-how'); if (h) h.onclick = () => openGuide('key');
      return d;
    },
  };

  const Answer = {
    open: false,
    sync() {
      const inLesson = UI.view === 'lesson';
      const show = inLesson && (this.open || Lesson.wants) && !Chat.awaiting;
      $('composer').hidden = !show;
      $('fab').hidden = !inLesson || show || Chat.awaiting || Lesson.quiet;
      document.body.classList.toggle('answering', show);
      const f = document.querySelector('#screen .pscreen.focus');
      const speak = !!(f && f.dataset.theme === 'pink');
      $('ansLabel').textContent = Lesson.wants ? (speak ? Lx('app.answer.den_luot_ban_noi_giu_de') : Lx('app.answer.den_luot_ban_viet_hoac_giu')) : Lx('app.answer.tra_loi_gia_su_hoac_go');
      $('composer').classList.toggle('speak', speak && Lesson.wants);
    },
    show() { this.open = true; this.sync(); setTimeout(() => $('input').focus(), 50); },
    hide() { this.open = false; Lesson.wants = false; $('input').blur(); this.sync(); },
  };

  const Data = {
    dash: null, ins: null,
    async load() {
      if (!Server.ready) return this;
      const [d, i] = await Promise.all([Server.call('dashboard').then((r) => r.result).catch(() => null), Server.call('insights').then((r) => r.result).catch(() => null)]);
      if (d) this.dash = d; if (i) this.ins = i;
      return this;
    },
  };
  const nf = (n) => window.AppI18n.fmt.number(n);
  const firstLetter = (s) => (String(s || 'B').trim()[0] || 'B').toUpperCase();

  const Home = {
    async refresh() {
      const name = appKeys().first_name || Lx('app.home.ban');
      const h = new Date().getHours();
      $('hello').textContent = h < 11 ? Lx('app.home.chao_buoi_sang', { name }) : h < 18 ? Lx('app.home.chao_buoi_chieu', { name }) : Lx('app.home.chao_buoi_toi', { name });
      $('avatarInitial').textContent = firstLetter(name);
      $('today').textContent = window.AppI18n.fmt.date(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' });
      this.renderInbox(); this.renderResume();
      renderKeyBanners();
      if (!Server.ready) return;
      try {
        await Data.load();
        const d = Data.dash; if (!d) return;
        const lvl = d.level || 'A1', tgt = d.target_level || 'B1';
        $('levelBadge').textContent = `${lvl} → ${tgt}`;
        const rv = (d.due && d.due.total) || 0;
        $('ctaReview').hidden = !rv; $('reviewTitle').textContent = Lx('app.home.on_tap_ngay_muc_den_han', { rv: rv });
      } catch (e) { console.warn('dashboard', e); }
      LearnHub.refreshEntries().catch((e) => console.warn('learning hub', e));
    },
    renderInbox() {
      const box = $('inbox');
      const items = Chat.unseen.map((id) => Chat.byId.get(id)).filter(Boolean).slice(-3).reverse();
      $('lessonDot').hidden = !Chat.unseen.length;
      if (!items.length) { box.innerHTML = ''; return; }
      box.innerHTML = Lx('app.home.gia_su_vua_gui_cho_ban');
      for (const m of items) {
        const it = document.createElement('div'); it.className = 'it';
        const T = niceTitle(m);
        it.innerHTML = `<span>${esc((T.emo ? T.emo + ' ' : '') + T.title)}</span><small class="muted">${esc(timeOf(m.date))}</small>`;
        it.onclick = () => Chat.openMessage(m.id);
        box.firstChild.appendChild(it);
      }
    },
    renderResume() {
      const cards = Chat.screen.map((id) => Chat.byId.get(id)).filter((m) => m && m.from !== 'me');
      const head = cards.find((m) => m.kind === 'text') || cards[0];
      const t = head ? niceTitle(head) : null;
      for (const [btn, sub] of [['ctaResume', 'resumeSub'], ['learnResume', 'learnResumeSub']]) {
        $(btn).hidden = !head;
        if (t) $(sub).textContent = (t.emo ? t.emo + ' ' : '') + t.title;
      }
    },
  };

  const Hubs = {
    async refreshLearn() {
      Home.renderResume();
      if (window.AppPro) window.AppPro.paintBadges();
    },
    vocabStat(v6) {
      const quota = v6.quota || v6.goal || 20, learned = Math.min(v6.learned_today || 0, quota), due = v6.due || 0, day = v6.plan_day || 1;
      return { quota, learned, due, day, done: learned >= quota };
    },
    async vocabSheet() {
      if (Server.ready && !Data.dash) { try { await Data.load(); } catch (_) {} }
      const s = this.vocabStat((Data.dash && Data.dash.v6) || {});
      const step = (n, act, icon, k, title, sub, badge) => `<button class="vh-step" ${act}><span class="vh-no">${n}</span><span class="ri" style="--k:${k}">${ico(icon)}</span><span class="rt"><b>${title}</b><small>${sub}</small></span>${badge ? `<span class="vh-badge">${badge}</span>` : `<svg class="ic chev"><use href="#i-chev"/></svg>`}</button>`;
      const tool = (act, icon, label) => `<button class="chip-btn" ${act}>${ico(icon, 'sm')}${label}</button>`;
      sheet(`<div class="vh-head"><span class="ri lg" style="--k:var(--k-vocab)">${ico('i-brain')}</span><span class="rt"><h2>${Lx('app.hubs.tu_vung')}</h2><small>${Lx('app.hubs.lo_trinh_6000_tu_giao_tiep', { day: s.day })}</small></span></div>
        <div class="vh-stats"><div><b>${s.learned}/${s.quota}</b><span>${Lx('app.hubs.tu_moi_hom_nay')}</span></div><div><b>${nf(s.due)}</b><span>${Lx('app.hubs.tu_can_on')}</span></div><div><b>${s.day}</b><span>${Lx('app.hubs.ngay_300')}</span></div></div>
        <div class="vh-cap">${Lx('app.hubs.moi_ngay_di_du_3_buoc')}</div>
        <div class="vh-steps">
          ${step(1, 'data-vh="review"', 'i-review', 'var(--c-warning)', Lx('app.hubs.on_tu_den_han'), s.due ? Lx('app.hubs.on_dung_luc_sap_quen_chi') : Lx('app.hubs.chua_co_tu_den_han_tuyet'), s.due ? nf(s.due) : '')}
          ${step(2, 'data-vh="learn"', 'i-play', 'var(--k-vocab)', Lx('app.hubs.hoc_tu_moi'), s.done ? Lx('app.hubs.da_du_tu_moi_hom_nay') : Lx('app.hubs.con_tu_theo_chu_de_co', { learned: s.quota - s.learned }), '')}
          ${step(3, 'data-vh="tutor"', 'i-chat', 'var(--k-ai)', Lx('app.hubs.dung_tu_cung_gia_su'), Lx('app.hubs.gia_su_chon_tu_theo_tinh'), '')}
        </div>
        <div class="vh-cap">${Lx('app.hubs.cong_cu')}</div>
        <div class="vh-tools">
          ${tool('data-vh="mindmap"', 'i-map', 'Mindmap')}${tool('data-vh="topics"', 'i-book-ab', Lx('app.hubs.30_chu_de'))}
          ${tool('data-vh="more"', 'i-sliders', Lx('app.hubs.cong_cu_luyen'))}${tool('data-vh="list"', 'i-calendar', Lx('app.hubs.tu_hom_nay'))}
        </div>
        <button class="btn wide" id="vhClose">${Lx('app.hubs.dong')}</button>`, (c) => {
        const URL6 = { review: '#/review', learn: '#/learn', mindmap: '#/mindmap', topics: '#/topics', more: '#/more' };
        c.querySelector('#vhClose').onclick = closeSheet;
        c.querySelectorAll('[data-vh]').forEach((b) => { b.onclick = async () => {
          const k = b.dataset.vh; closeSheet();
          if (k === 'tutor') Chat.tile('menu:vocab');
          else if (k === 'list') Chat.command('/tumoi');
          else { if (ads()) await ads().beforeAction('nav'); WebApp.open('/webapp/tu6000/' + URL6[k]); }
        }; });
      });
    },
  };

  const SKILLS = Lx.map([['speaking', '@@app.skills.noi', 'i-mic', '--k-speak'], ['listening', '@@app.skills.nghe', 'i-headphones', '--k-listen'], ['grammar', '@@app.skills.ngu_phap', 'i-grammar', '--k-grammar'],
    ['vocabulary', '@@app.skills.tu_vung', 'i-brain', '--k-vocab'], ['writing', '@@app.skills.viet', 'i-pen', '--k-write']]);
  const ACT_LABEL = Lx.map({ lessons: '@@app.act_label.bai_hoc', vocabulary: '@@app.act_label.luot_on_tu_vung', grammar: '@@app.act_label.luot_on_ngu_phap', listening: '@@app.act_label.bai_nghe_hoan_thanh', speaking: '@@app.act_label.luot_noi_duoc_cham', writing: '@@app.act_label.bai_viet_duoc_cham', mistakes: '@@app.act_label.loi_moi_ghi_nhan' });
  const SKILL_VI = Lx.map({ grammar: '@@app.skill_vi.ngu_phap', grammar_accuracy: '@@app.skill_vi.ngu_phap', vocabulary: '@@app.skill_vi.tu_vung', pronunciation: '@@app.skill_vi.phat_am', listening: '@@app.skill_vi.nghe', speaking: '@@app.skill_vi.noi', fluency: '@@app.skill_vi.luu_loat', writing: '@@app.skill_vi.viet', spelling: '@@app.skill_vi.chinh_ta', other: '@@app.skill_vi.khac' });
  const ico = (id, cls) => `<svg class="ic${cls ? ' ' + cls : ''}"><use href="#${id}"/></svg>`;
  const Progress = {
    async render() {
      const box = $('progressBody');
      if (!Server.ready) { box.innerHTML = `<div class="empty"><div class="empty-ico">${ico('i-progress')}</div>${Lx('app.progress.dang_khoi_dong_gia_su')}<div class="muted">${Lx('app.progress.so_lieu_se_hien_sau_vai')}</div></div>`; setTimeout(() => { if (UI.view === 'progress') this.render(); }, 1500); return; }
      await Data.load();
      const d = Data.dash || {}; const ins = Data.ins || {}; const v6 = d.v6 || {};
      const due = ((d.due && d.due.total) || 0) + (v6.due || 0);
      const words = (d.vocab_count || 0) + (v6.started || 0);
      let html = `<section class="pg-card pg-hero"><h3>${ico('i-trend')}${Lx('app.progress.tong_quan')}</h3>
        <div class="pg-kpi">
          <div><b>${nf(d.streak)}</b><span>${Lx('app.progress.ngay_hoc_lien_tiep')}</span></div>
          <div><b>${nf(words)}</b><span>${Lx('app.progress.tu_vung_da_hoc')}</span></div>
          <div><b>${nf(due)}</b><span>${Lx('app.progress.muc_can_on')}</span></div>
        </div>
        <div class="lvl-line"><span class="muted small">${Lx('app.progress.trinh_do')}</span><span class="lv">${esc(d.level || 'A1')}</span><span class="arrow"></span><span class="muted small">${Lx('app.progress.muc_tieu')}</span><span class="lv">${esc(d.target_level || 'B1')}</span></div>
      </section>
      <section class="pg-card"><div class="pg-grid">
          <div><b>${nf(d.sessions)}</b><span>${Lx('app.progress.buoi_hoc')}</span></div>
          <div><b>${nf(ins.week && ins.week.active_days)}</b><span>${Lx('app.progress.ngay_hoc_7_ngay')}</span></div>
          <div><b>${nf(d.mistakes)}</b><span>${Lx('app.progress.loi_ai_ghi_nho')}</span></div>
        </div></section>
      <div id="pgHub" class="pg-hub" aria-live="polite"><section class="pg-card"><div class="pg-empty">${ico('i-clock')}<span>${Lx('app.progress.dang_tai_ke_hoach_on_tap')}</span></div></section></div>`;
      const scored = SKILLS.filter(([k]) => Number(d[k]) > 0);
      let skHtml = `<section class="pg-card"><h3>${ico('i-target')}${Lx('app.progress.nang_luc_theo_ky_nang')}</h3>`;
      if (scored.length) {
        skHtml += SKILLS.map(([k, label, ic, kv]) => { const v = Math.max(0, Math.min(10, Number(d[k]) || 0)); return `<div class="skbar" style="--k:var(${kv})"><span class="nm">${ico(ic)}${label}</span><span class="tr"><i style="width:${v * 10}%"></i></span><span class="vl">${v ? v.toFixed(1) : '–'}</span></div>`; }).join('');
        skHtml += `<p class="pg-note">${Lx('app.progress.diem_tren_thang_10_do_gia')}</p>`;
      } else skHtml += `<div class="pg-empty">${ico('i-info')}<span>${Lx('app.progress.chua_co_diem_ky_nang_lam')}</span></div>`;
      skHtml += `</section>`;
      const acts = (ins.week && ins.week.activity) || {};
      const rows = Object.entries(ACT_LABEL).filter(([k]) => acts[k] && (acts[k].this || acts[k].last));
      html += `<section class="pg-card"><h3>${ico('i-calendar')}${Lx('app.progress.7_ngay_qua')}</h3>`;
      if (rows.length) {
        html += rows.map(([k, label]) => { const a = acts[k]; const diff = a.this - a.last; const bad = k === 'mistakes'; const cls = !diff ? '' : ((diff > 0) !== bad ? 'up' : 'down');
          return `<div class="wk-row"><span class="nm">${label}</span><b>${nf(a.this)}</b><span class="delta ${cls}" title="${Lx('app.progress.so_voi_7_ngay_truoc')}">${diff > 0 ? '+' : ''}${diff || '='}</span></div>`; }).join('');
        const up = rows.filter(([k]) => k !== 'mistakes' && acts[k].this > acts[k].last).map(([k]) => ACT_LABEL[k].toLowerCase());
        const low = SKILLS.filter(([k]) => Number(d[k]) > 0).sort((a, b) => d[a[0]] - d[b[0]])[0];
        html += `<p class="pg-note">${up.length ? `${Lx('app.progress.tang_so_voi_tuan_truoc', { up: esc(up.join(', ')) })} ` : ''}${low ? `${Lx('app.progress.ky_nang_diem_thap_nhat_nen', { low: low[1] })}` : ''}</p>`;
      } else html += `<div class="pg-empty">${ico('i-info')}<span>${Lx('app.progress.chua_co_hoat_dong_nao_duoc')}</span></div>`;
      html += `<div class="pg-acts"><button class="btn" data-cmd="/tuan">${ico('i-calendar', 'sm')}${Lx('app.progress.bao_cao_tuan_chi_tiet')}</button><button class="btn" data-tile="menu:progress">${ico('i-progress', 'sm')}${Lx('app.progress.tien_do_cua_gia_su')}</button></div></section>`;
      html += skHtml;
      let v6Html = '';
      if (!v6.error) {
        const quota = v6.quota || v6.goal || 20;
        v6Html = `<section class="pg-card"><h3>${ico('i-map')}${Lx('app.progress.lo_trinh_6000_tu')}</h3>
          <div class="pg-grid"><div><b>${nf(v6.plan_day || 1)}</b><span>${Lx('app.progress.ngay_300')}</span></div><div><b>${nf(v6.started)}</b><span>${Lx('app.progress.tu_da_bat_dau')}</span></div><div><b>${nf(v6.learned_today)}/${nf(quota)}</b><span>${Lx('app.progress.tu_moi_hom_nay')}</span></div></div>
          <div class="pg-acts"><button class="btn btn-soft" data-webapp="/webapp/tu6000/#/analytics">${Lx('app.progress.thong_ke_chuyen_sau_6000_tu')}</button></div></section>`;
      }
      const wk = ins.weak || {};
      const parts = [];
      if ((wk.patterns || []).length) parts.push(`<h4 class="eyebrow" style="margin:4px 0 2px">${Lx('app.progress.loi_hay_lap_lai')}</h4>` + wk.patterns.map((p) => `<div class="weak-item"><b>${esc(p.label)}</b><span class="tagx">${esc(SKILL_VI[p.skill] || SKILL_VI[p.error_type] || p.skill || '')}</span><span class="tagx">${Lx('app.progress.lan', { occurrences: nf(p.occurrences) })}</span>${p.example_wrong ? `<span class="ex"><s>${esc(p.example_wrong)}</s> → <ins>${esc(p.example_correct || '')}</ins></span>` : ''}</div>`).join(''));
      if ((wk.vocab || []).length) parts.push(`<h4 class="eyebrow" style="margin:12px 0 2px">${Lx('app.progress.tu_hay_quen')}</h4>` + wk.vocab.map((v) => `<div class="weak-item"><b>${esc(v.word)}</b> <span class="wv">${esc(v.meaning || '')}</span><span class="tagx">${Lx('app.progress.sai_dung', { wrong: nf(v.wrong), correct: nf(v.correct) })}</span></div>`).join(''));
      if ((wk.grammar || []).length) parts.push(`<h4 class="eyebrow" style="margin:12px 0 2px">${Lx('app.progress.ngu_phap_thuong_sai')}</h4>` + wk.grammar.map((g) => `<div class="weak-item"><b>${esc(g.title)}</b><span class="tagx">${Lx('app.progress.sai_dung', { wrong: nf(g.wrong), correct: nf(g.correct) })}</span></div>`).join(''));
      if (!(wk.patterns || []).length && (wk.mistake_categories || []).length) parts.push(`<h4 class="eyebrow" style="margin:12px 0 2px">${Lx('app.progress.nhom_loi_da_ghi_nhan')}</h4>` + wk.mistake_categories.map((m) => `<div class="weak-item"><b>${esc(SKILL_VI[m.category] || m.category)}</b><span class="tagx">${Lx('app.progress.loi', { n: nf(m.n) })}</span></div>`).join(''));
      html += `<section class="pg-card"><h3>${ico('i-alert')}${Lx('app.progress.diem_can_cai_thien')}</h3>${parts.length ? parts.join('') + `<div class="pg-acts"><button class="btn btn-primary" data-cmd="/ontap">${ico('i-review', 'sm')}${Lx('app.progress.on_loi_va_tu_den_han')}</button></div>` : `<div class="pg-empty">${ico('i-check')}<span>${Lx('app.progress.chua_co_diem_yeu_nao_duoc')}</span></div>`}</section>`;
      html += v6Html;
      box.innerHTML = html;
      LearnHub.fillProgress($('pgHub'));
    },
  };

  const LH_MODULE = Lx.map({ review: '@@app.lh_module.on_voi_gia_su', vocab6000: '@@app.lh_module.6000_tu', grammar: '@@app.lh_module.ngu_phap', grammar_chat: '@@app.lh_module.ngu_phap_chat', teacher_live: '@@app.lh_module.giao_vien_live',
    lesson: '@@app.lh_module.bai_hoc', exam_ielts: 'IELTS', exam_sat: 'SAT', vocabulary: '@@app.lh_module.tu_vung_chat', listening: '@@app.lh_module.luyen_nghe', speaking: '@@app.lh_module.luyen_noi', writing: '@@app.lh_module.luyen_viet', career_english: '@@app.lh_module.career_english' });
  const LH_REASON = Lx.map({ due: '@@app.lh_reason.den_han', weak_area: '@@app.lh_reason.can_cai_thien', recent_error: '@@app.lh_reason.sai_gan_day', recommended: '@@app.lh_reason.de_xuat' });
  const LH_STATUS = Lx.map({ pending: '@@app.lh_status.chua_lam', in_progress: '@@app.lh_status.dang_hoc', completed: '@@app.lh_status.da_xong', skipped: '@@app.lh_status.bo_qua' });
  const LH_CONF = Lx.map({ insufficient: '@@app.lh_conf.chua_du_du_lieu', low: '@@app.lh_conf.tin_cay_thap', medium: '@@app.lh_conf.tin_cay_vua', high: '@@app.lh_conf.tin_cay_cao' });
  const LH_FILTERS = Lx.map([['all', '@@app.lh_filters.tat_ca'], ['vocabulary', '@@app.lh_filters.tu_vung'], ['grammar', '@@app.lh_filters.ngu_phap'], ['listening', '@@app.lh_filters.nghe'], ['speaking', '@@app.lh_filters.noi'], ['writing', '@@app.lh_filters.viet'], ['mistakes', '@@app.lh_filters.loi_sai'], ['exam', '@@app.lh_filters.luyen_thi']]);
  const LH_GROUPS = Lx.map([['due', '@@app.lh_groups.den_han'], ['improve', '@@app.lh_groups.can_cai_thien'], ['recommended', '@@app.lh_groups.de_xuat']]);
  const LH_SKILL_ICON = { vocabulary: 'i-brain', grammar: 'i-grammar', listening: 'i-headphones', speaking: 'i-mic', pronunciation: 'i-mic', writing: 'i-pen', reading: 'i-book-ab', general: 'i-sparkle', math: 'i-quiz' };
  const LearnHub = {
    plan: null, review: null, overview: null, explain: {}, filter: 'all', lastGrammarSync: '',
    async api(method, url, body) {
      await waitReady();
      const res = await Server.http({ method, url, headers: { 'content-type': 'application/json', accept: 'application/json' } }, body ? new TextEncoder().encode(JSON.stringify(body)) : null);
      let j = null;
      try { j = JSON.parse(new TextDecoder().decode(res.body instanceof ArrayBuffer ? new Uint8Array(res.body) : res.body)); } catch (_) {  }
      if (!res.meta || res.meta.status !== 200 || !j || j.ok === false) throw new Error((j && j.message) || Lx('app.learn_hub.loi'));
      return j;
    },
    async syncGrammar() {
      let raw = ''; try { raw = localStorage.getItem('grammar_progress_v1') || ''; } catch (_) { return; }
      const cfgRaw = (() => { try { return localStorage.getItem('grammar_cfg_v1') || ''; } catch (_) { return ''; } })();
      if (!raw || raw + cfgRaw === this.lastGrammarSync) return;
      let P = {}, cfg = {}; try { P = JSON.parse(raw) || {}; cfg = JSON.parse(cfgRaw || '{}') || {}; } catch (_) { return; }
      const sec = (v) => (Number(v) > 0 ? Math.round(Number(v) / 1000) : null);
      const G = await this.grammarMeta();
      const byId = {}; ((G && G.topics) || []).forEach((t) => { byId[t.id] = t; });
      const items = Object.keys(P).slice(0, 200).map((id) => ({ id, title: (byId[id] && byId[id].vi) || '', level: (byId[id] && byId[id].lv) || '', m: Number(P[id] && P[id].m) || 0, next: sec(P[id] && P[id].next), last: sec(P[id] && P[id].last), n: Number(P[id] && P[id].n) || 0 }));
      await this.api('POST', '/api/learning/state', Object.assign({ module: 'grammar', items, cfg: { level: cfg.level || '', placed: !!cfg.placed } }, G && G.topics ? { total: G.topics.length } : {}));
      this.lastGrammarSync = raw + cfgRaw;
    },
    grammarMeta() {
      if (window.TEACHER_GRAMMAR) return Promise.resolve(window.TEACHER_GRAMMAR);
      if (!this._gm) this._gm = new Promise((res) => { const sc = document.createElement('script'); sc.src = 'webapp/teacher_grammar.js?v=' + BUILD; sc.onload = () => res(window.TEACHER_GRAMMAR || null); sc.onerror = () => { this._gm = null; res(null); }; document.head.appendChild(sc); });
      return this._gm;
    },
    async ensurePlan(extra) {
      try { await this.syncGrammar(); } catch (e) { console.warn('grammar sync', e); }
      this.plan = await this.api('POST', '/api/learning/plan', Object.assign({ action: 'ensure' }, extra || {}));
      return this.plan;
    },
    async loadReview() { try { await this.syncGrammar(); } catch (_) {} this.review = await this.api('GET', '/api/learning/review?limit=80'); return this.review; },
    async loadOverview() { this.overview = await this.api('GET', '/api/learning/overview?days=7'); return this.overview; },
    open(link, label) {
      if (!link) return;
      if (link.startsWith('cmd:')) Chat.command(link.slice(4));
      else if (link.startsWith('tile:')) Chat.tile(link.slice(5));
      else if (link.startsWith('/webapp/')) { if (examBlocked(link)) return; (async () => { await navAd(link); WebApp.open(link, label); })(); }
    },
    startTask(t) {
      if (!t) return;
      if (t.status === 'pending') this.api('POST', '/api/learning/plan/task', { task_id: t.id, status: 'in_progress' }).catch(() => {});
      closeSheet(); this.open(t.deep_link, t.title);
    },
    taskRow(t, actions) {
      const done = t.status === 'completed', skip = t.status === 'skipped';
      return `<div class="lp-task ${t.status}"><span class="ri" style="--k:${done ? 'var(--c-success)' : 'var(--c-primary)'}">${ico(done ? 'i-check' : (LH_SKILL_ICON[t.skill] || 'i-sparkle'))}</span>
        <span class="rt"><b>${esc(t.title)}</b><small>${Lx('app.learn_hub.phut_3', { status: esc(LH_STATUS[t.status] || t.status), estimated_minutes: nf(t.estimated_minutes), why: t.target && t.target.why ? ' · ' + esc(t.target.why) : '' })}</small></span>
        ${actions && !done ? `<span class="lp-acts">${skip ? `<button class="btn btn-sm" data-lpt="pending" data-id="${t.id}">${Lx('app.learn_hub.lam_lai')}</button>` : `<button class="btn btn-sm btn-primary" data-lpt="start" data-id="${t.id}">${Lx('app.learn_hub.bat_dau')}</button><button class="link lp-more" data-lpt="menu" data-id="${t.id}" aria-label="${Lx('app.learn_hub.tuy_chon')}">⋯</button>`}</span>` : ''}</div>`;
    },
    planHead(p) {
      const tot = p.totals || {};
      const pct = tot.minutes ? Math.round(tot.completed_minutes / tot.minutes * 100) : 0;
      return `<div class="lp-prog"><span>${Lx('app.learn_hub.hoat_dong_xong_phut', { completed: nf(tot.completed), tasks: nf(tot.tasks), completed_minutes: nf(tot.completed_minutes), minutes: nf(tot.minutes) })}</span><i class="prog" aria-hidden="true"><i style="width:${pct}%"></i></i></div>`;
    },
    async planSheet() {
      sheet(`<div class="vh-head"><span class="ri lg" style="--k:var(--k-ai)">${ico('i-calendar')}</span><span class="rt"><h2>${Lx('app.learn_hub.ke_hoach_hom_nay')}</h2><small>${Lx('app.learn_hub.dang_lap_ke_hoach')}</small></span></div><div class="pg-empty">${ico('i-clock')}<span>${Lx('app.learn_hub.dang_doc_du_lieu_hoc_cua')}</span></div>`);
      let p;
      try { p = await this.ensurePlan(); } catch (e) { return this.errorSheet(Lx('app.learn_hub.chua_lap_duoc_ke_hoach_hom'), e, () => this.planSheet()); }
      this.renderPlanSheet(p);
    },
    renderPlanSheet(p) {
      const tasks = p.tasks || [];
      const mins = (p.settings && p.settings.daily_minutes) || 20;
      const choices = (p.settings && p.settings.choices) || [10, 15, 20, 30, 45, 60];
      const ex = this.explain[p.plan && p.plan.id];
      sheet(`<div class="vh-head"><span class="ri lg" style="--k:var(--k-ai)">${ico('i-calendar')}</span><span class="rt"><h2>${Lx('app.learn_hub.ke_hoach_hom_nay')}</h2><small>${esc(window.AppI18n.fmt.date(Date.now(), { weekday: 'long', day: 'numeric', month: 'numeric' }))}${p.provisional ? ' ' + Lx('app.learn_hub.ke_hoach_tam_thoi') : ''}</small></span></div>
        ${this.planHead(p)}
        <p class="lp-sum">${esc((p.plan && p.plan.summary) || '')}</p>
        ${(p.missing_due || []).length ? `<p class="pg-note">${ico('i-info', 'sm')} ${Lx('app.learn_hub.moi_den_han_nhung_ke_hoach', { missing_due: esc(p.missing_due.join(', ')) })}</p>` : ''}
        <div class="lp-list">${tasks.length ? tasks.map((t) => this.taskRow(t, true)).join('') : `<div class="pg-empty">${ico('i-check')}<span>${Lx('app.learn_hub.hom_nay_chua_co_hoat_dong')}</span></div>`}</div>
        <div class="lp-why">${ex ? `<p><b>${ex.source === 'ai' ? Lx('app.learn_hub.loi_khuyen_cua_ai') : Lx('app.learn_hub.vi_sao_ke_hoach_nay')}:</b> ${esc(ex.text)}</p>` : `<button class="link" id="lpWhy">${ico('i-help', 'sm')} ${Lx('app.learn_hub.vi_sao_ke_hoach_nay_2')}</button>`}</div>
        <div class="vh-cap">${Lx('app.learn_hub.thoi_luong_moi_ngay')}</div>
        <div class="chips lp-min">${choices.map((m) => `<button data-lpm="${m}" class="${m === mins ? 'on' : ''}" aria-pressed="${m === mins}">${Lx('app.learn_hub.phut', { m: m })}</button>`).join('')}</div>
        <p class="pg-note">${Lx('app.learn_hub.ke_hoach_duoc_lap_bang_quy')}</p>
        <div class="btnrow"><button class="btn" id="lpRebuild">${ico('i-reload', 'sm')} ${Lx('app.learn_hub.tao_lai')}</button><button class="btn pri" id="lpClose">${Lx('app.learn_hub.dong')}</button></div>`, (c) => {
        c.querySelector('#lpClose').onclick = closeSheet;
        const byId = (id) => tasks.find((t) => String(t.id) === String(id));
        c.querySelectorAll('[data-lpt]').forEach((b) => { b.onclick = async () => {
          const t = byId(b.dataset.id); if (!t) return;
          if (b.dataset.lpt === 'start') return this.startTask(t);
          if (b.dataset.lpt === 'pending') { await this.setTask(t, 'pending'); return; }
          const id = await dialog({ title: t.title, message: Lx('app.learn_hub.danh_dau_hoat_dong_nay'), buttons: [{ id: 'completed', text: Lx('app.learn_hub.da_lam_xong') }, { id: 'skipped', text: Lx('app.learn_hub.bo_qua_hom_nay'), type: 'cancel' }, { id: 'cancel', type: 'close' }] });
          if (id === 'completed' || id === 'skipped') await this.setTask(t, id); else this.renderPlanSheet(this.plan || p);
        }; });
        c.querySelectorAll('[data-lpm]').forEach((b) => { b.onclick = async () => {
          const m = Number(b.dataset.lpm); if (m === mins) return;
          try { this.renderPlanSheet(await this.ensurePlan({ daily_minutes: m })); toast(Lx('app.learn_hub.da_doi_thanh_phut_ngay_hoat', { m: m })); } catch (e) { toast(Lx('app.learn_hub.chua_doi_duoc', { message: e.message })); }
        }; });
        c.querySelector('#lpRebuild').onclick = async () => {
          const ok = await dialog({ title: Lx('app.learn_hub.tao_lai_ke_hoach'), message: Lx('app.learn_hub.cac_hoat_dong_chua_lam_se'), buttons: [{ id: 'cancel', type: 'cancel' }, { id: 'ok', text: Lx('app.learn_hub.tao_lai') }] });
          if (ok !== 'ok') { this.renderPlanSheet(this.plan || p); return; }
          try { this.renderPlanSheet(await this.ensurePlan({ action: 'rebuild' })); } catch (e) { this.errorSheet(Lx('app.learn_hub.chua_tao_lai_duoc_ke_hoach'), e, () => this.planSheet()); }
        };
        const why = c.querySelector('#lpWhy');
        if (why) why.onclick = async () => {
          why.disabled = true; why.textContent = Lx('app.learn_hub.dang_soan');
          try { const r = await this.api('POST', '/api/learning/plan/explain', {}); if (p.plan) this.explain[p.plan.id] = r; } catch (_) { if (p.plan) this.explain[p.plan.id] = { source: 'template', text: (p.plan.summary || '') }; }
          this.renderPlanSheet(this.plan || p);
        };
      });
    },
    async setTask(t, status) {
      try { await this.api('POST', '/api/learning/plan/task', { task_id: t.id, status }); this.plan = await this.api('GET', '/api/learning/plan'); this.renderPlanSheet(this.plan); this.refreshEntries(); }
      catch (e) { toast(Lx('app.learn_hub.chua_cap_nhat_duoc', { message: e.message })); }
    },
    async reviewSheet() {
      sheet(`<div class="vh-head"><span class="ri lg" style="--k:var(--c-warning)">${ico('i-review')}</span><span class="rt"><h2>${Lx('app.learn_hub.on_tap_tong_hop')}</h2><small>${Lx('app.learn_hub.dang_gom_noi_dung_can_on')}</small></span></div><div class="pg-empty">${ico('i-clock')}<span>${Lx('app.learn_hub.dang_doc_lich_on_cua_tung')}</span></div>`);
      try { await this.loadReview(); } catch (e) { return this.errorSheet(Lx('app.learn_hub.chua_doc_duoc_danh_sach_on'), e, () => this.reviewSheet()); }
      this.renderReviewSheet();
    },
    renderReviewSheet() {
      const q = this.review || { items: [] };
      const f = this.filter;
      const items = q.items.filter((i) => f === 'all' || i.category === f || (f === 'speaking' && i.skill === 'pronunciation'));
      const bad = Object.keys(q.errors || {});
      const groups = LH_GROUPS.map(([g, label]) => {
        const list = items.filter((i) => i.group === g); if (!list.length) return '';
        return `<div class="vh-cap">${label} · ${nf(list.length)}</div><div class="lp-list">${list.map((i) => `<div class="lp-item"><span class="ri" style="--k:${g === 'due' ? 'var(--c-warning)' : g === 'improve' ? 'var(--c-danger)' : 'var(--c-primary)'}">${ico(LH_SKILL_ICON[i.skill] || 'i-review')}</span>
          <span class="rt"><b>${esc(i.title)}</b><small>${esc(LH_REASON[i.reason] || i.reason)} · ${esc(LH_MODULE[i.source_module] || i.source_module)}${i.estimated_minutes ? Lx('app.learn_hub.phut_2', { estimated_minutes: nf(i.estimated_minutes) }) : ''}</small>${i.subtitle ? `<small class="lp-sub">${esc(i.subtitle)}</small>` : ''}</span>
          ${i.deep_link ? `<button class="btn btn-sm btn-primary" data-lri="${esc(i.item_id)}">${Lx('app.learn_hub.bat_dau')}</button>` : ''}</div>`).join('')}</div>`;
      }).join('');
      sheet(`<div class="vh-head"><span class="ri lg" style="--k:var(--c-warning)">${ico('i-review')}</span><span class="rt"><h2>${Lx('app.learn_hub.on_tap_tong_hop')}</h2><small>${q.total_due ? Lx('app.learn_hub.muc_den_han_tu_moi_phan', { total_due: nf(q.total_due) }) : Lx('app.learn_hub.khong_co_muc_nao_den_han')}</small></span></div>
        <div class="chips lp-filter" role="tablist">${LH_FILTERS.map(([k, l]) => `<button data-lrf="${k}" class="${k === f ? 'on' : ''}" aria-pressed="${k === f}">${l}${k !== 'all' && (q.by_category || {})[k] ? ' · ' + nf(q.by_category[k]) : ''}</button>`).join('')}</div>
        ${groups || `<div class="pg-empty">${ico('i-check')}<span>${f === 'all' ? Lx('app.learn_hub.chua_co_noi_dung_can_on') : Lx('app.learn_hub.khong_co_muc_nao_trong_nhom')}</span></div>`}
        ${bad.length ? `<p class="pg-note">${ico('i-info', 'sm')} ${Lx('app.learn_hub.chua_doc_duoc_cac_phan_khac', { bad: esc(bad.join(', ')) })}</p>` : ''}
        <p class="pg-note">${Lx('app.learn_hub.moi_muc_mo_dung_phan_hoc')}</p>
        <button class="btn wide" id="lrClose">${Lx('app.learn_hub.dong')}</button>`, (c) => {
        c.querySelector('#lrClose').onclick = closeSheet;
        c.querySelectorAll('[data-lrf]').forEach((b) => { b.onclick = () => { this.filter = b.dataset.lrf; this.renderReviewSheet(); }; });
        c.querySelectorAll('[data-lri]').forEach((b) => { b.onclick = () => { const it = q.items.find((x) => x.item_id === b.dataset.lri); if (it) { closeSheet(); this.open(it.deep_link, it.title); } }; });
      });
    },
    async reportSheet(days) {
      days = days === 30 ? 30 : 7;
      sheet(`<div class="vh-head"><span class="ri lg" style="--k:var(--k-ai)">${ico('i-trend')}</span><span class="rt"><h2>${Lx('app.learn_hub.bao_cao', { v_ngay: days === 30 ? Lx('app.learn_hub.30_ngay') : Lx('app.learn_hub.7_ngay') })}</h2><small>${Lx('app.learn_hub.dang_tong_hop')}</small></span></div>`);
      let r; try { r = await this.api('GET', `/api/learning/report?days=${days}`); } catch (e) { return this.errorSheet(Lx('app.learn_hub.chua_tao_duoc_bao_cao'), e, () => this.reportSheet(days)); }
      const a = r.activity || {}; const prev = r.previous_by_module || {};
      const mods = Object.entries(a.by_module || {}).sort((x, y) => y[1] - x[1]);
      const trendTx = { up: Lx('app.learn_hub.tang'), down: Lx('app.learn_hub.giam'), flat: Lx('app.learn_hub.on_dinh') };
      sheet(`<div class="vh-head"><span class="ri lg" style="--k:var(--k-ai)">${ico('i-trend')}</span><span class="rt"><h2>${Lx('app.learn_hub.bao_cao_hoc_tap')}</h2><small>${Lx('app.learn_hub.so_lieu_that_tren_may_khong')}</small></span></div>
        <div class="chips">${[7, 30].map((d) => `<button data-lrd="${d}" class="${d === days ? 'on' : ''}" aria-pressed="${d === days}">${Lx('app.learn_hub.ngay', { d: d })}</button>`).join('')}</div>
        <div class="vh-stats"><div><b>${nf(a.active_days)}</b><span>${Lx('app.learn_hub.ngay_co_hoc', { days: days })}</span></div><div><b>${nf(r.reviews && r.reviews.done_in_period)}</b><span>${Lx('app.learn_hub.luot_on_da_lam')}</span></div><div><b>${nf(r.reviews && r.reviews.due_now)}</b><span>${Lx('app.learn_hub.muc_dang_den_han')}</span></div></div>
        <div class="vh-cap">${Lx('app.learn_hub.hoat_dong_theo_phan_hoc_so')}</div>
        ${mods.length ? mods.map(([m, n]) => { const d = n - (prev[m] || 0); return `<div class="wk-row"><span class="nm">${esc(LH_MODULE[m] || m)}</span><b>${nf(n)}</b><span class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d > 0 ? '+' : ''}${d || '='}</span></div>`; }).join('') : `<div class="pg-empty">${ico('i-info')}<span>${Lx('app.learn_hub.chua_co_hoat_dong_nao_trong')}</span></div>`}
        ${a.tracked_minutes ? `<p class="pg-note">${Lx('app.learn_hub.thoi_luong_ghi_nhan_duoc_phut', { tracked_minutes: nf(a.tracked_minutes), m: esc((a.tracked_minutes_sources || []).map((m) => LH_MODULE[m] || m).join(', ')) })}</p>` : `<p class="pg-note">${esc(r.tracked_minutes_note || '')}</p>`}
        <div class="vh-cap">${Lx('app.learn_hub.tien_bo_can_2_moc_cung')}</div>
        ${(r.progress || []).length ? r.progress.map((p) => `<div class="wk-row"><span class="nm">${esc(p.label)}<small class="muted"> · ${esc(p.scale)}</small></span><b>${esc(String(p.previous))} → ${esc(String(p.current))}</b><span class="delta ${p.trend === 'up' ? 'up' : p.trend === 'down' ? 'down' : ''}">${trendTx[p.trend] || ''}</span></div>`).join('') : `<div class="pg-empty">${ico('i-info')}<span>${Lx('app.learn_hub.chua_du_du_lieu_de_so')}</span></div>`}
        ${(r.recurring_mistakes || []).length ? `<div class="vh-cap">${Lx('app.learn_hub.loi_hay_lap_lai')}</div>` + r.recurring_mistakes.map((m) => `<div class="weak-item"><b>${esc(m.label || m.pattern || '')}</b><span class="tagx">${Lx('app.learn_hub.lan', { occurrences: nf(m.occurrences) })}</span></div>`).join('') : ''}
        ${(r.recently_mastered || []).length ? `<p class="pg-note">${Lx('app.learn_hub.da_khac_phuc_gan_day', { boolean: esc(r.recently_mastered.map((m) => m.label || m.pattern || '').filter(Boolean).join(', ')) })}</p>` : ''}
        <div class="vh-cap">${Lx('app.learn_hub.ke_hoach_hoc')}</div>
        <p class="pg-note" style="margin-top:0">${r.plans && r.plans.tasks ? Lx('app.learn_hub.hoat_dong_da_xong_bo_qua', { completed: nf(r.plans.completed), tasks: nf(r.plans.tasks), skipped: nf(r.plans.skipped), plans: nf(r.plans.plans) }) : Lx('app.learn_hub.chua_co_ke_hoach_nao_trong')}</p>
        ${(r.next_steps || []).length ? `<div class="vh-cap">${Lx('app.learn_hub.goi_y_ky_toi')}</div><ul class="lp-next">${r.next_steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        <button class="btn wide" id="lrpClose">${Lx('app.learn_hub.dong')}</button>`, (c) => {
        c.querySelector('#lrpClose').onclick = closeSheet;
        c.querySelectorAll('[data-lrd]').forEach((b) => { b.onclick = () => this.reportSheet(Number(b.dataset.lrd)); });
      });
    },
    errorSheet(title, e, retry) {
      sheet(`<h2>${esc(title)}</h2><div class="note">${esc((e && e.message) || Lx('app.learn_hub.gia_su_chua_san_sang'))}</div><div class="note muted">${Lx('app.learn_hub.du_lieu_hoc_cua_ban_van')}</div>
        <div class="btnrow"><button class="btn" id="lhErrClose">${Lx('app.learn_hub.dong')}</button><button class="btn pri" id="lhErrRetry">${Lx('app.learn_hub.thu_lai')}</button></div>`, (c) => {
        c.querySelector('#lhErrClose').onclick = closeSheet; c.querySelector('#lhErrRetry').onclick = retry;
      });
    },
    async refreshEntries() {
      let p = null, q = null;
      try { p = await this.ensurePlan(); } catch (e) { console.warn('plan', e); }
      try { q = await this.api('GET', '/api/learning/review?limit=5'); } catch (e) { console.warn('review', e); }
      const rv = $('ctaReview');
      if (rv && q) { rv.hidden = !q.total_due; delete rv.dataset.cmd; rv.dataset.lp = 'review'; $('reviewTitle').textContent = Lx('app.learn_hub.on_tap_ngay_muc_den_han', { total_due: nf(q.total_due) }); }
      return { p, q };
    },
    async fillProgress(box) {
      if (!box) return;
      let p = null, ov = null, err = null;
      [p, ov] = await Promise.all([this.ensurePlan().catch((e) => { err = e; return null; }), this.loadOverview().catch((e) => { err = err || e; return null; })]);
      if (!document.body.contains(box)) return;
      if (!ov && !p) { box.innerHTML = `<section class="pg-card"><div class="pg-empty">${ico('i-alert')}<span>${Lx('app.learn_hub.chua_tai_duoc_ke_hoach_va', { loi_2: esc((err && err.message) || Lx('app.learn_hub.loi_2')) })}</span></div><div class="pg-acts"><button class="btn" id="pgHubRetry">${ico('i-reload', 'sm')}${Lx('app.learn_hub.thu_lai')}</button></div></section>`; const r = $('pgHubRetry'); if (r) r.onclick = () => this.fillProgress(box); return; }
      let html = '';
      const tasks = (p && p.tasks) || [];
      html += `<section class="pg-card"><h3>${ico('i-calendar')}${Lx('app.learn_hub.ke_hoach_hom_nay_2', { tam_thoi: p && p.provisional ? Lx('app.learn_hub.tam_thoi') : '' })}</h3>`;
      if (p) {
        html += tasks.length ? this.planHead(p) + `<div class="lp-list">${tasks.slice(0, 5).map((t) => this.taskRow(t, false)).join('')}</div>` : `<div class="pg-empty">${ico('i-check')}<span>${Lx('app.learn_hub.hom_nay_chua_co_hoat_dong_2')}</span></div>`;
        html += `<div class="pg-acts">${p.next_task ? `<button class="btn btn-primary" data-lp-task="${p.next_task.id}">${ico('i-play', 'sm')}${Lx('app.learn_hub.hoc_tiep')}</button>` : ''}<button class="btn" data-lp="plan">${ico('i-calendar', 'sm')}${Lx('app.learn_hub.xem_chinh_ke_hoach')}</button></div>`;
      } else html += `<div class="pg-empty">${ico('i-alert')}<span>${Lx('app.learn_hub.chua_lap_duoc_ke_hoach')} <button class="link" data-lp="plan">${Lx('app.learn_hub.thu_lai')}</button></span></div>`;
      html += '</section>';
      if (ov) {
        const rv = ov.review || {}; const bm = Object.entries(rv.by_module || {});
        html += `<section class="pg-card"><h3>${ico('i-review')}${Lx('app.learn_hub.on_tap_tong_hop')}</h3>${rv.total_due ? `<div class="lp-chips">${bm.map(([m, n]) => `<span class="tagx">${esc(LH_MODULE[m] || m)} · ${nf(n)}</span>`).join('')}</div><p class="pg-note">${Lx('app.learn_hub.muc_den_han_tu_phan_hoc', { total_due: nf(rv.total_due), bm: nf(bm.length) })}</p>` : `<div class="pg-empty">${ico('i-check')}<span>${Lx('app.learn_hub.khong_co_muc_nao_den_han_2', { improve: (rv.groups && rv.groups.improve) ? ` ${Lx('app.learn_hub.co_muc_nen_cung_co', { improve: nf(rv.groups.improve) })}` : '' })}</span></div>`}
          <div class="pg-acts"><button class="btn${rv.total_due ? ' btn-primary' : ''}" data-lp="review">${ico('i-review', 'sm')}${Lx('app.learn_hub.mo_on_tap_tong_hop')}</button></div></section>`;
        const sk = Object.entries(ov.skills || {});
        html += `<section class="pg-card"><h3>${ico('i-target')}${Lx('app.learn_hub.ho_so_nang_luc_theo_bang')}</h3>`;
        if (sk.length) {
          html += sk.map(([k, s]) => `<div class="lp-skill"><span class="nm">${esc(s.label)}</span><span class="vl">${s.score == null ? Lx('app.learn_hub.chua_du_du_lieu') : `<b>${nf(s.score)}</b><small>/100</small>`}</span>
            <small class="lp-meta">${Lx('app.learn_hub.lan_cham_ngay', { confidence: esc(LH_CONF[s.confidence] || s.confidence), scored_count: nf(s.scored_count), active_days: nf(s.active_days), sources: s.sources && s.sources.length ? ' · ' + esc(s.sources.join(', ')) : '', vn: s.updated_at ? ' · ' + esc(window.AppI18n.fmt.date(s.updated_at)) : '', estimated_level: s.estimated_level ? Lx('app.learn_hub.uoc_luong', { estimated_level: esc(s.estimated_level) }) : '' })}</small></div>`).join('');
          html += `<p class="pg-note">${Lx('app.learn_hub.diem_0_100_tong_hop_tu', { confidence_rule: esc(ov.confidence_rule || '') })}</p>`;
        } else html += `<div class="pg-empty">${ico('i-info')}<span>${Lx('app.learn_hub.chua_co_bang_chung_ky_nang')}</span></div>`;
        const pf = ov.profile || {};
        html += `<p class="pg-note">${Lx('app.learn_hub.trinh_do_ban_chon_muc_tieu', { current_level: esc(pf.current_level || '–'), target_level: esc(pf.target_level || '–'), note: (pf.assessments || []).map((a) => ` · ${esc(a.source)}: <b>${esc(a.level)}</b> (${esc(a.note)})`).join('') })}</p>`;
        html += `<div class="pg-acts"><button class="btn" data-lp="report">${ico('i-trend', 'sm')}${Lx('app.learn_hub.bao_cao_tuan_thang')}</button></div></section>`;
      }
      box.innerHTML = html;
    },
  };
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-lp-task]');
    if (t && t.closest('#views')) {
      e.preventDefault(); e.stopPropagation();
      const id = t.dataset.lpTask;
      (async () => {
        let p = LearnHub.plan; if (!p) { try { p = await LearnHub.ensurePlan(); } catch (_) { Chat.tile('menu:lesson'); return; } }
        const task = (p.tasks || []).find((x) => String(x.id) === String(id));
        if (task) LearnHub.startTask(task); else Chat.tile('menu:lesson');
      })();
      return;
    }
    const b = e.target.closest('[data-lp]');
    if (!b || !b.closest('#views')) return;
    e.preventDefault(); e.stopPropagation();
    const k = b.dataset.lp;
    if (k === 'plan') LearnHub.planSheet(); else if (k === 'review') LearnHub.reviewSheet(); else if (k === 'report') LearnHub.reportSheet(7);
  }, true);

  const CHIPS = Lx.map([
    ['all', '@@app.chips.tat_ca', null], ['v6', '@@app.chips.6000_tu', /#tu6000|6000 tu|tu vung hom nay|mindmap/], ['vocab', '@@app.chips.tu_vung', /tu vung|tu moi|vocabulary/],
    ['grammar', '@@app.chips.ngu_phap', /ngu phap|grammar/], ['listen', '@@app.chips.nghe', /\bnghe\b|listening/], ['speak', '@@app.chips.noi', /speaking|luyen noi|phat am/],
    ['write', '@@app.chips.viet', /bai viet|luyen viet|writing/], ['review', '@@app.chips.on_tap', /on tap|review/], ['quiz', '📝 Quiz', /quiz/], ['lesson', '@@app.chips.bai_hoc', /hoc hom nay|bai hoc/],
  ]);
  const DAYS = Lx.map([['all', '@@app.days.moi_luc', 0], ['today', '@@app.days.hom_nay', 1], ['7', '@@app.days.7_ngay', 7], ['30', '@@app.days.30_ngay', 30]]);
  const Library = {
    chip: 'all', days: 'all',
    setup() {
      const box = $('libChips');
      box.innerHTML = CHIPS.map(([k, label]) => `<button data-k="${k}" class="${k === 'all' ? 'on' : ''}" aria-pressed="${k === 'all'}">${esc(label)}</button>`).join('');
      box.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; this.chip = b.dataset.k; box.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); this.render(); };
      const dbox = $('libDays');
      dbox.innerHTML = DAYS.map(([k, label]) => `<button data-k="${k}" class="${k === 'all' ? 'on' : ''}" aria-pressed="${k === 'all'}">${esc(label)}</button>`).join('');
      dbox.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; this.days = b.dataset.k; dbox.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); this.render(); };
      let t = null; $('libSearch').oninput = () => { clearTimeout(t); t = setTimeout(() => this.render(), 160); };
    },
    items({ q = '', chip = 'all', days = 'all', limit = 300 } = {}) {
      const rx = (CHIPS.find((c) => c[0] === chip) || [])[2];
      const nDays = (DAYS.find((d) => d[0] === days) || [])[2] || 0;
      const since = nDays ? (new Date().setHours(0, 0, 0, 0) - (nDays - 1) * 86400000) / 1000 : 0;
      const out = [];
      for (let i = Chat.msgs.length - 1; i >= 0 && out.length < limit; i--) {
        const m = Chat.msgs[i];
        if (m.from === 'me' || isMainMenu(m)) continue;
        if (since && (m.date || 0) < since) continue;
        const plain = plainText(m); const f = fold(plain);
        if (!m.blob && plain.trim().length < 30) continue;
        if (rx && !rx.test(f)) continue;
        if (q && !f.includes(q)) continue;
        out.push({ m, plain, f });
      }
      return out;
    },
    row({ m, plain, f }, q = '') {
      const cat = CHIPS.slice(1).find((c) => c[2].test(f));
      const T = niceTitle(m);
      const icon = T.emo || { audio: '🎧', voice: '🔊', photo: '🖼️', document: '📎' }[m.kind] || (cat ? cat[1].split(' ')[0] : '📄');
      const lines = plain.split('\n').filter((x) => x.trim() && !/^[━─═—_=\-]{4,}$|^(#\S+\s*)+$/.test(x.trim())).map((x) => x.replace(/^(?:\p{Extended_Pictographic}️?\s*)+/u, '').trim());
      let snip = lines.slice(1).join(' · ').slice(0, 220);
      if (q) { const at = fold(snip).indexOf(q); snip = esc(snip).replace(new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'i'), '<mark>$1</mark>'); if (at < 0) snip = esc(lines.slice(1).join(' · ').slice(0, 220)); }
      else snip = esc(snip);
      const el = document.createElement('div'); el.className = 'li'; el.setAttribute('role', 'button'); el.tabIndex = 0;
      el.innerHTML = `<div class="ic-b" aria-hidden="true">${icon}</div><div class="tx"><b>${esc(T.title)}</b><span>${snip}</span><small>${esc(dayShort(m.date))} · ${esc(timeOf(m.date))}</small></div>`;
      el.onclick = () => Chat.openMessage(m.id);
      el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } };
      return el;
    },
    render() {
      const q = fold($('libSearch').value.trim());
      const list = $('libList'); list.innerHTML = '';
      const items = this.items({ q, chip: this.chip, days: this.days });
      let lastDay = '';
      for (const it of items) {
        const d = dayOf(it.m.date); if (d !== lastDay) { const h = document.createElement('div'); h.className = 'day'; h.textContent = d; list.appendChild(h); lastDay = d; }
        list.appendChild(this.row(it, q));
      }
      if (!items.length) list.innerHTML = `<div class="empty"><div class="empty-ico"><svg class="ic"><use href="#i-archive"/></svg></div><b>${Chat.msgs.length ? Lx('app.library.chua_co_bai_phu_hop') : Lx('app.library.kho_bai_dang_trong')}</b><div class="muted">${Chat.msgs.length ? Lx('app.library.thu_bo_bot_bo_loc_hoac') : Lx('app.library.moi_bai_gia_su_gui_deu')}</div></div>`;
    },
  };

  const TITLES = Lx.map({ home: 'English AI Tutor', learn: '@@app.titles.hoc_tap', tutor: '@@app.titles.gia_su_ai', progress: '@@app.titles.tien_do', settings: '@@app.titles.ca_nhan',
    lesson: '@@app.titles.bai_hoc', library: '@@app.titles.kho_bai_da_hoc', guide: '@@app.titles.huong_dan_su_dung' });
  const VIEW_IDS = { home: 'vHome', learn: 'vLearn', tutor: 'vTutor', progress: 'vProgress', settings: 'vSettings', lesson: 'vLesson', library: 'vLibrary', guide: 'vGuide' };
  const ROOTS = ['home', 'learn', 'tutor', 'progress', 'settings'];
  const SUB_OF = { lesson: 'learn', library: 'learn', guide: 'settings' };
  const UI = {
    view: 'home', backTo: 'home',
    isRoot(v) { return ROOTS.includes(v); },
    show(view, dir) {
      if (!VIEW_IDS[view]) view = 'home';
      if (!this.isRoot(view) && this.isRoot(this.view)) this.backTo = this.view;
      if (this.isRoot(view)) this.backTo = view;
      const changed = this.view !== view;
      this.view = view;
      for (const [v, id] of Object.entries(VIEW_IDS)) $(id).hidden = v !== view;
      if (changed && dir) { const el = $(VIEW_IDS[view]); el.classList.remove('sw-fwd', 'sw-back'); void el.offsetWidth; el.classList.add(dir > 0 ? 'sw-fwd' : 'sw-back'); el.addEventListener('animationend', () => el.classList.remove('sw-fwd', 'sw-back'), { once: true }); }
      const tab = this.isRoot(view) ? view : (this.backTo || SUB_OF[view]);
      document.querySelectorAll('#tabbar button').forEach((b) => { const on = b.dataset.view === tab; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
      $('btnBack').hidden = this.isRoot(view);
      $('appLogo').hidden = view !== 'home';
      $('btnProfile').hidden = view !== 'home';
      $('viewTitle').textContent = TITLES[view];
      if (changed) { const el = $(VIEW_IDS[view]); if (view !== 'lesson') el.scrollTop = 0; if (view === 'settings') renderSettings.reset = true; }
      renderKeyBanners();
      if (window.AppPro) window.AppPro.paintBadges();
      if (view === 'home') Home.refresh();
      if (view === 'learn') Hubs.refreshLearn();
      if (view === 'progress') Progress.render();
      if (view === 'lesson') { Chat.unseen = Chat.unseen.filter((id) => !Chat.screen.includes(id)); Chat.save(); $('lessonDot').hidden = !Chat.unseen.length; Lesson.render(); }
      if (view !== 'lesson') $('topProg').hidden = true;
      Answer.sync();
      if (view === 'library') Library.render();
      if (view === 'settings') { renderSettings(); if (changed && Prof.data) Prof.load().then((ch) => { if (ch && UI.view === 'settings') renderSettings(); }); }
      if (view === 'guide') renderGuide();
      if (ads() && ads().onView) ads().onView(view);
    },
    back() { if (this.isRoot(this.view)) { if (this.view !== 'home') this.show('home'); return; } this.show(this.backTo || SUB_OF[this.view] || 'home'); },
    status(t) { $('status').textContent = t || ''; },
    flash(t) { const s = $('status'); s.textContent = t; s.classList.add('flash'); clearTimeout(this._ft); this._ft = setTimeout(() => { if (s.textContent === t) s.textContent = Chat.awaiting ? Lx('app.ui.gia_su_dang_soan_bai') : ''; s.classList.remove('flash'); }, 2800); },
  };
  const dayShort = (d) => window.AppI18n.fmt.date(d || Date.now() / 1000, { day: '2-digit', month: '2-digit' });

  function zoom(src) { const z = document.createElement('div'); z.className = 'zoom'; z.innerHTML = `<img src="${esc(src)}">`; z.onclick = () => z.remove(); document.body.appendChild(z); }
  function openExternal(url) { if (ads() && ads().noteExternal) ads().noteExternal(); try { window.open(url, '_blank'); } catch (_) { location.href = url; } }

  let guideSection = null;
  function openGuide(section) { guideSection = section || null; if (WebApp.isOpen()) WebApp.close(); UI.show('guide'); }
  window.AppGuide = (section) => openGuide(section);
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); toast(Lx('app.copy_text.da_chep', { t: t })); return; } catch (_) {}
    const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select();
    try { document.execCommand('copy'); toast(Lx('app.copy_text.da_chep', { t: t })); } catch (_) { toast(t); } a.remove();
  }
  function guideAct(act) {
    const [kind, ...rest] = act.split(':'); const arg = rest.join(':');
    if (kind === 'url') openExternal(arg);
    else if (kind === 'copy') copyText(arg);
    else if (kind === 'keys') KeySheet.open();
    else if (kind === 'tile') Chat.tile(arg);
    else if (kind === 'cmd') Chat.command(arg);
    else if (kind === 'webapp') WebApp.open(arg);
    else if (kind === 'settings') UI.show('settings');
    else if (kind === 'remind') RemindSheet.open();
  }
  function renderGuide() {
    const open = guideSection; guideSection = null;
    Guide.render($('guideBody'), { open, keyCount: () => appKeys().gemini.length, act: guideAct });
    if (!open) $('vGuide').scrollTop = 0;
  }

  function setupNav() {
    $('tabbar').onclick = (e) => { const b = e.target.closest('button'); if (b) UI.show(b.dataset.view); };
    $('btnBack').onclick = () => UI.back();
    $('btnProfile').onclick = () => UI.show('settings');
    $('emptyHome').onclick = () => UI.show('home');
    $('views').addEventListener('click', (e) => {
      const el = e.target.closest('[data-tile],[data-cmd],[data-webapp],[data-guide],[data-view],[data-vhub],[data-pro]'); if (!el || el.closest('#screen')) return;
      if (el.dataset.guide !== undefined) { openGuide(el.dataset.guide || null); return; }
      if (el.dataset.vhub) { Hubs.vocabSheet(); return; }
      if (el.dataset.pro) { if (window.AppPro) window.AppPro.openPaywall({ source: el.dataset.pro }); return; }
      if (el.dataset.tile) Chat.tile(el.dataset.tile);
      else if (el.dataset.cmd) Chat.command(el.dataset.cmd);
      else if (el.dataset.webapp) { if (examBlocked(el.dataset.webapp)) return; (async () => { await navAd(el.dataset.webapp); WebApp.open(el.dataset.webapp, ((el.querySelector('.rt b, .t-tx b, b, span') || el).textContent || '').trim()); })(); }
      else if (el.dataset.view) UI.show(el.dataset.view);
    });
    wirePager($('learnPager'), $('learnTabs'));
    setupSwipeNav();
  }
  function wirePager(pager, bar) {
    const tabs = [...bar.querySelectorAll('[data-slide]')];
    const dir = () => (getComputedStyle(pager).direction === 'rtl' ? -1 : 1);
    const at = () => (pager.clientWidth ? Math.min(tabs.length - 1, Math.round(Math.abs(pager.scrollLeft) / pager.clientWidth)) : 0);
    let last = 0, want = -1, raf = 0, timer = 0;
    const paint = (i) => {
      tabs.forEach((b, n) => { b.classList.toggle('on', n === i); b.setAttribute('aria-selected', String(n === i)); });
      const cur = tabs[i];
      if (cur && bar.scrollWidth > bar.clientWidth + 1) {
        const r = cur.getBoundingClientRect(), br = bar.getBoundingClientRect();
        bar.scrollBy({ left: r.left + r.width / 2 - (br.left + br.width / 2), behavior: 'smooth' });
      }
    };
    const sync = () => { const i = at(); if (i !== last) { last = i; paint(i); } };
    const go = (i, smooth) => {
      if (i < 0 || i >= tabs.length) return;
      const left = dir() * i * pager.clientWidth;
      last = i; paint(i);
      clearTimeout(timer); want = -1;
      if (smooth) { want = i; timer = setTimeout(() => { want = -1; sync(); }, 800); pager.scrollTo({ left, behavior: 'smooth' }); }
      else { pager.style.scrollBehavior = 'auto'; pager.scrollLeft = left; pager.style.scrollBehavior = ''; }
    };
    bar.addEventListener('click', (e) => { const b = e.target.closest('[data-slide]'); if (b) go(tabs.indexOf(b), true); });
    pager.addEventListener('scroll', () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (want >= 0) { if (at() !== want) return; want = -1; } sync(); });
    }, { passive: true });
    return { go, goId: (id, smooth) => go(tabs.findIndex((b) => b.dataset.slide === id), smooth) };
  }
  function setupSwipeNav() {
    const host = $('views');
    const EDGE = 20, SLOP = 10, MIN_DX = 64, FLICK_DX = 36, FLICK_V = 0.5, PULL = 0.35, PULL_MAX = 90;
    let g = null;
    const sign = () => (getComputedStyle(host).direction === 'rtl' ? -1 : 1);
    const blocked = () => !UI.isRoot(UI.view) || WebApp.isOpen() || !$('sheet').hidden || document.body.classList.contains('typing') || !!document.querySelector('.zoom');
    const scrollers = (el) => {
      const out = [];
      for (let n = el; n && n !== host; n = n.parentElement) {
        if (n.scrollWidth - n.clientWidth > 1) {
          const ox = getComputedStyle(n).overflowX;
          if (ox === 'auto' || ox === 'scroll') out.push({ x: Math.abs(n.scrollLeft), max: n.scrollWidth - n.clientWidth });
        }
      }
      return out;
    };
    const aim = (s, dx) => {
      const fwd = dx * sign() < 0;
      if (s.sc.some((q) => (fwd ? q.x < q.max - 2 : q.x > 2))) return null;
      const to = ROOTS[ROOTS.indexOf(UI.view) + (fwd ? 1 : -1)];
      return to ? { view: to, dir: fwd ? 1 : -1 } : null;
    };
    const pull = (s, dx) => {
      const px = Math.max(-PULL_MAX, Math.min(PULL_MAX, dx * PULL));
      s.el.style.transition = ''; s.el.style.transform = px ? `translateX(${px}px)` : ''; s.el.style.opacity = px ? String(1 - Math.abs(px) / 400) : '';
    };
    const release = (s, back) => {
      const el = s.el;
      if (back && (el.style.transform || el.style.opacity)) { el.style.transition = 'transform .18s var(--ease), opacity .18s var(--ease)'; setTimeout(() => { el.style.transition = ''; }, 220); } else el.style.transition = '';
      el.style.transform = ''; el.style.opacity = '';
    };
    host.addEventListener('touchstart', (e) => {
      g = null;
      if (e.touches.length !== 1 || blocked()) return;
      const t = e.touches[0], el = e.target.closest('.view');
      if (!el || t.clientX < EDGE || t.clientX > window.innerWidth - EDGE) return;
      if (e.target.closest('input,textarea,select,[contenteditable],.jump,[data-noswipe]')) return;
      g = { x: t.clientX, y: t.clientY, t: Date.now(), sc: scrollers(e.target), mode: 0, el };
    }, { passive: true });
    host.addEventListener('touchmove', (e) => {
      if (!g) return;
      if (e.touches.length !== 1) { release(g, true); g = null; return; }
      const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
      if (!g.mode) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        g.mode = Math.abs(dx) > Math.abs(dy) * 1.5 ? 1 : -1;
      }
      if (g.mode === 1) pull(g, aim(g, dx) ? dx : 0);
    }, { passive: true });
    host.addEventListener('touchend', (e) => {
      const s = g; g = null;
      if (!s) return;
      const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y, ax = Math.abs(dx), dt = Math.max(1, Date.now() - s.t);
      const go = s.mode === 1 && ax > Math.abs(dy) * 1.5 && (ax >= MIN_DX || (ax >= FLICK_DX && ax / dt >= FLICK_V)) ? aim(s, dx) : null;
      release(s, !go);
      if (go) UI.show(go.view, go.dir);
    }, { passive: true });
    host.addEventListener('touchcancel', () => { if (g) release(g, true); g = null; }, { passive: true });
  }
  window.AppNav = { show: (v) => UI.show(v), back: () => UI.back(), get view() { return UI.view; } };

  function setupComposer() {
    const input = $('input');
    const sync = () => { const has = input.value.trim().length > 0; $('btnSend').hidden = !has; $('btnMic').hidden = has; input.style.height = 'auto'; input.style.height = Math.min(140, input.scrollHeight) + 'px'; };
    input.oninput = sync;
    input.addEventListener('focus', () => { document.body.classList.add('typing'); if (ads()) ads().block('typing', true); });
    input.addEventListener('blur', () => setTimeout(() => { document.body.classList.remove('typing'); if (ads()) ads().block('typing', false); }, 250));
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !isNative) { e.preventDefault(); send(); } };
    const send = () => { const v = input.value; if (!v.trim()) return; input.value = ''; sync(); input.blur(); Answer.open = false; Chat.sendText(v); };
    $('fab').onclick = () => Answer.show();
    $('ansClose').onclick = () => Answer.hide();
    $('btnSend').onclick = send;
    Recorder.setup();
  }

  async function toWav16k(blob) {
    const buf = await blob.arrayBuffer();
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    let audio;
    try { audio = await ctx.decodeAudioData(buf.slice(0)); } finally { try { ctx.close(); } catch (_) {} }
    const rate = 16000; const len = Math.max(1, Math.ceil(audio.duration * rate));
    const off = new OfflineAudioContext(1, len, rate);
    const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start();
    const out = await off.startRendering();
    const ch = out.getChannelData(0);
    const ab = new ArrayBuffer(44 + ch.length * 2); const v = new DataView(ab);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + ch.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, ch.length * 2, true);
    for (let i = 0; i < ch.length; i++) { const s = Math.max(-1, Math.min(1, ch[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return { wav: new Uint8Array(ab), seconds: audio.duration };
  }
  window.__toWav16k = toWav16k;
  window.__chat = Chat;
  window.__answer = { show: () => Answer.show() };

  const Recorder = {
    rec: null, chunks: [], stream: null, t0: 0, timer: null, cancelled: false,
    setup() {
      const mic = $('btnMic');
      let holdTimer = null; let holding = false;
      mic.addEventListener('pointerdown', (e) => { e.preventDefault(); holding = false; holdTimer = setTimeout(() => { holding = true; this.start(); }, 220); });
      mic.addEventListener('pointerup', () => { clearTimeout(holdTimer); if (holding) this.stop(false); else if (this.rec) this.stop(false); else this.start(); });
      mic.addEventListener('pointerleave', () => { clearTimeout(holdTimer); });
      $('recCancel').onclick = () => this.stop(true);
      $('recSend').onclick = () => this.stop(false);
    },
    async start() {
      if (this.rec) return;
      if (blockOffline(Lx('app.recorder.bai_noi'))) return;
      try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
      catch (e) { toast(Lx('app.recorder.can_cap_quyen_micro_de_gui')); return; }
      this.chunks = []; this.cancelled = false;
      this.rec = new MediaRecorder(this.stream);
      this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
      this.rec.onstop = () => this.finish();
      this.rec.start(250); this.t0 = Date.now();
      if (ads()) ads().block('recording', true);
      $('btnMic').classList.add('rec'); $('recBar').hidden = false;
      this.timer = setInterval(() => { const s = Math.floor((Date.now() - this.t0) / 1000); $('recTime').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (s >= 300) this.stop(false); }, 250);
    },
    stop(cancel) { if (!this.rec) return; this.cancelled = cancel; try { this.rec.stop(); } catch (_) { this.finish(); } },
    async finish() {
      clearInterval(this.timer); $('btnMic').classList.remove('rec'); $('recBar').hidden = true;
      if (ads()) ads().block('recording', false);
      try { this.stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
      const chunks = this.chunks; const type = (this.rec && this.rec.mimeType) || 'audio/webm';
      this.rec = null;
      if (this.cancelled || !chunks.length) return;
      if (Date.now() - this.t0 < 600) { toast(Lx('app.recorder.giu_nut_lau_hon_mot_chut')); return; }
      try { const { wav, seconds } = await toWav16k(new Blob(chunks, { type })); Chat.sendVoice(wav, seconds); }
      catch (e) { toast(Lx('app.recorder.khong_xu_ly_duoc_ban_ghi', { message: e.message })); }
    },
  };

  const ROUTES = Lx.map([
    [/^\/webapp\/api-key\/?$/, '/webapp/api-key.html', '🔑 API Key'],
    [/^\/webapp\/voice\/?$/, '/webapp/voice.html', '@@app.routes.hoi_thoai_ai_live'],
    [/^\/webapp\/translator\/?$/, '/webapp/translator.html', '@@app.routes.phien_dich_giong_noi_live'],
    [/^\/webapp\/taobai\/?$/, '/webapp/taobai.html', '@@app.routes.xuong_tao_bai_tung_buoc'],
    [/^\/webapp\/hoc-homnay\/?$/, '/webapp/hoc_homnay.html', '@@app.routes.bai_hoc_ai'],
    [/^\/webapp\/exam(\.html)?\/?$/, '/webapp/exam.html', '@@app.routes.luyen_thi_ielts_sat'],
    [/^\/webapp\/career[-_]english(\.html)?\/?$/i, '/webapp/career_english.html', '@@app.routes.career_english'],
    [/^\/webapp\/grammar(\.html)?\/?$/, '/webapp/grammar.html', '@@app.routes.ngu_phap_a1_c2'],
    [/^\/webapp\/speaking(\.html)?\/?$/, '/webapp/speaking.html', '@@app.routes.luyen_noi'],
    [/^\/webapp\/listening(\.html)?\/?$/, '/webapp/listening.html', '@@app.routes.luyen_nghe'],
    [/^\/webapp\/writing(\.html)?\/?$/, '/webapp/writing.html', '@@app.routes.luyen_viet'],
    [/^\/webapp\/quiz(\.html)?\/?$/, '/webapp/quiz.html', '@@app.routes.kiem_tra'],
    [/^\/webapp\/vip(-content)?\/?$/, '/webapp/vip.html', (u) => (u.searchParams.get('teacher') === '1' || u.searchParams.get('mode') === 'teacher') ? Lx('app.routes.gap_giao_vien') : Lx('app.routes.luyen_thi_ielts_sat')],
    [/^\/webapp\/tu6000\/?(index\.html)?$/, '/webapp/vocab6000/index.html', '@@app.routes.hoc_6000_tu'],
    [/^\/webapp\/taobai\.html$/, '/webapp/taobai.html', '@@app.routes.xuong_tao_bai_tung_buoc'],
    [/^\/webapp\/hoc_homnay\.html$/, '/webapp/hoc_homnay.html', '@@app.routes.bai_hoc_ai'],
  ]);
  const CAREER_PAGE = /^\/webapp\/career[-_]english(\.html)?(\/|$|\?|#)/i;
  function careerBlocked(path) {
    if (!CAREER_PAGE.test(String(path || ''))) return false;
    const P = window.AppPro;
    return !P || !P.requirePro || !P.requirePro('career_english', { source: 'career_english' });
  }
  function examBlocked(url) {
    let src = ''; try { src = mapWebAppUrl(url).src; } catch (_) { return CAREER_PAGE.test(String(url || '')) && careerBlocked(String(url)); }
    if (careerBlocked(src)) return true;
    const P = window.AppPro; if (!P || !P.isLocked) return false;
    return /^\/webapp\/exam\.html/.test(src) && !P.requirePro('exam', { source: 'exam' });
  }
  function mapWebAppUrl(url) {
    let u; try { u = new URL(url, location.href); } catch (_) { return { src: url, title: 'WebApp' }; }
    if (/^\/webapp\/vip(-content)?(\.html)?\/?$/.test(u.pathname) && !(u.searchParams.get('teacher') === '1' || u.searchParams.get('mode') === 'teacher')) return { src: '/webapp/exam.html' + u.hash, title: Lx('app.map_web_app_url.luyen_thi_ielts_sat') };
    for (const [rx, file, title] of ROUTES) if (rx.test(u.pathname)) return { src: file + u.search + u.hash, title: typeof title === 'function' ? title(u) : title };
    return { src: u.pathname + u.search + u.hash, title: 'WebApp' };
  }
  function frameTitle(href) {
    let u; try { u = new URL(href, location.href); } catch (_) { return ''; }
    for (const [rx, file, title] of ROUTES) if (u.pathname === file || rx.test(u.pathname)) return typeof title === 'function' ? title(u) : title;
    return '';
  }
  const frameKey = (h) => { try { const u = new URL(h, location.href); u.searchParams.delete('v'); return u.pathname + u.search; } catch (_) { return String(h || ''); } };
  const isVoiceSrc = (src) => /^\/webapp\/voice\.html(?:[?#]|$)/.test(String(src || ''));
  async function navAd(url) {
    if (!ads()) return;
    let src = ''; try { src = mapWebAppUrl(url).src; } catch (_) {}
    if (!isVoiceSrc(src)) await ads().beforeAction('nav');
  }
  const SESSION_FEATURES = ['teacher', 'voice'];
  const SessionGate = {
    busy: false,
    status(feature) {
      const P = window.AppPro;
      if (!P || !SESSION_FEATURES.includes(feature)) return { feature, pro: false, required: false, available: 0, left: 0 };
      const q = P.quota(feature);
      return { feature, pro: P.isPro(), required: !!P.tickets.required(feature), available: P.tickets.available(feature), left: q.left, limit: q.limit };
    },
    async ensure(feature, ctx) {
      const P = window.AppPro;
      if (!P || !SESSION_FEATURES.includes(feature) || P.isPro() || !P.tickets.required(feature)) return true;
      if (!P.quota(feature).left) { P.openPaywall(Object.assign({ feature, reason: 'limit' }, ctx || {})); return false; }
      if (P.tickets.available(feature)) return true;
      if (this.busy) return false;
      this.busy = true;
      try {
        const q = P.quota(feature);
        let pick = await dialog({ title: Lx('rw.title_' + feature), message: Lx('rw.body_' + feature) + '\n\n' + (q.unlimited ? (q.mins ? Lx('rw.free_min', { mins: q.mins }) + '\n\n' : '') : Lx('rw.left', { left: q.left, limit: q.limit }) + '\n\n') + Lx('rw.note'),
          buttons: [{ id: 'watch', text: Lx('rw.watch') }, { id: 'pro', type: 'cancel', text: Lx('rw.pro') }, { id: 'cancel', type: 'cancel', text: Lx('rw.later') }] });
        for (;;) {
          if (pick === 'pro') { P.openPaywall(Object.assign({ feature, reason: 'reward' }, ctx || {})); return false; }
          if (pick !== 'watch') return false;
          toast(Lx('rw.loading'), 15000);
          const r = window.Ads ? await window.Ads.showRewarded(feature) : { status: 'unavailable' };
          $('toast').hidden = true;
          if (r.status === 'premium') return true;
          if (r.status === 'rewarded' && P.tickets.grant(feature, r.token)) { toast(Lx('rw.unlocked_' + feature), 3200); return true; }
          if (r.status === 'busy') return false;
          const why = r.status === 'dismissed' ? 'rw.no_reward' : r.status === 'failed' ? 'rw.failed' : 'rw.unavailable';
          pick = await dialog({ title: Lx('rw.fail_title'), message: Lx(why), buttons: [{ id: 'watch', text: Lx('rw.retry') }, { id: 'cancel', type: 'cancel', text: Lx('rw.later') }] });
        }
      } finally { this.busy = false; }
    },
  };
  const WebApp = {
    hist: [], goingBack: false, pendingTitle: '', canReport: true, voicePass: false,
    setTitle(waT) {
      if (/^👩‍🏫\s*/u.test(waT)) {
        const img = document.createElement('img');
        img.className = 'wa-ava'; img.src = `webapp/${Teacher.id()}_avatar.webp`; img.alt = ''; img.width = img.height = 26;
        $('waTitle').replaceChildren(img, document.createTextNode(waT.replace(/^👩‍🏫\s*/u, '')));
      } else $('waTitle').textContent = String(waT || '').replace(/^[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]+/u, '') || waT;
    },
    open(url, label) {
      if (examBlocked(url)) return;
      const { src, title } = mapWebAppUrl(url);
      if (isVoiceSrc(src) && !this.voicePass) {
        SessionGate.ensure('voice', { source: 'live' }).then((ok) => { if (!ok) return; this.voicePass = true; this.open(url, label); });
        return;
      }
      if (!this.isOpen()) { this.hist = []; this.goingBack = false; }
      const waT = title !== 'WebApp' ? title : (label || title);
      this.setTitle(waT); this.pendingTitle = waT;
      $('webapp').hidden = false;
      this.canReport = !/privacy|api-key/.test(src); $('waReport').hidden = !this.canReport;
      if (ads()) ads().onWebApp(true);
      const hi = src.indexOf('#'); const base = hi >= 0 ? src.slice(0, hi) : src; const hash = hi >= 0 ? src.slice(hi) : '';
      $('waFrame').src = base + (base.includes('?') ? '&' : '?') + 'v=' + BUILD + hash;
    },
    onLoad() {
      if (!this.isOpen()) return;
      let w, href; try { w = $('waFrame').contentWindow; href = w.location.href; } catch (_) { return; }
      if (!href || href === 'about:blank') return;
      let path = ''; try { path = new URL(href).pathname; } catch (_) {}
      if (isVoiceSrc(path) && !this.voicePass) { this.close(); this.open('/webapp/voice', Lx('app.lesson.hoi_thoai_live')); return; }
      if (careerBlocked(path)) { this.close(); return; }
      const H = this.hist, top = H[H.length - 1], k = frameKey(href);
      const title = this.pendingTitle || frameTitle(href) || (top && top.title) || $('waTitle').textContent || 'WebApp';
      if (this.goingBack && top) { top.href = href; this.setTitle(top.title); }
      else if (H.length >= 2 && frameKey(H[H.length - 2].href) === k) { H.pop(); H[H.length - 1].href = href; this.setTitle(H[H.length - 1].title); }
      else if (top && frameKey(top.href) === k) top.href = href;
      else { H.push({ href, title }); this.setTitle(title); }
      this.goingBack = false; this.pendingTitle = '';
      this.canReport = !/privacy|api-key/.test(href); $('waReport').hidden = !this.canReport;
      try { w.addEventListener('hashchange', () => { const cur = this.hist[this.hist.length - 1]; try { if (cur && frameKey(cur.href) === frameKey(w.location.href)) cur.href = w.location.href; } catch (_) {} }); } catch (_) {}
    },
    back() {
      try { const w = $('waFrame').contentWindow; if (w && w.AppBack && w.AppBack.handle()) return 'page'; } catch (_) {}
      if (this.hist.length > 1) {
        this.hist.pop(); const prev = this.hist[this.hist.length - 1];
        this.goingBack = true; this.setTitle(prev.title);
        try { $('waFrame').contentWindow.location.replace(prev.href); } catch (_) { $('waFrame').src = prev.href; }
        return 'prev';
      }
      this.close();
      return 'close';
    },
    close() {
      $('webapp').hidden = true; $('waFrame').src = 'about:blank'; this.hist = []; this.goingBack = false; this.pendingTitle = ''; this.voicePass = false;
      pushKeys();
      if (ads()) ads().onWebApp(false);
      if (UI.view === 'home') Home.refresh();
      if (UI.view === 'learn') Hubs.refreshLearn();
      if (UI.view === 'progress') Progress.render();
      if (UI.view === 'settings') { pushKeys(); renderSettings(); }
      if (UI.view === 'guide') { pushKeys(); const st = document.querySelector('#guideBody .gstat'); if (st) { const n = appKeys().gemini.length; st.className = 'gstat ' + (n ? 'ok' : 'no'); st.innerHTML = n ? `${Lx('app.web_app.ban_dang_co_key_tren_may', { n: n })}` : Lx('app.web_app.ban_chua_nhap_key_nao_lam'); } }
      Server.call('flush').catch(() => {});
      Notify.refresh();
    },
    isOpen() { return !$('webapp').hidden; },
  };
  $('waClose').onclick = () => WebApp.close();
  $('waReport').onclick = () => Report.open('webapp');
  $('waMore').onclick = () => {
    const row = (act, icon, k, title, sub, cls) => `<button class="set-row${cls || ''}" data-wa="${act}"><span class="ri" style="--k:${k}">${ico(icon)}</span><span class="rt"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></button>`;
    sheet(`<h2>${esc($('waTitle').textContent || 'Trang')}</h2><div class="sh-list">
      ${row('reload', 'i-reload', 'var(--c-info)', Lx('app.common.tai_lai_trang'), Lx('app.common.dung_khi_trang_dung_hoac_hien'))}
      ${WebApp.canReport ? row('report', 'i-flag', 'var(--c-warning)', Lx('app.common.bao_cao_noi_dung_ai'), Lx('app.common.gap_noi_dung_khong_phu_hop')) : ''}
      ${row('close', 'i-back', 'var(--c-muted)', Lx('app.common.dong_trang'), Lx('app.common.ve_lai_man_cua_app'))}</div>
      <button class="btn wide" data-sheet-close>${Lx('app.common.huy')}</button>`, (c) => {
      c.querySelectorAll('[data-wa]').forEach((b) => { b.onclick = () => {
        const a = b.dataset.wa; closeSheet();
        if (a === 'reload') { try { $('waFrame').contentWindow.location.reload(); } catch (_) {} }
        else if (a === 'report') Report.open('webapp');
        else WebApp.close();
      }; });
    }, { kind: 'wa-more' });
  };
  $('waFrame').addEventListener('load', () => WebApp.onLoad());

  function b64ToU8(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function u8ToB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  const AUDIO_FIELDS = ['audio_data', 'audio', 'audio_b64'];
  async function normalizeAudioJson(text) {
    let data; try { data = JSON.parse(text); } catch (_) { return text; }
    if (!data || typeof data !== 'object') return text;
    let changed = false;
    for (const f of AUDIO_FIELDS) {
      const v = data[f]; if (typeof v !== 'string' || v.length < 64) continue;
      const raw = v.includes(',') && v.startsWith('data:') ? v.split(',', 2)[1] : v;
      let u8; try { u8 = b64ToU8(raw); } catch (_) { continue; }
      const h = String.fromCharCode(...u8.subarray(0, 4));
      if (h === 'RIFF') continue;
      try { const { wav } = await toWav16k(new Blob([u8])); data[f] = u8ToB64(wav); if ('mime' in data || f === 'audio_data') data.mime = 'audio/wav'; changed = true; } catch (_) {}
    }
    return changed ? JSON.stringify(data) : text;
  }
  if (window.AppPro) window.AppPro.onChange(() => { if (UI.view === 'settings' && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#settingsBody input'))) renderSettings(); });
  window.AppHost = {
    build: BUILD,
    userName: () => appKeys().first_name || Lx('app.common.ban'),
    userId: 1000001,
    keyCount: () => appKeys().gemini.length,
    async apiFetch(req) {
      const proCtx = {};
      const blocked = window.AppPro ? await window.AppPro.beforeApi(req, proCtx) : (/career[-_]english/i.test(String(req.url || '')) ? { status: 402, headers: { 'content-type': 'application/json; charset=utf-8' }, body: new TextEncoder().encode(JSON.stringify({ ok: false, pro_required: true, feature: 'career_english' })) } : null);
      if (blocked) return blocked;
      let out = null;
      try {
        await waitReady();
        let body = null;
        if (req.bodyText != null) {
          let t = req.bodyText;
          if (/json/i.test((req.headers && (req.headers['content-type'] || req.headers['Content-Type'])) || '') || /^\s*[{[]/.test(t)) t = await normalizeAudioJson(t);
          body = new TextEncoder().encode(t);
        } else if (req.bodyBytes) body = new Uint8Array(req.bodyBytes);
        const res = await Server.http({ method: req.method || 'GET', url: req.url, headers: req.headers || {} }, body);
        out = { status: res.meta.status, headers: res.meta.headers || {}, body: res.body };
      } finally {
        if (proCtx.proFeature && window.AppPro) { try { window.AppPro.afterApi(req, out, proCtx); } catch (_) {} }
      }
      return out;
    },
    openWebApp: (u, label) => WebApp.open(u, label), closeWebApp: () => WebApp.close(), openExternal, toast,
    sessionStatus: (feature) => SessionGate.status(String(feature || '')),
    ensureSession: (feature) => SessionGate.ensure(String(feature || ''), { source: 'page' }),
    openKeyVideo: () => KeyVideo.open(),
    openKeys(opts) { KeySheet.open({ from: String((opts && opts.from) || '').slice(0, 40), reload: true }); return true; },
    setTheme(m) { if (window.AppTheme) window.AppTheme.set(m); },
    teacherChanged() { Teacher.apply(); },
    theme: () => (window.AppTheme ? { mode: window.AppTheme.mode(), resolved: window.AppTheme.resolved() } : { mode: 'auto', resolved: 'light' }),
    openTile(t) {
      if (!/^menu:[a-z_]+$/.test(String(t || ''))) return;
      if (SKILL_PAGES[t]) { WebApp.open(SKILL_PAGES[t][0], SKILL_PAGES[t][1]); return; }
      WebApp.close(); Chat.tile(t);
    },
    cloudflareHelp(where) {
      if (WebApp.isOpen()) WebApp.close();
      if (where === 'settings') {
        UI.show('settings'); renderSettings.go('sAi', false);
        setTimeout(() => { const bx = $('fCfBox'); if (bx) bx.open = true; const t = $('fCfTok'); if (t) { t.scrollIntoView({ behavior: 'smooth', block: 'center' }); t.focus({ preventScroll: true }); } }, 350);
        return;
      }
      openGuide('key');
      setTimeout(() => { const h = [...document.querySelectorAll('#g-key .gh')].find((x) => /Cloudflare|ảnh minh họa/i.test(x.textContent)) || [...document.querySelectorAll('#g-key .gh')].pop(); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 450);
    },
    plugin,
    isNative,
    models: { pick: (c, p) => Models.pick(c, p), info: (m) => Models.info(m), report: (m, ok, st, c, msg) => Models.report(m, ok, st, c, msg), ready: () => !!(Models.snap && Models.snap.categories) },
    usage: { count: (f, m, ok) => AIUsageJS.count(f, m, ok) },
    dialog: {
      alert: (msg) => dialog({ message: msg, buttons: [{ id: 'ok', type: 'ok' }], dismiss: 'ok' }),
      confirm: (msg) => dialog({ message: msg, buttons: [{ id: 'cancel', type: 'cancel' }, { id: 'ok', type: 'ok' }] }).then((id) => id === 'ok'),
      popup: (p) => dialog(p),
    },
    community: {
      state: () => (window.AppCommunity ? window.AppCommunity.state() : { enabled: false, consent: 'granted' }),
      call(name, ...args) {
        const A = window.AppCommunity && window.AppCommunity.api;
        if (!A || !Object.prototype.hasOwnProperty.call(A, name) || typeof A[name] !== 'function') return Promise.resolve({ ok: false, error: 'disabled' });
        return A[name](...args);
      },
      sync: () => (window.AppCommunity ? window.AppCommunity.syncOnce() : Promise.resolve({ ran: false })),
    },
    friendlyGeminiError,
  };
  let readyResolvers = [];
  function waitReady() { return Server.ready ? Promise.resolve() : new Promise((r) => readyResolvers.push(r)); }

  const Bridge = {
    async handle(m) {
      let meta = {}; let bytes = null;
      try {
        if (m.op === 'native_http') meta = await nativeHttp(m.meta);
        else meta = { error: 'unknown bridge op ' + m.op };
      } catch (e) { meta = { error: String(e.message || e) }; }
      Server.send({ type: 'bridge_res', id: m.id, meta, bytes });
    },
  };
  const NATIVE_HTTP_HOSTS = ['api.cloudflare.com', 'docs.google.com'];
  function nativeHttpAllowed(url) {
    try { const u = new URL(String(url || '')); return u.protocol === 'https:' && NATIVE_HTTP_HOSTS.includes(u.hostname); } catch (_) { return false; }
  }
  async function nativeHttp(r) {
    if (!nativeHttpAllowed(r && r.url)) {
      let host = ''; try { host = new URL(String(r && r.url)).hostname; } catch (_) { host = String(r && r.url).slice(0, 60); }
      console.warn(Lx('app.native_http.native_http_chan_host_ngoai_danh'), host);
      return { error: Lx('app.native_http.host_khong_duoc_phep_qua_cau', { host: host }) };
    }
    const Http = plugin('CapacitorHttp');
    if (isNative && Http) {
      const opts = { url: r.url, method: r.method || 'GET', headers: { ...(r.headers || {}) }, connectTimeout: r.timeout_ms || 60000, readTimeout: r.timeout_ms || 60000, responseType: 'text' };
      if (r.multipart) {
        opts.dataType = 'formData';
        opts.headers['Content-Type'] = 'multipart/form-data';
        opts.data = Object.entries(r.multipart).map(([key, value]) => ({ key, value: String(value), type: 'string' }));
      }
      else if (r.json) { opts.data = r.json; opts.headers['Content-Type'] = 'application/json'; }
      const res = await Http.request(opts);
      return { status: res.status, body: typeof res.data === 'string' ? res.data : JSON.stringify(res.data) };
    }
    const init = { method: r.method || 'GET', headers: r.headers || {} };
    if (r.multipart) { const fd = new FormData(); for (const [k, v] of Object.entries(r.multipart)) fd.append(k, v); init.body = fd; }
    else if (r.json) { init.body = JSON.stringify(r.json); init.headers['Content-Type'] = 'application/json'; }
    const res = await fetch(r.url, init);
    return { status: res.status, body: await res.text() };
  }

  const AppCfg = {
    data: null,
    async get() {
      if (this.data) return this.data;
      try { this.data = await (await fetch('app.config.json?v=' + BUILD)).json(); } catch (_) { this.data = {}; }
      return this.data;
    },
  };
  const redact = redactSecrets;
  const Report = {
    REASONS: Lx.map([['offensive', '@@app.report.xuc_pham_thu_ghet_quay_roi'], ['sexual', '@@app.report.tinh_duc_hoac_khong_phu_hop'], ['danger', '@@app.report.bao_luc_nguy_hiem_pham_phap'],
      ['wrong', '@@app.report.sai_kien_thuc_nghiem_trong'], ['other', '@@app.report.ly_do_khac']]),
    list() { return LS.get('app_reports', []); },
    capture(where) {
      let title = '', text = '';
      if (where === 'webapp') {
        title = $('waTitle').textContent;
        try { const d = $('waFrame').contentDocument; text = d && d.body ? d.body.innerText : ''; } catch (_) {}
      } else {
        title = $('viewTitle').textContent;
        const f = $('screen').querySelector('.focus') || $('screen');
        text = f ? f.innerText : '';
      }
      return { title: title.trim().slice(0, 120), excerpt: redact(text).replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500) };
    },
    open(where) {
      const cap = this.capture(where);
      sheet(`<div class="rep"><h2>${Lx('app.report.bao_cao_noi_dung_ai')}</h2>
        <p class="note">${Lx('app.report.noi_dung_trong_app_do_ai')}</p>
        <div class="rep-reasons">${this.REASONS.map(([k, t], i) => `<label><input type="radio" name="rr" value="${k}"${i ? '' : ' checked'}><span>${esc(t)}</span></label>`).join('')}</div>
        <label class="field"><span>${Lx('app.report.mo_ta_them_khong_bat_buoc')}</span><textarea id="repNote" rows="3" maxlength="600" placeholder="${Lx('app.report.vi_du_cau_tra_loi_co')}"></textarea></label>
        <details class="rep-prev"><summary>${Lx('app.report.noi_dung_se_duoc_gui_kem', { man_hien_tai: esc(cap.title || Lx('app.report.man_hien_tai')) })}</summary><pre>${esc(cap.excerpt || Lx('app.report.khong_doc_duoc_noi_dung_man'))}</pre></details>
        <p class="tiny muted">${Lx('app.report.khong_gui_api_key_ten_hay')}</p>
        <div class="rep-act"><button class="btn" id="repCancel">${Lx('app.report.huy')}</button><button class="btn pri" id="repSend">${Lx('app.report.gui_bao_cao')}</button></div></div>`, (c) => {
        $('sheet').classList.add('top');
        c.querySelector('#repCancel').onclick = () => { $('sheet').classList.remove('top'); closeSheet(); };
        c.querySelector('#repSend').onclick = async () => {
          const reason = (c.querySelector('input[name=rr]:checked') || {}).value || 'other';
          const rep = { id: Date.now().toString(36), at: new Date().toISOString(), where, reason, note: redact(c.querySelector('#repNote').value.trim()).slice(0, 600), ...cap, build: BUILD, sent: false };
          const all = this.list(); all.unshift(rep); LS.set('app_reports', all.slice(0, 50));
          $('sheet').classList.remove('top'); closeSheet();
          const ok = await this.send(rep);
          const cfg = await AppCfg.get();
          if (ok) toast(Lx('app.report.da_gui_bao_cao_cam_on'));
          else if (cfg.reportEmail) sheet(`<h2>${Lx('app.report.da_luu_bao_cao')}</h2><p class="note">${Lx('app.report.bao_cao_da_duoc_ghi_lai', { va_se_tu_gui_lai_khi: cfg.reportForm ? ' ' + Lx('app.report.va_se_tu_gui_lai_khi') : '' })}</p><button class="btn pri" id="repMail">${Lx('app.report.gui_qua_email')}</button><button class="btn" id="repOk">${Lx('app.report.xong')}</button>`, (c2) => {
            c2.querySelector('#repOk').onclick = closeSheet;
            c2.querySelector('#repMail').onclick = () => { closeSheet(); openExternal(`mailto:${cfg.reportEmail}?subject=${encodeURIComponent(Lx('app.report.english_ai_tutor_bao_cao_noi'))}&body=${encodeURIComponent(this.format(rep))}`); };
          });
          else toast(Lx('app.report.da_ghi_nhan_bao_cao_cam'));
        };
      });
    },
    format(r) {
      const label = (this.REASONS.find(([k]) => k === r.reason) || ['', r.reason])[1];
      return Lx('app.report.bao_cao_noi_dung_ai_ly', { label: label, where: r.where, title: r.title, at: r.at, build: r.build, note: r.note ? Lx('app.report.ghi_chu', { note: r.note }) : '', excerpt: r.excerpt }).slice(0, 3900);
    },
    async send(r) {
      const cfg = await AppCfg.get(); const f = cfg.reportForm;
      if (!f || !f.id || !f.entry) return false;
      try {
        const body = `${encodeURIComponent(f.entry)}=${encodeURIComponent(this.format(r))}`;
        const url = `https://docs.google.com/forms/d/e/${encodeURIComponent(f.id)}/formResponse`;
        const Http = plugin('CapacitorHttp');
        let status = 0;
        if (isNative && Http) status = (await Http.request({ url, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, data: body, connectTimeout: 20000, readTimeout: 20000 })).status;
        else { await fetch(url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }); status = 200; }
        if (status < 200 || status >= 400) return false;
        const all = this.list(); const it = all.find((x) => x.id === r.id); if (it) { it.sent = true; LS.set('app_reports', all); }
        return true;
      } catch (_) { return false; }
    },
    async retry() { for (const r of this.list().filter((x) => !x.sent).slice(0, 5)) await this.send(r); },
  };
  window.__report = Report;

  const Notify = {
    async refresh() {
      const LN = plugin('LocalNotifications');
      if (!isNative || !LN || !Server.ready) return;
      try {
        const { result: plan } = await Server.call('notification_plan');
        if (plan && !plan.push_error) RemindSheet.cache = plan.push ? { enabled: true, time: plan.push.time } : { enabled: false, time: '20:00' };
        const perm = await LN.checkPermissions();
        if (perm.display !== 'granted') { const p = await LN.requestPermissions(); if (p.display !== 'granted') return; }
        await LN.cancel({ notifications: [{ id: 1001 }, { id: 1002 }] }).catch(() => {});
        const deviceOffset = -new Date().getTimezoneOffset() / 60;
        const toLocal = (h, m, tz) => { let mins = (h * 60 + m) - Math.round((tz - deviceOffset) * 60); mins = ((mins % 1440) + 1440) % 1440; return { hour: Math.floor(mins / 60), minute: mins % 60 }; };
        const list = [];
        if (plan && plan.push && plan.push.time) {
          const [h, mm] = String(plan.push.time).split(':').map(Number);
          list.push({ id: 1001, title: Lx('app.notify.tu_moi_hom_nay_da_san'), body: Lx('app.notify.mo_english_ai_tutor_de_nhan'), schedule: { on: toLocal(h, mm || 0, plan.push.tz_offset ?? 7), allowWhileIdle: true }, isExactNotification: false });
        }
        if (plan && plan.review && plan.review.hour != null) {
          list.push({ id: 1002, title: Lx('app.notify.den_gio_on_tap'), body: Lx('app.notify.cac_loi_va_tu_dang_den'), schedule: { on: toLocal(plan.review.hour, 5, plan.review.tz_offset ?? 7), allowWhileIdle: true }, isExactNotification: false });
        }
        if (list.length) await LN.schedule({ notifications: list });
      } catch (e) { console.warn('notifications', e); }
    },
  };

  const SUPPORT_VI = Lx.map({ support: '@@app.support_vi.giai_thich_bang_tieng_viet', balanced: '@@app.support_vi.can_bang_viet_anh', immersion: '@@app.support_vi.chi_tieng_anh', english: '@@app.support_vi.chi_tieng_anh', english_only: '@@app.support_vi.chi_tieng_anh', bilingual: '@@app.support_vi.can_bang_viet_anh', none: '@@app.support_vi.chi_tieng_anh' });
  const LEVELS = Lx.map([['A1', '@@app.levels.moi_bat_dau'], ['A2', '@@app.levels.so_cap'], ['B1', '@@app.levels.trung_cap'], ['B2', '@@app.levels.trung_cao_cap'], ['C1', '@@app.levels.cao_cap'], ['C2', '@@app.levels.thanh_thao']]);
  const PF = Lx.map({
    level: { title: '@@app.pf.trinh_do_hien_tai', opts: LEVELS.map(([v, d]) => [v, v, v, d]) },
    target_level: { title: '@@app.pf.trinh_do_muc_tieu', opts: LEVELS.map(([v, d]) => [v, v, v, d]) },
    goal: { title: '@@app.pf.muc_tieu_hoc', opts: [['conversation', '@@app.pf.giao_tiep', '@@app.pf.giao_tiep', '@@app.pf.noi_chuyen_hang_ngay'], ['business', '@@app.pf.cong_viec', '@@app.pf.cong_viec', '@@app.pf.email_hop_thuyet_trinh'], ['travel', '@@app.pf.du_lich', '@@app.pf.du_lich', '@@app.pf.san_bay_khach_san_hoi_duong'], ['exam', '@@app.pf.thi_cu', '@@app.pf.thi_cu', '@@app.pf.ielts_toeic_thi_o_truong'], ['fluency', '@@app.pf.tu_tin_noi_chuyen', '@@app.pf.tu_tin_noi_chuyen', '@@app.pf.noi_troi_chay_bot_ngai'], ['general', '@@app.pf.hoc_toan_dien', '@@app.pf.hoc_toan_dien', '@@app.pf.du_4_ky_nang']] },
    teacher: { title: '@@app.pf.giao_vien_ai', opts: [['friendly', 'Friendly Teacher', '@@app.pf.than_thien', '@@app.pf.dong_vien_giai_thich_nhe_nhang'], ['strict', 'Strict Teacher', '@@app.pf.nghiem_khac', '@@app.pf.yeu_cau_cao_sua_tung_loi'], ['partner', 'Conversation Partner', '@@app.pf.ban_tro_chuyen', '@@app.pf.noi_chuyen_tu_nhien_nhu_ban'], ['exam', 'IELTS / Exam Coach', '@@app.pf.luyen_thi', '@@app.pf.theo_tieu_chi_cham_ielts'], ['business', 'Business English Coach', '@@app.pf.tieng_anh_cong_viec', '@@app.pf.ngu_canh_van_phong']] },
    correction: { title: '@@app.pf.cach_sua_loi', opts: [['gentle', '@@app.pf.nhe_nhang', '@@app.pf.nhe_nhang', '@@app.pf.chi_sua_loi_quan_trong'], ['teacher', '@@app.pf.giao_vien', '@@app.pf.nhu_giao_vien', '@@app.pf.sua_va_giai_thich_ngan'], ['strict', '@@app.pf.sua_ky', '@@app.pf.sua_ky', '@@app.pf.sua_moi_loi_ke_ca_loi'], ['conversation', '@@app.pf.khong_sua_khi_noi', '@@app.pf.khong_ngat_khi_noi', '@@app.pf.de_ban_noi_het_tong_ket']] },
    support: { title: '@@app.pf.ho_tro_tieng_viet', opts: [['support', 'support', '@@app.pf.giai_thich_bang_tieng_viet', '@@app.pf.hop_voi_nguoi_moi_hoc'], ['balanced', 'balanced', '@@app.pf.can_bang_viet_anh', '@@app.pf.giai_thich_ngan_hai_thu_tieng'], ['immersion', 'immersion', '@@app.pf.chi_tieng_anh', '@@app.pf.dam_minh_hoan_toan_trong_tieng']] },
    daily_goal: { title: '@@app.pf.muc_tieu_moi_ngay', opts: [1, 2, 3, 5, 10].map((n) => [n, n, '@@app.pf.bai_ngay' + JSON.stringify({ n: n }), n === 1 ? '@@app.pf.nhe_nhang_de_duy_tri' : n >= 5 ? '@@app.pf.cuong_do_cao' : '']) },
  });
  const pfLabel = (key, stored) => { if (stored == null || stored === '') return '–'; const o = PF[key].opts.find((x) => String(x[1]) === String(stored) || String(x[0]) === String(stored)); return o ? String(o[2]) : String(key === 'support' ? (SUPPORT_VI[stored] || stored) : stored); };
  const Prof = {
    data: null,
    mirror(p) { try { const lv = String((p && p.level) || '').toUpperCase().slice(0, 2); if (/^[ABC][12]$/.test(lv)) localStorage.setItem('english_coach_user_level', lv); } catch (_) {} },
    async load() {
      if (!Server.ready) return false;
      try { const { result } = await Server.call('profile_settings'); if (!result || !result.ok) return false; const changed = JSON.stringify(result) !== JSON.stringify(this.data); this.data = result; this.mirror(result.profile); return changed; }
      catch (_) { return false; }
    },
    async set(arg) {
      const { result } = await Server.call('set_profile', null, arg);
      if (result && result.ok) { this.data = { ok: true, profile: result.profile, keys: result.keys, settings: result.settings }; Data.dash = null; Data.ins = null; this.mirror(result.profile); }
      return result;
    },
  };
  function pickProfile(key, current, ctx) {
    const def = PF[key];
    const cur = def.opts.find((x) => String(x[1]) === String(current) || String(x[0]) === String(current));
    const li = (v) => LEVELS.findIndex((x) => x[0] === v);
    const low = (o) => key === 'target_level' && ctx && li(ctx.level) >= 0 && li(ctx.level) < 5 && li(o[0]) <= li(ctx.level);
    const sub = key === 'target_level' && ctx && ctx.level ? `<div class="small muted" style="margin:-4px 0 10px">${Lx('app.pick_profile.trinh_do_hien_tai_cua_ban', { level: esc(ctx.level) })}</div>`
      : key === 'level' ? Lx('app.pick_profile.neu_trinh_do_moi_cao_hon') : '';
    sheet(`<h2>${esc(def.title)}</h2>${sub}<div class="choices pf-choices">${def.opts.map((o, i) => low(o) ? '' : `<button class="choice${cur === o ? ' on' : ''}" data-i="${i}" style="--tc:var(--c-primary)"><span class="cl"><b>${esc(String(o[2]))}</b>${o[3] ? `<small>${esc(o[3])}</small>` : ''}</span>${cur === o ? Lx('app.pick_profile.text') : ''}</button>`).join('')}</div>
      <button class="btn" id="pfCancel" style="width:100%">${Lx('app.pick_profile.dong')}</button>`, (c) => {
      c.querySelector('#pfCancel').onclick = closeSheet;
      c.querySelectorAll('[data-i]').forEach((b) => { b.onclick = async () => {
        const o = def.opts[Number(b.dataset.i)];
        if (o === cur) { closeSheet(); return; }
        if (!Server.ready) { toast(Lx('app.pick_profile.gia_su_dang_khoi_dong_thu')); return; }
        b.classList.add('busy');
        try { const r = await Prof.set({ [key]: o[0] }); closeSheet(); const bumped = r && r.ok && key === 'level' && (r.changed || []).includes('target_level');
          toast(r && r.ok ? Lx('app.pick_profile.da_doi', { to_lower_case: def.title.toLowerCase(), o: o[2], target_level: bumped ? ` ${Lx('app.pick_profile.muc_tieu_tu_nang_len', { target_level: r.profile.target_level })}` : '' }) : Lx('app.pick_profile.khong_luu_duoc_thu_lai_nhe')); }
        catch (e) { closeSheet(); toast(Lx('app.pick_profile.khong_luu_duoc', { e: String((e && e.message) || e).slice(0, 100) })); }
        if (UI.view === 'settings') renderSettings();
      }; });
    });
  }
  const maskKey = (k) => (k && k.length > 8 ? '•••• ' + k.slice(-4) : '••••');
  const setRow = (id, icon, k, title, sub, extra = '') => `<button class="set-row${extra}" id="${id}"><span class="ri" style="--k:${k}">${ico(icon)}</span><span class="rt"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><svg class="ic chev"><use href="#i-chev"/></svg></button>`;
  const helpTile = (id, icon, k, title, sub) => `<button class="help-tile" id="${id}" style="--k:${k}"><span class="ri">${ico(icon)}</span><b>${title}</b><small>${sub}</small></button>`;
  const USAGE_LABEL = Lx.map({ text: '@@app.usage_label.chat_van_ban', json: '@@app.usage_label.tao_noi_dung_json', speaking_audio: '@@app.usage_label.cham_bai_noi', tts: '@@app.usage_label.doc_tts', tts_fast: '@@app.usage_label.doc_nhanh_tts', lesson_text: '@@app.usage_label.bai_hoc_ai', lesson_tts: '@@app.usage_label.audio_bai_hoc', transcribe: '@@app.usage_label.can_thoi_gian_transcribe', webapp_text: '@@app.usage_label.trang_hoc_van_ban', webapp_tts: '@@app.usage_label.trang_hoc_giong_doc' });
  async function renderUsageBox() {
    const el = $('fUsage'); if (!el) return;
    let py = { rows: [] };
    try { const r = await Server.call('ai_usage', null, { days: 7 }); py = (r && r.result) || py; } catch (e) {  }
    const rows = (py.rows || []).map((r) => ({ ...r, src: 'app' })).concat(AIUsageJS.rows(7));
    if (!rows.length) { el.innerHTML = Lx('app.render_usage_box.chua_co_luot_goi_ai_nao'); return; }
    const byDay = {}; const byFeat = {};
    for (const r of rows) { const d = (byDay[r.day] = byDay[r.day] || [0, 0]); d[0] += r.ok; d[1] += r.fail; const f = (byFeat[r.feature] = byFeat[r.feature] || [0, 0]); f[0] += r.ok; f[1] += r.fail; }
    const tot = rows.reduce((a, r) => [a[0] + r.ok, a[1] + r.fail], [0, 0]);
    el.innerHTML = Lx('app.render_usage_box.chi_dem_so_luot_tren_may', { div: `<div>${Lx('app.render_usage_box.luot_thanh_cong_luot_loi_gom', { tot: tot[0], tot2: tot[1] })}</div>`, div2: `<div style="margin-top:6px">${Object.keys(byDay).sort().reverse().map((d) => `${esc(d.slice(8, 10) + '/' + d.slice(5, 7))}: ${byDay[d][0]} ✓ · ${byDay[d][1]} ✗`).join('<br>')}</div>`, div3: `<div style="margin-top:6px;opacity:.85">${Object.entries(byFeat).sort((a, b) => (b[1][0] + b[1][1]) - (a[1][0] + a[1][1])).map(([f, v]) => `${esc(USAGE_LABEL[f] || f)}: ${v[0]} ✓ · ${v[1]} ✗`).join('<br>')}</div>` });
  }

  function proCardHtml() {
    const P = window.AppPro; if (!P) return '';
    const st = P.status();
    if (st.pro) {
      return `<button class="pro-card on" id="fPro" data-pro="settings"><span class="pc-ico">${ico('i-crown')}</span><span class="rt"><b>${esc(st.planName || 'English AI Tutor PRO')}${st.trial ? ' ' + Lx('app.pro_card_html.dung_thu') : ''}</b><small>${esc(st.statusText || Lx('app.pro_card_html.dang_hoat_dong'))} ${Lx('app.pro_card_html.giao_vien_hoi_thoai_live_phien')}</small></span><span class="pc-go">${Lx('app.pro_card_html.quan_ly')}</span></button>`;
    }
    const t = st.teacher, v = st.voice, i = st.interp;
    const sub = t.unlimited && v.unlimited && i.unlimited ? Lx('app.pro_card_html.mien_phi_khong_gioi_han', { mins: t.mins }) : Lx('app.pro_card_html.thang_nay_con_giao_vien_live', { left: t.left, limit: t.limit, left2: v.left, limit2: v.limit, left3: i.left, limit3: i.limit });
    return `<button class="pro-card" id="fPro" data-pro="settings"><span class="pc-ico">${ico('i-crown')}</span><span class="rt">${Lx('app.pro_card_html.nang_cap_pro')}<small>${sub}</small></span><span class="pc-go">${Lx('app.pro_card_html.xem_goi')}</span></button>`;
  }
  function renderSettings() {
    const k = appKeys();
    const cf = (k.cloudflare && k.cloudflare[0]) || {};
    const A = window.Ads;
    const pd = Prof.data || {};
    const p = pd.profile || (Data.ins && Data.ins.profile) || {};
    const st = pd.settings || {};
    const d = Data.dash || {};
    const pk = pd.keys || {};
    const lvRaw = p.level || d.level, tgRaw = p.target_level || d.target_level, goalRaw = pk.goal || p.goal || d.goal, corrRaw = pk.correction || p.correction_mode;
    const lv = esc(lvRaw || '–'), tg = esc(tgRaw || '–');
    const nKeys = k.gemini.length;
    const pfRow = (id, icon, kk, title, value) => `<button class="set-row pf-row" id="${id}"><span class="ri" style="--k:${kk}">${ico(icon)}</span><span class="rt"><small>${title}</small><b>${esc(value)}</b></span><svg class="ic chev"><use href="#i-chev"/></svg></button>`;
    const swRow = (id, icon, kk, title, sub, on, dis) => `<label class="set-row sw-row" for="${id}"><span class="ri" style="--k:${kk}">${ico(icon)}</span><span class="rt"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" class="switch" id="${id}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}></label>`;
    const prev = renderSettings.reset ? null : $('settingsBody').querySelector('#setPager');
    renderSettings.reset = false;
    const keep = prev ? { i: Math.round(Math.abs(prev.scrollLeft) / (prev.clientWidth || 1)), top: [...prev.children].map((s) => s.scrollTop) } : null;
    $('settingsBody').innerHTML = `
      <nav class="jump" id="setTabs" role="tablist" aria-label="${Lx('app.render_settings.di_toi_nhom_cai_dat')}"><button role="tab" aria-selected="true" class="on" data-slide="sProfile">${ico('i-user', 'sm')}${Lx('app.render_settings.ho_so')}</button><button role="tab" aria-selected="false" data-slide="sLearn">${ico('i-sliders', 'sm')}${Lx('app.render_settings.hoc_tap')}</button><button role="tab" aria-selected="false" data-slide="sLook">${ico('i-theme', 'sm')}${Lx('app.render_settings.giao_dien')}</button><button role="tab" aria-selected="false" data-slide="sAi">${ico('i-key', 'sm')}${Lx('app.render_settings.dich_vu_ai')}</button><button role="tab" aria-selected="false" data-slide="sData">${ico('i-shield', 'sm')}${Lx('app.render_settings.du_lieu')}</button><button role="tab" aria-selected="false" data-slide="sHelp">${ico('i-help', 'sm')}${Lx('app.render_settings.tro_giup')}</button></nav>
      <div class="hpager spager" id="setPager"><section class="hpage spage" id="sProfile">
      <div class="prof-head"><span class="prof-ava" aria-hidden="true">${esc(firstLetter(k.first_name))}</span><span class="tx"><b>${esc(k.first_name || Lx('app.render_settings.ban'))}</b><small>${Lx('app.render_settings.trinh_do_muc_tieu_2', { lv: lv, tg: tg })}</small>
        <span class="prof-pills">${goalRaw ? `<span>${esc(pfLabel('goal', goalRaw))}</span>` : ''}${nKeys ? Lx('app.render_settings.ai_san_sang') : Lx('app.render_settings.chua_co_api_key')}</span></span></div>

      ${proCardHtml()}

      <h3>${ico('i-user')}${Lx('app.render_settings.ho_so_hoc_vien')}</h3>
      <div class="group">
        <div class="name-row"><label class="field"><span>${Lx('app.render_settings.ten_de_giao_vien_ai_goi')}</span><input id="fName" value="${esc(k.first_name || '')}" maxlength="40" autocomplete="given-name"></label><button class="btn pri" id="fSave">${Lx('app.render_settings.luu_ten')}</button></div>
        <div class="pf-list">
          ${pfRow('pfLevel', 'i-cap', 'var(--k-v6)', Lx('app.render_settings.trinh_do_hien_tai'), lvRaw || '–')}
          ${pfRow('pfTarget', 'i-target', 'var(--c-success)', Lx('app.render_settings.trinh_do_muc_tieu'), tgRaw || '–')}
          ${pfRow('pfGoal', 'i-map', 'var(--c-warning)', Lx('app.render_settings.muc_tieu_hoc'), pfLabel('goal', goalRaw))}
          ${pfRow('pfTeacher', 'i-tutor', 'var(--k-ai)', Lx('app.render_settings.giao_vien_ai'), pfLabel('teacher', p.teacher_style))}
          ${pfRow('pfCorrection', 'i-pen', 'var(--c-danger)', Lx('app.render_settings.cach_sua_loi'), pfLabel('correction', corrRaw))}
          ${pfRow('pfSupport', 'i-globe', 'var(--c-info)', Lx('app.render_settings.ho_tro_tieng_viet'), pfLabel('support', p.language_support || (p.explanation_language === 'en' ? 'immersion' : p.explanation_language ? 'support' : '')))}
        </div>
        <div class="small muted pf-hint">${Lx('app.render_settings.cham_vao_mot_muc_de_doi')}</div>
      </div>

      </section><section class="hpage spage" id="sLearn">
      <h3>${ico('i-sliders')}${Lx('app.render_settings.hoc_tap_nhac_hoc')}</h3>
      <div class="group">
        ${setRow('fV6Set', 'i-target', 'var(--k-v6)', Lx('app.render_settings.lo_trinh_6000_tu'), Lx('app.render_settings.so_tu_ngay_giong_anh_my'))}
        ${pfRow('pfDaily', 'i-calendar', 'var(--k-ai)', Lx('app.render_settings.muc_tieu_moi_ngay'), st.daily_goal ? Lx('app.render_settings.bai_ngay', { daily_goal: st.daily_goal }) : '–')}
        ${setRow('fRemind', 'i-clock', 'var(--c-warning)', Lx('app.render_settings.gio_nhan_tu_moi_moi_ngay'), RemindSheet.label())}
        ${swRow('fReviewRemind', 'i-bell', 'var(--k-listen)', Lx('app.render_settings.nhac_on_tap_buoi_toi'), Lx('app.render_settings.nhac_khi_co_loi_hoac_tu'), st.notifications_enabled !== 0, !pd.ok)}
        ${swRow('fAutoAudio', 'i-play', 'var(--c-success)', Lx('app.render_settings.tu_phat_audio'), Lx('app.render_settings.tu_doc_to_cau_mau_trong'), !!st.auto_play_audio, !pd.ok)}
        ${swRow('fShowTrans', 'i-learn', 'var(--c-info)', Lx('app.render_settings.hien_ban_dich_tieng_viet'), Lx('app.render_settings.kem_nghia_tieng_viet_duoi_cau'), !!st.show_translation, !pd.ok)}
        <div class="status-line"><span class="status-dot" id="fNotifDot"></span><span id="fNotif" class="small muted">${isNative ? Lx('app.render_settings.dang_kiem_tra_quyen_thong_bao') : Lx('app.render_settings.thong_bao_hoat_dong_trong_app')}</span></div>
      </div>

      </section><section class="hpage spage" id="sLook">
      <h3>${ico('i-theme')}${Lx('app.render_settings.giao_dien')}</h3>
      <div class="group">
        ${setRow('fLang', 'i-globe', 'var(--c-info)', Lx('app.lang.title'), LangSheet.label())}
        ${setRow('fTheme', 'i-theme', 'var(--k-ai)', Lx('app.render_settings.che_do_sang_toi'), ThemeSheet.label())}
      </div>

      </section><section class="hpage spage" id="sAi">
      <h3>${ico('i-key')}${Lx('app.render_settings.dich_vu_ai')}</h3>
      <div class="group">
        <div class="ai-status ${nKeys ? 'ok' : 'no'}"><span class="ri" style="--k:${nKeys ? 'var(--c-success)' : 'var(--c-warning)'}">${ico('i-key')}</span>
          <span class="rt"><b>${nKeys ? Lx('app.render_settings.gia_su_ai_da_san_sang') : Lx('app.render_settings.chua_co_api_key_2')}</b><small>${nKeys ? Lx('app.render_settings.dang_dung_3_api_key_key', { n_keys: nKeys, gemini: esc(maskKey(k.gemini[0])) }) : Lx('app.render_settings.can_api_key_de_giao_vien')}${Server.ready ? '' : ' ' + Lx('app.render_settings.gia_su_dang_khoi_dong')}</small></span></div>
        <button class="btn pri wide" id="fKeys">${ico('i-key', 'sm')}${nKeys ? Lx('app.render_settings.quan_ly_api_key') : Lx('app.render_settings.them_api_key')}</button>
        <div class="btn2"><button class="btn" id="fKeyCheck">${Lx('app.render_settings.kiem_tra_key_2')}</button><button class="btn" id="fKeyHow">${Lx('app.render_settings.cach_lay_key')}</button></div>
        <div class="small muted key-tip">${Lx('app.render_settings.nap_du_3_key_moi_key', { ban_da_nap_du_3_3: nKeys < 3 ? Lx('app.render_settings.ban_dang_co_3_key', { n_keys: nKeys }) : Lx('app.render_settings.ban_da_nap_du_3_3') })}</div>
        <div id="fKeyRes"></div>
        <details class="subcard cf-box" id="fCfBox"${renderSettings.cfOpen ? ' open' : ''}><summary><span class="ri" style="--k:var(--k-write)">${ico('i-image')}</span><span class="rt">${Lx('app.render_settings.anh_minh_hoa_cho_bai_hoc')}<small>${cf.token && cf.account ? Lx('app.render_settings.da_bat') : Lx('app.render_settings.khong_bat_buoc_mien_phi_qua')}</small></span><svg class="ic chev"><use href="#i-chev"/></svg></summary>
          <label class="field"><span>Cloudflare API token</span><input id="fCfTok" type="password" autocomplete="off" spellcheck="false" value="${esc(cf.token || '')}"></label>
          <label class="field"><span>Cloudflare Account ID</span><input id="fCfAcc" autocomplete="off" spellcheck="false" value="${esc(cf.account || '')}"></label>
          <div class="btnrow"><button class="btn" id="fCfTest">${Lx('app.render_settings.thu_tao_anh_2')}</button><button class="btn pri" id="fCfSave">${Lx('app.render_settings.luu_cloudflare')}</button><button class="btn btn-soft" id="fCfHow">${Lx('app.render_settings.cach_lay_token')}</button></div>
          <div id="fCfRes"></div>
        </details>
        <details class="subcard" id="fUsageBox"><summary><span class="ri" style="--k:var(--k-ai)">${ico('i-trend')}</span><span class="rt">${Lx('app.render_settings.thong_ke_su_dung_ai')}<small>${Lx('app.render_settings.so_luot_goi_trong_7_ngay')}</small></span><svg class="ic chev"><use href="#i-chev"/></svg></summary>
          <div id="fUsage" class="note">${Lx('app.render_settings.dang_tai')}</div>
        </details>
      </div>

      ${A && A.cfg && A.cfg.enabled ? (window.AppPro && window.AppPro.isPro() ? `<h3>${ico('i-megaphone')}${Lx('app.render_settings.quang_cao')}</h3>
      <div class="group"><div class="note">${Lx('app.render_settings.ban_dang_dung_pro_app_khong')}</div>${A.privacyRequired ? Lx('app.render_settings.quyen_rieng_tu_quang_cao') : ''}</div>` : `<h3>${ico('i-megaphone')}${Lx('app.render_settings.quang_cao')}</h3>
      <div class="group"><div class="note">${Lx('app.render_settings.ung_dung_mien_phi_nho_quang')}</div>
      <div class="note">${Lx('rw.settings_note')}</div>
      <div class="btnrow"><button class="btn" data-pro="settings-ads">${Lx('app.render_settings.tat_han_voi_pro')}</button>
      ${A.privacyRequired ? Lx('app.render_settings.quyen_rieng_tu_quang_cao_2') : ''}</div></div>`) : ''}

      </section><section class="hpage spage" id="sData">
      <h3>${ico('i-shield')}${Lx('app.render_settings.du_lieu_quyen_rieng_tu')}</h3>
      <div class="group">
        <details class="subcard" id="fStorageBox"><summary><span class="ri" style="--k:var(--k-grammar)">${ico('i-archive')}</span><span class="rt">${Lx('app.render_settings.dung_luong_du_lieu')}<small>${Lx('app.render_settings.bo_nho_app_dang_dung_don')}</small></span><svg class="ic chev"><use href="#i-chev"/></svg></summary>
          <div id="fStorage" class="note">${Lx('app.render_settings.dang_do')}</div>
        </details>
        ${setRow('fExport', 'i-download', 'var(--k-grammar)', Lx('app.render_settings.xuat_ban_sao_luu'), Lx('app.render_settings.tep_eatbackup_tien_do_bai_da'))}
        ${setRow('fImport', 'i-upload', 'var(--k-grammar)', Lx('app.render_settings.khoi_phuc_du_lieu'), Lx('app.render_settings.chon_tep_eatbackup_hoac_db_da'))}
        <input type="file" id="fFile" hidden>
        ${setRow('fReport', 'i-flag', 'var(--c-warning)', Lx('app.render_settings.bao_cao_noi_dung_ai'), Lx('app.render_settings.gap_noi_dung_khong_phu_hop', { list: Report.list().length ? ` ${Lx('app.render_settings.da_gui', { list: Report.list().length })}` : '' }))}
        <div class="set-row"><span class="ri" style="--k:var(--k-ai)">${ico('i-globe')}</span><span class="rt"><b>${Lx('cl.share_title')}</b><small>${Lx(window.AppCommunity && window.AppCommunity.enabled() ? 'cl.share_sub_on' : 'cl.share_sub_na')}</small></span></div>
        ${setRow('fPolicy', 'i-lock', 'var(--c-muted)', Lx('app.render_settings.chinh_sach_quyen_rieng_tu'), Lx('app.render_settings.du_lieu_hoc_nam_tren_may'))}
        ${setRow('fClearChat', 'i-trash', 'var(--c-danger)', Lx('app.render_settings.xoa_kho_bai_da_luu'), Lx('app.render_settings.khong_xoa_tien_do_tu_vung'), ' danger')}
      </div>

      </section><section class="hpage spage" id="sHelp">
      <h3>${ico('i-help')}${Lx('app.render_settings.tro_giup')}</h3>
      <div class="help-grid">
        ${helpTile('fStart', 'i-play', 'var(--c-success)', Lx('app.render_settings.bat_dau_trong_5_phut'), Lx('app.render_settings.viec_nen_lam_lan_dau'))}
        ${helpTile('fGuide', 'i-learn', 'var(--c-info)', Lx('app.render_settings.huong_dan_su_dung'), Lx('app.render_settings.toan_bo_chuc_nang'))}
        ${helpTile('fKeyGuide', 'i-key', 'var(--c-warning)', Lx('app.render_settings.lay_api_key'), Lx('app.render_settings.7_buoc_3_phut'))}
        ${helpTile('fFaq', 'i-alert', 'var(--c-danger)', Lx('app.render_settings.loi_thuong_gap'), Lx('app.render_settings.het_luot_qua_tai_ghi_am'))}
      </div>
      <div class="app-info">${Lx('app.render_settings.english_ai_tutor_gia_su_chay', { build: esc(BUILD) })}</div>
      </section></div>`;
    const c = $('settingsBody');
    const pager = c.querySelector('#setPager'), pagerCtl = wirePager(pager, c.querySelector('#setTabs'));
    renderSettings.go = pagerCtl.goId;
    if (keep) { [...pager.children].forEach((s, n) => { s.scrollTop = keep.top[n] || 0; }); pagerCtl.go(keep.i, false); }
    c.querySelector('#fCfBox').ontoggle = (e) => { renderSettings.cfOpen = e.target.open; };
    const on = (id, fn) => { const el = c.querySelector('#' + id); if (el) el.onclick = fn; };
    c.querySelector('#fUsageBox').ontoggle = (e) => { if (e.target.open) renderUsageBox(); };
    c.querySelector('#fStorageBox').ontoggle = (e) => { if (e.target.open) renderStorageBox(); };
    on('fKeyCheck', async () => {
      const out = c.querySelector('#fKeyRes'), b = c.querySelector('#fKeyCheck'); const keys = appKeys().gemini;
      if (!keys.length) { out.innerHTML = Lx('app.render_settings.ban_chua_nhap_api_key_nao'); return; }
      if (blockOffline(Lx('app.render_settings.kiem_tra_key'))) return;
      b.disabled = true; b.textContent = Lx('app.render_settings.dang_kiem_tra'); out.innerHTML = '';
      const res = await Promise.all(keys.map((k) => checkGeminiKey(k)));
      out.innerHTML = Lx('app.render_settings.chi_hoi_danh_sach_model_1', { div: res.map((r, i) => `<div class="cfres ${r.ok ? 'ok' : 'no'}">${r.ok ? '✅' : '❌'} Key ${i + 1} (${esc(maskKey(keys[i]))}): ${esc(r.message)}</div>`).join('') });
      b.disabled = false; b.textContent = Lx('app.render_settings.kiem_tra_key_2');
    });
    on('fKeys', () => KeySheet.open());
    on('fKeyHow', () => openGuide('key'));
    on('fKeyGuide', () => openGuide('key'));
    on('fGuide', () => openGuide(null));
    on('fStart', () => openGuide('start'));
    on('fFaq', () => openGuide('faq'));
    c.querySelector('#fCfHow').onclick = (e) => { e.preventDefault(); e.stopPropagation(); openGuide('key'); setTimeout(() => { const h = [...document.querySelectorAll('#g-key .gh')].pop(); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 450); };
    on('pfLevel', () => pickProfile('level', lvRaw));
    on('pfTarget', () => pickProfile('target_level', tgRaw, { level: lvRaw }));
    on('pfGoal', () => pickProfile('goal', goalRaw));
    on('pfTeacher', () => pickProfile('teacher', p.teacher_style));
    on('pfCorrection', () => pickProfile('correction', corrRaw));
    on('pfSupport', () => pickProfile('support', p.language_support));
    on('pfDaily', () => pickProfile('daily_goal', st.daily_goal));
    const sw = (id, key, msgOn, msgOff, after) => { const el = c.querySelector('#' + id); if (!el) return; el.onchange = async () => {
      const v = el.checked; el.disabled = true;
      try { const r = await Prof.set({ [key]: v }); if (!r || !r.ok) throw new Error(Lx('app.render_settings.loi_luu')); toast(v ? msgOn : msgOff); if (after) after(); }
      catch (e) { el.checked = !v; toast(Lx('app.render_settings.khong_luu_duoc_thu_lai_nhe')); }
      el.disabled = false;
    }; };
    sw('fReviewRemind', 'notifications', Lx('app.render_settings.da_bat_nhac_on_tap'), Lx('app.render_settings.da_tat_nhac_on_tap'), () => Notify.refresh());
    sw('fAutoAudio', 'auto_play_audio', Lx('app.render_settings.da_bat_tu_phat_audio'), Lx('app.render_settings.da_tat_tu_phat_audio'));
    sw('fShowTrans', 'show_translation', Lx('app.render_settings.se_hien_ban_dich_tieng_viet'), Lx('app.render_settings.da_an_ban_dich_tieng_viet'));
    on('fV6Set', () => V6Sheet.open());
    on('fRemind', () => RemindSheet.open());
    const saveCf = () => { const t = c.querySelector('#fCfTok').value.trim(), a = c.querySelector('#fCfAcc').value.trim(); LS.set('app_cloudflare', t && a ? [{ token: t, account: a }] : []); };
    on('fSave', () => { LS.set('app_name', c.querySelector('#fName').value.trim() || Lx('app.render_settings.ban')); pushKeys(true); toast(Lx('app.render_settings.da_luu_ten')); renderSettings(); });
    on('fCfSave', () => { saveCf(); pushKeys(true); toast(Lx('app.render_settings.da_luu_cau_hinh_anh_minh')); });
    c.querySelector('#fCfTest').onclick = async () => {
      const t = c.querySelector('#fCfTok').value.trim(), a = c.querySelector('#fCfAcc').value.trim();
      const out = c.querySelector('#fCfRes'); const btn = c.querySelector('#fCfTest');
      if (!t || !a) { out.innerHTML = Lx('app.render_settings.hay_nhap_ca_cloudflare_api_token'); return; }
      if (blockOffline(Lx('app.render_settings.thu_tao_anh'))) return;
      LS.set('app_cloudflare', [{ token: t, account: a }]); pushKeys(true);
      btn.disabled = true; btn.textContent = Lx('app.render_settings.dang_tao_anh_thu_10_40'); out.innerHTML = '';
      try {
        const { result: r } = await Server.call('test_image', null, { token: t, account: a });
        out.innerHTML = r && r.ok
          ? `<div class="cfres ok">${Lx('app.render_settings.tao_anh_duoc_s_da_luu', { seconds: r.seconds, size: r.size ? `, ${r.size[0]}×${r.size[1]}` : '' })}</div>${/^data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+$/.test(String(r.thumb || '')) ? `<img class="cfimg" src="${r.thumb}" alt="${Lx('app.render_settings.anh_thu')}">` : ''}`
          : `<div class="cfres no">❌ ${esc((r && r.error) || Lx('app.render_settings.khong_tao_duoc_anh'))}</div>`;
      } catch (e) { out.innerHTML = `<div class="cfres no">❌ ${esc(e.message || e)}</div>`; }
      btn.disabled = false; btn.textContent = Lx('app.render_settings.thu_tao_anh_2');
    };
    if (c.querySelector('#fPrivacy')) c.querySelector('#fPrivacy').onclick = () => A.privacyOptions();
    on('fReport', () => Report.open('lesson'));
    on('fPolicy', () => PrivacySheet.open());
    on('fLang', () => LangSheet.open());
    on('fTheme', () => ThemeSheet.open());
    on('fExport', () => { if (ads() && ads().noteExternal) ads().noteExternal(); exportDb(); });
    on('fImport', () => { if (ads() && ads().noteExternal) ads().noteExternal(); c.querySelector('#fFile').click(); });
    c.querySelector('#fFile').onchange = (e) => importDb(e.target.files[0]);
    on('fClearChat', async () => {
      if (!confirm(Lx('app.render_settings.xoa_toan_bo_bai_da_luu'))) return;
      const tx = Store.db.transaction('msgs', 'readwrite'); tx.objectStore('msgs').clear();
      tx.oncomplete = () => { Chat.msgs = []; Chat.byId.clear(); Chat.screen = []; Chat.unseen = []; Chat.save(); toast(Lx('app.render_settings.da_xoa_kho_bai')); persistContent(true); };
    });
    const LN = plugin('LocalNotifications');
    if (isNative && LN && LN.checkPermissions) LN.checkPermissions().then((pm) => {
      const ok = pm.display === 'granted'; const el = c.querySelector('#fNotif'); if (!el) return;
      c.querySelector('#fNotifDot').className = 'status-dot ' + (ok ? 'ok' : 'no');
      el.textContent = ok ? Lx('app.render_settings.thong_bao_android_da_bat') : Lx('app.render_settings.thong_bao_android_dang_tat_bat');
    }).catch(() => {});
    if (!Prof.data && Server.ready && !renderSettings._loading) { renderSettings._loading = true; Prof.load().then((ch) => { renderSettings._loading = false; if (ch && UI.view === 'settings') renderSettings(); }); }
  }
  const KEY_MAX = 3;
  const KEY_RE = /(AIza[0-9A-Za-z_\-]{30,}|AQ\.[0-9A-Za-z_\-.]{20,})/g;
  const KEY_VIDEO_ID = '6M6V8qOvMVM';
  const KeyVideo = {
    page: 'https://youtube.com/shorts/' + KEY_VIDEO_ID,
    origin: 'https://www.youtube.com',
    onMsg: null, timer: 0,
    isOpen() { return !$('sheet').hidden && $('sheetCard').dataset.kind === 'key-video'; },
    src() { return `${this.origin}/embed/${KEY_VIDEO_ID}?playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`; },
    open(after) {
      sheet(`${sheetHead('i-play', 'var(--c-danger)', Lx('kv.title'), Lx('kv.sub'))}
        <div class="kv-stage"><div class="kv-frame" id="kvFrame"></div></div>
        <div class="cfres no kv-err" id="kvErr" role="alert" hidden>${esc(Lx('kv.error'))}</div>
        <div class="kv-alt"><span>${esc(Lx('kv.cant'))}</span><button class="btn btn-sm" type="button" data-kv="yt">${esc(Lx('kv.open_yt'))}</button></div>`, (c) => {
        const box = c.querySelector('#kvFrame');
        const f = document.createElement('iframe');
        f.title = Lx('kv.title'); f.src = this.src();
        f.setAttribute('allow', 'encrypted-media; picture-in-picture; fullscreen');
        f.setAttribute('allowfullscreen', '');
        f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        f.addEventListener('load', () => { try { f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'kv', channel: 'widget' }), this.origin); } catch (_) {} });
        box.appendChild(f);
        c.querySelector('[data-kv="yt"]').onclick = () => { closeSheet(); openExternal(this.page); };
        const fail = () => { const e = $('kvErr'); if (e && this.isOpen()) e.hidden = false; };
        if (navigator.onLine === false) fail();
        this.onMsg = (ev) => {
          if (ev.origin !== this.origin || ev.source !== f.contentWindow) return;
          let d = null; try { d = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch (_) { return; }
          if (!d || typeof d !== 'object') return;
          if (d.event === 'onError') fail();
          else if (d.event === 'onReady' || d.event === 'infoDelivery') { clearTimeout(this.timer); this.timer = 0; }
        };
        window.addEventListener('message', this.onMsg);
        clearTimeout(this.timer); this.timer = setTimeout(fail, 15000);
        const x = c.querySelector('.sh-x'); if (x) { try { x.focus({ preventScroll: true }); } catch (_) {} }
      }, { cls: 'tall kv-sheet', kind: 'key-video', onClose: () => { this.stop(); if (after) setTimeout(after, 0); } });
    },
    stop() {
      clearTimeout(this.timer); this.timer = 0;
      if (this.onMsg) { window.removeEventListener('message', this.onMsg); this.onMsg = null; }
      const f = document.querySelector('#kvFrame iframe'); if (f) { f.src = 'about:blank'; f.remove(); }
    },
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && KeyVideo.isOpen()) closeSheet(); });
  const KeySheet = {
    verdicts: {}, opts: {}, changed: false, busy: false, msg: null, confirm: '',
    list() {
      let x = []; try { x = JSON.parse(localStorage.getItem('english_coach_gemini_keys') || '[]'); } catch (_) { x = []; }
      return Array.isArray(x) ? [...new Set(x.map((v) => String(v).trim()).filter(Boolean))] : [];
    },
    store(keys) { try { localStorage.setItem('english_coach_gemini_keys', JSON.stringify(keys)); } catch (_) {} this.changed = true; pushKeys(true); },
    isOpen() { return !$('sheet').hidden && $('sheetCard').dataset.kind === 'keys'; },
    open(opts) {
      this.opts = opts || {}; this.changed = false; this.busy = false; this.msg = null; this.confirm = '';
      sheet('<div class="ks"></div>', () => this.render(), { cls: 'tall', kind: 'keys', onClose: () => this.closed() });
    },
    closed() {
      this.confirm = '';
      if (!this.changed) return;
      this.changed = false;
      renderKeyBanners();
      if (UI.view === 'settings') renderSettings();
      if (this.opts.reload && WebApp.isOpen()) { try { $('waFrame').contentWindow.location.reload(); } catch (_) {} }
      else if (UI.view === 'home') Home.refresh();
    },
    extract(text) {
      const t = String(text || '').replace(/\s+/g, ' '); const m = t.match(KEY_RE);
      if (m) return [...new Set(m)];
      return t.split(/[ ,;]+/).map((x) => x.trim().replace(/^["'`]+|["'`]+$/g, '')).filter((x) => x.length >= 30 && /^[0-9A-Za-z_\-.]+$/.test(x));
    },
    async check(k) {
      const r = await checkGeminiKey(k);
      if (r.ok) return { ok: true, msg: Lx('app.key_sheet.dung_duoc') };
      if (!r.status || r.status === 429 || r.status >= 500) return { ok: null, msg: '⚠️ ' + r.message };
      return { ok: false, msg: '❌ ' + r.message };
    },
    say(cls, text) { this.msg = text ? { cls, text } : null; this.render(); const m = $('sheetCard').querySelector('.ks-msg'); if (m) m.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); },
    render() {
      if (!this.isOpen()) return;
      const box = $('sheetCard').querySelector('.ks'); if (!box) return;
      const keys = this.list(), n = keys.length, used = Math.min(n, KEY_MAX), full = n >= KEY_MAX;
      const from = this.opts.from || '';
      const msg = this.msg ? `<div class="cfres ks-msg ${this.msg.cls}" role="status">${esc(this.msg.text)}</div>` : '';
      const done = this.changed && n ? (from ? Lx('app.key_sheet.quay_lai', { from: esc(from) }) : Lx('app.key_sheet.xong_bat_dau_hoc')) : Lx('app.key_sheet.xong');
      const keyRow = (k, i) => {
        const v = this.verdicts[k] || (i >= KEY_MAX ? Lx('app.key_sheet.khong_dung_app_chi_dung_3') : '');
        const act = this.confirm === k
          ? `<button class="btn btn-sm danger" type="button" data-k="del-yes" data-i="${i}">${Lx('app.key_sheet.xoa')}</button><button class="btn btn-sm" type="button" data-k="del-no">${Lx('app.key_sheet.giu')}</button>`
          : `<button class="btn btn-sm" type="button" data-k="del" data-i="${i}">${Lx('app.key_sheet.xoa')}</button>`;
        return `<div class="ks-key"><span class="ri" style="--k:${i < KEY_MAX ? 'var(--c-success)' : 'var(--c-muted)'}">${ico('i-key')}</span><span class="rt"><b>Key ${i + 1} · ${esc(maskKey(k))}</b>${v ? `<small>${esc(v)}</small>` : ''}</span><span class="ks-act">${act}</span></div>`;
      };
      box.innerHTML = `${sheetHead('i-key', n ? 'var(--c-success)' : 'var(--c-warning)', n ? Lx('app.key_sheet.da_co_api_key', { n: n }) : Lx('app.key_sheet.chua_co_api_key'),
          !n ? '' : full ? Lx('app.key_sheet.gia_su_ai_da_san_sang') : Lx('app.key_sheet.gia_su_ai_da_chay_duoc'))}
        ${from ? `<div class="ks-from">${ico('i-info', 'sm')}<span>${Lx('app.key_sheet.nap_key_xong_bam_de_ve', { xong: n && this.changed ? done : Lx('app.key_sheet.xong'), from: esc(from) })}</span></div>` : ''}
        <div class="ks-bar" aria-live="polite"><div class="ks-top">${Lx('app.key_sheet.da_nap_key', { used: used, key_max: KEY_MAX })}<span>${['', Lx('app.key_sheet.hay_phai_cho'), Lx('app.key_sheet.kha_muot'), Lx('app.key_sheet.muot_nhat')][used]}</span></div>
          <div class="ks-track" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= used ? 'on' : ''}"></i>`).join('')}</div>
          <small>${!n ? Lx('app.key_sheet.nap_du_3_key_moi_key') : full ? Lx('app.key_sheet.hoan_tat_app_tu_luan_phien') : Lx('app.key_sheet.them_key_nua_de_ai_chay', { n: KEY_MAX - n })}</small></div>
        ${full ? `<div class="ks-done"><span>✅</span>${Lx('app.key_sheet.hoan_tat_ai_da_san_sang')}<small>${Lx('app.key_sheet.ban_da_nap_du_3_key')}</small></div>` : `
        <div class="ks-form">
          ${n ? '' : `<button class="btn wide ks-video" type="button" data-k="video">${esc(Lx('kv.btn'))}</button>`}
          <button class="btn pri wide" type="button" data-k="paste">${Lx('app.key_sheet.dan_key_vua_sao_chep')}</button>
          <label class="field"><span>${Lx('app.key_sheet.hoac_cham_giu_o_nay_dan')}</span><input id="ksInput" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${Lx('app.key_sheet.aiza_hoac_aq')}"></label>
          <button class="btn wide" type="button" data-k="add">${Lx('app.key_sheet.luu_key')}</button>${msg}
        </div>`}
        ${n ? `<div class="vh-cap">${Lx('app.key_sheet.key_dang_luu_tren_may')}</div>
        <div class="ks-list">${keys.map(keyRow).join('')}</div>
        ${n > KEY_MAX ? `<div class="cfres hint">${Lx('app.key_sheet.app_dung_toi_da_key_va', { key_max: KEY_MAX, key_max2: KEY_MAX, key_max3: n - KEY_MAX })}</div>` : ''}
        ${full ? msg : ''}
        <div class="btn2"><button class="btn" type="button" data-k="check"${this.busy ? ' disabled' : ''}>${Lx('app.key_sheet.kiem_tra_key')}</button>${full ? '' : Lx('app.key_sheet.them_key_tu_gmail_khac')}</div>
        ${this.confirm === '*' ? `<div class="ks-confirm"><span>${Lx('app.key_sheet.xoa_toan_bo_api_key_khoi')}</span><div class="btnrow"><button class="btn" type="button" data-k="clear-no">${Lx('app.key_sheet.giu_lai')}</button><button class="btn danger" type="button" data-k="clear-yes">${Lx('app.key_sheet.xoa_tat_ca')}</button></div></div>`
          : Lx('app.key_sheet.xoa_tat_ca_key')}
        <div class="small muted ks-note">${Lx('app.key_sheet.key_chi_nam_tren_dien_thoai')}</div>` : ''}
        <button class="btn pri wide ks-done-btn" type="button" data-sheet-close>${done}</button>`;
      box.querySelectorAll('[data-sheet-close]').forEach((b) => { b.onclick = () => closeSheet(); });
      box.onclick = (e) => { const b = e.target.closest && e.target.closest('[data-k]'); if (b && box.contains(b)) this.act(b.dataset.k, b); };
      const inp = box.querySelector('#ksInput');
      if (inp) {
        inp.addEventListener('paste', (e) => { const t = (e.clipboardData || window.clipboardData).getData('text'); if (t) { e.preventDefault(); this.addFrom(t); } });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.addFrom(inp.value); } });
      }
    },
    async act(k, b) {
      const keys = this.list();
      if (k === 'paste') {
        try { if (!navigator.clipboard || !navigator.clipboard.readText) throw new Error('no clipboard'); const t = await navigator.clipboard.readText(); if (!t || !t.trim()) throw new Error('empty'); this.addFrom(t); }
        catch (_) {
          this.say('hint', Lx('app.key_sheet.dien_thoai_chua_cho_doc_bo'));
          const i = $('ksInput'); if (i) { i.focus(); i.classList.add('pulse'); setTimeout(() => i.classList.remove('pulse'), 3600); }
        }
      } else if (k === 'video') { const back = this.opts; KeyVideo.open(() => this.open(back)); }
      else if (k === 'add') { const i = $('ksInput'); this.addFrom(i ? i.value : ''); }
      else if (k === 'check') this.checkAll();
      else if (k === 'more') { this.msg = null; this.render(); const i = $('ksInput'); if (i) { i.scrollIntoView({ behavior: 'smooth', block: 'center' }); i.focus(); } }
      else if (k === 'del') { this.confirm = keys[Number(b.dataset.i)] || ''; this.render(); }
      else if (k === 'del-yes') { const x = keys[Number(b.dataset.i)]; this.confirm = ''; this.msg = null; this.store(keys.filter((y) => y !== x)); this.render(); toast(Lx('app.key_sheet.da_xoa_key')); }
      else if (k === 'del-no' || k === 'clear-no') { this.confirm = ''; this.render(); }
      else if (k === 'clear') { this.confirm = '*'; this.render(); }
      else if (k === 'clear-yes') { this.confirm = ''; this.msg = null; this.store([]); this.render(); toast(Lx('app.key_sheet.da_xoa_tat_ca_api_key')); }
    },
    async addFrom(text) {
      if (this.busy) return;
      const found = this.extract(text); const inp = $('ksInput'); if (inp) inp.value = '';
      if (!found.length) { this.say('no', Lx('app.key_sheet.chua_thay_api_key_key_la')); return; }
      let fresh = found.filter((k) => !this.list().includes(k));
      if (!fresh.length) { this.say('ok', Lx('app.key_sheet.key_nay_da_co_trong_app')); return; }
      const room = KEY_MAX - this.list().length;
      if (room <= 0) { this.say('hint', Lx('app.key_sheet.ban_da_nap_du_key_muc', { key_max: KEY_MAX })); return; }
      const skipped = Math.max(0, fresh.length - room); fresh = fresh.slice(0, room);
      this.busy = true; this.say('wait', Lx('app.key_sheet.dang_kiem_tra_key_voi_google'));
      const res = await Promise.all(fresh.map((k) => this.check(k)));
      this.busy = false;
      const added = [], bad = [];
      fresh.forEach((k, i) => { this.verdicts[k] = res[i].msg; if (res[i].ok === false) bad.push(maskKey(k) + ': ' + res[i].msg); else added.push(k); });
      if (added.length) { const cur = this.list(); this.store([...cur.filter((k) => !added.includes(k)), ...added]); }
      const left = KEY_MAX - this.list().length;
      const nextTip = left > 0 ? Lx('app.key_sheet.them_key_nua_gmail_khac_de', { left: left }) : '\n' + Lx('app.key_sheet.da_du_3_key_ai_san');
      const skipTip = skipped ? Lx('app.key_sheet.bo_qua_key_vi_app_nhan', { skipped: skipped, key_max: KEY_MAX }) : '';
      if (added.length && !bad.length) {
        const r0 = res[fresh.indexOf(added[0])];
        this.say(r0.ok ? 'ok' : 'hint', (r0.ok ? Lx('app.key_sheet.xong_key_dung_duoc_va_da') : Lx('app.key_sheet.da_luu_key_ban_van_co', { msg: r0.msg })) + nextTip + skipTip);
      } else if (added.length) this.say('hint', Lx('app.key_sheet.da_luu_key_co_key_khong', { added: added.length, n: bad.join('\n'), next_tip: nextTip }));
      else this.say('no', Lx('app.key_sheet.key_chua_duoc_luu_sao_chep', { n: bad.join('\n') }));
    },
    async checkAll() {
      const keys = this.list(); if (!keys.length || this.busy) return;
      if (navigator.onLine === false) { this.say('no', Lx('app.key_sheet.ban_dang_offline_bat_wi_fi')); return; }
      this.busy = true; this.say('wait', Lx('app.key_sheet.dang_kiem_tra_key'));
      const r = await Promise.all(keys.map((k) => this.check(k)));
      this.busy = false; keys.forEach((k, i) => { this.verdicts[k] = r[i].msg; });
      this.say(r.every((x) => x.ok) ? 'ok' : 'hint', Lx('app.key_sheet.chi_hoi_danh_sach_model_khong', { n: keys.map((k, i) => `🔑 ${i + 1}. ${maskKey(k)}: ${r[i].msg}`).join('\n') }));
    },
  };

  const THEME_OPTS = Lx.map([
    ['auto', '@@app.theme_opts.tu_dong_theo_may', '@@app.theme_opts.sang_ban_ngay_toi_khi_dien'],
    ['light', '@@app.theme_opts.sang', '@@app.theme_opts.nen_sang_chu_dam_de_doc'],
    ['dark', '@@app.theme_opts.toi', '@@app.theme_opts.nen_toi_do_choi_mat_buoi'],
  ]);
  const LangSheet = {
    nm(code) { const l = window.AppI18n.info(code); return l ? l.native : code; },
    label() {
      const p = window.AppI18n.pref();
      return esc(this.nm(window.AppI18n.ui())) + (p.ui === 'auto' ? ' · ' + Lx('app.lang.follow_device') : '');
    },
    open() {
      const I = window.AppI18n, p = I.pref(), ui = I.ui(), sp = I.support();
      sheet(`${sheetHead('i-globe', 'var(--c-info)', Lx('app.lang.title'), Lx('app.lang.sub'))}
        <div class="group lg-group">
          ${setRow('lgUi', 'i-globe', 'var(--c-info)', Lx('app.lang.app_language'), esc(this.nm(ui)) + (p.ui === 'auto' ? ' · ' + Lx('app.lang.follow_device') : ''))}
          ${setRow('lgSupport', 'i-tutor', 'var(--k-ai)', Lx('app.lang.support_language'), esc(this.nm(sp)) + (p.support === 'auto' ? ' · ' + Lx('app.lang.same_as_app') : ''))}
        </div>
        <div class="small muted lg-hint">${Lx('app.lang.support_hint')}</div>
        ${p.ui !== 'auto' || p.support !== 'auto' ? `<button class="btn wide" type="button" id="lgReset">${ico('i-reload', 'sm')}${Lx('app.lang.reset_device', { lang: esc(this.nm(I.device())) })}</button>` : ''}
        <button class="btn pri wide" type="button" data-sheet-close>${Lx('app.lang.done')}</button>`, (c) => {
        c.querySelector('#lgUi').onclick = () => this.pick('ui');
        c.querySelector('#lgSupport').onclick = () => this.pick('support');
        const r = c.querySelector('#lgReset');
        if (r) r.onclick = async () => { await I.reset(); toast(Lx('app.lang.reset_done', { lang: this.nm(I.ui()) })); this.open(); };
      }, { kind: 'lang', onClose: () => { if (UI.view === 'settings') renderSettings(); } });
    },
    pick(field, after) {
      const I = window.AppI18n, cur = I.pref()[field];
      const autoName = field === 'ui' ? Lx('app.lang.follow_device_named', { lang: esc(this.nm(I.device())) }) : Lx('app.lang.same_as_app_named', { lang: esc(this.nm(I.ui())) });
      const row = (code, title, sub, attrs) => `<button type="button" class="choice lg-choice${cur === code ? ' on' : ''}" role="radio" aria-checked="${cur === code}" data-lg="${esc(code)}"${attrs || ''}><span class="cl"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${cur === code ? `<span class="pf-ck" aria-hidden="true">${ico('i-check')}</span>` : ''}</button>`;
      sheet(`${sheetHead('i-globe', 'var(--c-info)', field === 'ui' ? Lx('app.lang.app_language') : Lx('app.lang.support_language'), field === 'ui' ? Lx('app.lang.pick_ui_sub') : Lx('app.lang.pick_support_sub'))}
        <div class="searchbox lg-search">${ico('i-search')}<input id="lgQ" type="search" autocomplete="off" placeholder="${esc(Lx('app.lang.search'))}" aria-label="${esc(Lx('app.lang.search'))}"></div>
        <div class="choices lg-list" role="radiogroup">
          ${row('auto', autoName, '', ' data-q="auto"')}
          ${I.locales().map((l) => row(l.code, `<span lang="${esc(l.code)}" dir="${esc(l.dir)}">${esc(l.native)}</span>`, `<span lang="en" dir="ltr">${esc(l.english)}</span>${l.status !== 'full' ? ' · ' + Lx('app.lang.partial') : ''}`, ` data-q="${esc(fold(l.native + ' ' + l.english + ' ' + l.code + ' ' + I.nameOf(l.code)))}"`)).join('')}
        </div>
        <div class="small muted lg-empty" hidden>${Lx('app.lang.no_match')}</div>`, (c) => {
        const q = c.querySelector('#lgQ'), empty = c.querySelector('.lg-empty');
        q.oninput = () => {
          const v = fold(q.value.trim()); let n = 0;
          c.querySelectorAll('[data-lg]').forEach((b) => { const show = !v || b.dataset.lg === 'auto' || (b.dataset.q || '').includes(v); b.hidden = !show; if (show) n++; });
          empty.hidden = n > 1;
        };
        c.querySelectorAll('[data-lg]').forEach((b) => {
          b.onclick = async () => {
            const code = b.dataset.lg;
            await (field === 'ui' ? I.setUi(code) : I.setSupport(code));
            toast(field === 'ui' ? Lx('app.lang.ui_set', { lang: this.nm(I.ui()) }) : Lx('app.lang.support_set', { lang: this.nm(I.support()) }));
            if (after) after(); else this.open();
          };
        });
      }, { kind: 'lang-pick' });
    },
    upgradeNotice() {
      const I = window.AppI18n;
      if (!I.isFresh()) return false;
      I.markSeen();
      if (I.ui() === 'vi') return false;
      sheet(`${sheetHead('i-globe', 'var(--c-info)', Lx('app.lang.upgrade_title'), '')}
        <div class="note">${Lx('app.lang.upgrade_body', { lang: esc(this.nm(I.ui())) })}</div>
        <button class="btn pri wide" type="button" data-sheet-close>${Lx('app.lang.keep', { lang: esc(this.nm(I.ui())) })}</button>
        <button class="btn wide" type="button" id="lgVi" lang="vi">${esc(this.nm('vi'))}</button>
        <button class="btn wide" type="button" id="lgMore">${Lx('app.lang.other')}</button>`, (c) => {
        c.querySelector('#lgVi').onclick = async () => { await I.setUi('vi'); closeSheet(); };
        c.querySelector('#lgMore').onclick = () => this.pick('ui', () => closeSheet());
      }, { kind: 'lang' });
      return true;
    },
  };

  const ThemeSheet = {
    mode() { return window.AppTheme ? window.AppTheme.mode() : 'auto'; },
    label() { const m = this.mode(), o = THEME_OPTS.find((x) => x[0] === m) || THEME_OPTS[0]; return o[1] + (m === 'auto' && window.AppTheme ? ` ${Lx('app.theme_sheet.dang', { sang: window.AppTheme.resolved() === 'dark' ? Lx('app.theme_sheet.toi') : Lx('app.theme_sheet.sang') })}` : ''); },
    open() {
      const m = this.mode();
      sheet(`${sheetHead('i-theme', 'var(--k-ai)', Lx('app.theme_sheet.che_do_sang_toi'), Lx('app.theme_sheet.ap_dung_cho_toan_bo_app'))}
        <div class="th-opts" role="radiogroup" aria-label="${Lx('app.theme_sheet.che_do_sang_toi')}">${THEME_OPTS.map(([v, t, d]) => `<button type="button" class="th-opt${v === m ? ' on' : ''}" role="radio" aria-checked="${v === m}" data-theme-opt="${v}">
          <span class="th-pv th-pv-${v}" aria-hidden="true"><i></i><i></i><i></i></span><span class="rt"><b>${t}</b><small>${d}</small></span><span class="th-ck" aria-hidden="true">${ico('i-check')}</span></button>`).join('')}</div>
        <button class="btn pri wide" type="button" data-sheet-close>${Lx('app.theme_sheet.xong')}</button>`, (c) => {
        c.querySelectorAll('[data-theme-opt]').forEach((b) => { b.onclick = () => {
          const v = b.dataset.themeOpt; if (window.AppTheme) window.AppTheme.set(v);
          c.querySelectorAll('[data-theme-opt]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
          toast(v === 'auto' ? Lx('app.theme_sheet.giao_dien_tu_doi_theo_dien') : v === 'dark' ? Lx('app.theme_sheet.da_chuyen_sang_giao_dien_toi') : Lx('app.theme_sheet.da_chuyen_sang_giao_dien_sang'));
        }; });
      }, { kind: 'theme', onClose: () => { if (UI.view === 'settings') renderSettings(); } });
    },
  };
  if (window.AppTheme) window.AppTheme.onChange(() => {
    try { const w = $('waFrame').contentWindow; if (w && w.__appApplyTheme) w.__appApplyTheme(); } catch (_) {}
    if (UI.view === 'settings' && $('sheet').hidden) renderSettings();
  });

  const Teacher = {
    id() { try { const s = JSON.parse(localStorage.getItem('english_coach_teacher') || 'null'); return s && s.t === 'leo' ? 'leo' : 'lily'; } catch (_) { return 'lily'; } },
    applied: '',
    rename(s, a, b) {
      const T = { lily: ['inpage.teachers.co_lily', 'inpage.teachers.co_lily_2', 'Cô Lily', 'cô Lily', 'Lily'], leo: ['inpage.teachers.thay_leo', 'inpage.teachers.thay_leo_2', 'Thầy Leo', 'thầy Leo', 'Leo'] };
      const f = T[a], t = T[b];
      [[Lx(f[0]), Lx(t[0])], [Lx(f[1]), Lx(t[1])], [f[2], t[2]], [f[3], t[3]]].forEach(([x, y]) => { if (x && x !== y) s = s.split(x).join(y); });
      return s.replace(new RegExp('\\b' + f[4] + '\\b', 'g'), t[4]);
    },
    toLeo(s) { return this.rename(s, 'lily', 'leo'); },
    toLily(s) { return this.rename(s, 'leo', 'lily'); },
    swap(root, fn, rx) {
      if (!root) return;
      const skip = (n) => { const el = n.nodeType === 1 ? n : n.parentElement; return !!(el && el.closest && el.closest('[data-no-swap]')); };
      if (skip(root)) return;
      if (root.nodeType === 3) { if (rx.test(root.nodeValue)) root.nodeValue = fn(root.nodeValue); return; }
      if (root.nodeType !== 1) return;
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && (/^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentElement.tagName) || skip(n)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      let n; while ((n = w.nextNode())) if (rx.test(n.nodeValue)) n.nodeValue = fn(n.nodeValue);
    },
    apply() {
      const id = this.id();
      document.querySelectorAll('img.t-ava').forEach((el) => { el.src = `webapp/${id}_idle.webp`; });
      document.querySelectorAll('.t-ava-pic source').forEach((el) => { el.srcset = `webapp/${id}_avatar.webp`; });
      document.querySelectorAll('img.wa-ava').forEach((el) => { el.src = `webapp/${id}_avatar.webp`; });
      document.querySelectorAll('img.t-ico').forEach((el) => { el.src = `webapp/${id}_avatar.webp`; });
      if (id === 'leo') this.swap(document.body, (s) => this.toLeo(s), /Lily/);
      else if (this.applied === 'leo') this.swap(document.body, (s) => this.toLily(s), /Leo/);
      this.applied = id;
    },
  };
  window.AppTeacher = { id: () => Teacher.id() };
  new MutationObserver((list) => {
    if (Teacher.applied !== 'leo') return;
    for (const m of list) {
      if (m.type === 'characterData') { const el = m.target.parentElement; if (/Lily/.test(m.target.nodeValue) && !(el && el.closest('[data-no-swap]'))) m.target.nodeValue = Teacher.toLeo(m.target.nodeValue); }
      else for (const node of m.addedNodes) Teacher.swap(node, (s) => Teacher.toLeo(s), /Lily/);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  window.addEventListener('storage', (e) => { if (!e.key || e.key === 'english_coach_teacher') Teacher.apply(); });
  Teacher.apply();

  const PrivacySheet = {
    html: '',
    async open() {
      sheet(`${sheetHead('i-lock', 'var(--c-muted)', Lx('app.privacy_sheet.chinh_sach_quyen_rieng_tu'), Lx('app.privacy_sheet.du_lieu_hoc_nam_tren_may'))}
        <div class="doc-sheet" id="pvBody"><div class="pg-empty">${ico('i-clock')}<span>${Lx('app.privacy_sheet.dang_mo')}</span></div></div>
        <button class="btn wide" type="button" data-sheet-close>${Lx('app.privacy_sheet.dong')}</button>`, (c) => {
        c.querySelector('#pvBody').onclick = (e) => {
          const a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
          const h = a.getAttribute('href') || '';
          if (/^(https?:|mailto:)/i.test(h)) { e.preventDefault(); openExternal(h); }
        };
      }, { cls: 'tall', kind: 'privacy' });
      try {
        if (!this.html) {
          const r = await fetch('privacy.html', { cache: 'no-cache' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const d = new DOMParser().parseFromString(await r.text(), 'text/html');
          const m = d.querySelector('main') || d.body;
          m.querySelectorAll('script,style,link,meta,iframe,object,embed,form').forEach((x) => x.remove());
          m.querySelectorAll('*').forEach((el) => [...el.attributes].forEach((a) => { if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name); }));
          const h1 = m.querySelector('h1'); if (h1) h1.remove();
          this.html = m.innerHTML;
        }
        const body = $('pvBody'); if (body && $('sheetCard').dataset.kind === 'privacy') body.innerHTML = this.html;
      } catch (e) {
        const body = $('pvBody'); if (!body) return;
        body.innerHTML = `<div class="cfres no">${Lx('app.privacy_sheet.khong_mo_duoc_chinh_sach', { e: esc(String((e && e.message) || e).slice(0, 80)) })}</div><button class="btn wide" type="button" id="pvFrame">${Lx('app.privacy_sheet.mo_dang_trang')}</button>`;
        body.querySelector('#pvFrame').onclick = () => { closeSheet(); WebApp.open('privacy.html', Lx('app.privacy_sheet.chinh_sach_quyen_rieng_tu')); };
      }
    },
  };

  const RemindSheet = {
    cache: null,
    label() { const p = this.cache; return !p ? Lx('app.remind_sheet.dien_thoai_bao_dung_gio_ban') : p.enabled ? Lx('app.remind_sheet.dang_bat', { time: p.time }) : Lx('app.remind_sheet.dang_tat'); },
    async open(opts) {
      opts = opts || {};
      sheet(`${sheetHead('i-clock', 'var(--c-warning)', Lx('app.remind_sheet.gio_nhan_tu_moi_moi_ngay'), Lx('app.remind_sheet.gia_su_chuan_bi_tu_moi'))}
        <div id="rmBody"><div class="pg-empty">${ico('i-clock')}<span>${Server.ready ? Lx('app.remind_sheet.dang_doc_lich') : Lx('app.remind_sheet.gia_su_dang_khoi_dong')}</span></div></div>`, null,
      { kind: 'remind', onClose: () => { if (opts.back === 'v6') V6Sheet.open(); else if (UI.view === 'settings') renderSettings(); } });
      let p;
      try { p = ((await LearnHub.api('GET', '/api/v6/settings')).settings || {}); } catch (e) { this.fail(e); return; }
      this.cache = p.push || { enabled: true, time: '20:00' };
      this.goal = p.daily_goal || 20;
      if ($('sheetCard').dataset.kind === 'remind') this.render();
    },
    fail(e) {
      const b = $('rmBody'); if (!b) return;
      b.innerHTML = `<div class="cfres no">${Lx('app.remind_sheet.chua_doc_duoc_lich', { e: esc(String((e && e.message) || e).slice(0, 120)) })}</div><button class="btn wide" type="button" data-sheet-close>${Lx('app.remind_sheet.dong')}</button>`;
      b.querySelector('[data-sheet-close]').onclick = () => closeSheet();
    },
    render(note) {
      const b = $('rmBody'); if (!b) return;
      const p = this.cache || { enabled: true, time: '20:00' };
      const presets = ['06:30', '12:00', '20:00', '21:30'];
      b.innerHTML = `<div class="sh-group">
          <label class="set-row sw-row" for="rmOn"><span class="ri" style="--k:var(--c-warning)">${ico('i-bell')}</span><span class="rt">${Lx('app.remind_sheet.nhan_tu_moi_moi_ngay')}<small>${Lx('app.remind_sheet.tu_moi_lan_theo_muc_tieu', { goal: esc(String(this.goal || 20)) })}</small></span><input type="checkbox" class="switch" id="rmOn"${p.enabled ? ' checked' : ''}></label>
          <div class="sh-item${p.enabled ? '' : ' off'}">${Lx('app.remind_sheet.gio_nhan')}
            <div class="segs sh-segs" role="radiogroup">${presets.map((t) => `<button type="button" class="seg${t === p.time ? ' on' : ''}" role="radio" aria-checked="${t === p.time}" data-t="${t}">${t}</button>`).join('')}</div>
            <label class="field rm-time"><span>${Lx('app.remind_sheet.hoac_chon_gio_khac')}</span><input type="time" id="rmTime" value="${esc(p.time || '20:00')}" step="60"></label></div>
        </div>
        ${note ? `<div class="cfres ${note.cls}" role="status">${esc(note.text)}</div>` : ''}
        <div class="small muted sh-foot">${Lx('app.remind_sheet.bam_vao_thong_bao_de_mo')}</div>
        <button class="btn pri wide" type="button" data-sheet-close>${Lx('app.remind_sheet.xong')}</button>`;
      b.querySelector('[data-sheet-close]').onclick = () => closeSheet();
      b.querySelector('#rmOn').onchange = (e) => this.save(e.target.checked, b.querySelector('#rmTime').value || p.time);
      b.querySelector('#rmTime').onchange = (e) => { if (e.target.value) this.save(true, e.target.value); };
      b.querySelectorAll('[data-t]').forEach((x) => { x.onclick = () => this.save(true, x.dataset.t); });
    },
    async save(enabled, time) {
      const b = $('rmBody'); if (b) b.querySelectorAll('input,button.seg').forEach((x) => { x.disabled = true; });
      try {
        const d = await LearnHub.api('POST', '/api/v6/settings', { push_enabled: !!enabled, push_time: time });
        const p = (d.settings && d.settings.push) || { enabled, time };
        this.cache = p;
        Notify.refresh();
        this.render(p.enabled
          ? { cls: 'ok', text: Lx('app.remind_sheet.gia_su_se_gui_luc_lan', { time: p.time, ngay_mai: p.first_send === 'today' ? Lx('app.remind_sheet.hom_nay') : Lx('app.remind_sheet.ngay_mai') }) }
          : { cls: 'hint', text: Lx('app.remind_sheet.da_tat_lich_gui_tu_moi') });
      } catch (e) { this.render({ cls: 'no', text: Lx('app.remind_sheet.khong_luu_duoc', { e: String((e && e.message) || e).slice(0, 120) }) }); }
    },
  };

  const V6_IDB = 'vocab6000';
  const V6Sheet = {
    st: null,
    serverMode() { return LS.get('v6_consent', null) !== false; },
    idb(op, value) {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(V6_IDB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('kv', op === 'put' ? 'readwrite' : 'readonly'); const os = tx.objectStore('kv');
          const r = op === 'put' ? os.put(value, 'state') : os.get('state');
          tx.oncomplete = () => { db.close(); resolve(op === 'put' ? true : r.result); };
          tx.onerror = () => { db.close(); reject(tx.error); };
        };
      });
    },
    async load() {
      const prefs = { theme: 'auto', rate: 1, voice_uk: '', voice_us: '', ...(LS.get('v6_prefs', {}) || {}) };
      if (this.serverMode()) {
        const [a, b] = await Promise.all([LearnHub.api('GET', '/api/v6/settings'), LearnHub.api('GET', '/api/v6/s/settings')]);
        if (a.settings && a.settings.push) RemindSheet.cache = a.settings.push;
        return { mode: 'server', settings: a.settings || {}, smart: b.settings || {}, prefs };
      }
      let st = null; try { st = await this.idb('get'); } catch (_) { st = LS.get('v6_state_fallback', null); }
      st = st || {};
      return { mode: 'local', settings: { daily_goal: 20, accent: 'us', ...(st.settings || {}) }, smart: { algorithm: 'sm2', session_minutes: 50, ...(st.smart || {}) }, prefs };
    },
    async save(part, patch) {
      if (part === 'prefs') { const p = { ...this.st.prefs, ...patch }; LS.set('v6_prefs', p); this.st.prefs = p; return; }
      if (this.st.mode === 'server') {
        const d = await LearnHub.api('POST', part === 'smart' ? '/api/v6/s/settings' : '/api/v6/settings', patch);
        Object.assign(this.st[part], d.settings || patch);
        return;
      }
      let st = null, viaIdb = true;
      try { st = await this.idb('get'); } catch (_) { viaIdb = false; st = LS.get('v6_state_fallback', null); }
      st = st || {};
      st[part] = { ...(st[part] || {}), ...patch };
      if (viaIdb) await this.idb('put', st); else LS.set('v6_state_fallback', st);
      Object.assign(this.st[part], patch);
    },
    async open() {
      sheet(`${sheetHead('i-target', 'var(--k-v6)', Lx('app.v6_sheet.lo_trinh_6000_tu'), Lx('app.v6_sheet.moi_thay_doi_duoc_luu_ngay'))}
        <div id="v6sBody"><div class="pg-empty">${ico('i-clock')}<span>${Server.ready ? Lx('app.v6_sheet.dang_doc_cai_dat') : Lx('app.v6_sheet.gia_su_dang_khoi_dong')}</span></div></div>`, null,
      { cls: 'tall', kind: 'v6set', onClose: () => { if (UI.view === 'settings') renderSettings(); } });
      try { this.st = await this.load(); } catch (e) {
        const b = $('v6sBody'); if (!b) return;
        b.innerHTML = `<div class="cfres no">${Lx('app.v6_sheet.chua_doc_duoc_cai_dat', { e: esc(String((e && e.message) || e).slice(0, 120)) })}</div><button class="btn wide" type="button" id="v6sFull">${Lx('app.v6_sheet.mo_cai_dat_trong_trang_6000')}</button>`;
        b.querySelector('#v6sFull').onclick = () => { closeSheet(); WebApp.open('/webapp/tu6000/#/settings'); };
        return;
      }
      if ($('sheetCard').dataset.kind === 'v6set') this.render();
    },
    render() {
      const b = $('v6sBody'); if (!b || !this.st) return;
      const { settings: set, smart: sm, prefs: pr, mode } = this.st;
      const sess = Number(sm.session_minutes) === 50 ? 45 : Number(sm.session_minutes || 45);
      const segs = (key, opts, cur) => `<div class="segs sh-segs" role="radiogroup">${opts.map(([v, l]) => { const on = String(v) === String(cur); return `<button type="button" class="seg${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-v6="${key}" data-val="${v}">${l}</button>`; }).join('')}</div>`;
      const item = (title, sub, ctl) => `<div class="sh-item"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}${ctl}</div>`;
      const link = (go, icon, k, title, sub) => `<button class="set-row" type="button" data-v6go="${go}"><span class="ri" style="--k:${k}">${ico(icon)}</span><span class="rt"><b>${title}</b><small>${sub}</small></span><svg class="ic chev"><use href="#i-chev"/></svg></button>`;
      b.innerHTML = `<div class="vh-cap">${Lx('app.v6_sheet.muc_tieu_hoc')}</div>
        <div class="sh-group">
          ${item(Lx('app.v6_sheet.tu_moi_moi_ngay'), Lx('app.v6_sheet.he_thong_tu_giam_khi_ban'), segs('daily_goal', [10, 15, 20, 25, 30].map((g) => [g, String(g)]), set.daily_goal || 20))}
          ${item(Lx('app.v6_sheet.thoi_luong_buoi_hoc'), Lx('app.v6_sheet.dung_cho_buoi_hoc_tron_goi'), segs('session_minutes', [30, 45, 60].map((m) => [m, Lx('app.v6_sheet.phut', { m: m })]), sess))}
        </div>
        <div class="vh-cap">${Lx('app.v6_sheet.giong_doc')}</div>
        <div class="sh-group">
          ${item(Lx('app.v6_sheet.giong_mac_dinh'), '', segs('accent', [['us', Lx('app.v6_sheet.anh_my_us')], ['uk', 'Anh-Anh (UK)']], set.accent === 'uk' ? 'uk' : 'us'))}
          ${item(Lx('app.v6_sheet.toc_do_doc'), '', segs('rate', [0.75, 1, 1.25, 1.5].map((r) => [r, r + '×']), Number(pr.rate || 1)))}
        </div>
        <div class="vh-cap">${Lx('app.v6_sheet.on_tap_thong_minh')}</div>
        <div class="sh-group">
          ${item(Lx('app.v6_sheet.thuat_toan_on'), Lx('app.v6_sheet.sm_2_co_dien_fsrs_thich'), segs('algorithm', [['sm2', 'SM-2'], ['fsrs', 'FSRS-4.5']], sm.algorithm === 'fsrs' ? 'fsrs' : 'sm2'))}
        </div>
        <div class="sh-group sh-links">
          ${link('remind', 'i-clock', 'var(--c-warning)', Lx('app.v6_sheet.gio_nhan_tu_moi_moi_ngay'), esc(RemindSheet.label()))}
          ${link('more', 'i-sliders', 'var(--k-v6)', Lx('app.v6_sheet.cai_dat_nang_cao'), Lx('app.v6_sheet.giong_doc_tren_may_do_kho'))}
        </div>
        <div class="small muted sh-foot">${mode === 'server' ? Lx('app.v6_sheet.tien_do_6000_tu_dang_dong') : Lx('app.v6_sheet.tien_do_6000_tu_dang_chi')}</div>
        <button class="btn pri wide" type="button" data-sheet-close>${Lx('app.v6_sheet.xong')}</button>`;
      b.querySelector('[data-sheet-close]').onclick = () => closeSheet();
      b.querySelectorAll('[data-v6go]').forEach((x) => { x.onclick = () => {
        if (x.dataset.v6go === 'remind') RemindSheet.open({ back: 'v6' });
        else { closeSheet(); WebApp.open('/webapp/tu6000/#/settings'); }
      }; });
      b.querySelectorAll('[data-v6]').forEach((x) => { x.onclick = async () => {
        if (x.classList.contains('on')) return;
        const key = x.dataset.v6, raw = x.dataset.val;
        const val = key === 'accent' || key === 'algorithm' ? raw : Number(raw);
        const part = key === 'rate' ? 'prefs' : key === 'algorithm' || key === 'session_minutes' ? 'smart' : 'settings';
        const grp = x.parentElement; grp.querySelectorAll('.seg').forEach((s) => { s.classList.toggle('on', s === x); s.setAttribute('aria-checked', String(s === x)); });
        x.classList.add('busy');
        try { await this.save(part, { [key]: val }); toast(Lx('app.v6_sheet.da_luu')); }
        catch (e) { toast(Lx('app.v6_sheet.khong_luu_duoc', { e: String((e && e.message) || e).slice(0, 100) })); }
        this.render();
      }; });
    },
  };

  const BACKUP_IDB = [
    { name: 'english_ai_tutor_chat' },
    { name: 'english_coach_vip_audio', audioStore: 'audio' },
    { name: 'vocab6000' },
    { name: 'english_coach_exam' },
  ];
  async function saveBackupFile(name, bytes, title) {
    const FS = plugin('Filesystem'); const Share = plugin('Share');
    if (isNative && FS && Share) {
      const CH = 3 * 1024 * 1024; let w = null;
      for (let i = 0; i < bytes.length || i === 0; i += CH) {
        const part = u8ToB64(bytes.subarray(i, i + CH));
        if (i === 0) w = await FS.writeFile({ path: name, data: part, directory: 'CACHE' });
        else await FS.appendFile({ path: name, data: part, directory: 'CACHE' });
        if (!bytes.length) break;
      }
      await Share.share({ title, url: w.uri, dialogTitle: Lx('app.save_backup_file.luu_ban_sao_luu') });
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes])); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
  }
  const VIP_IDB = 'english_coach_vip_audio';
  let pruneDays = 60;
  async function renderStorageBox() {
    const box = $('fStorage'); if (!box) return;
    box.textContent = Lx('app.render_storage_box.dang_do');
    const [est, py, vip, chat, v6] = await Promise.all([
      navigator.storage && navigator.storage.estimate ? navigator.storage.estimate().catch(() => null) : null,
      Server.ready ? Server.call('storage_info', null, {}).then((r) => r.result).catch(() => null) : null,
      EatBackup.idbUsage(VIP_IDB).catch(() => null), EatBackup.idbUsage('english_ai_tutor_chat').catch(() => null), EatBackup.idbUsage('vocab6000').catch(() => null)]);
    const st = (u, sn) => (u && u.stores && u.stores[sn]) || { count: 0, bytes: 0 };
    const row = (label, val, sub) => `<div class="weak-item"><b>${esc(label)}</b><span class="tagx">${esc(val)}</span>${sub ? `<small class="muted" style="display:block">${esc(sub)}</small>` : ''}</div>`;
    const rows = [];
    if (est && est.usage != null) rows.push(row(Lx('app.render_storage_box.tong_app_dang_dung'), fmtBytes(est.usage), est.quota ? Lx('app.render_storage_box.trinh_duyet_cho_phep_toi_da', { quota: fmtBytes(est.quota) }) : ''));
    if (py) {
      rows.push(row(Lx('app.render_storage_box.co_so_du_lieu_hoc_tap'), fmtBytes(py.db), Lx('app.render_storage_box.tien_do_tu_vung_lich_on')));
      rows.push(row(Lx('app.render_storage_box.bai_ai_luu_tren_may_gia'), fmtBytes(py.vip_lessons)));
      rows.push(row(Lx('app.render_storage_box.ban_sao_luu_tu_dong'), fmtBytes(py.backups), Lx('app.render_storage_box.tep_tu_giu_so_ban_moi', { backup_files: py.backup_files || 0 })));
      if (py.lesson_assets) rows.push(row(Lx('app.render_storage_box.bai_trong_kho_anh_audio'), fmtBytes(py.lesson_assets)));
    } else rows.push(row(Lx('app.render_storage_box.du_lieu_gia_su'), Server.ready ? Lx('app.render_storage_box.khong_doc_duoc') : Lx('app.render_storage_box.dang_khoi_dong')));
    const au = st(vip, 'audio'), le = st(vip, 'lessons');
    rows.push(row(Lx('app.render_storage_box.audio_bai_hoc_ai'), fmtBytes(au.bytes), Lx('app.render_storage_box.bai_co_audio', { count: au.count })));
    rows.push(row(Lx('app.render_storage_box.noi_dung_bai_hoc_ai'), fmtBytes(le.bytes), Lx('app.render_storage_box.bai_kem_anh', { count: le.count })));
    rows.push(row(Lx('app.render_storage_box.kho_bai_tro_chuyen'), fmtBytes(chat ? chat.bytes : 0), (st(chat, 'msgs').count) + ' tin'));
    rows.push(row(Lx('app.render_storage_box.du_lieu_6000_tu_tren_may'), fmtBytes(v6 ? v6.bytes : 0)));
    box.innerHTML = rows.join('') + `<div class="btnrow" style="margin-top:10px;align-items:center"><label class="small">${Lx('app.render_storage_box.don_audio_bai_cu_hon')} <select id="fPruneDays">${[30, 60, 90, 180].map((d) => `<option value="${d}"${d === pruneDays ? ' selected' : ''}>${d}</option>`).join('')}</select> ${Lx('app.render_storage_box.ngay')}</label></div>
      <div class="btnrow"><button class="btn" id="fPrune">${Lx('app.render_storage_box.don_audio_bai_cu')}</button><button class="btn pri" id="fFullBackup">${Lx('app.render_storage_box.xuat_sao_luu_day_du')}</button></div>
      <div class="small muted">${Lx('app.render_storage_box.chi_xoa_file_audio_cua_bai')}</div>`;
    box.querySelector('#fFullBackup').onclick = () => exportFull(true);
    box.querySelector('#fPrune').onclick = async () => {
      const days = Number(box.querySelector('#fPruneDays').value) || 60; pruneDays = days;
      const pv = await EatBackup.previewPruneAudio(VIP_IDB, days).catch(() => ({ count: 0, bytes: 0 }));
      if (!pv.count) { toast(Lx('app.render_storage_box.khong_co_audio_bai_nao_cu', { days: days })); return; }
      const id = await dialog({ title: Lx('app.render_storage_box.don_audio_bai_cu_2'), message: Lx('app.render_storage_box.xoa_audio_cua_bai_tao_cach', { count: pv.count, days: days, bytes: fmtBytes(pv.bytes) }),
        buttons: [{ id: 'cancel', type: 'cancel', text: Lx('app.render_storage_box.giu_lai') }, { id: 'prune', type: 'destructive', text: Lx('app.render_storage_box.xoa_audio') }] });
      if (id !== 'prune') return;
      const r = await EatBackup.pruneAudio(VIP_IDB, days).catch((e) => ({ error: e }));
      toast(r.error ? Lx('app.render_storage_box.khong_don_duoc', { error: String(r.error.message || r.error).slice(0, 100) }) : Lx('app.render_storage_box.da_xoa_audio_cua_bai', { deleted: r.deleted, bytes: fmtBytes(r.bytes) }));
      renderStorageBox();
    };
  }
  function exportDb() {
    sheet(`<h2>${Lx('app.export_db.xuat_ban_sao_luu')}</h2>
      <div class="note">${Lx('app.export_db.ban_day_du_eatbackup_gom_tien')}</div>
      <label class="field" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="bkAudio"><span>${Lx('app.export_db.kem_audio_bai_hoc_file_lon')}</span></label>
      <button class="btn pri" id="bkFull" style="width:100%;margin-top:6px">${Lx('app.export_db.sao_luu_day_du_eatbackup')}</button>
      <button class="btn" id="bkDb" style="width:100%;margin-top:8px">${Lx('app.export_db.chi_tien_do_hoc_db_kieu')}</button>`, (c) => {
      c.querySelector('#bkFull').onclick = () => { const audio = c.querySelector('#bkAudio').checked; closeSheet(); exportFull(audio); };
      c.querySelector('#bkDb').onclick = () => { closeSheet(); exportDbOnly(); };
    });
  }
  async function exportDbOnly() {
    try {
      const { bytes } = await Server.call('export_db');
      await saveBackupFile(`english_ai_tutor_${new Date().toISOString().slice(0, 10)}.db`, bytes, Lx('app.export_db_only.sao_luu_english_ai_tutor'));
    } catch (e) { toast(Lx('app.export_db_only.khong_xuat_duoc', { message: e.message })); }
  }
  async function buildFullPack(includeAudio) {
    const EB = window.EatBackup;
    await Server.call('flush').catch(() => {});
    const { bytes } = await Server.call('export_db');
    const idb = [];
    for (const d of BACKUP_IDB) {
      try { idb.push(await EB.dumpDb(d.name, { skipStores: d.audioStore && !includeAudio ? [d.audioStore] : [] })); }
      catch (e) { console.warn('backup idb', d.name, e); }
    }
    return EB.pack({ db: bytes, idb, localStorage: EB.filterLocalStorage(localStorage), build: BUILD, includeAudio });
  }
  async function exportFull(includeAudio) {
    const EB = window.EatBackup;
    if (!EB) { exportDbOnly(); return; }
    try {
      toast(Lx('app.export_full.dang_dong_goi_ban_sao_luu'), 8000);
      const out = await buildFullPack(includeAudio);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      await saveBackupFile(`english_ai_tutor_${stamp}.eatbackup`, out, Lx('app.export_full.sao_luu_day_du_english_ai'));
      toast(Lx('app.export_full.da_tao_ban_sao_luu_mb', { out: (out.length / 1048576).toFixed(1) }));
    } catch (e) { toast(Lx('app.export_full.khong_xuat_duoc', { message: e.message })); }
  }
  async function importDb(file) {
    if (!file) return;
    const data = new Uint8Array(await file.arrayBuffer());
    const reset = () => { $('fFile') && ($('fFile').value = ''); };
    const EB = window.EatBackup;
    if (EB && EB.isZip(data)) { reset(); return importFull(data); }
    if (data.length < 100 || new TextDecoder().decode(data.subarray(0, 15)) !== 'SQLite format 3') { toast(Lx('app.import_db.tep_nay_khong_phai_ban_sao')); reset(); return; }
    if (!confirm(Lx('app.import_db.khoi_phuc_se_thay_toan_bo'))) { reset(); return; }
    try { await Server.call('import_db', data); toast(Lx('app.import_db.da_khoi_phuc_ung_dung_se')); setTimeout(() => location.reload(), 1200); }
    catch (e) { toast(Lx('app.import_db.khong_khoi_phuc_duoc', { message: e.message }), 6000); }
    reset();
  }
  async function applyBackup(pkg) {
    const EB = window.EatBackup;
    const warn = [];
    if (pkg.db) await Server.call('import_db', pkg.db);
    let n = 0;
    for (const d of pkg.idb) {
      try { n += (await EB.restoreDb(d, pkg.getBin)).count; } catch (e) { warn.push(d.name + ': ' + (e.message || e)); }
    }
    if (pkg.localStorage) for (const [k, v] of Object.entries(pkg.localStorage)) { try { if (typeof v === 'string') localStorage.setItem(k, v); } catch (e) { warn.push('localStorage ' + k); } }
    return { n, warn };
  }
  let persisting = false;
  async function persistContent(force) {
    const P = window.AppPersist;
    if (persisting || !P || !P.ready() || !window.EatBackup || !Server.ready || !LS.get('app_onboarded', false)) return;
    if (!force && !P.due()) return;
    persisting = true;
    try { const r = await P.saveContent(await buildFullPack(false)); if (!r.ok) console.warn('[persist] content', r.reason, r.size || ''); }
    catch (e) { console.warn('[persist] content', e); }
    finally { persisting = false; }
  }
  async function restorePersisted() {
    const P = window.AppPersist;
    if (!P || !P.available() || LS.get('app_onboarded', false)) return false;
    const [keys, quota, pack] = await Promise.all([P.loadKeys(), P.loadQuota(), P.loadContent()]);
    if (keys && !appKeys().gemini.length) {
      const g = Array.isArray(keys.gemini) ? keys.gemini.filter((x) => typeof x === 'string' && x).slice(0, 3) : [];
      if (g.length) { try { localStorage.setItem('english_coach_gemini_keys', JSON.stringify(g)); } catch (_) {} }
      if (Array.isArray(keys.groq) && keys.groq.length) LS.set('app_groq_keys', keys.groq);
      if (Array.isArray(keys.cloudflare) && keys.cloudflare.length) LS.set('app_cloudflare', keys.cloudflare);
    }
    if (quota && window.AppPro && window.AppPro.adoptQuota) window.AppPro.adoptQuota(quota);
    if (!pack || !window.EatBackup) return false;
    try {
      const pkg = await window.EatBackup.unpack(pack);
      const { warn } = await applyBackup(pkg);
      if (warn.length) console.warn('[persist] restore', warn);
      return !!pkg.localStorage;
    } catch (e) { console.warn('[persist] restore', e); return false; }
  }
  async function importFull(data) {
    const EB = window.EatBackup;
    let pkg;
    try { pkg = await EB.unpack(data); } catch (e) { toast(Lx('app.import_full.khong_doc_duoc_ban_sao_luu', { message: e.message }), 6000); return; }
    const m = pkg.manifest; const when = String(m.created_at || '').slice(0, 16).replace('T', ' ');
    if (!confirm(Lx('app.import_full.khoi_phuc_ban_sao_luu_tien', { when: when, kem_audio: m.include_audio ? ' ' + Lx('app.import_full.kem_audio') : '' }))) return;
    try {
      const { n, warn } = await applyBackup(pkg);
      console.log('[backup] restored idb records', n, warn);
      if (warn.length) alertBox(Lx('app.import_full.da_khoi_phuc_nhung_mot_vai', { n: warn.join('\n• ') }));
      else toast(Lx('app.import_full.da_khoi_phuc_ung_dung_se'));
      const go = () => location.reload();
      if (warn.length) { const ok = document.getElementById('okBtn'); if (ok) ok.addEventListener('click', go); } else setTimeout(go, 1200);
    } catch (e) { toast(Lx('app.import_full.khong_khoi_phuc_duoc', { message: e.message }), 6000); }
  }

  function onboarding(draft) {
    if (LS.get('app_onboarded', false)) return false;
    draft = draft || {};
    const I = window.AppI18n;
    sheet(`<h2>${Lx('app.onboarding.chao_mung_den_english_ai_tutor')}</h2>
      <p class="ob-tag">${Lx('app.onboarding.gia_su_tieng_anh_ca_nhan')}</p>
      <ul class="ob-pts"><li>${Lx('app.onboarding.hl_daily')}</li><li>${Lx('app.onboarding.hl_skills')}</li><li>${Lx('app.onboarding.hl_teacher')}</li></ul>
      <label class="field"><span>${Lx('app.onboarding.ban_muon_giao_vien_goi_ban')}</span><input id="oName" placeholder="${Lx('app.onboarding.vi_du_chung')}" maxlength="40" value="${esc(draft.name || '')}"></label>
      <button class="ob-lang" type="button" id="oLang"><span class="ri" style="--k:var(--c-info)">${ico('i-globe')}</span><span class="rt"><small>${Lx('app.lang.app_language')}</small><b lang="${esc(I.ui())}">${esc(LangSheet.nm(I.ui()))}</b></span><span class="ob-lang-ch">${Lx('app.lang.change')}</span></button>
      <button class="btn pri" id="oGo" style="width:100%;margin-top:6px">${Lx('app.onboarding.bat_dau_hoc')}</button>
      <div class="note ob-note">${Lx('app.onboarding.privacy_note')}</div>`, (c) => {
      c.querySelector('#oLang').onclick = () => {
        const d = { name: c.querySelector('#oName').value };
        LangSheet.pick('ui', () => onboarding(d));
      };
      c.querySelector('#oGo').onclick = () => {
        I.markSeen();
        const name = c.querySelector('#oName').value.trim(); if (name) LS.set('app_name', name);
        LS.set('app_onboarded', true); pushKeys(true); closeSheet();
        Server.update({ kind: 'message', text: '/start' }).then(() => Home.refresh()).catch(() => {});
        Home.refresh();
      };
    });
    return true;
  }

  const Lang = {
    state() { return { ui: window.AppI18n.ui(), support: window.AppI18n.support() }; },
    sync() { if (Server.ready) Server.call('set_locale', null, this.state()).catch(() => {}); },
    changed() {
      document.querySelectorAll('[data-keyban]').forEach((el) => { delete el.dataset.kbDone; });
      this.sync();
      UI.show(UI.view);
    },
  };

  let readyOnce = false;
  async function onReady(m) {
    $('boot').hidden = true;
    console.log('runtime ready', m.info, m.ms + 'ms');
    readyResolvers.forEach((r) => r()); readyResolvers = [];
    UI.status('');
    pushKeys(true);
    Lang.sync();
    Server.call('models').then((r) => Models.set(r && r.result)).catch(() => {});
    Home.refresh();
    Notify.refresh();
    if (readyOnce) { console.log('[worker] restarted'); return; }
    readyOnce = true;
    if (window.AppCommunity) window.AppCommunity.attach((method, url, body) => LearnHub.api(method, url, body));
    setTimeout(() => Report.retry().catch(() => {}), 8000);
    if (await restorePersisted().catch(() => false)) { toast(Lx('app.import_full.da_khoi_phuc_ung_dung_se')); setTimeout(() => location.reload(), 1200); return; }
    if (window.AppPersist) { window.AppPersist.arm(); pushKeys(true); window.AppPersist.saveQuota(); }
    setTimeout(() => persistContent(false), 120000);
    const fresh = onboarding();
    if (!fresh) LangSheet.upgradeNotice();
    if (!fresh && !Chat.msgs.length) Server.update({ kind: 'message', text: '/start' }).then(() => Home.refresh()).catch(() => {});
    if (window.Ads) window.Ads.start({ toast }).catch((e) => console.warn('ads', e));
    const App = plugin('App');
    const hardwareBack = () => {
      if (window.AppPro && window.AppPro.paywallOpen) { window.AppPro.closePaywall(); return 'paywall'; }
      if (!$('sheet').hidden) { closeSheet(); return 'sheet'; }
      if (!$('recBar').hidden) { Recorder.stop(true); return 'rec'; }
      if (!$('composer').hidden && UI.view === 'lesson' && !WebApp.isOpen()) { Answer.hide(); return 'answer'; }
      if (document.querySelector('.zoom')) { document.querySelector('.zoom').remove(); return 'zoom'; }
      if (WebApp.isOpen()) return 'webapp:' + WebApp.back();
      if (UI.view !== 'home') { UI.back(); return 'view'; }
      if (App) App.minimizeApp ? App.minimizeApp() : App.exitApp();
      return 'exit';
    };
    window.__appHardwareBack = hardwareBack;
    if (App && App.addListener) {
      App.addListener('backButton', hardwareBack);
      App.addListener('pause', () => Server.call('flush').catch(() => {}));
      App.addListener('resume', () => { pushKeys(); if (UI.view === 'home') Home.refresh(); else if (UI.view === 'progress') Progress.render(); });
    }
  }

  async function main() {
    try { await window.AppI18n.ready; } catch (e) { console.warn('[i18n]', e); }
    window.AppI18n.onChange(() => Lang.changed());
    setupNav(); setupComposer(); Library.setup();
    const LN = plugin('LocalNotifications');
    if (isNative && LN && LN.addListener) {
      LN.addListener('localNotificationActionPerformed', (a) => {
        const id = a && a.notification && a.notification.id;
        waitReady().then(() => { if (id === 1001) Chat.command('/tumoi'); else if (id === 1002) Chat.command('/ontap'); });
      });
    }
    try { await Store.open(); await Chat.load(); } catch (e) { console.warn('chat store', e); }
    UI.show('home');
    if (LS.get('app_onboarded', false)) { $('boot').hidden = true; UI.status(Lx('app.main.dang_khoi_dong_gia_su')); }
    Server.start();
    window.addEventListener('pagehide', () => Server.call('flush').catch(() => {}));
    document.addEventListener('visibilitychange', () => { if (document.hidden && Server.ready) Server.call('flush').then(() => persistContent(false)).catch(() => {}); });
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then((ok) => console.log('[storage] persist', ok)).catch(() => {}); } catch (e) {  }
  }
  main();
})();
