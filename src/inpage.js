(function () {
  'use strict';
  const host = (function () { try { return window.parent && window.parent !== window ? window.parent.AppHost : null; } catch (_) { return null; } })();
  const I18N = (function () { try { return host && window.parent.AppI18n ? window.parent.AppI18n : null; } catch (_) { return null; } })();
  const Lx = (k, v) => (I18N ? I18N.t(k, v) : String(k).split('.').pop());
  if (I18N) {
    window.AppI18n = I18N;
    const applyLang = () => { const el = document.documentElement; el.lang = I18N.ui(); el.dir = I18N.dir(); };
    applyLang();
    const onLang = () => { applyLang(); try { window.dispatchEvent(new CustomEvent('app-lang', { detail: { ui: I18N.ui(), support: I18N.support(), dir: I18N.dir() } })); } catch (_) {} };
    const off = I18N.onChange(onLang);
    window.addEventListener('pagehide', () => off());
  }
  const name = (host && host.userName()) || Lx('inpage.name.ban');
  const uid = (host && host.userId) || 1000001;
  const user = { id: uid, first_name: name, language_code: 'vi', is_premium: false };
  const initData = 'app-local&user=' + encodeURIComponent(JSON.stringify(user));

  try { if (localStorage.getItem('v6_consent') === null) localStorage.setItem('v6_consent', 'true'); } catch (_) {}

  const noop = () => {};
  const btn = () => { const b = { isVisible: false, text: '', show() { b.isVisible = true; return b; }, hide() { b.isVisible = false; return b; }, onClick: noop, offClick: noop, setText(t) { b.text = t; return b; }, enable: noop, disable: noop, showProgress: noop, hideProgress: noop, setParams: noop }; return b; };
  const backHandlers = [];
  const tgBack = btn(); const tgBackFns = [];
  tgBack.onClick = (fn) => { if (typeof fn === 'function' && !tgBackFns.includes(fn)) tgBackFns.push(fn); return tgBack; };
  tgBack.offClick = (fn) => { const i = tgBackFns.indexOf(fn); if (i >= 0) tgBackFns.splice(i, 1); return tgBack; };
  const shown = (el) => { if (!el || el.hidden) return false; if (el.closest('[hidden], .hide')) return false; const r = el.getClientRects(); return !!(r && r.length); };
  window.AppBack = {
    handle() {
      for (let i = backHandlers.length - 1; i >= 0; i--) { try { if (backHandlers[i]() === true) return true; } catch (e) { console.warn('[back]', e); } }
      if (tgBack.isVisible && tgBackFns.length) { tgBackFns.slice().forEach((f) => { try { f(); } catch (_) {} }); return true; }
      return false;
    },
    click(...selectors) { for (const s of selectors) { const el = typeof s === 'string' ? document.querySelector(s) : s; if (shown(el)) { el.click(); return true; } } return false; },
    shown,
  };
  const THEME_KEY = 'app_theme';
  const themeMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const themeMode = () => { try { const v = JSON.parse(localStorage.getItem(THEME_KEY) || '"auto"'); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (_) { return 'auto'; } };
  const themeResolved = () => { const m = themeMode(); return m === 'auto' ? (themeMq && themeMq.matches ? 'dark' : 'light') : m; };
  function applyTheme() {
    const r = themeResolved(); const el = document.documentElement;
    if (el.dataset.theme !== r) el.dataset.theme = r;
    el.style.colorScheme = r;
    if (window.AppWebView) { window.AppWebView.colorScheme = r; window.AppWebView.themeParams = THEME_PARAMS[r]; }
    try { window.dispatchEvent(new CustomEvent('app-theme', { detail: { theme: r, mode: themeMode() } })); } catch (_) {}
    return r;
  }
  const THEME_PARAMS = {
    dark: { bg_color: '#0c0f1d', text_color: '#eceefa', hint_color: '#a0a7c2', link_color: '#a5b4fc', button_color: '#5b5bd6', button_text_color: '#ffffff', secondary_bg_color: '#161a2e' },
    light: { bg_color: '#f5f6fb', text_color: '#141a2e', hint_color: '#5b6378', link_color: '#4f46e5', button_color: '#4f46e5', button_text_color: '#ffffff', secondary_bg_color: '#ffffff' },
  };
  const dark = themeResolved() === 'dark';
  applyTheme();
  window.__appApplyTheme = applyTheme;
  window.addEventListener('storage', (e) => { if (!e.key || e.key === THEME_KEY) applyTheme(); });
  if (themeMq) { const f = () => { if (themeMode() === 'auto') applyTheme(); }; if (themeMq.addEventListener) themeMq.addEventListener('change', f); else if (themeMq.addListener) themeMq.addListener(f); }
  window.AppWebView = {
    initData, user,
    version: '8.0', platform: 'android', colorScheme: dark ? 'dark' : 'light', isExpanded: true,
    viewportHeight: window.innerHeight, viewportStableHeight: window.innerHeight,
    themeParams: THEME_PARAMS[dark ? 'dark' : 'light'],
    theme: {
      mode: themeMode, resolved: themeResolved,
      set(m) { try { if (host && host.setTheme) { host.setTheme(m); return; } } catch (_) {} try { localStorage.setItem(THEME_KEY, JSON.stringify(m)); } catch (_) {} applyTheme(); },
    },
    ready: noop, expand: noop, close() { host && host.closeWebApp(); },
    BackButton: tgBack, MainButton: btn(), SecondaryButton: btn(), SettingsButton: btn(),
    HapticFeedback: { impactOccurred: noop, notificationOccurred: noop, selectionChanged: noop },
    CloudStorage: { setItem: (k, v, cb) => { try { localStorage.setItem('tgcs_' + k, v); cb && cb(null, true); } catch (e) { cb && cb(e); } }, getItem: (k, cb) => cb && cb(null, localStorage.getItem('tgcs_' + k) || ''), removeItem: (k, cb) => { localStorage.removeItem('tgcs_' + k); cb && cb(null, true); } },
    onEvent: noop, offEvent: noop, sendData: noop, setHeaderColor: noop, setBackgroundColor: noop, setBottomBarColor: noop,
    enableClosingConfirmation: noop, disableClosingConfirmation: noop, enableVerticalSwipes: noop, disableVerticalSwipes: noop,
    requestFullscreen: noop, exitFullscreen: noop, lockOrientation: noop, unlockOrientation: noop,
    showAlert(msg, cb) { if (host && host.dialog) { host.dialog.alert(String(msg == null ? '' : msg)).then(() => cb && cb()); return; } alert(msg); cb && cb(); },
    showConfirm(msg, cb) { if (host && host.dialog) { host.dialog.confirm(String(msg == null ? '' : msg)).then((r) => cb && cb(r)); return; } const r = confirm(msg); cb && cb(r); },
    showPopup(p, cb) { p = p || {}; if (host && host.dialog) { host.dialog.popup(p).then((id) => cb && cb(id)); return; } const r = confirm((p.title ? p.title + '\n\n' : '') + (p.message || '')); cb && cb(r ? ((p.buttons && p.buttons[0] && p.buttons[0].id) || 'ok') : 'cancel'); },
    friendlyError(status, body) { return host && host.friendlyGeminiError ? host.friendlyGeminiError(status, body) : (Lx('inpage.common.loi_ai_http')); },
    openLink(url) { host ? host.openExternal(url) : window.open(url, '_blank'); },
    openKeys(from) { try { if (host && host.openKeys) return host.openKeys({ from: String(from || '') }) !== false; } catch (_) {} return false; },
    openKeyVideo() { try { if (host && host.openKeyVideo) { host.openKeyVideo(); return true; } } catch (_) {} return false; },
    onBack(fn) { if (typeof fn === 'function') backHandlers.push(fn); return () => { const i = backHandlers.indexOf(fn); if (i >= 0) backHandlers.splice(i, 1); }; },
  };

  window.AppWebView.models = {
    pick(category, profile) { try { return host && host.models ? host.models.pick(category, profile) : null; } catch (_) { return null; } },
    first(category, profile, fallback) { const l = this.pick(category, profile); return (l && l[0]) || fallback || null; },
    info(model) { try { return host && host.models ? host.models.info(model) : null; } catch (_) { return null; } },
    report(model, ok, status, category, message) { try { host && host.models && host.models.report(model, ok, status, category, message); } catch (_) {} },
    ready() { try { return !!(host && host.models && host.models.ready()); } catch (_) { return false; } },
  };
  window.AppWebView.session = {
    status(feature) { try { if (host && host.sessionStatus) return host.sessionStatus(String(feature || '')); } catch (_) {} return null; },
    ensure(feature) { try { if (host && host.ensureSession) return Promise.resolve(host.ensureSession(String(feature || ''))).then((ok) => !!ok, () => false); } catch (_) {} return Promise.resolve(true); },
  };
  window.AppWebView.keys = {
    count() {
      try { if (host && host.keyCount) return Number(host.keyCount()) || 0; } catch (_) {}
      const set = new Set();
      try { const a = JSON.parse(localStorage.getItem('english_coach_gemini_keys') || '[]'); if (Array.isArray(a)) a.forEach((k) => { k = String(k || '').trim(); if (k) set.add(k); }); } catch (_) {}
      try { const one = (localStorage.getItem('english_coach_gemini_key') || '').trim(); if (one) set.add(one); } catch (_) {}
      return set.size;
    },
    has() { return this.count() > 0; },
  };
  window.AppWebView.usage = {
    count(feature, model, ok) { try { host && host.usage && host.usage.count(feature, model, ok); } catch (_) {} },
  };
  window.AppWebView.community = {
    state() { try { if (host && host.community) return host.community.state(); } catch (_) {} return { enabled: false, consent: 'granted' }; },
    call(name, ...args) { try { if (host && host.community) return Promise.resolve(host.community.call(String(name || ''), ...args)); } catch (_) {} return Promise.resolve({ ok: false, error: 'disabled' }); },
    sync() { try { if (host && host.community) return Promise.resolve(host.community.sync()); } catch (_) {} return Promise.resolve({ ran: false }); },
  };

  const TEACHER_KEY = 'english_coach_teacher';
  const TEACHERS = {
    lily: { id: 'lily', name: 'Lily', title: Lx('inpage.teachers.co_lily'), lower: Lx('inpage.teachers.co_lily_2'), self: Lx('inpage.teachers.co'), gender: 'female', defVoice: 'Aoede',
      img: { still: 'lily_avatar.webp', idle: 'lily_idle.webp', talk: 'lily_talk.webp' } },
    leo: { id: 'leo', name: 'Leo', title: Lx('inpage.teachers.thay_leo'), lower: Lx('inpage.teachers.thay_leo_2'), self: Lx('inpage.teachers.thay'), gender: 'male', defVoice: 'Charon',
      img: { still: 'leo_avatar.webp', idle: 'leo_idle.webp', talk: 'leo_talk.webp' } },
  };
  const TEACHER_VOICES = {
    lily: [['Aoede', Lx('inpage.teacher_voices.thoai_mai_tu_nhien')], ['Achernar', Lx('inpage.teacher_voices.nhe_nhang')], ['Autonoe', Lx('inpage.teacher_voices.trong_sang')], ['Callirrhoe', Lx('inpage.teacher_voices.de_chiu')], ['Despina', Lx('inpage.teacher_voices.muot_ma')],
      ['Erinome', Lx('inpage.teacher_voices.ro_rang')], ['Gacrux', Lx('inpage.teacher_voices.chin_chan')], ['Kore', Lx('inpage.teacher_voices.chac_dut_khoat')], ['Laomedeia', Lx('inpage.teacher_voices.vui_tuoi')], ['Leda', Lx('inpage.teacher_voices.tre_trung')],
      ['Pulcherrima', Lx('inpage.teacher_voices.manh_dan')], ['Sulafat', Lx('inpage.teacher_voices.am_ap')], ['Vindemiatrix', Lx('inpage.teacher_voices.diu_dang')], ['Zephyr', Lx('inpage.teacher_voices.tuoi_sang')]],
    leo: [['Charon', Lx('inpage.teacher_voices.chung_chac_giang_giai')], ['Achird', Lx('inpage.teacher_voices.than_thien')], ['Algenib', Lx('inpage.teacher_voices.tram_hoi_khan')], ['Algieba', Lx('inpage.teacher_voices.muot_ma')], ['Alnilam', Lx('inpage.teacher_voices.chac_chan')],
      ['Enceladus', Lx('inpage.teacher_voices.nhe_co_hoi_tho')], ['Fenrir', Lx('inpage.teacher_voices.hao_hung')], ['Iapetus', Lx('inpage.teacher_voices.ro_rang')], ['Orus', Lx('inpage.teacher_voices.vung_vang')], ['Puck', Lx('inpage.teacher_voices.vui_ve_nang_dong')],
      ['Rasalgethi', Lx('inpage.teacher_voices.truyen_cam')], ['Sadachbia', Lx('inpage.teacher_voices.soi_noi')], ['Sadaltager', Lx('inpage.teacher_voices.hieu_biet')], ['Schedar', Lx('inpage.teacher_voices.deu_dan')], ['Umbriel', Lx('inpage.teacher_voices.de_chiu')],
      ['Zubenelgenubi', Lx('inpage.teacher_voices.thoai_mai')]],
  };
  function teacherState() {
    let s = null; try { s = JSON.parse(localStorage.getItem(TEACHER_KEY) || 'null'); } catch (_) { s = null; }
    s = s && typeof s === 'object' ? s : {};
    const id = TEACHERS[s.t] ? s.t : 'lily';
    const v = (s.v && typeof s.v === 'object') ? s.v : {};
    return { id, v };
  }
  const voiceOk = (id, name) => TEACHER_VOICES[id].some((x) => x[0] === name);
  const teacherApi = {
    TEACHERS, VOICES: TEACHER_VOICES,
    get() {
      const st = teacherState(), P = TEACHERS[st.id];
      const voice = voiceOk(st.id, st.v[st.id]) ? st.v[st.id] : P.defVoice;
      const vi = (TEACHER_VOICES[st.id].find((x) => x[0] === voice) || [voice, ''])[1];
      return Object.assign({}, P, { voice, voiceVi: vi });
    },
    voiceOf(id) { const st = teacherState(); return voiceOk(id, st.v[id]) ? st.v[id] : TEACHERS[id].defVoice; },
    save(id, voice) {
      if (!TEACHERS[id]) return;
      const st = teacherState(); st.v[id] = voiceOk(id, voice) ? voice : (voiceOk(id, st.v[id]) ? st.v[id] : TEACHERS[id].defVoice);
      try { localStorage.setItem(TEACHER_KEY, JSON.stringify({ t: id, v: st.v })); } catch (_) {}
      try { if (host && host.teacherChanged) host.teacherChanged(); } catch (_) {}
      try { window.dispatchEvent(new CustomEvent('app-teacher', { detail: teacherApi.get() })); } catch (_) {}
    },
  };
  window.AppWebView.teacher = teacherApi;
  window.AppWebView.pro = {
    available() { try { return !!(host && window.parent.AppPro); } catch (_) { return false; } },
    isPro() { try { return !!(window.parent.AppPro && window.parent.AppPro.isPro()); } catch (_) { return false; } },
    locked(feature) { try { const P = window.parent.AppPro; return !!(host && P && P.isLocked && P.isLocked(String(feature || ''))); } catch (_) { return false; } },
    status() { try { const P = window.parent.AppPro; return host && P && P.status ? P.status() : null; } catch (_) { return null; } },
    openPaywall(ctx) { try { const P = window.parent.AppPro; if (P) { P.openPaywall(Object.assign({ source: 'page' }, ctx || {})); return true; } } catch (_) {} return false; },
    onChange(fn) { try { const P = window.parent.AppPro; if (P && P.onChange && typeof fn === 'function') return P.onChange(fn); } catch (_) {} return () => {}; },
  };
  const SWAP_ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
  function swapName(s) {
    if (teacherState().id !== 'leo' || !/Lily/.test(s)) return s;
    [[Lx('inpage.teachers.co_lily'), Lx('inpage.teachers.thay_leo')], [Lx('inpage.teachers.co_lily_2'), Lx('inpage.teachers.thay_leo_2')], ['Cô Lily', 'Thầy Leo'], ['cô Lily', 'thầy Leo']].forEach(([x, y]) => { if (x !== y) s = s.split(x).join(y); });
    return s.replace(/Lily/g, 'Leo');
  }
  const noSwap = (n) => { const el = n && (n.nodeType === 1 ? n : n.parentElement); return !!(el && el.closest && el.closest('[data-no-swap]')); };
  function swapTree(root) {
    if (teacherState().id !== 'leo' || !root || noSwap(root)) return;
    if (root.nodeType === 3) { if (/Lily/.test(root.nodeValue)) root.nodeValue = swapName(root.nodeValue); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && (/^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentElement.tagName) || noSwap(n)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    let n; while ((n = w.nextNode())) if (/Lily/.test(n.nodeValue)) n.nodeValue = swapName(n.nodeValue);
    const els = root.nodeType === 1 ? [root, ...root.querySelectorAll('[placeholder],[title],[aria-label],[alt]')] : root.querySelectorAll('[placeholder],[title],[aria-label],[alt]');
    for (const el of els) if (!noSwap(el)) for (const a of SWAP_ATTRS) { const v = el.getAttribute && el.getAttribute(a); if (v && /Lily/.test(v)) el.setAttribute(a, swapName(v)); }
  }
  window.AppWebView.teacher.swapTree = swapTree;
  if (typeof document !== 'undefined') {
    const startSwap = () => {
      if (teacherState().id !== 'leo') return;
      swapTree(document.body); if (document.title) document.title = swapName(document.title);
      new MutationObserver((list) => {
        for (const m of list) {
          if (noSwap(m.target)) continue;
          if (m.type === 'characterData') { if (/Lily/.test(m.target.nodeValue)) m.target.nodeValue = swapName(m.target.nodeValue); }
          else if (m.type === 'attributes') { const v = m.target.getAttribute(m.attributeName); if (v && /Lily/.test(v)) m.target.setAttribute(m.attributeName, swapName(v)); }
          else for (const node of m.addedNodes) swapTree(node);
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: SWAP_ATTRS });
    };
    if (document.body) startSwap(); else document.addEventListener('DOMContentLoaded', startSwap);
  }

  const isApi =(u) => { try { const x = new URL(u, location.href); return x.origin === location.origin && x.pathname.startsWith('/api/'); } catch (_) { return false; } };
  const realFetch = window.fetch.bind(window);
  async function localFetch(url, init) {
    init = init || {};
    const headers = {};
    const h = init.headers instanceof Headers ? init.headers : new Headers(init.headers || {});
    h.forEach((v, k) => { headers[k] = v; });
    if (!headers['x-app-teacher']) { try { const P = teacherApi.get(); headers['x-app-teacher'] = P.id + ':' + P.voice; } catch (_) {} }
    let bodyText = null; let bodyBytes = null;
    const b = init.body;
    if (typeof b === 'string') bodyText = b;
    else if (b instanceof URLSearchParams) { bodyText = b.toString(); headers['content-type'] = headers['content-type'] || 'application/x-www-form-urlencoded'; }
    else if (b instanceof Blob) bodyBytes = new Uint8Array(await b.arrayBuffer());
    else if (b instanceof ArrayBuffer) bodyBytes = new Uint8Array(b);
    else if (ArrayBuffer.isView(b)) bodyBytes = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    else if (b instanceof FormData) { const o = {}; b.forEach((v, k) => { if (typeof v !== 'string') console.warn(Lx('inpage.local_fetch.appwebview_formdata_co_file_ban_app', { k: k })); o[k] = typeof v === 'string' ? v : ''; }); bodyText = JSON.stringify(o); headers['content-type'] = 'application/json'; }
    if (init.signal && init.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const abs = new URL(url, location.href);
    const p = host.apiFetch({ method: (init.method || 'GET').toUpperCase(), url: abs.pathname + abs.search, headers, bodyText, bodyBytes });
    const res = init.signal ? await Promise.race([p, new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')), { once: true }))]) : await p;
    return new Response(res.status === 204 ? null : res.body, { status: res.status, headers: res.headers });
  }
  if (host) {
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || String(input);
      if (isApi(url)) {
        if (input instanceof Request && !init) {
          return input.clone().arrayBuffer().then((ab) => localFetch(url, { method: input.method, headers: input.headers, body: ab.byteLength ? new Uint8Array(ab) : null }));
        }
        return localFetch(url, init);
      }
      return realFetch(input, init);
    };
    const swap = (el, url) => { localFetch(url).then((r) => r.blob()).then((blob) => { origSrc.set.call(el, URL.createObjectURL(blob)); }).catch(() => {}); };
    const patchSrc = (proto) => {
      const d = Object.getOwnPropertyDescriptor(proto, 'src');
      if (!d || !d.set) return null;
      Object.defineProperty(proto, 'src', { configurable: true, enumerable: d.enumerable, get() { return d.get.call(this); }, set(v) { if (typeof v === 'string' && isApi(v)) swap(this, v); else d.set.call(this, v); } });
      return d;
    };
    const origSrc = patchSrc(HTMLMediaElement.prototype) || Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
    const imgSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get() { return imgSrc.get.call(this); }, set(v) { if (typeof v === 'string' && isApi(v)) localFetch(v).then((r) => r.blob()).then((bl) => imgSrc.set.call(this, URL.createObjectURL(bl))).catch(() => {}); else imgSrc.set.call(this, v); } });
    new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        const els = [n, ...n.querySelectorAll('img[src],audio[src],source[src],video[src]')];
        for (const el of els) { const s = el.getAttribute && el.getAttribute('src'); if (s && isApi(s)) { el.removeAttribute('src'); el.src = s; } }
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  const TTS = host && host.isNative ? host.plugin('TextToSpeech') : null;
  const STT = host && host.isNative ? host.plugin('SpeechRecognition') : null;
  if (TTS) {
    const voices = [
      { name: 'Android English (US)', lang: 'en-US', localService: true, default: true, voiceURI: 'android-en-US' },
      { name: 'Android English (UK)', lang: 'en-GB', localService: true, default: false, voiceURI: 'android-en-GB' },
      { name: 'Android Tiếng Việt', lang: 'vi-VN', localService: true, default: false, voiceURI: 'android-vi-VN' },
    ];
    const queue = []; let speaking = false; let current = null;
    const fire = (u, type, extra) => { const ev = Object.assign(new Event(type), { utterance: u, charIndex: 0, elapsedTime: 0 }, extra || {}); try { u['on' + type] && u['on' + type](ev); } catch (_) {} try { u.dispatchEvent && u.dispatchEvent(ev); } catch (_) {} };
    const usable = async (lang) => {
      for (const code of [lang, lang.split('-')[0], 'en-US']) {
        try { if ((await TTS.isLanguageSupported({ lang: code })).supported) return code; } catch (_) { return lang; }
      }
      return 'en-US';
    };
    const allVoices = () => {
      const I = window.AppI18n, info = I && I.info && I.support ? I.info(I.support()) : null;
      if (!info || !info.voice || voices.some((v) => v.lang === info.voice)) return voices.slice();
      return voices.concat({ name: 'Android ' + info.native, lang: info.voice, localService: true, default: false, voiceURI: 'android-' + info.voice });
    };
    const next = async () => {
      if (speaking || !queue.length) return;
      const u = queue.shift(); current = u; speaking = true;
      fire(u, 'start');
      try {
        const lang = await usable((u.voice && u.voice.lang) || u.lang || 'en-US');
        if (current !== u) return;
        await TTS.speak({ text: u.text || '', lang, rate: Math.max(0.1, Math.min(2, u.rate || 1)), pitch: u.pitch || 1, volume: u.volume == null ? 1 : u.volume, category: 'playback', queueStrategy: 0 });
        fire(u, 'end', { charIndex: (u.text || '').length });
      } catch (e) { fire(u, 'error', { error: String(e && e.message || e) }); }
      speaking = false; current = null; next();
    };
    class Utter extends EventTarget {
      constructor(text) { super(); this.text = text || ''; this.lang = ''; this.rate = 1; this.pitch = 1; this.volume = 1; this.voice = null; }
    }
    const synth = {
      get speaking() { return speaking; }, get pending() { return queue.length > 0; }, paused: false,
      getVoices: allVoices, speak(u) { queue.push(u); next(); },
      cancel() { queue.length = 0; if (speaking) { TTS.stop().catch(() => {}); if (current) fire(current, 'end'); speaking = false; current = null; } },
      pause: noop, resume: noop, onvoiceschanged: null, addEventListener: noop, removeEventListener: noop,
    };
    try { Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => synth }); } catch (_) { window.speechSynthesis = synth; }
    window.SpeechSynthesisUtterance = Utter;
    setTimeout(() => { try { synth.onvoiceschanged && synth.onvoiceschanged(new Event('voiceschanged')); } catch (_) {} }, 50);
  }
  if (STT) {
    class Rec extends EventTarget {
      constructor() { super(); this.lang = 'en-US'; this.interimResults = false; this.maxAlternatives = 1; this.continuous = false; this._on = false; }
      _fire(type, extra) { const ev = Object.assign(new Event(type), extra || {}); try { this['on' + type] && this['on' + type](ev); } catch (_) {} this.dispatchEvent(ev); }
      async start() {
        if (this._on) return; this._on = true;
        try {
          const p = await STT.checkPermissions(); if (p.speechRecognition !== 'granted') { const q = await STT.requestPermissions(); if (q.speechRecognition !== 'granted') throw new Error('not-allowed'); }
          this._fire('start'); this._fire('audiostart');
          const res = await STT.start({ language: this.lang || 'en-US', maxResults: Math.max(1, this.maxAlternatives || 1), partialResults: false, popup: false });
          const alts = ((res && res.matches) || []).map((t, i) => ({ transcript: t, confidence: i === 0 ? 0.9 : 0.5 }));
          if (alts.length) {
            const result = Object.assign(alts.slice(), { isFinal: true, length: alts.length, item: (i) => alts[i] });
            const results = Object.assign([result], { length: 1, item: () => result });
            this._fire('result', { results, resultIndex: 0 });
          } else this._fire('nomatch');
        } catch (e) { this._fire('error', { error: /not-allowed|denied/i.test(String(e && e.message || e)) ? 'not-allowed' : 'no-speech', message: String(e && e.message || e) }); }
        this._on = false; this._fire('audioend'); this._fire('end');
      }
      stop() { STT.stop().catch(() => {}); }
      abort() { STT.stop().catch(() => {}); }
    }
    window.SpeechRecognition = Rec; window.webkitSpeechRecognition = Rec;
  }

  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (/^https?:/i.test(href) && !href.startsWith(location.origin)) { e.preventDefault(); host ? host.openExternal(href) : window.open(href, '_blank'); }
  }, true);

  (function keyBanner() {
    const AISTUDIO = 'https://aistudio.google.com/apikey';
    const path = String(location.pathname || '');
    let cfg = null;
    if (/\/vip\.html$/.test(path)) {
      const q = new URLSearchParams(location.search);
      cfg = (q.get('teacher') === '1' || q.get('mode') === 'teacher')
        ? { name: Lx('inpage.common.gap_giao_vien'), desc: Lx('inpage.common.tro_chuyen_voi_co_lily_theo') }
        : { name: Lx('inpage.common.luyen_thi_ielts_sat'), desc: Lx('inpage.common.tao_de_cham_bai_va_chua') };
    } else if (/\/exam\.html$/.test(path)) cfg = { name: Lx('inpage.common.luyen_thi_ielts_sat'), desc: Lx('inpage.common.tao_de_cham_bai_va_chua_2') };
    else if (/\/career_english\.html$/.test(path)) cfg = { name: Lx('inpage.common.career_english'), desc: Lx('inpage.common.career_english_desc'), compact: true };
    else if (/\/grammar\.html$/.test(path)) cfg = { name: Lx('inpage.common.ngu_phap'), desc: Lx('inpage.common.bai_hoc_luyen_tap_va_on'), compact: true, closable: true };
    else if (/\/voice\.html$/.test(path)) cfg = { name: Lx('inpage.common.hoi_thoai_live'), desc: Lx('inpage.common.hoi_thoai_live_can_key_de') };
    else if (/\/translator\.html$/.test(path)) cfg = { name: Lx('inpage.common.phien_dich_live'), desc: Lx('inpage.common.phien_dich_live_can_key_de'), compact: true };
    else if (/\/hoc_homnay\.html$/.test(path)) cfg = { name: Lx('inpage.common.bai_hoc_ai'), desc: Lx('inpage.common.tao_bai_moi_bang_ai_can'), compact: true };
    else if (/\/taobai\.html$/.test(path)) cfg = { name: Lx('inpage.common.xuong_tao_bai'), desc: Lx('inpage.common.xuong_tao_bai_dung_ai_de') };
    else if (/\/vocab6000\/(index\.html)?$/.test(path)) cfg = { name: Lx('inpage.common.hoc_6000_tu'), desc: Lx('inpage.common.hoc_tu_on_tap_va_mindmap'), compact: true, closable: true };
    if (!cfg || typeof document === 'undefined') return;
    const keys = window.AppWebView.keys;
    const DISMISS = 'app_keyban_hide';
    try { if (cfg.closable && sessionStorage.getItem(DISMISS) === '1') return; } catch (_) {}

    const css = document.createElement('style');
    css.textContent = [
      '.app-keyban{all:initial;display:block;box-sizing:border-box;width:auto;max-height:70vh;overflow:auto;flex:none;margin:10px 12px 12px;padding:14px;border-radius:18px;font:14.5px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#3b2a05;background:#fff6e0;border:1px solid #f3c66a;box-shadow:0 6px 18px rgba(0,0,0,.08);position:relative;z-index:5}',
      'main>.app-keyban{margin:0 0 14px}',
      '.app-keyban :is(div,span,b,details,summary,ol,li){all:revert;box-sizing:border-box}',
      '.app-keyban .kb-h{display:flex;gap:12px;align-items:flex-start}',
      '.app-keyban .kb-i{flex:none;width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-size:20px;background:rgba(245,158,11,.22)}',
      '.app-keyban .kb-t{flex:1;min-width:0}',
      '.app-keyban .kb-t b{display:block;font-size:15.5px;line-height:1.3;font-weight:800}',
      '.app-keyban .kb-t span{display:block;margin-top:3px;font-size:13.5px;line-height:1.45;color:#6b5317}',
      '.app-keyban .kb-x{all:unset;flex:none;cursor:pointer;width:32px;height:32px;display:grid;place-items:center;border-radius:10px;font-size:18px;color:inherit;opacity:.7}',
      '.app-keyban details{margin-top:10px}',
      '.app-keyban summary{cursor:pointer;font-weight:800;font-size:13.5px;color:#a15c00;list-style:revert;padding:2px 0}',
      '.app-keyban ol{margin:6px 0 0;padding:0 0 0 22px}',
      '.app-keyban li{margin:3px 0;font-size:14px;line-height:1.5}',
      '.app-keyban li b{font-weight:800}',
      '.app-keyban .kb-a{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}',
      '.app-keyban .kb-a button{all:unset;box-sizing:border-box;flex:1 1 150px;min-height:42px;padding:9px 12px;border-radius:12px;text-align:center;font:700 14.5px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;white-space:normal}',
      '.app-keyban .kb-a .p{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff}',
      '.app-keyban .kb-a .s{background:#fff;color:#3730a3;border:1px solid #d9dcf5}',
      '.app-keyban .kb-g{all:unset;display:block;margin-top:8px;padding:6px 0;cursor:pointer;font-weight:700;font-size:13.5px;color:#4338ca}',
      '.app-keyban.ok{background:#e8f7ee;border-color:#8fd3a8;color:#0f3d22}.app-keyban.ok .kb-t span{color:#2d5c40}.app-keyban.ok .kb-i{background:rgba(22,163,74,.18)}',
      '.app-keyban.dk{color:#fde9b8;background:linear-gradient(160deg,rgba(245,158,11,.20),rgba(23,27,47,.96) 75%);border-color:rgba(251,191,36,.45);box-shadow:0 8px 22px rgba(0,0,0,.35)}',
      '.app-keyban.dk .kb-t span{color:#e9d6a6}.app-keyban.dk summary{color:#fbbf24}.app-keyban.dk .kb-a .s{background:rgba(255,255,255,.08);color:#fff;border-color:rgba(255,255,255,.18)}.app-keyban.dk .kb-g{color:#a5b4fc}',
      '.app-keyban.dk.ok{background:linear-gradient(160deg,rgba(34,197,94,.22),rgba(23,27,47,.96) 75%);border-color:rgba(74,222,128,.45);color:#dcfce7}.app-keyban.dk.ok .kb-t span{color:#bbf7d0}',
      'html[data-theme=dark] .app-keyban.auto{color:#fde9b8;background:#2b2210;border-color:rgba(251,191,36,.45)}html[data-theme=dark] .app-keyban.auto .kb-t span{color:#e9d6a6}html[data-theme=dark] .app-keyban.auto summary{color:#fbbf24}html[data-theme=dark] .app-keyban.auto .kb-a .s{background:rgba(255,255,255,.08);color:#fff;border-color:rgba(255,255,255,.18)}html[data-theme=dark] .app-keyban.auto .kb-g{color:#a5b4fc}html[data-theme=dark] .app-keyban.auto.ok{background:#12301e;border-color:rgba(74,222,128,.45);color:#dcfce7}html[data-theme=dark] .app-keyban.auto.ok .kb-t span{color:#bbf7d0}',
    ].join('\n');
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
    let box = null; let mode = '';
    const here = () => location.pathname + location.search + location.hash;
    function html() {
      return Lx('inpage.html.chua_co_api_key_cach_lay', { desc: esc(cfg.desc), text: cfg.closable ? Lx('inpage.html.text') : '', open: cfg.compact ? '' : ' open', name: esc(cfg.name) });
    }
    function okHtml() {
      return Lx('inpage.ok_html.da_co_api_key_tai_lai', { name: esc(cfg.name) });
    }
    function onClick(e) {
      const b = e.target && e.target.closest && e.target.closest('[data-k]'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const k = b.dataset.k;
      if (k === 'enter') { if (!window.AppWebView.openKeys(cfg.name)) location.href = '/webapp/api-key.html?back=' + encodeURIComponent(here()) + '&from=' + encodeURIComponent(cfg.name); }
      else if (k === 'studio') { if (host) host.openExternal(AISTUDIO); else window.open(AISTUDIO, '_blank'); }
      else if (k === 'guide') { try { window.parent.AppGuide('key'); } catch (_) { location.href = '/webapp/api-key.html?back=' + encodeURIComponent(here()) + '&from=' + encodeURIComponent(cfg.name); } }
      else if (k === 'reload') location.reload();
      else if (k === 'x') { try { sessionStorage.setItem(DISMISS, '1'); } catch (_) {} if (box) box.remove(); box = null; mode = 'off'; }
    }
    function mount() {
      if (!box || mode === 'off' || !document.body) return;
      if (box.isConnected) return;
      const target = document.querySelector('body > main') || document.body;
      target.insertBefore(box, target.firstChild);
    }
    function render() {
      if (mode === 'off') return;
      const has = keys.has();
      if (has && !box) return;
      const want = has ? 'ok' : 'need';
      if (!box) {
        if (!css.isConnected) (document.head || document.documentElement).appendChild(css);
        box = document.createElement('section');
        box.className = 'app-keyban auto';
        box.setAttribute('role', 'region'); box.setAttribute('aria-label', Lx('inpage.render.chua_co_api_key'));
        box.addEventListener('click', onClick);
      }
      if (want !== mode) { mode = want; box.classList.toggle('ok', has); box.innerHTML = has ? okHtml() : html(); }
      mount();
    }
    const start = () => {
      render();
      new MutationObserver(() => { if (box && mode !== 'off' && !box.isConnected) mount(); }).observe(document.body, { childList: true });
      window.addEventListener('storage', render);
      window.addEventListener('focus', () => setTimeout(render, 150));
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') render(); });
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  })();

  (function cloudflareHelpButtons() {
    if (!host || !host.cloudflareHelp) return;
    const RX = /Cloudflare/i, NEED = /(chưa|cần thêm|thiếu|token|Account ID)/i;
    const css = document.createElement('style');
    css.textContent = '.app-cfhelp{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 4px;width:100%;box-sizing:border-box;flex:1 0 100%}.app-cfhelp button{flex:1 1 150px;min-width:0;min-height:42px;white-space:normal;line-height:1.3;border-radius:12px;border:0;font:600 14.5px system-ui,sans-serif;cursor:pointer;padding:9px 12px}.app-cfhelp .g{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff}.app-cfhelp .s{background:#eceffa;color:#1f2547}@media (prefers-color-scheme:dark){.app-cfhelp .s{background:#262b45;color:#dfe2ff}}';
    const scan = () => {
      if (!document.body) return;
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const seen = new Set();
      while (w.nextNode()) {
        const t = w.currentNode.nodeValue;
        if (!t || !RX.test(t) || !NEED.test(t)) continue;
        const el = w.currentNode.parentElement && w.currentNode.parentElement.closest('div,li,p,section,span');
        if (!el || seen.has(el) || el.closest('.app-cfhelp') || el.closest('button,script,style,textarea')) continue;
        seen.add(el);
        const box = el.closest('li,.step,.status,.heroEmpty,.banner,.card,div') || el;
        if (box.querySelector(':scope > .app-cfhelp') || (box.nextElementSibling && box.nextElementSibling.classList.contains('app-cfhelp'))) continue;
        if (!css.isConnected) document.head.appendChild(css);
        const bar = document.createElement('div'); bar.className = 'app-cfhelp';
        bar.innerHTML = Lx('inpage.scan.cach_bat_anh_minh_hoa_nhap');
        bar.children[0].onclick = (e) => { e.preventDefault(); e.stopPropagation(); host.cloudflareHelp('guide'); };
        bar.children[1].onclick = (e) => { e.preventDefault(); e.stopPropagation(); host.cloudflareHelp('settings'); };
        try { const cs = getComputedStyle(box); if (/flex/.test(cs.display) && !/column/.test(cs.flexDirection)) box.style.flexWrap = 'wrap'; } catch (_) {}
        box.appendChild(bar);
      }
    };
    let t = null;
    const kick = () => { clearTimeout(t); t = setTimeout(scan, 250); };
    const start = () => { scan(); new MutationObserver(kick).observe(document.body, { childList: true, subtree: true, characterData: true }); };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  })();
})();
