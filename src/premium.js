'use strict';
(function () {
  const Lx = (k, v) => window.AppI18n.t(k, v);
  Lx.map = (o) => window.AppI18n.lazy(o);
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const APP_ID = 'vn.englishcoach.aitutor';
  const DAY = 86400000;
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
  };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const vnd = (n) => Lx('premium.vnd.d', { vn: window.AppI18n.fmt.number(Math.round(Number(n) || 0)) });
  const ic = (id, cls) => `<svg class="ic${cls ? ' ' + cls : ''}"><use href="#${id}"/></svg>`;
  const toast = (t, ms) => { try { window.AppHost && window.AppHost.toast ? window.AppHost.toast(t, ms) : null; } catch (_) {} };

  const CFG = { freeLimit: 0, freeInterp: 0, cycleDays: 30, entitlement: 'pro', rcKey: '', freeSessionMin: 4, freeTeacherMin: 4, freeInterpMin: 4, lockExam: true, quotaUrl: '', quotaKey: '' };
  const freeMin = (feature) => Math.max(0, Number(feature === 'teacher' ? CFG.freeTeacherMin : feature === 'interp' ? CFG.freeInterpMin : CFG.freeSessionMin) || 0);
  const limitOf = (feature) => Math.max(0, Number(feature === 'interp' ? CFG.freeInterp : CFG.freeLimit) || 0);
  const unlimited = (feature) => limitOf(feature) === 0;
  const allUnlimited = () => unlimited('teacher') && unlimited('voice') && unlimited('interp');
  const emptyUsed = () => ({ teacher: 0, voice: 0, interp: 0 });
  const FEATURES = Lx.map({
    teacher: { name: '@@premium.features.tro_chuyen_voi_giao_vien', short: '@@premium.features.giao_vien', icon: 'i-mic' },
    voice: { name: '@@premium.features.hoi_thoai_live', short: '@@premium.features.hoi_thoai_live', icon: 'i-wave' },
    interp: { name: '@@premium.features.phien_dich_live', short: '@@premium.features.phien_dich_live', icon: 'i-globe' },
  });
  const LOCKED = Lx.map({
    exam: { name: '@@premium.locked.luyen_thi_ielts_sat', short: '@@premium.locked.luyen_thi', icon: 'i-cap' },
    career_english: { name: '@@premium.locked.career_english', short: '@@premium.locked.career_english_short', icon: 'i-people' },
  });
  const CHANNEL_FEATURE = { teacher_live: 'teacher', voice_live: 'voice' };
  const CAREER = 'career_english';
  const PLANS = Lx.map([
    { id: 'm12', months: 12, name: '@@premium.plans.12_thang', tag: '@@premium.plans.thanh_thao', price: 599000, rcPackage: '$rc_annual', badge: '@@premium.plans.tiet_kiem_nhat',
      goal: '@@premium.plans.ca_nam_luyen_noi_deu_dan' },
    { id: 'm3', months: 3, name: '@@premium.plans.3_thang', tag: '@@premium.plans.tang_toc', price: 199000, rcPackage: '$rc_three_month',
      goal: '@@premium.plans.mot_khoa_ngan_de_tu_tin' },
    { id: 'life', months: 0, lifetime: true, name: '@@premium.plans.tron_doi', tag: '@@premium.plans.mot_lan_duy_nhat', price: 1490000, rcPackage: '$rc_lifetime',
      goal: '@@premium.plans.tron_doi_goal' },
  ]);
  const PRODUCT_NAMES = Lx.map({ monthly: '@@premium.product_names.1_thang', three_month: '@@premium.product_names.3_thang', six_month: '@@premium.product_names.6_thang', yearly: '@@premium.product_names.12_thang', annual: '@@premium.product_names.12_thang', lifetime: '@@premium.product_names.tron_doi', pro_lifetime: '@@premium.product_names.tron_doi', dev: '@@premium.product_names.thu_nghiem' });
  function planLabel(id, lifetime) {
    const k = String(id || '').split(':')[0].toLowerCase();
    if (PRODUCT_NAMES[k]) return 'PRO ' + PRODUCT_NAMES[k];
    if (lifetime) return 'PRO ' + PRODUCT_NAMES.lifetime;
    return k ? 'PRO' : '';
  }
  function fmtWhen(ms) {
    const d = new Date(ms);
    const date = window.AppI18n.fmt.date(d);
    return ms - Date.now() < 2 * 86400000 ? window.AppI18n.fmt.time(d) + ' ' + date : date;
  }
  function statusLine(st) {
    if (st.lifetime) return Lx('premium.status_line.tron_doi');
    if (!st.expires) return Lx('premium.status_line.khong_gioi_han_thoi_gian');
    const w = fmtWhen(st.expires);
    if (st.trial) return (st.willRenew ? Lx('premium.status_line.dung_thu_mien_phi_den_sau', { w: w }) : Lx('premium.status_line.dung_thu_mien_phi_den_da', { w: w }));
    return (st.willRenew ? Lx('premium.status_line.tu_gia_han_luc') + ' ' : Lx('premium.status_line.het_han_luc') + ' ') + w;
  }
  const benefits = () => [
    ['i-shield', Lx('premium.benefits.khong_quang_cao'), Lx('premium.benefits.khong_banner_khong_quang_cao_xen')],
    ...(CFG.lockExam ? [['i-cap', Lx('premium.benefits.luyen_thi_ielts_sat'), Lx('premium.benefits.chi_danh_cho_pro_thi_thu')]] : []),
    ['i-mic', Lx('premium.benefits.goi_giong_noi_voi_co_lily'), Lx('premium.benefits.116_chu_de_64_chu_diem')],
    ['i-wave', Lx('premium.benefits.hoi_thoai_live_khong_gioi_han'), Lx('premium.benefits.noi_truc_tiep_ai_tra_loi')],
    ['i-globe', Lx('premium.benefits.phien_dich_live_khong_gioi_han'), Lx('premium.benefits.dich_giong_noi_hai_chieu_phu')],
    ['i-brain', Lx('premium.benefits.giao_vien_nho_diem_yeu_cua'), Lx('premium.benefits.loi_hay_lap_duoc_ghi_lai')],
    ['i-people', Lx('premium.benefits.career_english'), Lx('premium.benefits.career_english_sub')],
  ];

  const LIMIT_MSG = { teacher: 'premium.wall.het_luot_teacher', voice: 'premium.wall.het_luot_voice', interp: 'premium.wall.het_luot_interp' };
  const MAX_REFUNDS = 3;
  const TRUST_DAYS = 3;
  const OFFLINE_GRACE = 2 * DAY;
  const TRUSTED_SRC = ['refresh', 'purchase', 'restore', 'listener'];
  let state = Object.assign({ active: false, plan: '', expires: 0, willRenew: false, trial: false, lifetime: false, manageUrl: '', source: '', checkedAt: 0 }, LS.get('app_pro_state_v1', {}));
  let quota = Object.assign({ start: 0, used: emptyUsed(), refunds: 0, lastSeen: 0 }, LS.get('app_pro_quota_v1', {}));
  quota.used = (quota.used && typeof quota.used === 'object') ? Object.assign(emptyUsed(), quota.used) : emptyUsed();
  let skew = 0;
  let ready = false;
  let expiryTimer = 0;
  let lastRecheck = 0;
  const sessions = new Map();
  const listeners = new Set();
  const saveQuota = () => { LS.set('app_pro_quota_v1', quota); if (window.AppPersist) window.AppPersist.saveQuota(); };
  const saveState = () => LS.set('app_pro_state_v1', state);
  const cycleMs = () => Math.max(1, Number(CFG.cycleDays) || 30) * DAY;
  function clock() {
    const n = Date.now() + skew;
    if (Quota.synced()) { quota.lastSeen = n; return n; }
    if (n > (quota.lastSeen || 0)) { quota.lastSeen = n; return n; }
    return quota.lastSeen;
  }
  function rollCycle() {
    const now = clock();
    if (quota.start && now - quota.start >= cycleMs()) { quota = { start: 0, used: emptyUsed(), refunds: 0, lastSeen: quota.lastSeen, syncedAt: quota.syncedAt || 0 }; saveQuota(); }
  }
  function isPro() {
    if (!state.active) return false;
    if (state.expires && state.expires <= clock()) return false;
    if (isNative) {
      if (!CFG.rcKey || !TRUSTED_SRC.includes(state.source)) return false;
      if (Math.abs(Date.now() - (state.checkedAt || 0)) > TRUST_DAYS * DAY) return false;
    }
    return true;
  }
  function quotaOf(feature) {
    const mins = freeMin(feature);
    if (unlimited(feature)) return { feature, used: 0, limit: 0, left: Infinity, unlimited: true, mins, resetAt: 0 };
    rollCycle();
    const limit = limitOf(feature);
    const used = Math.min(limit, Number(quota.used[feature]) || 0);
    return { feature, used, limit, left: Math.max(0, limit - used), unlimited: false, mins, resetAt: quota.start ? quota.start + cycleMs() : 0 };
  }
  function daysLeft(ts) { return ts ? Math.max(1, Math.ceil((ts - clock()) / DAY)) : 0; }
  function resetText(q) { return q.resetAt ? Lx('premium.reset_text.lam_moi_sau_ngay', { reset_at: daysLeft(q.resetAt) }) : (Number(CFG.cycleDays) === 30 ? Lx('premium.reset_text.lam_moi_moi_thang') : Lx('premium.reset_text.lam_moi_moi_ngay', { cycle_days: CFG.cycleDays })); }
  function isLocked(feature) { return ((feature === 'exam' && !!CFG.lockExam) || feature === CAREER) && !isPro(); }
  function emit() {
    try { if (window.Ads && window.Ads.setPremium && window.Ads.premium !== isPro()) window.Ads.setPremium(isPro()); } catch (_) {}
    scheduleExpiry();
    paintBadges();
    listeners.forEach((f) => { try { f(api.status()); } catch (_) {} });
  }
  function scheduleExpiry() {
    clearTimeout(expiryTimer); expiryTimer = 0;
    if (!state.active || !state.expires) return;
    const left = state.expires - clock();
    if (left <= 0) return;
    expiryTimer = setTimeout(onExpiry, Math.min(2147483000, left + 1500));
  }
  async function onExpiry() {
    expiryTimer = 0;
    if (state.active && state.expires && state.expires > clock()) { scheduleExpiry(); return; }
    try { if (Billing.ready) await Billing.refresh(); } catch (_) {}
    emit();
  }
  function recheck() {
    emit();
    if (Date.now() - lastRecheck < 5000) return;
    lastRecheck = Date.now();
    if (Billing.ready) Billing.refresh(); else Billing.init().catch(() => {});
  }
  function consume(feature, sessionId) {
    if (unlimited(feature)) {
      if (sessionId) sessions.set(String(sessionId), feature);
      const m = freeMin(feature);
      if (m) toast(Lx('premium.consume.buoi_mien_phi_khong_gioi_han', { name: FEATURES[feature].short, mins: m }), 3200);
      emit();
      return;
    }
    rollCycle();
    if (!quota.start) quota.start = clock();
    quota.used[feature] = (Number(quota.used[feature]) || 0) + 1; saveQuota();
    if (sessionId) sessions.set(String(sessionId), feature);
    const q = quotaOf(feature);
    const name = FEATURES[feature].short;
    const mins = freeMin(feature);
    const tail = mins ? ` ${Lx('premium.consume.buoi_mien_phi_toi_da_phut', { mins: mins })}` : '';
    if (!q.left) toast(Lx('premium.consume.day_la_luot_mien_phi_cuoi', { name: name, used: q.used, limit: q.limit, tail: tail }), 4500);
    else if (q.left <= 3) toast(Lx('premium.consume.con_luot_mien_phi_thang_nay', { name: name, left: q.left, limit: q.limit, q: resetText(q), tail: tail }), 4000);
    else toast(Lx('premium.consume.dung_luot_mien_phi_cua_thang', { name: name, used: q.used, limit: q.limit, tail: tail }), 2800);
    emit();
  }
  const TICKET_KEY = 'app_pro_tickets_v1';
  const TICKET_FEATURES = { teacher: 1, voice: 1 };
  const TICKET_RESTORE_MS = 10 * 60 * 1000;
  const Tickets = {
    list: [],
    load() {
      const raw = LS.get(TICKET_KEY, []);
      const old = Date.now() - 14 * DAY;
      this.list = (Array.isArray(raw) ? raw : []).filter((t) => t && TICKET_FEATURES[t.f] && t.id && ['ready', 'reserved', 'used'].includes(t.state) && !(t.state === 'used' && (t.usedAt || 0) < old));
      this.list.forEach((t) => { if (t.state === 'reserved') { t.state = 'ready'; delete t.reservedAt; } });
      this.save();
    },
    save() { LS.set(TICKET_KEY, this.list.slice(-40)); },
    find(id) { return this.list.find((t) => t.id === id) || null; },
    available(feature) { return this.list.filter((t) => t.f === feature && t.state === 'ready').length; },
    grant(feature, token) {
      if (!TICKET_FEATURES[feature] || !(window.Ads && window.Ads.redeem && window.Ads.redeem(token))) return null;
      const have = this.list.find((t) => t.f === feature && t.state === 'ready');
      if (have) return have;
      const t = { id: 'tk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), f: feature, at: Date.now(), state: 'ready', src: 'admob_rewarded', ad: String(token) };
      this.list.push(t); this.save(); emit();
      return t;
    },
    reserve(feature) {
      const t = this.list.find((x) => x.f === feature && x.state === 'ready');
      if (!t) return '';
      t.state = 'reserved'; t.reservedAt = Date.now(); this.save();
      return t.id;
    },
    commit(id, sessionId) {
      const t = this.find(id); if (!t || t.state !== 'reserved') return;
      t.state = 'used'; t.usedAt = Date.now(); t.session = String(sessionId); delete t.reservedAt; this.save(); emit();
    },
    release(id) {
      const t = this.find(id); if (!t || t.state !== 'reserved') return;
      t.state = 'ready'; delete t.reservedAt; this.save(); emit();
    },
    restore(sessionId) {
      const t = this.list.find((x) => x.state === 'used' && x.session === String(sessionId) && Date.now() - (x.usedAt || 0) < TICKET_RESTORE_MS);
      if (!t) return false;
      t.state = 'ready'; delete t.session; delete t.usedAt; this.save(); emit();
      return true;
    },
  };
  Tickets.load();
  function ticketRequired(feature) { return !!TICKET_FEATURES[feature] && !isPro() && !!(window.Ads && window.Ads.rewardSupported && window.Ads.rewardSupported()); }
  function refund(sessionId) {
    const f = sessions.get(String(sessionId)); if (!f) return false;
    sessions.delete(String(sessionId));
    if (unlimited(f) || (quota.refunds || 0) >= MAX_REFUNDS) return false;
    quota.used[f] = Math.max(0, (Number(quota.used[f]) || 0) - 1); quota.refunds = (quota.refunds || 0) + 1; saveQuota();
    toast(Lx('premium.refund.buoi_vua_roi_chua_dien_ra', { short: FEATURES[f].short }), 3000);
    emit();
    return true;
  }

  const Quota = {
    dev: '', weak: false, last: null, lastAt: 0, inflight: null,
    pending: LS.get('app_pro_pending_v1', []),
    enabled() { return !!CFG.quotaUrl; },
    synced() { return !!(this.lastAt && Math.abs(Date.now() - this.lastAt) < 10 * 60000); },
    recentlySynced() { return !!(quota.syncedAt && Math.abs(Date.now() - quota.syncedAt) < OFFLINE_GRACE); },
    savePending() { LS.set('app_pro_pending_v1', this.pending.slice(-50)); },
    async sha256(text) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    },
    async deviceId() {
      if (this.dev) return this.dev;
      let raw = '';
      try {
        if (isNative && Cap.isPluginAvailable && Cap.isPluginAvailable('DeviceIdentity')) {
          const P = (Cap.Plugins && Cap.Plugins.DeviceIdentity) || Cap.registerPlugin('DeviceIdentity');
          raw = String(((await P.getId()) || {}).id || '');
        }
      } catch (_) {}
      if (!raw) {
        raw = LS.get('app_pro_devid_v1', '');
        if (!raw) { raw = 'web-' + (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); LS.set('app_pro_devid_v1', raw); }
        this.weak = true;
      }
      this.dev = await this.sha256('eat-pro-v1|' + APP_ID + '|' + raw);
      return this.dev;
    },
    async post(body, timeoutMs) {
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = ctl ? setTimeout(() => ctl.abort(), timeoutMs || 6000) : 0;
      try {
        const r = await fetch(CFG.quotaUrl + '/v1/quota', {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-app-key': CFG.quotaKey || '' },
          body: JSON.stringify(Object.assign({ device: await this.deviceId() }, body)), signal: ctl ? ctl.signal : undefined,
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { const e = new Error(d.error || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        return d;
      } finally { if (t) clearTimeout(t); }
    },
    apply(r) {
      if (!r || !r.used || !Number.isFinite(Number(r.now))) return;
      skew = Number(r.now) - Date.now();
      const pend = (f) => this.pending.filter((x) => x.action === 'consume' && x.feature === f).length;
      quota.start = Number(r.cycleStart) || 0;
      quota.used = { teacher: (Number(r.used.teacher) || 0) + pend('teacher'), voice: (Number(r.used.voice) || 0) + pend('voice'), interp: (Number(r.used.interp) || 0) + pend('interp') };
      if (quota.used.teacher || quota.used.voice || quota.used.interp) { if (!quota.start) quota.start = Number(r.now); }
      quota.refunds = Math.max(0, MAX_REFUNDS - (Number(r.refundsLeft) >= 0 ? Number(r.refundsLeft) : MAX_REFUNDS));
      quota.lastSeen = Number(r.now);
      quota.syncedAt = Date.now();
      this.last = r; this.lastAt = Date.now(); saveQuota();
      emit();
    },
    async flush() {
      if (!this.pending.length) return;
      const rest = [];
      for (const job of this.pending) {
        try { this.apply(await this.post(job)); } catch (e) { if (!(e.status >= 400 && e.status < 500)) rest.push(job); }
      }
      this.pending = rest; this.savePending();
    },
    async status(force) {
      if (!this.enabled()) return null;
      if (!force && this.last && Date.now() - this.lastAt < 30000) return this.last;
      if (this.inflight) return this.inflight;
      this.inflight = (async () => {
        try { await this.flush(); const r = await this.post({ action: 'status' }, 4000); this.apply(r); return r; }
        finally { this.inflight = null; }
      })();
      return this.inflight;
    },
    async send(job) {
      if (!this.enabled()) return null;
      try { const r = await this.post(job); this.apply(r); return r; }
      catch (e) { if (!(e.status >= 400 && e.status < 500)) { this.pending.push(Object.assign({ at: Date.now() }, job)); this.savePending(); } return null; }
    },
  };

  const SessionTimer = {
    cur: null,
    start(session, feature) {
      const mins = freeMin(feature);
      if (!mins || isPro()) return;
      this.stop();
      const endAt = Date.now() + mins * 60000;
      const cur = { session: String(session), feature, mins, endAt, warned: false, fired: false, timers: [] };
      this.cur = cur;
      const warnIn = endAt - 60000 - Date.now();
      if (warnIn > 0) cur.timers.push(setTimeout(() => this.warn(cur), warnIn));
      cur.timers.push(setTimeout(() => this.fire(cur), endAt - Date.now()));
    },
    warn(cur) {
      if (this.cur !== cur || cur.warned || isPro()) return;
      cur.warned = true;
      toast(Lx('premium.session_timer.con_1_phut_cua_buoi_mien', { mins: cur.mins }), 4500);
    },
    fire(cur) {
      if (this.cur !== cur || cur.fired) return;
      if (isPro()) { this.stop(); return; }
      cur.fired = true;
      try { const f = document.getElementById('waFrame'); if (f && f.contentWindow) f.contentWindow.postMessage({ type: 'app-pro-timeup', session: cur.session }, '*'); } catch (_) {}
      toast(Lx('premium.session_timer.buoi_mien_phi_da_du_phut', { mins: cur.mins }), 5000);
      setTimeout(() => api.openPaywall({ feature: cur.feature, reason: 'time' }), 2500);
      cur.timers.push(setTimeout(() => {
        if (this.cur === cur) { this.stop(); try { window.AppHost.closeWebApp(); } catch (_) {} }
      }, 20000));
    },
    check() { const c = this.cur; if (!c) return; if (!c.warned && Date.now() >= c.endAt - 60000 && Date.now() < c.endAt) this.warn(c); if (Date.now() >= c.endAt) this.fire(c); },
    stop(session) {
      const c = this.cur; if (!c) return;
      if (session && String(session) !== c.session) return;
      c.timers.forEach(clearTimeout); this.cur = null;
    },
  };

  const Billing = {
    P: null, ready: false, loading: false, error: '', offeringsLoaded: false,
    available() { try { return !!(isNative && Cap.isPluginAvailable && Cap.isPluginAvailable('Purchases')); } catch (_) { return false; } },
    async init() {
      if (this.ready || this.loading || !CFG.rcKey || !this.available()) return this.ready;
      this.loading = true;
      try {
        this.P = (Cap.Plugins && Cap.Plugins.Purchases) || Cap.registerPlugin('Purchases');
        await this.P.configure({ apiKey: CFG.rcKey });
        this.ready = true;
        try { await this.P.addCustomerInfoUpdateListener((ci) => applyCustomerInfo(ci && (ci.customerInfo || ci), 'listener')); } catch (_) {}
        await this.refresh();
        this.loadOfferings();
      } catch (e) { this.error = String((e && e.message) || e); }
      this.loading = false;
      return this.ready;
    },
    async refresh() {
      if (!this.ready) return;
      try { const r = await this.P.getCustomerInfo(); applyCustomerInfo(r && (r.customerInfo || r), 'refresh'); } catch (e) { this.error = String((e && e.message) || e); }
    },
    async loadOfferings() {
      if (!this.ready) return;
      try {
        const o = await this.P.getOfferings();
        const cur = (o && (o.current || (o.all && Object.values(o.all)[0]))) || null;
        const pk = (cur && cur.availablePackages) || [];
        for (const p of PLANS) p.store = pk.find((x) => x && x.identifier === p.rcPackage) || (p.lifetime ? pk.find((x) => x && String(x.packageType || '').toUpperCase() === 'LIFETIME') : null) || null;
        this.offeringsLoaded = true;
        if (Wall.open) Wall.render();
      } catch (e) { this.error = String((e && e.message) || e); }
    },
    async buy(plan) {
      if (!this.ready) throw new Error('not-ready');
      if (!plan.store) { await this.loadOfferings(); if (!plan.store) throw new Error(Lx('premium.billing.goi_nay_chua_duoc_mo_tren')); }
      const r = await this.P.purchasePackage({ aPackage: plan.store });
      applyCustomerInfo(r && (r.customerInfo || r), 'purchase');
    },
    async restore() {
      if (!this.ready) throw new Error('not-ready');
      const r = await this.P.restorePurchases();
      applyCustomerInfo(r && (r.customerInfo || r), 'restore');
    },
  };
  function applyCustomerInfo(ci, source) {
    if (!ci) return;
    const act = (ci.entitlements && ci.entitlements.active) || {};
    const e = act[CFG.entitlement] || null;
    const was = isPro();
    const active = !!(e && e.isActive !== false);
    state = {
      active, plan: (e && e.productIdentifier) || '',
      expires: e && e.expirationDate ? (Date.parse(e.expirationDate) || 0) : 0, willRenew: !!(e && e.willRenew),
      trial: /trial/i.test(String((e && e.periodType) || '')),
      lifetime: active && !(e && e.expirationDate),
      manageUrl: ci.managementURL || '', source: source || 'play', checkedAt: Date.now(),
    };
    saveState();
    if (!was && isPro()) toast(Lx('premium.apply_customer_info.da_mo_khoa_pro_giao_vien'), 4600);
    emit();
  }
  const isCancel = (e) => !!(e && (e.userCancelled || String(e.code) === '1' || /cancel/i.test(String(e.message || e))));

  const SETUP = /^\/api\/vip\/teacher\/live\/setup\/?(\?|$)/;
  const TR_START = /^\/api\/vip\/translator\/start\/?(\?|$)/;
  const END = /^\/api\/vip\/(teacher\/live|translator)\/end\/?(\?|$)/;
  const parse = (t) => { try { return JSON.parse(t || '{}') || {}; } catch (_) { return {}; } };
  const bodyText = (req) => (req.bodyText != null ? String(req.bodyText) : req.bodyBytes ? new TextDecoder().decode(req.bodyBytes) : '');
  function json402(feature) {
    const q = quotaOf(feature);
    const msg = Lx('premium.json402.ban_da_dung_het_luot_mien', { limit: q.limit, limit2: q.limit, name: FEATURES[feature].name, q: resetText(q) });
    return { status: 402, headers: { 'content-type': 'application/json; charset=utf-8' }, body: new TextEncoder().encode(JSON.stringify({ ok: false, pro_required: true, feature, message: msg })) };
  }
  function jsonReward(feature) {
    const msg = Lx('rw.need_video', { name: FEATURES[feature].name });
    return { status: 403, headers: { 'content-type': 'application/json; charset=utf-8' }, body: new TextEncoder().encode(JSON.stringify({ ok: false, reward_required: true, feature, message: msg })) };
  }
  function careerApi(url) {
    let p = String(url || '').split('#')[0].split('?')[0];
    for (let i = 0; i < 3; i++) { try { const d = decodeURIComponent(p); if (d === p) break; p = d; } catch (_) { break; } }
    return p.replace(/\\/g, '/').toLowerCase().split('/').some((seg) => /^career[-_]english(\.html)?$/.test(seg.trim()));
  }
  function jsonCareerLocked() {
    const msg = Lx('premium.json402.career_english', { name: LOCKED.career_english.name });
    return { status: 402, headers: { 'content-type': 'application/json; charset=utf-8' }, body: new TextEncoder().encode(JSON.stringify({ ok: false, pro_required: true, feature: CAREER, message: msg })) };
  }
  function jsonUnverified() {
    const msg = Lx('premium.json_unverified.chua_kiem_tra_duoc_luot_mien');
    toast(msg, 5000);
    return { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' }, body: new TextEncoder().encode(JSON.stringify({ ok: false, pro_unverified: true, message: msg })) };
  }
  async function beforeApi(req, ctx) {
    const url = String(req.url || ''), method = String(req.method || 'GET').toUpperCase();
    if (careerApi(url) && !isPro()) {
      setTimeout(() => api.openPaywall({ feature: CAREER, reason: 'locked', source: 'career_api' }), 50);
      return jsonCareerLocked();
    }
    if (method !== 'POST') return null;
    const feature = SETUP.test(url) ? (CHANNEL_FEATURE[parse(bodyText(req)).channel] || 'teacher') : TR_START.test(url) ? 'interp' : '';
    if (feature) {
      if (isPro()) return null;
      if (Quota.enabled() && !unlimited(feature)) {
        try { await Quota.status(true); } catch (_) {}
        if (!Quota.synced() && !Quota.recentlySynced()) return jsonUnverified();
      }
      if (quotaOf(feature).left > 0) {
        if (ticketRequired(feature)) {
          const id = Tickets.reserve(feature);
          if (!id) return jsonReward(feature);
          ctx.ticket = id;
        }
        ctx.proFeature = feature; return null;
      }
      setTimeout(() => api.openPaywall({ feature, reason: 'limit' }), 50);
      return json402(feature);
    }
    if (END.test(url)) {
      const b = parse(bodyText(req));
      const sid = b.session_id ? String(b.session_id) : '';
      if (sid) SessionTimer.stop(sid);
      if (sid && sessions.has(sid) && !(Number(b.learner_turns) > 0) && Number(b.duration_sec) < 60) {
        Tickets.restore(sid);
        if (refund(sid)) Quota.send({ action: 'refund', session: sid, learner_turns: Number(b.learner_turns) || 0, duration_sec: Number(b.duration_sec) || 0 });
      } else if (sid) sessions.delete(sid);
    }
    return null;
  }
  function afterApi(req, res, ctx) {
    if (!ctx || !ctx.proFeature || ctx.settled) return;
    ctx.settled = true;
    let d = {};
    if (res && res.status === 200) { try { d = JSON.parse(new TextDecoder().decode(res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body || []))); } catch (_) {} }
    if (!(res && res.status === 200 && d && d.ok !== false && d.session_id)) { if (ctx.ticket) Tickets.release(ctx.ticket); return; }
    if (ctx.ticket) Tickets.commit(ctx.ticket, d.session_id);
    consume(ctx.proFeature, d.session_id);
    if (!unlimited(ctx.proFeature)) Quota.send({ action: 'consume', feature: ctx.proFeature, session: String(d.session_id) });
    SessionTimer.start(d.session_id, ctx.proFeature);
  }

  function badgeText(feature) {
    if (feature === CAREER) return isPro() ? { cls: 'on', html: `${ic('i-crown', 'xs')}PRO` } : { cls: 'out', html: Lx('premium.badge_text.chi_danh_cho_pro', { xs: ic('i-lock', 'xs') }) };
    if (feature === 'exam') {
      if (!CFG.lockExam) return null;
      return isPro() ? { cls: 'on', html: `${ic('i-crown', 'xs')}PRO` } : { cls: 'out', html: Lx('premium.badge_text.chi_danh_cho_pro', { xs: ic('i-lock', 'xs') }) };
    }
    if (isPro()) return { cls: 'on', html: `${ic('i-crown', 'xs')}PRO` };
    const q = quotaOf(feature);
    if (q.unlimited) return q.mins ? { cls: '', html: Lx('premium.badge_text.mien_phi_phut', { xs: ic('i-crown', 'xs'), mins: q.mins }) } : null;
    return q.left ? { cls: '', html: Lx('premium.badge_text.con_luot_mien_phi', { xs: ic('i-crown', 'xs'), left: q.left }) } : { cls: 'out', html: Lx('premium.badge_text.het_luot_mo_pro', { xs: ic('i-lock', 'xs') }) };
  }
  function paintBadges() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-pro-badge]').forEach((el) => {
      const b = badgeText(el.dataset.proBadge);
      if (!b) { el.hidden = true; return; }
      el.className = 'pro-badge ' + b.cls; el.innerHTML = b.html; el.hidden = false;
    });
    document.querySelectorAll('[data-pro-strip]').forEach((el) => {
      if (isPro()) { el.hidden = true; return; }
      const t = quotaOf('teacher'), v = quotaOf('voice'), i = quotaOf('interp');
      const any = t.left || v.left || i.left;
      el.hidden = false; el.classList.toggle('out', !any);
      const sub = allUnlimited() ? Lx('premium.paint_badges.pro_khong_qc', { mo_khoa_luyen_thi_ielts_sat: CFG.lockExam ? Lx('premium.paint_badges.mo_khoa_luyen_thi_ielts_sat') : '' }) : any ? Lx('premium.paint_badges.giao_vien_hoi_thoai_live_phien', { mo_khoa_luyen_thi_ielts_sat: CFG.lockExam ? Lx('premium.paint_badges.mo_khoa_luyen_thi_ielts_sat') : '' }) : Lx('premium.paint_badges.ban_da_dung_het_luot_mien');
      el.innerHTML = `<span class="ps-ico">${ic('i-crown')}</span><span class="ps-tx">${Lx('premium.paint_badges.nang_cap_pro')}<small>${sub}</small></span><span class="ps-go">${Lx('premium.paint_badges.xem_goi')}</span>`;
    });
  }

  const Wall = {
    open: false, el: null, sel: 'm12', ctx: {}, busy: false,
    priceOf(p) {
      const prod = p.store && p.store.product;
      if (prod && Number(prod.price) > 0) return { total: Number(prod.price), text: prod.priceString || vnd(prod.price), currency: prod.currencyCode || 'VND', store: true };
      return { total: p.price, text: vnd(p.price), currency: 'VND', store: false };
    },
    trialOf(p) {
      const prod = p.store && p.store.product;
      if (!prod || p.lifetime) return 0;
      const days = (unit, n) => { n = Number(n) || 0; unit = String(unit || '').toUpperCase(); return unit.startsWith('DAY') ? n : unit.startsWith('WEEK') ? n * 7 : unit.startsWith('MONTH') ? n * 30 : unit.startsWith('YEAR') ? n * 365 : 0; };
      const fp = prod.defaultOption && prod.defaultOption.freePhase;
      if (fp && fp.billingPeriod) return days(fp.billingPeriod.unit, fp.billingPeriod.value);
      const ip = prod.introPrice;
      if (ip && Number(ip.price) === 0) return days(ip.periodUnit, ip.periodNumberOfUnits);
      return 0;
    },
    perMonth(p) {
      const pr = this.priceOf(p); const per = pr.total / p.months;
      if (pr.currency !== 'VND') return Lx('premium.wall.thang', { vn: window.AppI18n.fmt.number(Math.round(per * 100) / 100, { maximumFractionDigits: 2 }), currency: pr.currency });
      return Lx('premium.wall.thang_2', { per: vnd(Math.round(per / 100) * 100) });
    },
    saving(p) {
      const base = PLANS.find((x) => x.months === 3); if (!base || p.lifetime || p.months <= base.months) return 0;
      const b = this.priceOf(base).total, t = this.priceOf(p).total; if (!b || !t) return 0;
      return Math.round((1 - t / (b * p.months / base.months)) * 100);
    },
    ensure() {
      if (this.el) return this.el;
      const el = document.createElement('div'); el.id = 'proWall'; el.className = 'pw'; el.hidden = true;
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'pwTitle');
      document.body.appendChild(el); this.el = el;
      el.addEventListener('click', (e) => this.onClick(e));
      return el;
    },
    show(ctx) {
      this.ctx = ctx || {}; this.ensure(); this.open = true; this.el.hidden = false;
      try { if (window.Ads) window.Ads.block('paywall', true); } catch (_) {}
      this.render(); this.el.querySelector('.pw-scroll').scrollTop = 0;
      Billing.init().then(() => { if (Billing.ready && !Billing.offeringsLoaded) Billing.loadOfferings(); });
    },
    close() {
      if (!this.el) return; this.open = false; this.el.hidden = true; this.el.innerHTML = '';
      try { if (window.Ads) window.Ads.block('paywall', false); } catch (_) {}
    },
    meter(feature) {
      if (unlimited(feature)) return '';
      const q = quotaOf(feature), pct = q.limit ? Math.round(q.used / q.limit * 100) : 100;
      return `<div class="pw-meter${q.left ? '' : ' out'}"><div class="pm-top"><span>${ic(FEATURES[feature].icon, 'sm')}${esc(FEATURES[feature].name)}</span><b>${q.left ? Lx('premium.wall.da_dung', { used: q.used, limit: q.limit }) : Lx('premium.wall.het', { limit: q.limit, limit2: q.limit })}</b></div><i class="pm-bar"><i style="width:${pct}%"></i></i></div>`;
    },
    render() {
      if (!this.el) return;
      const sc = this.el.querySelector('.pw-scroll'); const keepTop = sc ? sc.scrollTop : 0;
      this.paint();
      const sc2 = this.el.querySelector('.pw-scroll'); if (sc2) sc2.scrollTop = keepTop;
    },
    paint() {
      const pro = isPro();
      const f = this.ctx.feature && FEATURES[this.ctx.feature] ? this.ctx.feature : '';
      const exam = this.ctx.feature === 'exam';
      const career = this.ctx.feature === CAREER;
      const head = this.ctx.reason === 'limit' && f
        ? `<div class="pw-alert">${Lx(LIMIT_MSG[f], { sm: ic('i-lock', 'sm'), limit: limitOf(f) })}</div>`
        : this.ctx.reason === 'time' ? `<div class="pw-alert">${Lx('premium.wall.het_thoi_gian', { sm: ic('i-lock', 'sm') })}</div>`
        : exam ? `<div class="pw-alert">${Lx('premium.wall.chi_danh_cho_goi_pro_khong', { sm: ic('i-lock', 'sm'), name: esc(LOCKED.exam.name) })}</div>`
        : career ? `<div class="pw-alert">${Lx('premium.wall.chi_danh_cho_goi_pro_khong', { sm: ic('i-lock', 'sm'), name: esc(LOCKED.career_english.name) })}</div>` : '';
      const top = `<button class="pw-x" type="button" data-pw="close" aria-label="${Lx('premium.wall.dong')}">${ic('i-close')}</button>
        <section class="pw-hero">
          <span class="pw-kicker">${ic('i-crown', 'sm')}ENGLISH AI TUTOR PRO</span>
          <h1 id="pwTitle">${pro ? Lx('premium.wall.ban_dang_dung_pro') : exam ? Lx('premium.wall.luyen_thi_ielts_sat_danh_rieng') : career ? Lx('premium.wall.career_english_title') : Lx('premium.wall.noi_tieng_anh_moi_ngay_voi')}</h1>
          <p>${pro ? Lx('premium.wall.cam_on_ban_da_dong_hanh') : exam ? Lx('premium.wall.thi_thu_ielts_4_ky_nang') : career ? Lx('premium.wall.career_english_sub') : Lx('premium.wall.mo_khoa_tron_ven_goi_giong', { va_luyen_thi_ielts_sat: CFG.lockExam ? ' ' + Lx('premium.wall.va_luyen_thi_ielts_sat') : '.' })}</p>
          ${head}
          ${pro ? '' : allUnlimited() ? `<div class="pw-meters"><small>${Lx('premium.wall.ban_mien_phi_khong_gioi_han', { mins: freeMin('teacher'), luyen_thi_ielts_sat_chi_danh: CFG.lockExam ? Lx('premium.wall.luyen_thi_ielts_sat_chi_danh') : '' })}</small></div>` : `<div class="pw-meters">${this.meter('teacher')}${this.meter('voice')}${this.meter('interp')}<small>${Lx('premium.wall.ban_mien_phi_moi_thang_luot', { teacher: limitOf('teacher'), voice: limitOf('voice'), interp: limitOf('interp'), teacher2: freeMin('teacher') ? Lx('premium.wall.moi_buoi_giao_vien_toi_da', { teacher: freeMin('teacher') }) : '', voice2: freeMin('voice') ? Lx('premium.wall.moi_buoi_hoi_thoai_live_toi', { voice: freeMin('voice') }) : '', luyen_thi_ielts_sat_chi_danh: CFG.lockExam ? Lx('premium.wall.luyen_thi_ielts_sat_chi_danh') : '', teacher3: esc(resetText(quotaOf('teacher'))) })}</small></div>`}
        </section>
        <ul class="pw-benefits">${benefits().map(([i, t, s]) => `<li><span class="pb-ico">${ic(i)}</span><span><b>${esc(t)}</b><small>${esc(s)}</small></span></li>`).join('')}</ul>`;
      if (pro) {
        const life = PLANS.find((p) => p.lifetime);
        const upgrade = life && !state.lifetime ? `<section class="pw-card pw-life-up"><b>${esc(Lx('premium.wall.nang_cap_tron_doi'))}</b>
            <small>${esc(life.goal)}</small><small>${esc(Lx('premium.wall.huy_thue_bao_sau_khi_mua'))}</small>
            <button class="pw-cta" type="button" data-pw="buy-life"${this.busy ? ' disabled' : ''}>${this.busy ? Lx('premium.wall.dang_mo_google_play') : esc(Lx('premium.wall.mua_tron_doi', { text: this.priceOf(life).text }))}</button></section>` : '';
        this.el.innerHTML = `<div class="pw-scroll">${top}
          <section class="pw-card pw-status">${Lx('premium.wall.pro_dang_hoat_dong', { sm: ic('i-check', 'sm') })}
            <small>${state.plan || state.lifetime ? Lx('premium.wall.goi', { plan: esc(planLabel(state.plan, state.lifetime)) }) : ''}${esc(statusLine(state))}</small></section>
          ${upgrade}
          <div class="pw-links"><button type="button" data-pw="manage">${Lx('premium.wall.quan_ly_goi_tren_google_play')}</button><button type="button" data-pw="restore">${Lx('premium.wall.khoi_phuc_giao_dich')}</button></div>
          </div><footer class="pw-foot"><button class="pw-cta" type="button" data-pw="close">${Lx('premium.wall.tiep_tuc_hoc')}</button></footer>`;
        return;
      }
      const plans = PLANS.map((p) => {
        const pr = this.priceOf(p), sv = this.saving(p), tr = this.trialOf(p), on = p.id === this.sel;
        const notes = p.lifetime ? '' : p.months === 12 && sv ? `<small>${esc(Lx('premium.wall.tiet_kiem_so_voi_3_thang', { n: sv }))}</small>` : `<small>${esc(Lx('premium.wall.tu_gia_han_huy_google_play'))}</small>`;
        return `<button type="button" class="pw-plan${on ? ' on' : ''}${p.lifetime ? ' life' : ''}" role="radio" aria-checked="${on}" data-plan="${p.id}">
          ${p.badge ? `<span class="pp-badge">${esc(p.badge)}${sv ? ' · −' + sv + '%' : ''}</span>` : ''}
          <span class="pp-radio" aria-hidden="true"></span>
          <span class="pp-main"><b>${esc(p.name)} <em>· ${esc(p.tag)}</em></b><small>${esc(p.goal)}</small>${notes}${tr ? `<small class="pp-trial">${Lx('premium.wall.ngay_dung_thu_mien_phi', { tr: tr })}</small>` : ''}</span>
          <span class="pp-price"><b>${esc(pr.text)}</b><small>${p.lifetime ? esc(Lx('premium.wall.mot_lan')) : esc(this.perMonth(p))}</small></span></button>`;
      }).join('');
      const cur = PLANS.find((p) => p.id === this.sel) || PLANS[0];
      const cpr = this.priceOf(cur), ctr = this.trialOf(cur);
      const every = cur.months === 12 ? Lx('premium.wall.moi_nam') : Lx('premium.wall.moi_thang_2', { months: cur.months });
      const cta = cur.lifetime ? Lx('premium.wall.mua_tron_doi', { text: cpr.text }) : ctr ? Lx('premium.wall.dung_thu_ngay_mien_phi', { ctr: ctr }) : Lx('premium.wall.dang_ky', { name: cur.name, text: cpr.text });
      const legal = cur.lifetime ? Lx('premium.wall.legal_tron_doi', { text: cpr.text })
        : ctr ? Lx('premium.wall.mien_phi_ngay_sau_do_tu', { ctr: ctr, text: cpr.text, every: every })
        : Lx('premium.wall.tu_dong_gia_han_cho_toi', { text: cpr.text, every: every });
      const yes = '✓';
      const free = (f) => (unlimited(f) ? (freeMin(f) ? Lx('premium.wall.khong_gioi_han_x_phut', { m: freeMin(f) }) : Lx('premium.wall.khong_gioi_han_theo_app')) : freeMin(f) ? Lx('premium.wall.luot_x_phut', { n: limitOf(f), m: freeMin(f) }) : Lx('premium.wall.so_luot', { n: limitOf(f) }));
      const unl = Lx('premium.wall.khong_gioi_han_thoi_gian_goi');
      const full = Lx('premium.wall.day_du');
      const rows = [[Lx('premium.wall.hoc_6000_tu'), yes, yes], [Lx('premium.wall.ngu_phap'), yes, yes], [Lx('premium.wall.bai_hoc_ai'), yes, yes], [Lx('premium.wall.luyen_nghe_noi_viet'), yes, yes],
        [Lx('premium.wall.tro_chuyen_voi_giao_vien_co'), free('teacher'), unl], [Lx('premium.wall.hoi_thoai_live'), free('voice'), unl], [Lx('premium.wall.phien_dich_live'), free('interp'), unl],
        [Lx('premium.wall.trinh_do_a1_c2'), full, full],
        [Lx('premium.wall.luyen_thi_ielts_sat'), CFG.lockExam ? Lx('premium.wall.khoa') : Lx('premium.wall.mo'), Lx('premium.wall.mo')],
        [Lx('premium.wall.career_english'), Lx('premium.wall.khoa'), Lx('premium.wall.mo')],
        [Lx('premium.wall.quang_cao'), Lx('premium.wall.co'), Lx('premium.wall.khong')],
        [Lx('premium.wall.tinh_nang_moi_sap_co'), Lx('premium.wall.khong'), yes]];
      this.el.innerHTML = `<div class="pw-scroll">${top}
        <h2 class="pw-h">${Lx('premium.wall.chon_lo_trinh_cua_ban')}</h2>
        <div class="pw-plans" role="radiogroup" aria-label="${Lx('premium.wall.chon_goi_pro')}">${plans}</div>
        <table class="pw-table"><thead><tr><th></th><th>${Lx('premium.wall.mien_phi')}</th><th>PRO</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td><b>${esc(r[2])}</b></td></tr>`).join('')}</tbody></table>
        <p class="pw-note">${esc(Lx('premium.wall.can_api_key_rieng'))}</p>
        <details class="pw-faq"><summary>${Lx('premium.wall.pro_co_thay_cho_api_key')}</summary><p>${Lx('premium.wall.khong_tri_tue_nhan_tao_van')}</p></details>
        <details class="pw-faq"><summary>${Lx('premium.wall.huy_goi_the_nao')}</summary><p>${Lx('premium.wall.mo_google_play_anh_dai_dien')}</p></details>
        <details class="pw-faq"><summary>${Lx('premium.wall.doi_dien_thoai_co_mat_pro')}</summary><p>${Lx('premium.wall.khong_dang_nhap_cung_tai_khoan')}</p></details>
        <div class="pw-links"><button type="button" data-pw="restore">${Lx('premium.wall.khoi_phuc_giao_dich')}</button><button type="button" data-pw="privacy">${Lx('premium.wall.quyen_rieng_tu')}</button></div>
        </div>
        <footer class="pw-foot">
          <button class="pw-cta" type="button" data-pw="buy"${this.busy ? ' disabled' : ''}>${this.busy ? Lx('premium.wall.dang_mo_google_play') : esc(cta)}</button>
          <small class="pw-legal">${esc(legal)}</small>
          <small class="pw-trust">${Lx('premium.wall.thanh_toan_an_toan_qua_google', { xs: ic('i-lock', 'xs') })}</small>
        </footer>`;
    },
    async onClick(e) {
      const plan = e.target.closest('[data-plan]');
      if (plan) { this.sel = plan.dataset.plan; this.render(); return; }
      const b = e.target.closest('[data-pw]'); if (!b) return;
      const a = b.dataset.pw;
      if (a === 'close') this.close();
      else if (a === 'privacy') { this.close(); try { window.AppHost.openWebApp('privacy.html', Lx('premium.wall.chinh_sach_quyen_rieng_tu')); } catch (_) {} }
      else if (a === 'manage') api.manage();
      else if (a === 'restore') {
        await Billing.init();
        if (!Billing.ready) { notReady(); return; }
        try { await Billing.restore(); toast(isPro() ? Lx('premium.wall.da_khoi_phuc_pro') : Lx('premium.wall.khong_tim_thay_goi_pro_nao'), 3200); this.render(); }
        catch (err) { toast(Lx('premium.wall.chua_khoi_phuc_duoc', { err: String((err && err.message) || err).slice(0, 120) }), 3600); }
      } else if (a === 'buy' || a === 'buy-life') {
        if (this.busy) return;
        const p = a === 'buy-life' ? PLANS.find((x) => x.lifetime) : PLANS.find((x) => x.id === this.sel); if (!p) return;
        await Billing.init();
        if (!Billing.ready) { notReady(); return; }
        this.busy = true; this.render();
        try { await Billing.buy(p); if (isPro() && (!p.lifetime || state.lifetime)) { this.busy = false; this.render(); return; } }
        catch (err) { if (!isCancel(err)) toast(Lx('premium.wall.chua_hoan_tat_thanh_toan', { err: String((err && err.message) || err).slice(0, 140) }), 4200); }
        this.busy = false; this.render();
      }
    },
  };
  function notReady() {
    toast(isNative ? Lx('premium.not_ready.thanh_toan_qua_google_play_se') : Lx('premium.not_ready.thanh_toan_chi_co_trong_app'), 4200);
  }

  const api = {
    FEATURES, LOCKED, PLANS,
    get config() { return Object.assign({}, CFG, { rcKey: CFG.rcKey ? '(set)' : '', quotaKey: CFG.quotaKey ? '(set)' : '' }); },
    syncNow() { return Quota.status(true); },
    isPro, isLocked, quota: quotaOf, beforeApi, afterApi, paintBadges, recheck,
    tickets: {
      required: ticketRequired,
      available: (feature) => Tickets.available(String(feature || '')),
      grant: (feature, token) => !!Tickets.grant(String(feature || ''), token),
    },
    get ready() { return ready; },
    requirePro(feature, ctx) { if (!isLocked(feature)) return true; api.openPaywall(Object.assign({ feature, reason: 'locked' }, ctx || {})); return false; },
    status() { return { pro: isPro(), plan: state.plan, planName: planLabel(state.plan, state.lifetime), trial: !!state.trial, lifetime: !!(isPro() && state.lifetime), statusText: isPro() ? statusLine(state) : '', expires: state.expires, willRenew: state.willRenew, billing: Billing.ready, server: Quota.enabled(), serverSyncedAt: Quota.lastAt, pending: Quota.pending.length, weakDevice: Quota.weak, sessionMin: Number(CFG.freeSessionMin) || 0, refundsLeft: Math.max(0, MAX_REFUNDS - (quota.refunds || 0)), teacher: quotaOf('teacher'), voice: quotaOf('voice'), interp: quotaOf('interp'), examLocked: isLocked('exam'), careerLocked: isLocked(CAREER), cycleDays: Number(CFG.cycleDays) || 30 }; },
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
    openPaywall(ctx) { Wall.show(ctx || {}); },
    closePaywall() { Wall.close(); },
    get paywallOpen() { return Wall.open; },
    manage() {
      const url = state.manageUrl || `https://play.google.com/store/account/subscriptions?package=${APP_ID}`;
      try { window.AppHost.openExternal(url); } catch (_) { try { window.open(url, '_blank'); } catch (__) {} }
    },
    async refresh() { await Billing.init(); await Billing.refresh(); emit(); return api.status(); },
    devGrant(days) {
      if (isNative) return false;
      state = { active: days !== 0, plan: 'dev', expires: days ? Date.now() + days * DAY : 0, willRenew: false, lifetime: days == null, manageUrl: '', source: 'dev', checkedAt: Date.now() };
      if (days === 0) state.active = false;
      saveState(); emit(); return true;
    },
    adoptQuota(q) {
      if (!q || typeof q !== 'object' || !q.used || typeof q.used !== 'object') return false;
      const start = Number(q.start) || 0;
      if (!start || clock() - start >= cycleMs()) return false;
      const used = emptyUsed();
      for (const f of Object.keys(used)) used[f] = Math.max(Number(quota.used[f]) || 0, Number(q.used[f]) || 0);
      quota.used = used;
      quota.start = quota.start && quota.start < start ? quota.start : start;
      quota.refunds = Math.max(Number(quota.refunds) || 0, Number(q.refunds) || 0);
      quota.lastSeen = Math.max(Number(quota.lastSeen) || 0, Number(q.lastSeen) || 0);
      saveQuota(); emit();
      return true;
    },
    devResetQuota() { if (isNative) return false; quota = { start: 0, used: emptyUsed(), refunds: 0, lastSeen: quota.lastSeen, syncedAt: quota.syncedAt || 0 }; saveQuota(); emit(); return true; },
  };
  window.AppPro = api;

  async function init() {
    try {
      const r = await fetch('app.config.json?v=__BUILD__');
      const c = r.ok ? await r.json() : {};
      const p = (c && c.pro) || {};
      if (p.rcKey) CFG.rcKey = String(p.rcKey);
      if (p.entitlement) CFG.entitlement = String(p.entitlement);
      if (Number(p.freeLimit) >= 0 && p.freeLimit !== '' && p.freeLimit != null) CFG.freeLimit = Number(p.freeLimit);
      if (Number(p.freeInterp) >= 0 && p.freeInterp !== '' && p.freeInterp != null) CFG.freeInterp = Number(p.freeInterp);
      if (p.freeInterpMin != null && p.freeInterpMin !== '' && Number(p.freeInterpMin) >= 0) CFG.freeInterpMin = Number(p.freeInterpMin);
      if (p.lockExam != null && p.lockExam !== '') CFG.lockExam = !(p.lockExam === false || /^(0|false|no|off)$/i.test(String(p.lockExam)));
      if (Number(p.cycleDays) > 0) CFG.cycleDays = Number(p.cycleDays);
      if (p.freeSessionMin != null && p.freeSessionMin !== '' && Number(p.freeSessionMin) >= 0) CFG.freeSessionMin = Number(p.freeSessionMin);
      if (p.freeTeacherMin != null && p.freeTeacherMin !== '' && Number(p.freeTeacherMin) >= 0) CFG.freeTeacherMin = Number(p.freeTeacherMin);
      if (p.quotaUrl && /^https:\/\//.test(String(p.quotaUrl))) CFG.quotaUrl = String(p.quotaUrl).replace(/\/+$/, '');
      if (p.quotaKey) CFG.quotaKey = String(p.quotaKey);
    } catch (_) {}
    if (state.active && state.expires && state.expires < clock()) { state.active = false; saveState(); }
    if (isNative && state.active && state.source === 'dev') { state.active = false; saveState(); }
    ready = true;
    emit();
    Billing.init().catch(() => {});
    if (Quota.enabled()) Quota.status(true).catch(() => {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { saveQuota(); return; }
    recheck();
    SessionTimer.check();
    if (Quota.enabled()) Quota.status(false).catch(() => {});
  });
})();
