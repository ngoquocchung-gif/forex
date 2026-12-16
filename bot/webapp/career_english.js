(function () {
  'use strict';
  const EX = window.EX, PX = window.PX;
  if (!EX || !PX) return;
  const esc = EX.esc, view = PX.view;
  const Lx = (k, v) => window.AppI18n.t(k, v);
  const Hx = (k, v) => esc(Lx(k, v));
  const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const CONTEXTS = ['internal', 'partners', 'clients', 'international'];
  const VARIANTS = ['american', 'british', 'international'];
  const SKILLS = ['vocabulary', 'grammar', 'listening', 'speaking', 'reading', 'writing'];
  const MINUTES = [10, 20, 30, 45, 60];
  const CRITERIA = ['vocab', 'grammar', 'listening', 'fluency', 'pronunciation', 'writing', 'communication', 'register', 'task'];
  const CE = window.CE = { S: { home: null, catalog: null, draft: null, catL10n: {}, catAsked: {} }, Lx, Hx, LEVELS, CRITERIA };
  const S = CE.S;

  function mkErr(code, msg, status) { const e = new Error(msg || code); e.code = code; e.userMessage = msg || ''; e.status = status || 0; return e; }

  CE.api = async function (method, path, body) {
    let r;
    try {
      r = await fetch('/api/career-english' + path, { method, headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-App-Session': EX.session }, body: body == null ? undefined : JSON.stringify(body) });
    } catch (_) { throw mkErr('network', Lx('wp.net'), 0); }
    let j = null; try { j = await r.json(); } catch (_) { j = null; }
    if (j && j.pro_required) { const e = mkErr('pro_required', j.message || '', r.status); e.proRequired = true; throw e; }
    if (!r.ok || !j || j.ok === false) throw mkErr((j && j.error) || 'http', (j && j.message) || Lx('wp.error'), r.status);
    return j.data;
  };

  CE.proState = function () {
    const P = window.AppWebView && window.AppWebView.pro;
    if (!P || typeof P.available !== 'function' || !P.available()) return 'unknown';
    return P.locked('career_english') ? 'locked' : 'ok';
  };
  CE.paywall = function () {
    try { if (window.AppWebView && window.AppWebView.pro && window.AppWebView.pro.openPaywall({ feature: 'career_english', reason: 'locked', source: 'career_page' })) return; } catch (_) {}
    EX.toast(Lx('ce.lock.title'), 'err');
  };
  CE.locked = function () {
    PX.busyOn = false; PX.backFn = null;
    PX.screen('locked', Lx('ce.title'), '');
    const b = EX.$('exBack'); if (b) b.hidden = true;
    view.innerHTML = '<section class="ce-lock"><span class="ce-lock-ic" aria-hidden="true">🔒</span><span class="ce-pro">PRO</span><h2>' + Hx('ce.lock.title') + '</h2><p>' + Hx('ce.lock.text') + '</p>' +
      '<ul><li>' + Hx('ce.lock.b1') + '</li><li>' + Hx('ce.lock.b2') + '</li><li>' + Hx('ce.lock.b3') + '</li></ul>' +
      '<button class="ex-btn pri wide" data-up>' + Hx('ce.lock.cta') + '</button></section>';
    view.querySelector('[data-up]').onclick = CE.paywall;
  };
  CE.fail = function (e, retry, back, backLabel) {
    if (e && e.proRequired) { CE.locked(); return; }
    PX.fail(e, retry, backLabel || Lx('ce.back_home'), back || home);
  };
  CE.loading = function (text) { view.innerHTML = '<div class="ex-load sm"><div class="ex-spin" aria-hidden="true"></div><span>' + esc(text || Lx('ce.loading')) + '</span></div>'; };

  CE.indName = function (id, fallback) { const k = 'ce.ind.' + id; return window.AppI18n.has && window.AppI18n.has(k) ? Lx(k) : (fallback || id); };
  CE.pct = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  CE.bar = (p, cls) => '<span class="ex-bar ' + (cls || '') + '"><i style="width:' + CE.pct(p) + '%"></i></span>';
  CE.level = (c) => esc(c.cefr_now) + ' → ' + esc(c.cefr_target);
  CE.teacherId = function () {
    try { const t = window.AppWebView && window.AppWebView.teacher && window.AppWebView.teacher.get(); return t && t.id === 'leo' ? 'leo' : 'lily'; } catch (_) { return 'lily'; }
  };
  CE.chips = function (name, items, current, label, multi) {
    return '<div class="chips ce-chips" role="' + (multi ? 'group' : 'radiogroup') + '" data-chips="' + name + '">' + items.map((v) => {
      const on = multi ? (current || []).indexOf(v) >= 0 : current === v;
      return '<button type="button" role="' + (multi ? 'checkbox' : 'radio') + '" aria-checked="' + on + '" class="' + (on ? 'on' : '') + '" data-v="' + esc(v) + '">' + esc(label(v)) + '</button>';
    }).join('') + '</div>';
  };
  CE.bindChips = function (root, name, onPick, multi) {
    const wrap = root.querySelector('[data-chips="' + name + '"]'); if (!wrap) return;
    wrap.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        if (multi) { b.classList.toggle('on'); b.setAttribute('aria-checked', b.classList.contains('on')); onPick(Array.from(wrap.querySelectorAll('button.on')).map((x) => x.dataset.v)); return; }
        wrap.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
        onPick(b.dataset.v);
      };
    });
  };
  CE.critLabel = (c) => Lx('ce.crit.' + c);
  CE.errCard = function (e) {
    return '<div class="ce-err"><div class="ce-err-l"><s>' + esc(e.said) + '</s><b>' + esc(e.fix) + '</b></div><p>' + esc(e.why) + '</p>' +
      (e.drill ? '<p class="ce-drill"><span>' + Hx('ce.drill') + '</span> ' + esc(e.drill) + '</p>' : '') + '</div>';
  };
  CE.gradeCard = function (r) {
    const rows = CRITERIA.filter((c) => r.scores && r.scores[c] != null).map((c) => '<div class="ce-crit"><span>' + esc(CE.critLabel(c)) + '</span>' + CE.bar(r.scores[c] * 10, PX.cls10(r.scores[c])) + '<b>' + PX.num(r.scores[c]) + '</b></div>').join('');
    const list = (title, arr, cls) => (arr && arr.length ? '<div class="ce-lst ' + cls + '"><b>' + Hx(title) + '</b><ul>' + arr.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>' : '');
    return '<section class="ex-card ce-grade">' +
      '<div class="ce-grade-h"><b>' + Hx('ce.fb.title') + '</b>' + (r.cefr ? '<span class="ce-chip">' + esc(r.cefr) + ' · ' + Hx('ce.fb.estimate') + '</span>' : '') + '</div>' +
      '<p>' + esc(r.summary) + '</p>' + (r.transcript ? '<p class="ce-say"><span>' + Hx('ce.fb.you_said') + '</span> ' + esc(r.transcript) + '</p>' : '') +
      '<div class="ce-crits">' + rows + '</div>' +
      (r.errors && r.errors.length ? '<h3>' + Hx('ce.fb.fix_these') + '</h3>' + r.errors.map(CE.errCard).join('') : '') +
      (r.professional ? '<div class="ce-pro-v"><b>' + Hx('ce.fb.professional') + '</b><p>' + esc(r.professional) + '</p><button class="ex-btn sm ghost" data-say="' + esc(r.professional) + '">🔊 ' + Hx('ce.listen') + '</button></div>' : '') +
      list('ce.fb.variants', r.variants, 'var') + list('ce.fb.strengths', r.strengths, 'ok') + list('ce.fb.met', r.met, 'ok') + list('ce.fb.missed', r.missed, 'bad') +
      (r.next_focus ? '<p class="ce-next"><b>' + Hx('ce.fb.next') + '</b> ' + esc(r.next_focus) + '</p>' : '') +
      '<p class="ce-disc muted small">' + Hx('ce.fb.disclaimer') + '</p></section>';
  };
  CE.bindSay = function (root) {
    root.querySelectorAll('[data-say]').forEach((b) => { b.onclick = () => CE.speak(b.dataset.say); });
  };
  CE.speak = function (text) {
    if (!EX.canSpeak()) { EX.toast(Lx('ce.no_voice'), 'err'); return; }
    EX.speak(String(text || ''), 'en-US');
  };

  async function home() {
    PX.screen('home', Lx('ce.title'), Lx('ce.sub'));
    PX.onBack(() => false);
    CE.loading();
    let h;
    try { h = await CE.api('GET', '/home'); } catch (e) { CE.fail(e, home, () => { try { window.AppWebView.close(); } catch (_) {} }, Lx('ce.close')); return; }
    S.home = h;
    const withCourse = new Set(h.courses.map((c) => c.profile.id));
    const cards = h.courses.map((c) => pathCard(c, c.profile)).concat(h.profiles.filter((p) => !withCourse.has(p.id)).map((p) => pathCard(null, p)));
    view.innerHTML = '<section class="px-hero ce-hero"><div class="px-hero-r"><span class="ce-pro">PRO</span><b>' + Hx('ce.hero.title') + '</b><small>' + Hx('ce.hero.text') + '</small>' +
      '<button class="ex-btn wide ce-cta" data-add>' + Hx(cards.length ? 'ce.add_path' : 'ce.start') + '</button></div></section>' +
      (cards.length ? '<div class="px-sec"><h3>' + Hx('ce.my_paths') + '</h3></div>' + cards.join('') : '<div class="px-empty">' + Hx('ce.empty') + '</div>') +
      '<div class="px-sec"><h3>' + Hx('ce.practice') + '</h3></div>' +
      '<button class="px-link" data-review><span class="li">🃏</span><span class="lt"><b>' + Hx('ce.review.title') + '</b><small>' + (h.due_terms ? Hx('ce.review.due', { n: h.due_terms }) : Hx('ce.review.none')) + '</small></span><span>›</span></button>' +
      '<button class="px-link" data-report><span class="li">📈</span><span class="lt"><b>' + Hx('ce.report.title') + '</b><small>' + Hx('ce.report.sub') + '</small></span><span>›</span></button>' +
      '<p class="ce-disc muted small">' + Hx('ce.disclaimer') + '</p>';
    view.querySelector('[data-add]').onclick = () => industries();
    view.querySelector('[data-review]').onclick = () => review('', 'home');
    view.querySelector('[data-report]').onclick = () => report('', 'home');
    view.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => roadmap(b.dataset.open); });
    view.querySelectorAll('[data-cont]').forEach((b) => { b.onclick = () => (b.dataset.lesson ? CE.openLesson(b.dataset.lesson, b.dataset.cont) : roadmap(b.dataset.cont)); });
    view.querySelectorAll('[data-make]').forEach((b) => { b.onclick = () => makeCourse(b.dataset.make); });
  }
  CE.home = home;

  function pathCard(c, p) {
    const icon = '<span class="ce-ico" aria-hidden="true">' + esc(p.icon || '🧭') + '</span>';
    const sub = esc(CE.indName(p.industry, p.industry_name)) + ' · ' + esc(p.role);
    const head = '<div class="ce-path-h">' + icon + '<div class="ce-path-t"><b>' + esc((c && c.title) || p.role) + '</b><small>' + sub + '</small></div><span class="ce-lv">' + CE.level(p) + '</span></div>';
    if (c && c.status === 'ready') {
      return '<article class="ex-card ce-path">' + head + '<div class="ce-prog">' + CE.bar(c.percent) + '<small>' + Hx('ce.lessons_done', { done: c.done, total: c.total }) + '</small></div>' +
        '<div class="ex-row"><button class="ex-btn pri" data-cont="' + esc(c.id) + '" data-lesson="' + esc(c.next_lesson) + '">' + Hx(c.done ? 'ce.continue' : 'ce.begin') + '</button>' +
        '<button class="ex-btn ghost" data-open="' + esc(c.id) + '">' + Hx('ce.roadmap') + '</button></div></article>';
    }
    const busy = c && c.status === 'generating';
    return '<article class="ex-card ce-path">' + head + '<div class="ex-row"><button class="ex-btn pri" data-make="' + esc(p.id) + '">' + Hx(busy ? 'ce.check_again' : c ? 'ce.retry' : 'ce.create_path') + '</button></div></article>';
  }

  async function industries() {
    PX.screen('industries', Lx('ce.pick.title'), Lx('ce.pick.sub'));
    PX.onBack(() => home());
    if (!S.catalog) {
      CE.loading();
      try { S.catalog = await CE.api('GET', '/catalog'); } catch (e) { CE.fail(e, industries, home); return; }
    }
    const cat = S.catalog;
    let q = '';
    const draw = () => {
      const n = q.trim().toLowerCase();
      const inds = cat.industries.filter((i) => !n || indMatches(i, n));
      const roles = n.length >= 2 ? roleHits(cat, n) : [];
      view.querySelector('#ceGrid').innerHTML = inds.map((i) => '<button class="ce-ind" data-ind="' + esc(i.id) + '"><span class="ce-ind-ic" aria-hidden="true">' + esc(i.icon) + '</span><b>' + esc(CE.indName(i.id, i.name)) + '</b><small>' +
        (i.id === 'custom' ? Hx('ce.pick.custom_sub') : Hx('ce.pick.n_specs', { n: i.specs.length })) + '</small></button>').join('') || '<div class="px-empty">' + Hx('ce.pick.none') + '</div>';
      view.querySelector('#ceHits').innerHTML = roles.length ? '<div class="px-sec"><h3>' + Hx('ce.pick.roles') + '</h3></div>' + roles.map((r) => '<button class="px-link" data-hit="' + esc(r.key) + '"><span class="li">' + esc(r.icon) + '</span><span class="lt"><b>' + esc(r.role) + '</b><small>' + esc(r.path) + '</small></span><span>›</span></button>').join('') : '';
      view.querySelectorAll('[data-ind]').forEach((b) => { b.onclick = () => (b.dataset.ind === 'custom' ? customStart() : specs(b.dataset.ind)); });
      view.querySelectorAll('[data-hit]').forEach((b) => { b.onclick = () => { const [i, s, r] = b.dataset.hit.split('|'); const ind = cat.industries.find((x) => x.id === i); const sp = ind.specs.find((x) => x.id === s); profileStart({ industry: i, spec_id: s, spec: sp.name, role: r }); }; });
    };
    view.innerHTML = '<div class="ce-search"><input type="search" id="ceQ" autocomplete="off" data-i18n-attr="placeholder:ce.pick.search" aria-label="' + Hx('ce.pick.search') + '"></div><div id="ceGrid" class="ce-grid"></div><div id="ceHits"></div>';
    window.AppI18n.apply(view);
    view.querySelector('#ceQ').oninput = (ev) => { q = ev.target.value; draw(); };
    draw();
  }
  function indMatches(i, n) {
    const name = (CE.indName(i.id, i.name) + ' ' + i.name).toLowerCase();
    return name.includes(n) || i.specs.some((s) => s.name.toLowerCase().includes(n) || s.roles.some((r) => r.toLowerCase().includes(n)));
  }
  function roleHits(cat, n) {
    const out = [];
    cat.industries.forEach((i) => i.specs.forEach((s) => s.roles.forEach((r) => {
      if (r.toLowerCase().includes(n) || s.name.toLowerCase().includes(n)) out.push({ key: i.id + '|' + s.id + '|' + r, role: r, path: CE.indName(i.id, i.name) + ' › ' + s.name, icon: i.icon });
    })));
    return out.slice(0, 8);
  }

  async function specs(id) {
    const cat = S.catalog; const ind = cat.industries.find((i) => i.id === id); if (!ind) { industries(); return; }
    PX.screen('specs', CE.indName(ind.id, ind.name), Lx('ce.pick.choose_role'));
    PX.onBack(() => industries());
    const draw = () => {
      const l10n = S.catL10n[id];
      view.innerHTML = (ind.scope ? '<div class="ce-scope">' + Hx('ce.scope.' + ind.scope) + '</div>' : '') +
        ind.specs.map((s, k) => {
          const nm = l10n && l10n.specs && l10n.specs[k] && l10n.specs[k].name ? l10n.specs[k].name : '';
          return '<details class="ex-card fold ce-spec"' + (ind.specs.length === 1 ? ' open' : '') + '><summary>' + esc(s.name) + (nm && nm !== s.name ? '<small>' + esc(nm) + '</small>' : '') + '</summary><div>' +
            s.roles.map((r, j) => {
              const lr = l10n && l10n.specs && l10n.specs[k] && l10n.specs[k].roles && l10n.specs[k].roles[j] ? l10n.specs[k].roles[j] : '';
              return '<button class="px-link" data-role="' + k + '|' + j + '"><span class="lt"><b>' + esc(r) + '</b>' + (lr && lr !== r ? '<small>' + esc(lr) + '</small>' : '') + '</span><span>›</span></button>';
            }).join('') + '</div></details>';
        }).join('');
      view.querySelectorAll('[data-role]').forEach((b) => { b.onclick = () => { const [k, j] = b.dataset.role.split('|').map(Number); const sp = ind.specs[k]; profileStart({ industry: id, spec_id: sp.id, spec: sp.name, role: sp.roles[j] }); }; });
    };
    draw();
    if (S.catAsked[id]) return;
    S.catAsked[id] = true;
    try {
      const got = await CE.api('GET', '/catalog/l10n?industry=' + encodeURIComponent(id));
      if (got.l10n) { S.catL10n[id] = got.l10n; if (PX.cur === 'specs') draw(); return; }
      if (got.lang && got.lang !== 'en') {
        const made = await CE.api('POST', '/catalog/l10n', { industry: id });
        S.catL10n[id] = made.l10n; if (PX.cur === 'specs') draw();
      }
    } catch (e) { if (e && e.proRequired) CE.locked(); }
  }

  function customStart() {
    PX.screen('custom', Lx('ce.custom.title'), '');
    PX.onBack(() => industries());
    view.innerHTML = '<section class="ex-card"><h2>' + Hx('ce.custom.title') + '</h2><p class="muted">' + Hx('ce.custom.text') + '</p>' +
      '<input type="text" class="ce-input" id="ceCustom" maxlength="80" autocomplete="off" data-i18n-attr="placeholder:ce.custom.ph" aria-label="' + Hx('ce.custom.title') + '">' +
      '<button class="ex-btn pri wide" id="ceCustomGo" disabled>' + Hx('ce.next') + '</button></section>';
    window.AppI18n.apply(view);
    const inp = view.querySelector('#ceCustom'), go = view.querySelector('#ceCustomGo');
    inp.oninput = () => { go.disabled = inp.value.trim().length < 2; };
    go.onclick = () => profileStart({ industry: 'custom', custom_title: inp.value.trim(), spec: '', role: inp.value.trim() });
  }

  function profileStart(pick, existing) {
    const d = (S.catalog && S.catalog.defaults) || {};
    S.draft = existing ? Object.assign({}, existing) : Object.assign({ goal: '', cefr_now: d.cefr_now || 'A2', cefr_target: d.cefr_target || 'B1', context: 'internal', variant: 'international',
      daily_minutes: MINUTES.includes(d.daily_minutes) ? d.daily_minutes : 20, skills: [], teacher: CE.teacherId() }, pick);
    profileForm();
  }

  function profileForm() {
    const d = S.draft, editing = !!d.id;
    PX.screen('profile', Lx('ce.profile.title'), '');
    PX.onBack(() => (editing ? roadmap(d.course_id) : (d.industry === 'custom' ? customStart() : specs(d.industry))));
    const ind = S.catalog && S.catalog.industries.find((i) => i.id === d.industry);
    const name = d.industry === 'custom' ? d.custom_title : (CE.indName(d.industry, ind ? ind.name : d.industry_name));
    const lv = (v) => v;
    view.innerHTML = '<section class="ex-card ce-sum"><span class="ce-ico" aria-hidden="true">' + esc(ind ? ind.icon : d.icon || '🧭') + '</span><div><b>' + esc(d.role) + '</b><small>' + esc(name) + (d.spec && d.industry !== 'custom' ? ' › ' + esc(d.spec) : '') + '</small></div></section>' +
      (ind && ind.scope ? '<div class="ce-scope">' + Hx('ce.scope.' + ind.scope) + '</div>' : '') +
      '<div class="ex-card ce-form">' +
      field('ce.profile.goal', '<input type="text" class="ce-input" id="ceGoal" maxlength="200" value="' + esc(d.goal || '') + '" data-i18n-attr="placeholder:ce.profile.goal_ph">') +
      field('ce.profile.now', CE.chips('now', LEVELS, d.cefr_now, lv)) +
      field('ce.profile.target', CE.chips('target', LEVELS, d.cefr_target, lv)) +
      field('ce.profile.context', CE.chips('context', CONTEXTS, d.context, (v) => Lx('ce.ctx.' + v))) +
      field('ce.profile.variant', CE.chips('variant', VARIANTS, d.variant, (v) => Lx('ce.var.' + v))) +
      field('ce.profile.minutes', CE.chips('minutes', MINUTES.map(String), String(d.daily_minutes), (v) => Lx('ce.min', { n: v }))) +
      field('ce.profile.skills', CE.chips('skills', SKILLS, d.skills, (v) => Lx('ce.skill.' + v), true) + '<small class="muted">' + Hx('ce.profile.skills_hint') + '</small>') +
      field('ce.profile.teacher', '<div data-no-swap>' + CE.chips('teacher', ['lily', 'leo'], d.teacher, (v) => (v === 'leo' ? 'Leo' : 'Lily')) + '</div>') +
      (editing ? '<p class="muted small">' + Hx('ce.profile.edit_note') + '</p>' : '') + '</div><div class="ce-actions">' +
      '<button class="ex-btn pri wide" id="ceSave">' + Hx(editing ? 'ce.profile.save' : 'ce.profile.create') + '</button>' +
      (editing ? '' : '<button class="ex-btn ghost wide" id="ceTest">' + Hx('ce.profile.test') + '</button>') +
      (editing ? '<button class="ex-btn ghost wide" id="ceArchive">' + Hx('ce.profile.archive') + '</button>' : '') + '</div>';
    window.AppI18n.apply(view);
    view.querySelector('#ceGoal').oninput = (e) => { d.goal = e.target.value; };
    CE.bindChips(view, 'now', (v) => { d.cefr_now = v; if (LEVELS.indexOf(d.cefr_target) < LEVELS.indexOf(v)) { d.cefr_target = v; profileForm(); } });
    CE.bindChips(view, 'target', (v) => { d.cefr_target = LEVELS.indexOf(v) < LEVELS.indexOf(d.cefr_now) ? d.cefr_now : v; profileForm(); });
    CE.bindChips(view, 'context', (v) => { d.context = v; });
    CE.bindChips(view, 'variant', (v) => { d.variant = v; });
    CE.bindChips(view, 'minutes', (v) => { d.daily_minutes = Number(v); });
    CE.bindChips(view, 'skills', (v) => { d.skills = v; }, true);
    CE.bindChips(view, 'teacher', (v) => { d.teacher = v; });
    view.querySelector('#ceSave').onclick = () => (editing ? saveEdit() : createFlow(false));
    const t = view.querySelector('#ceTest'); if (t) t.onclick = () => createFlow(true);
    const a = view.querySelector('#ceArchive'); if (a) a.onclick = () => archive();
  }
  function field(key, html) { return '<div class="ce-field"><label>' + Hx(key) + '</label>' + html + '</div>'; }
  function payload(d) {
    const out = { goal: d.goal || '', cefr_now: d.cefr_now, cefr_target: d.cefr_target, context: d.context, variant: d.variant, daily_minutes: d.daily_minutes, skills: d.skills || [], teacher: d.teacher };
    return out;
  }

  async function saveEdit() {
    const d = S.draft; const btn = view.querySelector('#ceSave'); btn.disabled = true;
    try { await CE.api('POST', '/profiles/' + encodeURIComponent(d.id), payload(d)); EX.toast(Lx('ce.saved')); roadmap(d.course_id); } catch (e) { btn.disabled = false; if (e.proRequired) CE.locked(); else EX.toast(PX.msg(e), 'err'); }
  }
  function archive() {
    const d = S.draft;
    const box = EX.sheet('<p>' + Hx('ce.profile.archive_text') + '</p><div class="ex-row"><button class="ex-btn danger" data-go>' + Hx('ce.profile.archive_go') + '</button><button class="ex-btn ghost" data-no>' + Hx('ce.cancel') + '</button></div>', { title: Lx('ce.profile.archive') });
    box.querySelector('[data-no]').onclick = () => EX.closeSheet();
    box.querySelector('[data-go]').onclick = async () => {
      EX.closeSheet();
      try { await CE.api('POST', '/profiles/' + encodeURIComponent(d.id) + '/archive', {}); S.home = null; home(); } catch (e) { CE.fail(e, home); }
    };
  }

  async function createFlow(withTest) {
    const d = S.draft;
    const btns = view.querySelectorAll('.ce-actions button'); btns.forEach((b) => { b.disabled = true; });
    let prof;
    try {
      const body = Object.assign(payload(d), { industry: d.industry, spec_id: d.spec_id || '', role: d.role, custom_title: d.custom_title || '' });
      prof = await CE.api('POST', '/profiles', body);
    } catch (e) { btns.forEach((b) => { b.disabled = false; }); if (e.proRequired) CE.locked(); else EX.toast(PX.msg(e), 'err'); return; }
    S.draft = Object.assign({}, S.draft, prof);
    if (withTest) { entryTest(prof.id); return; }
    makeCourse(prof.id);
  }

  async function makeCourse(pid) {
    const b = PX.busy(Lx('ce.busy.path'), [Lx('ce.busy.p1'), Lx('ce.busy.p2'), Lx('ce.busy.p3')], Lx('ce.busy.note'));
    PX.onBack(() => true);
    try {
      const c = await CE.api('POST', '/profiles/' + encodeURIComponent(pid) + '/course', {});
      b.stop();
      if (c.state === 'generating') { EX.toast(Lx('ce.busy.in_progress')); home(); return; }
      S.home = null; roadmap(c.id, c);
    } catch (e) { b.stop(); CE.fail(e, () => makeCourse(pid), home); }
  }

  async function entryTest(pid) {
    const b = PX.busy(Lx('ce.test.busy'), [Lx('ce.test.b1'), Lx('ce.test.b2')], Lx('ce.busy.note'));
    PX.onBack(() => true);
    let t;
    try { t = await CE.api('POST', '/profiles/' + encodeURIComponent(pid) + '/test', {}); b.stop(); } catch (e) { b.stop(); CE.fail(e, () => entryTest(pid), home); return; }
    renderTest(pid, t);
  }

  function qBlock(q, ans) {
    return '<fieldset class="ce-q"><legend>' + esc(q.question) + '</legend>' + q.options.map((o, i) => '<label class="ce-opt"><input type="radio" name="' + esc(q.id) + '" value="' + i + '"' + (ans[q.id] === i ? ' checked' : '') + '><span>' + esc(o) + '</span></label>').join('') + '</fieldset>';
  }
  function renderTest(pid, t) {
    PX.screen('test', Lx('ce.test.title'), Lx('ce.test.sub'));
    PX.onBack(() => home());
    const T = t.test, ans = {}, extra = { speaking: '', writing: '' };
    const sec = (title, inner) => '<section class="ex-card"><h3>' + Hx(title) + '</h3>' + inner + '</section>';
    view.innerHTML = '<div class="ce-scope">' + Hx('ce.test.note') + '</div>' +
      sec('ce.test.vocab', T.vocabulary.map((q) => qBlock(q, ans)).join('')) + sec('ce.test.grammar', T.grammar.map((q) => qBlock(q, ans)).join('')) +
      sec('ce.test.reading', '<h4>' + esc(T.reading.title || '') + '</h4><div class="ce-doc">' + esc(T.reading.text) + '</div>' + T.reading.questions.map((q) => qBlock(q, ans)).join('')) +
      sec('ce.test.listening', '<button class="ex-btn soft" data-listen>🔊 ' + Hx('ce.listen') + '</button>' + (EX.canSpeak() ? '' : '<div class="ce-doc">' + esc(T.listening.script) + '</div>') + T.listening.questions.map((q) => qBlock(q, ans)).join('')) +
      sec('ce.test.speaking', '<p>' + esc(T.speaking.prompt) + '</p><textarea class="ce-ta" id="ceSp" rows="3" data-i18n-attr="placeholder:ce.test.speak_ph"></textarea>') +
      sec('ce.test.writing', '<p>' + esc(T.writing.prompt) + '</p><textarea class="ce-ta" id="ceWr" rows="5" data-i18n-attr="placeholder:ce.test.write_ph"></textarea>') +
      '<div class="ce-actions"><button class="ex-btn pri wide" id="ceSubmit">' + Hx('ce.test.submit') + '</button><button class="ex-btn ghost wide" id="ceSkip">' + Hx('ce.test.skip') + '</button></div>';
    window.AppI18n.apply(view);
    view.querySelectorAll('input[type=radio]').forEach((r) => { r.onchange = () => { ans[r.name] = Number(r.value); }; });
    view.querySelector('[data-listen]').onclick = () => CE.speak(T.listening.script);
    view.querySelector('#ceSp').oninput = (e) => { extra.speaking = e.target.value; };
    view.querySelector('#ceWr').oninput = (e) => { extra.writing = e.target.value; };
    view.querySelector('#ceSkip').onclick = () => makeCourse(pid);
    view.querySelector('#ceSubmit').onclick = async () => {
      const b = PX.busy(Lx('ce.test.grading'), [Lx('ce.test.g1'), Lx('ce.test.g2')], Lx('ce.busy.note'));
      try {
        const r = await CE.api('POST', '/tests/' + encodeURIComponent(t.id) + '/submit', { answers: ans, speaking_text: extra.speaking, writing_text: extra.writing, client_id: 'entry-' + t.id });
        b.stop(); testResult(pid, r);
      } catch (e) { b.stop(); CE.fail(e, () => renderTest(pid, t), home); }
    };
  }
  function testResult(pid, r) {
    PX.screen('testresult', Lx('ce.result.title'), '');
    PX.onBack(() => makeCourse(pid));
    const secs = Object.keys(r.sections).map((k) => '<div class="ce-crit"><span>' + Hx('ce.test.' + (k === 'vocabulary' ? 'vocab' : k)) + '</span>' + CE.bar(r.sections[k], PX.cls100(r.sections[k])) + '<b>' + r.sections[k] + '%</b></div>').join('');
    const prod = Object.keys(r.productive || {}).map((k) => CE.gradeCard(r.productive[k])).join('');
    view.innerHTML = '<section class="px-hero ce-hero"><div class="px-hero-r"><small>' + Hx('ce.result.estimate') + '</small><b class="ce-big">' + esc(r.cefr) + '</b><small>' + Hx('ce.result.declared', { lv: r.declared }) + '</small></div></section>' +
      '<div class="ce-scope">' + Hx('ce.result.disclaimer') + '</div><section class="ex-card"><h3>' + Hx('ce.result.sections') + '</h3>' + secs + '</section>' + prod +
      '<div class="ce-actions"><button class="ex-btn pri wide" id="ceUse">' + Hx('ce.result.use', { lv: r.cefr }) + '</button><button class="ex-btn ghost wide" id="ceKeep">' + Hx('ce.result.keep') + '</button></div>';
    CE.bindSay(view);
    view.querySelector('#ceUse').onclick = async () => { try { await CE.api('POST', '/profiles/' + encodeURIComponent(pid) + '/level', { cefr: r.cefr }); } catch (e) { if (e.proRequired) { CE.locked(); return; } } makeCourse(pid); };
    view.querySelector('#ceKeep').onclick = () => makeCourse(pid);
  }

  async function roadmap(cid, preset) {
    PX.screen('roadmap', Lx('ce.road.title'), '');
    PX.onBack(() => home());
    let c = preset;
    if (!c) { CE.loading(); try { c = await CE.api('GET', '/courses/' + encodeURIComponent(cid)); } catch (e) { CE.fail(e, () => roadmap(cid), home); return; } }
    if (c.status !== 'ready') { view.innerHTML = '<div class="ex-err"><b>' + Hx('ce.road.not_ready') + '</b><div class="ex-row"><button class="ex-btn pri" data-make>' + Hx('ce.retry') + '</button><button class="ex-btn ghost" data-home>' + Hx('ce.back_home') + '</button></div></div>'; view.querySelector('[data-make]').onclick = () => makeCourse(c.profile.id); view.querySelector('[data-home]').onclick = home; return; }
    CE.S.course = c;
    const p = c.profile;
    const mods = c.modules.map((m) => '<details class="ex-card fold ce-mod"' + (m.done < m.total && (c.modules.find((x) => x.done < x.total) || {}).id === m.id ? ' open' : '') + '><summary><span class="ce-mod-n">' + (m.idx + 1) + '</span><span class="ce-mod-t"><b>' + esc(m.title) + '</b><small>' + Hx('ce.lessons_done', { done: m.done, total: m.total }) + '</small></span></summary><div>' +
      '<p class="muted small">' + esc(m.objective) + '</p>' + m.lessons.map((l) => '<button class="ce-les ' + esc(l.status) + '" data-les="' + esc(l.id) + '"><span class="ce-les-s" aria-hidden="true">' + (l.status === 'done' ? '✓' : l.status === 'doing' ? '▶' : '○') + '</span><span class="ce-les-t"><b>' + esc(l.title) + '</b><small>' + esc(l.scenario) + '</small></span>' + (l.ready ? '' : '<span class="ce-chip soft">' + Hx('ce.road.new') + '</span>') + '</button>').join('') +
      '<p class="ce-deliv small"><b>' + Hx('ce.road.deliverable') + '</b> ' + esc(m.deliverable) + '</p></div></details>').join('');
    view.innerHTML = '<section class="px-hero ce-hero"><div class="px-hero-r"><b>' + esc(c.title) + '</b><small>' + esc(c.summary) + '</small><small>' + esc(CE.indName(p.industry, p.industry_name)) + ' · ' + esc(p.role) + ' · ' + CE.level(p) + '</small>' +
      '<div class="ce-prog">' + CE.bar(c.percent) + '<small>' + Hx('ce.lessons_done', { done: c.done, total: c.total }) + '</small></div>' +
      (c.next_lesson ? '<button class="ex-btn wide ce-cta" data-next>' + Hx(c.done ? 'ce.continue' : 'ce.begin') + '</button>' : '<b>' + Hx('ce.road.finished') + '</b>') + '</div></section>' +
      mods + '<div class="px-sec"><h3>' + Hx('ce.road.tools') + '</h3></div>' +
      '<button class="px-link" data-review><span class="li">🃏</span><span class="lt"><b>' + Hx('ce.review.title') + '</b><small>' + Hx('ce.review.course') + '</small></span><span>›</span></button>' +
      '<button class="px-link" data-report><span class="li">📈</span><span class="lt"><b>' + Hx('ce.report.title') + '</b><small>' + Hx('ce.report.sub') + '</small></span><span>›</span></button>' +
      '<button class="px-link" data-edit><span class="li">⚙️</span><span class="lt"><b>' + Hx('ce.road.adjust') + '</b><small>' + Hx('ce.road.adjust_sub') + '</small></span><span>›</span></button>';
    view.querySelectorAll('[data-les]').forEach((b) => { b.onclick = () => CE.openLesson(b.dataset.les, c.id); });
    const nx = view.querySelector('[data-next]'); if (nx) nx.onclick = () => CE.openLesson(c.next_lesson, c.id);
    view.querySelector('[data-review]').onclick = () => review(c.id, 'road');
    view.querySelector('[data-report]').onclick = () => report(c.id, 'road');
    view.querySelector('[data-edit]').onclick = () => profileStart({}, Object.assign({}, p, { course_id: c.id }));
  }
  CE.roadmap = roadmap;

  async function review(cid, from) {
    PX.screen('review', Lx('ce.review.title'), '');
    PX.onBack(() => (from === 'road' ? roadmap(cid) : home()));
    CE.loading();
    let list;
    try { list = await CE.api('GET', '/terms?due=1&limit=20' + (cid ? '&course=' + encodeURIComponent(cid) : '')); } catch (e) { CE.fail(e, () => review(cid, from), home); return; }
    if (!list.length) { view.innerHTML = '<div class="px-empty"><b>' + Hx('ce.review.all_done') + '</b><p>' + Hx('ce.review.none_text') + '</p></div><button class="ex-btn wide" data-back>' + Hx('ce.back') + '</button>'; view.querySelector('[data-back]').onclick = () => (from === 'road' ? roadmap(cid) : home()); return; }
    const results = []; let i = 0, shown = false;
    const draw = () => {
      if (i >= list.length) { finish(); return; }
      const t = list[i];
      view.innerHTML = '<div class="ce-prog">' + CE.bar(i * 100 / list.length) + '<small>' + (i + 1) + ' / ' + list.length + '</small></div><section class="ex-card ce-card"><b class="ce-term">' + esc(t.term) + '</b><small class="muted">' + esc(t.ipa) + ' · ' + esc(t.pos) + '</small>' +
        '<button class="ex-btn sm ghost" data-say="' + esc(t.term) + '">🔊 ' + Hx('ce.listen') + '</button>' +
        (shown ? '<p>' + esc(t.definition) + '</p><p class="ce-ex">' + esc(t.example) + '</p>' + (t.collocations && t.collocations.length ? '<div class="chips ce-col">' + t.collocations.map((c) => '<span class="ce-chip soft">' + esc(c) + '</span>').join('') + '</div>' : '') : '') + '</section>' +
        (shown ? '<div class="ce-rate"><button class="ex-btn danger" data-r="wrong">' + Hx('ce.review.again') + '</button><button class="ex-btn" data-r="hard">' + Hx('ce.review.hard') + '</button><button class="ex-btn ok" data-r="correct">' + Hx('ce.review.good') + '</button></div>' :
          '<button class="ex-btn pri wide" data-show>' + Hx('ce.review.show') + '</button>');
      CE.bindSay(view);
      const sh = view.querySelector('[data-show]'); if (sh) sh.onclick = () => { shown = true; draw(); };
      view.querySelectorAll('[data-r]').forEach((b) => { b.onclick = () => { results.push({ term_id: t.id, result: b.dataset.r }); i++; shown = false; draw(); }; });
    };
    const finish = async () => {
      CE.loading();
      try {
        const r = await CE.api('POST', '/reviews', { results, client_id: 'rv-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) });
        view.innerHTML = '<section class="px-hero ce-hero"><div class="px-hero-r"><b>' + Hx('ce.review.done') + '</b><small>' + Hx('ce.review.score', { n: r.correct, total: r.total }) + '</small></div></section><button class="ex-btn wide" data-back>' + Hx('ce.back') + '</button>';
        view.querySelector('[data-back]').onclick = () => (from === 'road' ? roadmap(cid) : home());
      } catch (e) { CE.fail(e, finish, home); }
    };
    draw();
  }

  async function report(cid, from) {
    PX.screen('report', Lx('ce.report.title'), '');
    PX.onBack(() => (from === 'road' ? roadmap(cid) : home()));
    CE.loading();
    let r;
    try { r = await CE.api('GET', '/report' + (cid ? '?course=' + encodeURIComponent(cid) : '')); } catch (e) { CE.fail(e, () => report(cid, from), home); return; }
    const o = r.overall;
    const crits = CRITERIA.map((c) => '<div class="ce-crit"><span>' + esc(CE.critLabel(c)) + '</span>' + (r.criteria[c] == null ? '<span class="muted small">' + Hx('ce.report.not_rated') + '</span>' : CE.bar(r.criteria[c] * 10, PX.cls10(r.criteria[c])) + '<b>' + PX.num(r.criteria[c]) + '</b>') + '</div>').join('');
    const weeks = Object.keys(r.weekly_minutes || {});
    view.innerHTML = '<section class="px-hero ce-hero"><div class="px-hero-r"><b>' + Hx('ce.report.overall') + '</b>' + CE.bar(o.percent) +
      '<div class="px-stats"><span><b>' + o.lessons_done + '/' + o.lessons_total + '</b>' + Hx('ce.report.lessons') + '</span><span><b>' + o.minutes + '</b>' + Hx('ce.report.minutes') + '</span><span><b>' + o.terms_mastered + '/' + o.terms_total + '</b>' + Hx('ce.report.terms') + '</span></div></div></section>' +
      '<section class="ex-card"><h3>' + Hx('ce.report.criteria') + '</h3>' + crits + (r.weak.length ? '<p class="warnc small">' + Hx('ce.report.weak', { list: r.weak.map(CE.critLabel).join(', ') }) + '</p>' : '') + '</section>' +
      (r.course ? '<section class="ex-card"><h3>' + Hx('ce.report.modules') + '</h3>' + r.course.modules.map((m) => '<div class="ce-crit"><span>' + esc(m.title) + '</span>' + CE.bar(m.total ? m.done * 100 / m.total : 0) + '<b>' + m.done + '/' + m.total + '</b></div>').join('') + '</section>' : '') +
      (r.errors.length ? '<section class="ex-card"><h3>' + Hx('ce.report.errors') + '</h3>' + r.errors.map((e) => CE.errCard(e) + (e.count > 1 ? '<small class="muted">' + Hx('ce.report.times', { n: e.count }) + '</small>' : '')).join('') + '</section>' : '') +
      (r.entry ? '<section class="ex-card"><h3>' + Hx('ce.report.entry') + '</h3><p>' + Hx('ce.report.entry_text', { lv: r.entry.cefr }) + '</p></section>' : '') +
      '<section class="ex-card"><h3>' + Hx('ce.report.time') + '</h3><div class="ce-crit"><span>' + Hx('ce.report.career') + '</span><b>' + r.compare.career_minutes + '</b></div><div class="ce-crit"><span>' + Hx('ce.report.general') + '</span><b>' + r.compare.general_minutes + '</b></div>' +
      (weeks.length ? '<p class="muted small">' + weeks.map((w) => esc(w) + ': ' + r.weekly_minutes[w]).join(' · ') + '</p>' : '') + '</section>' +
      '<p class="ce-disc muted small">' + Hx('ce.disclaimer') + '</p>';
  }

  async function boot() {
    if (CE.proState() !== 'ok') { CE.locked(); return; }
    await home();
  }
  CE.boot = boot;
  CE.review = review;
  CE.report = report;
  try {
    const P = window.AppWebView && window.AppWebView.pro;
    if (P && P.onChange) P.onChange(() => { if (CE.proState() === 'ok') { if (PX.cur === 'locked') boot(); } else CE.locked(); });
  } catch (_) {}
  window.addEventListener('app-lang', () => { if (PX.cur === 'home') home(); });
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot); else boot();
})();
