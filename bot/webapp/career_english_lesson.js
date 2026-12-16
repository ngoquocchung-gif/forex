(function () {
  'use strict';
  const EX = window.EX, PX = window.PX, CE = window.CE;
  if (!EX || !PX || !CE) return;
  const esc = EX.esc, view = PX.view, Lx = CE.Lx, Hx = CE.Hx;
  const SECTIONS = ['overview', 'vocab', 'phrases', 'dialogue', 'listening', 'reading', 'speaking', 'writing', 'roleplay', 'quiz', 'finish'];
  const ICONS = { overview: '🎯', vocab: '📚', phrases: '💬', dialogue: '🎧', listening: '👂', reading: '📄', speaking: '🎤', writing: '✍️', roleplay: '🤝', quiz: '✅', finish: '🏁' };
  const RP_LEVELS = [['easy', 1], ['normal', 2], ['hard', 4]];
  let LS = null;

  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const lx = () => (LS && LS.L.l10n) || null;
  const pick = (arr, i, key) => { const o = arr && arr[i]; return o && o[key] ? String(o[key]) : ''; };
  const note = (text) => (text ? '<p class="ce-l10n">' + esc(text) + '</p>' : '');
  const seg = (id) => ((LS.L.audio.audioTimeline && LS.L.audio.audioTimeline.segments) || []).find((s) => s.id === id) || null;
  const charOf = (cid) => LS.L.content.characters.find((c) => c.character_id === cid) || { name: '', role: '', gender: '' };

  CE.openLesson = async function (lid, cid) {
    if (LS) { stopAudio(); LS = null; }
    const known = lessonMeta(lid);
    const back = () => (cid ? CE.roadmap(cid) : CE.home());
    PX.screen('lesson', Lx('ce.lesson.title'), '');
    PX.onBack(() => { leave(back); return true; });
    let busy = null;
    if (known && !known.ready) busy = PX.busy(Lx('ce.busy.lesson'), [Lx('ce.busy.l1'), Lx('ce.busy.l2'), Lx('ce.busy.l3')], Lx('ce.busy.note'));
    else CE.loading();
    let L;
    try { L = await CE.api('GET', '/lessons/' + encodeURIComponent(lid)); } catch (e) { if (busy) busy.stop(); CE.fail(e, () => CE.openLesson(lid, cid), back, Lx('ce.back')); return; }
    if (busy) busy.stop();
    if (L.state !== 'ready') {
      view.innerHTML = '<div class="ex-err"><b>' + Hx('ce.lesson.generating') + '</b><p>' + Hx('ce.lesson.generating_text') + '</p><div class="ex-row"><button class="ex-btn pri" data-r>' + Hx('ce.check_again') + '</button><button class="ex-btn ghost" data-b>' + Hx('ce.back') + '</button></div></div>';
      view.querySelector('[data-r]').onclick = () => CE.openLesson(lid, cid);
      view.querySelector('[data-b]').onclick = back;
      return;
    }
    const st = (L.progress && L.progress.state) || {};
    PX.screen('lesson', L.title, L.module_title);
    LS = { L, cid: cid || L.course_id, back, section: SECTIONS.indexOf(st.section) >= 0 ? st.section : 'overview', t0: Date.now(), pending: 0, answers: {}, cids: {}, results: {}, audio: null, rp: null, rpOpts: null, l10nBusy: false, l10nFailed: false, timer: 0 };
    PX.onBack(() => { leave(back); return true; });
    LS.timer = setInterval(() => saveProgress(), 60000);
    EX.onCleanup(() => { clearInterval(LS && LS.timer); });
    document.addEventListener('visibilitychange', onVis);
    draw();
    if (L.l10n_needed) loadL10n();
  };

  function lessonMeta(lid) {
    const c = CE.S.course; if (!c) return null;
    for (const m of c.modules) for (const l of m.lessons) if (l.id === lid) return l;
    return null;
  }
  function onVis() { if (document.hidden) saveProgress(); }
  function elapsed() {
    const now = Date.now();
    const s = Math.min(900, Math.max(0, (now - LS.t0) / 1000));
    LS.t0 = now;
    return s;
  }
  async function saveProgress() {
    if (!LS) return;
    LS.pending += elapsed();
    const secs = Math.round(LS.pending);
    try { await CE.api('POST', '/lessons/' + encodeURIComponent(LS.L.id) + '/progress', { state: { section: LS.section }, seconds: secs }); LS.pending = 0; } catch (_) {}
  }
  async function leave(back) {
    const was = LS;
    if (was) { stopAudio(); await saveProgress(); clearInterval(was.timer); document.removeEventListener('visibilitychange', onVis); }
    LS = null;
    back();
  }

  async function loadL10n() {
    if (!LS || LS.l10nBusy) return;
    LS.l10nBusy = true; LS.l10nFailed = false;
    const mine = LS;
    try {
      const r = await CE.api('POST', '/lessons/' + encodeURIComponent(mine.L.id) + '/l10n', {});
      if (LS !== mine) return;
      mine.L.l10n = r.l10n || r; mine.L.l10n_needed = false;
    } catch (e) { if (LS === mine) { mine.l10nFailed = true; if (e && e.proRequired) { CE.locked(); return; } } }
    if (LS === mine) { mine.l10nBusy = false; paintBody(); }
  }

  function draw() {
    const L = LS.L;
    view.innerHTML = '<nav class="ce-tabs" role="tablist" aria-label="' + Hx('ce.lesson.sections') + '">' + SECTIONS.map((s) => '<button role="tab" class="' + (s === LS.section ? 'on' : '') + '" aria-selected="' + (s === LS.section) + '" data-sec="' + s + '"><span aria-hidden="true">' + ICONS[s] + '</span><b>' + Hx('ce.sec.' + s) + '</b></button>').join('') + '</nav>' +
      '<div id="ceBody"></div>';
    view.querySelectorAll('[data-sec]').forEach((b) => { b.onclick = () => go(b.dataset.sec); });
    paintBody();
    const on = view.querySelector('.ce-tabs .on'); if (on && on.scrollIntoView) on.scrollIntoView({ inline: 'center', block: 'nearest' });
    EX.$('exTitle').textContent = (lx() && lx().title) || L.title;
  }
  function go(sec) {
    if (!LS || sec === LS.section) return;
    pauseAudio();
    EX.stopSpeak();
    LS.section = sec;
    view.querySelectorAll('[data-sec]').forEach((b) => { const on = b.dataset.sec === sec; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    paintBody();
    saveProgress();
    try { window.scrollTo(0, 0); } catch (_) {}
  }
  function next() { const i = SECTIONS.indexOf(LS.section); if (i < SECTIONS.length - 1) go(SECTIONS[i + 1]); }
  function nextBtn() { return LS.section === 'finish' ? '' : '<button class="ex-btn wide ghost" data-next>' + Hx('ce.next_section') + '</button>'; }

  function paintBody() {
    const body = EX.$('ceBody'); if (!body) return;
    const fn = { overview, vocab, phrases, dialogue, listening, reading, speaking, writing, roleplay, quiz, finish }[LS.section];
    body.innerHTML = '';
    fn(body);
    const nb = body.querySelector('[data-next]'); if (nb) nb.onclick = next;
    CE.bindSay(body);
    window.AppI18n.apply(body);
  }

  function overview(body) {
    const L = LS.L, c = L.content, l = lx();
    const objs = c.objectives.map((o, i) => '<li>' + esc(o) + note(l && l.objectives && l.objectives[i]) + '</li>').join('');
    body.innerHTML = '<section class="ex-card"><p class="ce-sc">' + esc(L.scenario) + '</p><h3>' + Hx('ce.lesson.goals') + '</h3><ul class="ce-goals">' + objs + '</ul>' +
      '<div class="ce-meta"><span class="ce-chip">' + Hx('ce.lesson.n_terms', { n: c.terms.length }) + '</span><span class="ce-chip">' + CE.level(L.profile) + '</span><span class="ce-chip soft">' + esc(L.profile.role) + '</span></div></section>' +
      (L.scope ? '<div class="ce-scope">' + Hx('ce.scope.' + L.scope) + '</div>' : '') + l10nState() +
      '<button class="ex-btn pri wide" data-start>' + Hx('ce.lesson.start') + '</button>';
    body.querySelector('[data-start]').onclick = () => go('vocab');
    const r = body.querySelector('[data-l10n]'); if (r) r.onclick = () => { LS.l10nFailed = false; loadL10n(); paintBody(); };
  }
  function l10nState() {
    if (LS.L.support === 'en') return '';
    if (LS.l10nBusy) return '<div class="ce-l10n-s"><div class="ex-spin" aria-hidden="true"></div><span>' + Hx('ce.l10n.loading') + '</span></div>';
    if (LS.l10nFailed) return '<div class="ce-l10n-s bad"><span>' + Hx('ce.l10n.failed') + '</span><button class="ex-btn sm" data-l10n>' + Hx('wp.retry') + '</button></div>';
    return '';
  }

  function vocab(body) {
    const c = LS.L.content, l = lx();
    body.innerHTML = l10nState() + c.terms.map((t, i) => {
      const lt = l && l.terms && l.terms[i] || {};
      return '<details class="ex-card fold ce-term-c"' + (i === 0 ? ' open' : '') + '><summary><span class="ce-term-h"><b>' + esc(t.term) + '</b><small>' + esc(t.ipa) + ' · ' + esc(t.pos) + (t.register ? ' · ' + esc(t.register) : '') + '</small>' + (lt.meaning ? '<em>' + esc(lt.meaning) + '</em>' : '') + '</span></summary><div>' +
        '<button class="ex-btn sm ghost" data-say="' + esc(t.term) + '">🔊 ' + Hx('ce.listen') + '</button>' +
        '<p class="ce-def">' + esc(t.definition) + '</p>' + note(lt.explanation) +
        '<p><span class="ce-k">' + Hx('ce.v.context') + '</span> ' + esc(t.context) + '</p>' +
        '<p class="ce-ex"><button class="ce-spk" data-say="' + esc(t.example) + '" aria-label="' + Hx('ce.listen') + '">🔊</button> ' + esc(t.example) + '</p>' +
        (t.collocations && t.collocations.length ? '<div class="ce-k">' + Hx('ce.v.collocations') + '</div><div class="chips ce-col">' + t.collocations.map((x) => '<span class="ce-chip soft">' + esc(x) + '</span>').join('') + '</div>' : '') +
        (t.related && t.related.length ? '<div class="ce-k">' + Hx('ce.v.related') + '</div><div class="chips ce-col">' + t.related.map((x) => '<span class="ce-chip">' + esc(x) + '</span>').join('') + '</div>' : '') +
        (t.acronym ? '<p><span class="ce-k">' + Hx('ce.v.acronym') + '</span> ' + esc(t.acronym) + '</p>' : '') +
        (t.contrast ? '<p><span class="ce-k">' + Hx('ce.v.contrast') + '</span> ' + esc(t.contrast) + '</p>' + note(lt.contrast_note) : '') +
        (t.mistakes && t.mistakes.length ? '<div class="ce-mis"><b>' + Hx('ce.v.mistakes') + '</b><ul>' + t.mistakes.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' + note(lt.mistakes_note) + '</div>' : '') +
        '</div></details>';
    }).join('') + nextBtn();
  }

  function phrases(body) {
    const c = LS.L.content, l = lx(), g = c.grammar;
    body.innerHTML = '<div class="px-sec"><h3>' + Hx('ce.p.expressions') + '</h3></div>' + c.expressions.map((e, i) =>
      '<section class="ex-card ce-expr"><small class="muted">' + esc(e.function) + '</small>' +
      '<div class="ce-pair pro"><span class="ce-tag">' + Hx('ce.p.professional') + '</span><button class="ce-spk" data-say="' + esc(e.professional) + '" aria-label="' + Hx('ce.listen') + '">🔊</button><p>' + esc(e.professional) + '</p></div>' +
      '<div class="ce-pair"><span class="ce-tag">' + Hx('ce.p.plain') + '</span><button class="ce-spk" data-say="' + esc(e.plain) + '" aria-label="' + Hx('ce.listen') + '">🔊</button><p>' + esc(e.plain) + '</p></div>' +
      (e.note ? '<p class="muted small">' + esc(e.note) + '</p>' : '') + note(pick(l && l.expressions, i, 'note')) + '</section>').join('') +
      (g && g.focus ? '<div class="px-sec"><h3>' + Hx('ce.p.grammar') + '</h3></div><section class="ex-card"><b>' + esc(g.focus) + '</b>' + note(l && l.grammar && l.grammar.focus) +
        (g.pattern ? '<p class="ce-pattern">' + esc(g.pattern) + '</p>' : '') +
        (g.examples && g.examples.length ? '<ul class="ce-exs">' + g.examples.map((x) => '<li><button class="ce-spk" data-say="' + esc(x) + '" aria-label="' + Hx('ce.listen') + '">🔊</button> ' + esc(x) + '</li>').join('') + '</ul>' : '') +
        (g.note ? '<p class="muted small">' + esc(g.note) + '</p>' : '') + note(l && l.grammar && l.grammar.note) + '</section>' : '') + nextBtn();
  }

  async function ensureAudio() {
    if (LS.audio) return LS.audio;
    const L = LS.L;
    const r = await fetch('/api/career-english/lessons/' + encodeURIComponent(L.id) + '/audio/file', { headers: { 'X-App-Session': EX.session } });
    if (!r.ok) throw PX.err('audio', Lx('ce.aud.fail'), r.status);
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    a.preload = 'auto';
    LS.audio = { el: a, url, stopAt: 0, raf: 0 };
    a.addEventListener('ended', () => { LS.audio.stopAt = 0; paintActive(-1); setPlayIcon(false); });
    a.addEventListener('pause', () => setPlayIcon(false));
    a.addEventListener('play', () => { setPlayIcon(true); tick(); });
    EX.onCleanup(() => { if (LS && LS.audio) { try { LS.audio.el.pause(); } catch (_) {} cancelAnimationFrame(LS.audio.raf); URL.revokeObjectURL(LS.audio.url); LS.audio = null; } });
    return LS.audio;
  }
  function stopAudio() { if (LS && LS.audio) { try { LS.audio.el.pause(); } catch (_) {} cancelAnimationFrame(LS.audio.raf); URL.revokeObjectURL(LS.audio.url); LS.audio = null; } EX.stopSpeak(); }
  function pauseAudio() { if (LS && LS.audio) { try { LS.audio.el.pause(); } catch (_) {} LS.audio.stopAt = 0; } }
  function setPlayIcon(on) { const b = document.querySelector('[data-aplay]'); if (b) { b.textContent = on ? '⏸' : '▶'; b.setAttribute('aria-label', Lx(on ? 'wp.pause' : 'wp.play')); } }
  function paintActive(idx) {
    const lines = document.querySelectorAll('[data-seg]');
    lines.forEach((el, i) => el.classList.toggle('now', i === idx));
  }
  function tick() {
    const A = LS && LS.audio; if (!A) return;
    cancelAnimationFrame(A.raf);
    const step = () => {
      if (!LS || !LS.audio || LS.audio.el.paused) return;
      const t = LS.audio.el.currentTime * 1000;
      const segs = (LS.L.audio.audioTimeline && LS.L.audio.audioTimeline.segments) || [];
      const lines = Array.from(document.querySelectorAll('[data-seg]'));
      let idx = -1;
      lines.forEach((el, i) => { const s = segs.find((x) => x.id === el.dataset.seg); if (s && t >= s.start_ms && t < s.end_ms) idx = i; });
      paintActive(idx);
      const bar = document.querySelector('[data-aseek]'); if (bar && LS.audio.el.duration > 0) bar.value = String(Math.round(LS.audio.el.currentTime / LS.audio.el.duration * 1000));
      if (LS.audio.stopAt && LS.audio.el.currentTime * 1000 >= LS.audio.stopAt) { LS.audio.el.pause(); LS.audio.stopAt = 0; return; }
      LS.audio.raf = requestAnimationFrame(step);
    };
    A.raf = requestAnimationFrame(step);
  }
  async function playSeg(id, text) {
    const s = seg(id);
    if (!s || LS.L.audio.status !== 'ready') { CE.speak(text); return; }
    try {
      const A = await ensureAudio();
      A.stopAt = s.end_ms;
      A.el.currentTime = s.start_ms / 1000;
      const p = A.el.play(); if (p && p.catch) p.catch(() => EX.toast(Lx('wp.play_fail'), 'err'));
    } catch (e) { CE.speak(text); }
  }
  async function playAll(from) {
    try {
      const A = await ensureAudio();
      A.stopAt = 0;
      if (from != null) A.el.currentTime = from / 1000;
      if (A.el.paused) { const p = A.el.play(); if (p && p.catch) p.catch(() => EX.toast(Lx('wp.play_fail'), 'err')); } else A.el.pause();
    } catch (e) { EX.toast(PX.msg(e), 'err'); }
  }

  function audioBar(sections) {
    const a = LS.L.audio;
    if (a.status === 'ready') {
      const tl = a.audioTimeline || {};
      return '<section class="ex-card ce-aud"><div class="ce-aud-r"><button class="px-play" data-aplay aria-label="' + Hx('wp.play') + '">▶</button><div class="ce-aud-m"><input type="range" min="0" max="1000" value="0" data-aseek aria-label="' + Hx('wp.seek') + '"><small class="muted">' +
        Hx('ce.aud.voices', { n: (tl.voices && Object.keys(tl.voices).length) || 0 }) + '</small></div><div class="ce-rates">' + [0.75, 1, 1.25].map((r) => '<button data-rate="' + r + '" class="' + (r === 1 ? 'on' : '') + '">' + r + '×</button>').join('') + '</div></div>' +
        (a.alignment === 'estimated' ? '<small class="muted">' + Hx('ce.aud.estimated') + '</small>' : '') + '<small class="muted">' + Hx('ce.aud.tap') + '</small></section>';
    }
    return '<section class="ex-card ce-aud"><b>' + Hx(a.status === 'failed' ? 'ce.aud.failed' : 'ce.aud.none') + '</b><p class="muted small">' + Hx('ce.aud.make_text') + '</p><button class="ex-btn pri" data-amake>' + Hx(a.status === 'failed' ? 'wp.retry' : 'ce.aud.make') + '</button></section>';
  }
  function bindAudio(body, redraw) {
    const mk = body.querySelector('[data-amake]');
    if (mk) mk.onclick = async () => {
      mk.disabled = true;
      body.querySelector('.ce-aud').insertAdjacentHTML('beforeend', '<div class="ex-load sm"><div class="ex-spin" aria-hidden="true"></div><span>' + Hx('ce.aud.making') + '</span></div>');
      try { LS.L.audio = await CE.api('POST', '/lessons/' + encodeURIComponent(LS.L.id) + '/audio', {}); } catch (e) { if (e.proRequired) { CE.locked(); return; } LS.L.audio = { status: 'failed', audioTimeline: null, alignment: '' }; EX.toast(PX.msg(e), 'err'); }
      if (LS) redraw();
    };
    const pl = body.querySelector('[data-aplay]'); if (pl) pl.onclick = () => playAll();
    const sk = body.querySelector('[data-aseek]');
    if (sk) {
      sk.onchange = async () => { try { const A = await ensureAudio(); A.stopAt = 0; if (A.el.duration > 0) A.el.currentTime = A.el.duration * sk.value / 1000; } catch (_) {} };
    }
    body.querySelectorAll('[data-rate]').forEach((b) => { b.onclick = async () => { try { const A = await ensureAudio(); A.el.playbackRate = Number(b.dataset.rate); body.querySelectorAll('[data-rate]').forEach((x) => x.classList.toggle('on', x === b)); } catch (_) {} }; });
    body.querySelectorAll('[data-seg]').forEach((el) => { el.onclick = () => playSeg(el.dataset.seg, el.dataset.text); });
  }

  function turnLine(id, t) {
    const ch = charOf(t.character_id);
    return '<button class="ce-line ' + (ch.gender === 'female' ? 'f' : 'm') + '" data-seg="' + esc(id) + '" data-text="' + esc(t.text) + '"><span class="ce-who"><b>' + esc(ch.name) + '</b><small>' + esc(ch.role) + '</small></span><span class="ce-say-t">' + esc(t.text) + '</span></button>';
  }

  function dialogue(body) {
    const c = LS.L.content, l = lx();
    const draw2 = () => {
      body.innerHTML = audioBar() + c.dialogues.map((d, i) => '<section class="ex-card ce-dlg"><h3>' + esc(d.title) + '</h3><p class="muted small">' + esc(d.goal) + '</p>' + note(pick(l && l.dialogues, i, 'goal')) +
        '<div class="ce-lines">' + d.turns.map((t, k) => turnLine(d.id + '-' + (k + 1), t)).join('') + '</div></section>').join('') + nextBtn();
      bindAudio(body, draw2);
      const nb = body.querySelector('[data-next]'); if (nb) nb.onclick = next;
    };
    draw2();
  }

  function qBlock(sec, q, res) {
    const r = res && res.items.find((x) => x.id === q.id);
    const a = LS.answers[sec + ':' + q.id];
    let inner;
    if (q.type === 'fill' || !q.options) {
      inner = '<input type="text" class="ce-input" data-q="' + esc(q.id) + '" maxlength="80" autocomplete="off" value="' + esc(a == null ? '' : a) + '"' + (res ? ' disabled' : '') + '>';
    } else {
      inner = q.options.map((o, i) => '<label class="ce-opt' + (r && r.answer === i ? ' right' : r && a === i ? ' wrong' : '') + '"><input type="radio" name="' + esc(sec + q.id) + '" data-q="' + esc(q.id) + '" value="' + i + '"' + (a === i ? ' checked' : '') + (res ? ' disabled' : '') + '><span>' + esc(o) + '</span></label>').join('');
    }
    const ex = r ? '<div class="ce-expl ' + (r.ok ? 'ok' : 'bad') + '"><b>' + Hx(r.ok ? 'ce.q.correct' : 'ce.q.wrong') + '</b>' + (r.explanation ? ' ' + esc(r.explanation) : '') + (q.type === 'fill' && !r.ok ? '<div>' + Hx('ce.q.answer') + ' <b>' + esc(r.answer) + '</b></div>' : '') + '</div>' : '';
    return '<fieldset class="ce-q"><legend>' + esc(q.question) + '</legend>' + inner + ex + '</fieldset>';
  }
  function qSet(body, sec, questions, after) {
    const draw2 = () => {
      const res = LS.results[sec];
      const box = body.querySelector('[data-qs="' + sec + '"]');
      box.innerHTML = questions.map((q) => qBlock(sec, q, res)).join('') +
        (res ? '<div class="ce-score ' + (res.passed || res.score >= 60 ? 'ok' : 'bad') + '"><b>' + Hx('ce.q.score', { n: Math.round(res.score) }) + '</b><button class="ex-btn sm ghost" data-retry>' + Hx('ce.q.retry') + '</button></div>' : '<button class="ex-btn pri wide" data-submit>' + Hx('ce.q.check') + '</button>');
      box.querySelectorAll('[data-q]').forEach((el) => {
        const key = sec + ':' + el.dataset.q;
        if (el.type === 'radio') el.onchange = () => { LS.answers[key] = Number(el.value); };
        else el.oninput = () => { LS.answers[key] = el.value; };
      });
      const sb = box.querySelector('[data-submit]');
      if (sb) sb.onclick = async () => {
        const answers = {};
        questions.forEach((q) => { const v = LS.answers[sec + ':' + q.id]; if (v != null && v !== '') answers[q.id] = v; });
        if (Object.keys(answers).length < questions.length) { EX.toast(Lx('ce.q.answer_all'), 'err'); return; }
        sb.disabled = true;
        LS.cids[sec] = LS.cids[sec] || sec + '-' + LS.L.id + '-' + rid();
        try {
          LS.results[sec] = await CE.api('POST', '/lessons/' + encodeURIComponent(LS.L.id) + '/submit', { section: sec, answers, client_id: LS.cids[sec] });
          LS.cids[sec] = '';
        } catch (e) { sb.disabled = false; if (e.proRequired) CE.locked(); else EX.toast(PX.msg(e), 'err'); return; }
        draw2();
        if (after) after(LS.results[sec]);
      };
      const rt = box.querySelector('[data-retry]');
      if (rt) rt.onclick = () => { questions.forEach((q) => { delete LS.answers[sec + ':' + q.id]; }); delete LS.results[sec]; draw2(); };
    };
    draw2();
  }

  function listening(body) {
    const c = LS.L.content, ls = c.listening;
    const draw2 = () => {
      body.innerHTML = '<section class="ex-card"><h3>' + esc(ls.title) + '</h3><small class="muted">' + esc(ls.kind) + '</small></section>' + audioBar() +
        '<details class="ex-card fold"><summary>' + Hx('ce.l.transcript') + '</summary><div class="ce-lines">' + ls.turns.map((t, k) => turnLine('listening-' + (k + 1), t)).join('') + '</div></details>' +
        '<div data-qs="listening"></div>' + nextBtn();
      bindAudio(body, draw2);
      qSet(body, 'listening', ls.questions);
      const nb = body.querySelector('[data-next]'); if (nb) nb.onclick = next;
    };
    draw2();
  }

  function reading(body) {
    const r = LS.L.content.reading, l = lx();
    body.innerHTML = '<section class="ex-card"><small class="muted">' + esc(r.doc_type) + '</small><h3>' + esc(r.title) + '</h3>' + note(l && l.reading && l.reading.title) +
      '<div class="ce-doc">' + esc(r.text) + '</div><button class="ex-btn sm ghost" data-say="' + esc(r.text.slice(0, 900)) + '">🔊 ' + Hx('ce.listen') + '</button></section><div data-qs="reading"></div>' + nextBtn();
    qSet(body, 'reading', r.questions);
  }

  function wordCount(s) { const m = String(s || '').trim().match(/\S+/g); return m ? m.length : 0; }

  function speaking(body) {
    const prompts = LS.L.content.speaking.prompts, l = lx();
    body.innerHTML = prompts.map((p, i) => '<section class="ex-card ce-sp" data-p="' + esc(p.id) + '"><span class="ce-tag">' + (i + 1) + '/' + prompts.length + '</span><p class="ce-task">' + esc(p.prompt) + '</p>' + note(pick(l && l.speaking, i, 'prompt')) +
      (p.points && p.points.length ? '<ul class="ce-pts">' + p.points.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') +
      '<div class="ce-rec"><button class="ex-btn pri" data-rec>🎤 ' + Hx('ce.s.record') + '</button><button class="ex-btn danger" data-stop hidden>⏹ ' + Hx('ce.s.stop') + '</button><span class="ce-timer" data-timer hidden>0:00</span></div>' +
      '<details class="ce-alt"><summary>' + Hx('ce.s.or_type') + '</summary><textarea class="ce-ta" rows="4" data-text data-i18n-attr="placeholder:ce.s.type_ph"></textarea><button class="ex-btn sm" data-send>' + Hx('ce.s.grade_text') + '</button></details>' +
      '<div data-res></div></section>').join('') + nextBtn();
    body.querySelectorAll('.ce-sp').forEach((box) => bindSpeaking(box));
  }
  function bindSpeaking(box) {
    const pid = box.dataset.p;
    const res = box.querySelector('[data-res]');
    const recBtn = box.querySelector('[data-rec]'), stopBtn = box.querySelector('[data-stop]'), timer = box.querySelector('[data-timer]');
    let rec = null;
    const sendTo = async (payload) => {
      res.innerHTML = '<div class="ex-load sm"><div class="ex-spin" aria-hidden="true"></div><span>' + Hx('ce.s.grading') + '</span></div>';
      try {
        const r = await CE.api('POST', '/lessons/' + encodeURIComponent(LS.L.id) + '/practice', Object.assign({ kind: 'speaking', prompt_id: pid, client_id: 'sp-' + rid() }, payload));
        res.innerHTML = CE.gradeCard(r); CE.bindSay(res);
      } catch (e) { if (e.proRequired) { CE.locked(); return; } res.innerHTML = '<div class="ex-err sm"><p>' + esc(PX.msg(e)) + '</p></div>'; }
    };
    const finish = async () => {
      if (!rec) return;
      const h = rec; rec = null;
      stopBtn.hidden = true; timer.hidden = true; recBtn.hidden = false;
      const out = await h.stop();
      if (!out || !out.blob || out.seconds < 1) { res.innerHTML = '<div class="ex-err sm"><p>' + Hx('ce.s.too_short') + '</p></div>'; return; }
      const data = await EX.b64(out.blob);
      sendTo({ audio_data: data, mime: out.mime, seconds: Math.round(out.seconds) });
    };
    recBtn.onclick = async () => {
      recBtn.disabled = true;
      try {
        rec = await PX.recorder({ max: 90, onTick: (s) => { timer.textContent = EX.fmtTime(s).replace(/^0/, ''); }, onAuto: finish });
        recBtn.hidden = true; stopBtn.hidden = false; timer.hidden = false; res.innerHTML = '';
      } catch (e) { res.innerHTML = '<div class="ex-err sm"><p>' + esc(PX.msg(e)) + '</p></div>'; }
      recBtn.disabled = false;
    };
    stopBtn.onclick = finish;
    box.querySelector('[data-send]').onclick = () => {
      const text = box.querySelector('[data-text]').value.trim();
      if (wordCount(text) < 3) { EX.toast(Lx('ce.s.too_short'), 'err'); return; }
      sendTo({ text });
    };
  }

  function writing(body) {
    const w = LS.L.content.writing, l = lx(), lw = (l && l.writing) || {};
    const reqs = w.requirements.map((x, i) => '<li>' + esc(x) + note(lw.requirements && lw.requirements[i]) + '</li>').join('');
    body.innerHTML = '<section class="ex-card"><small class="muted">' + esc(w.doc_type) + '</small><p class="ce-task">' + esc(w.task) + '</p>' + note(lw.task) + '<ul class="ce-pts">' + reqs + '</ul>' +
      '<p class="muted small">' + Hx('ce.w.length', { min: w.min_words, max: w.max_words }) + '</p>' +
      '<textarea class="ce-ta" id="ceWrite" rows="9" data-i18n-attr="placeholder:ce.w.ph">' + esc(LS.answers.writing || '') + '</textarea><div class="ce-wc"><span id="ceWc">0</span></div>' +
      '<button class="ex-btn pri wide" id="ceWriteGo">' + Hx('ce.w.grade') + '</button><div id="ceWriteRes"></div></section>' + nextBtn();
    const ta = body.querySelector('#ceWrite'), wc = body.querySelector('#ceWc'), go2 = body.querySelector('#ceWriteGo'), out = body.querySelector('#ceWriteRes');
    const upd = () => { LS.answers.writing = ta.value; const n = wordCount(ta.value); wc.textContent = Lx('ce.w.words', { n }); wc.className = n >= w.min_words && n <= w.max_words ? 'ok' : ''; };
    ta.oninput = upd; upd();
    go2.onclick = async () => {
      if (wordCount(ta.value) < 8) { EX.toast(Lx('ce.s.too_short'), 'err'); return; }
      go2.disabled = true;
      out.innerHTML = '<div class="ex-load sm"><div class="ex-spin" aria-hidden="true"></div><span>' + Hx('ce.s.grading') + '</span></div>';
      LS.cids.writing = LS.cids.writing || 'wr-' + rid();
      try {
        const r = await CE.api('POST', '/lessons/' + encodeURIComponent(LS.L.id) + '/practice', { kind: 'writing', prompt_id: '', text: ta.value, client_id: LS.cids.writing });
        LS.cids.writing = '';
        out.innerHTML = CE.gradeCard(r); CE.bindSay(out);
      } catch (e) { if (e.proRequired) { CE.locked(); return; } out.innerHTML = '<div class="ex-err sm"><p>' + esc(PX.msg(e)) + '</p></div>'; }
      go2.disabled = false;
    };
  }

  async function roleplay(body) {
    if (LS.rp && LS.rp.session) { rpChat(body); return; }
    body.innerHTML = '<div class="ex-load sm"><div class="ex-spin" aria-hidden="true"></div><span>' + Hx('ce.loading') + '</span></div>';
    let o;
    try { o = LS.rpOpts || (LS.rpOpts = await CE.api('GET', '/lessons/' + encodeURIComponent(LS.L.id) + '/roleplay')); } catch (e) { if (e.proRequired) { CE.locked(); return; } body.innerHTML = '<div class="ex-err"><p>' + esc(PX.msg(e)) + '</p><button class="ex-btn pri" data-r>' + Hx('wp.retry') + '</button></div>'; body.querySelector('[data-r]').onclick = () => paintBody(); return; }
    if (LS.section !== 'roleplay') return;
    let pairIx = 0, diff = 2;
    const draw2 = () => {
      body.innerHTML = '<section class="ex-card"><h3>' + Hx('ce.r.title') + '</h3><p class="muted">' + Hx('ce.r.text') + '</p><p class="ce-sc">' + esc(o.scenario) + '</p>' +
        '<div class="ce-field"><label>' + Hx('ce.r.roles') + '</label>' + o.pairs.map((p, i) => '<button type="button" class="ce-pair-b' + (i === pairIx ? ' on' : '') + '" data-pair="' + i + '"><span>' + Hx('ce.r.you') + ' <b>' + esc(p.user_role) + '</b></span><span>' + Hx('ce.r.partner') + ' <b>' + esc(p.ai_role) + '</b></span></button>').join('') + '</div>' +
        '<div class="ce-field"><label>' + Hx('ce.r.level') + '</label>' + CE.chips('diff', RP_LEVELS.map((x) => String(x[1])), String(diff), (v) => Lx('ce.r.lv_' + RP_LEVELS.find((x) => String(x[1]) === v)[0])) + '</div>' +
        '<button class="ex-btn pri wide" data-go>' + Hx('ce.r.start') + '</button></section>' + nextBtn();
      body.querySelectorAll('[data-pair]').forEach((b) => { b.onclick = () => { pairIx = Number(b.dataset.pair); draw2(); }; });
      CE.bindChips(body, 'diff', (v) => { diff = Number(v); });
      body.querySelector('[data-go]').onclick = async () => {
        const p = o.pairs[pairIx] || { user_role: '', ai_role: '' };
        try { const s = await CE.api('POST', '/lessons/' + encodeURIComponent(LS.L.id) + '/roleplay', { ai_role: p.ai_role, user_role: p.user_role, difficulty: diff }); LS.rp = { session: s, turns: [], left: s.max_turns, done: false, summary: null }; paintBody(); }
        catch (e) { if (e.proRequired) CE.locked(); else EX.toast(PX.msg(e), 'err'); }
      };
      const nb = body.querySelector('[data-next]'); if (nb) nb.onclick = next;
    };
    draw2();
  }
  function rpChat(body) {
    const R = LS.rp, s = R.session;
    const bubbles = () => R.turns.map((t) => t.role === 'user'
      ? '<div class="ce-b me"><p>' + esc(t.text) + '</p>' + (t.fix ? '<div class="ce-fix"><b>' + Hx('ce.r.better') + '</b> ' + esc(t.fix) + (t.why ? '<small>' + esc(t.why) + '</small>' : '') + '</div>' : '') + '</div>'
      : '<div class="ce-b ai"><span class="ce-who"><b>' + esc(s.ai_role) + '</b></span><p>' + esc(t.text) + '</p><button class="ce-spk" data-say="' + esc(t.text) + '" aria-label="' + Hx('ce.listen') + '">🔊</button></div>').join('');
    const drawChat = () => {
      const userTurns = R.turns.filter((t) => t.role === 'user').length;
      body.innerHTML = '<section class="ex-card ce-rp-h"><b>' + esc(s.scenario) + '</b><small class="muted">' + Hx('ce.r.you') + ' ' + esc(s.user_role) + ' · ' + Hx('ce.r.partner') + ' ' + esc(s.ai_role) + '</small><small class="ce-task-s">' + Hx('ce.r.task') + ' ' + esc(s.task) + '</small></section>' +
        '<div class="ce-chat" id="ceChat">' + (R.turns.length ? bubbles() : '<p class="muted ce-hint">' + Hx('ce.r.you_first') + '</p>') + '</div>' +
        (R.summary ? CE.gradeCard(R.summary) + (R.summary.review_terms && R.summary.review_terms.length ? '<div class="ex-card"><b>' + Hx('ce.r.review_terms') + '</b><div class="chips ce-col">' + R.summary.review_terms.map((x) => '<span class="ce-chip soft">' + esc(x) + '</span>').join('') + '</div></div>' : '') + '<button class="ex-btn wide" data-again>' + Hx('ce.r.again') + '</button>'
          : (R.done ? '' : '<div class="ce-compose"><textarea class="ce-ta" rows="2" id="ceMsg" data-i18n-attr="placeholder:ce.r.ph"></textarea><button class="ex-btn pri" id="ceSend">' + Hx('ce.r.send') + '</button></div><small class="muted">' + Hx('ce.r.left', { n: R.left }) + '</small>') +
            (userTurns >= 2 ? '<button class="ex-btn wide ghost" data-fin>' + Hx('ce.r.finish') + '</button>' : '')) + nextBtn();
      window.AppI18n.apply(body); CE.bindSay(body);
      const ch = body.querySelector('#ceChat'); if (ch) ch.scrollTop = ch.scrollHeight;
      const nb = body.querySelector('[data-next]'); if (nb) nb.onclick = next;
      const ag = body.querySelector('[data-again]'); if (ag) ag.onclick = () => { LS.rp = null; paintBody(); };
      const sd = body.querySelector('#ceSend');
      if (sd) sd.onclick = async () => {
        const ta = body.querySelector('#ceMsg'), text = ta.value.trim();
        if (text.length < 2) return;
        sd.disabled = true; ta.disabled = true;
        body.querySelector('#ceChat').insertAdjacentHTML('beforeend', '<div class="ce-b me"><p>' + esc(text) + '</p></div><div class="ce-b ai typing"><span class="ex-spin" aria-hidden="true"></span></div>');
        try {
          const r = await CE.api('POST', '/roleplay/' + encodeURIComponent(s.id) + '/turn', { text });
          R.turns.push({ role: 'user', text, fix: r.coach.fix, why: r.coach.why }, { role: 'ai', text: r.reply });
          R.left = r.turns_left; R.done = r.done;
          if (r.coach.tip) R.turns[R.turns.length - 1].tip = r.coach.tip;
        } catch (e) { if (e.proRequired) { CE.locked(); return; } EX.toast(PX.msg(e), 'err'); }
        drawChat();
      };
      const fn = body.querySelector('[data-fin]');
      if (fn) fn.onclick = async () => {
        fn.disabled = true;
        fn.insertAdjacentHTML('afterend', '<div class="ex-load sm"><div class="ex-spin" aria-hidden="true"></div><span>' + Hx('ce.s.grading') + '</span></div>');
        try { R.summary = await CE.api('POST', '/roleplay/' + encodeURIComponent(s.id) + '/finish', {}); R.done = true; } catch (e) { if (e.proRequired) { CE.locked(); return; } EX.toast(PX.msg(e), 'err'); }
        drawChat();
      };
    };
    drawChat();
  }

  function quiz(body) {
    body.innerHTML = '<section class="ex-card"><h3>' + Hx('ce.sec.quiz') + '</h3><p class="muted small">' + Hx('ce.q.pass_note', { n: 60 }) + '</p></section><div data-qs="quiz"></div>' + nextBtn();
    qSet(body, 'quiz', LS.L.content.quiz);
  }

  async function finish(body) {
    body.innerHTML = '<div class="ex-load sm"><div class="ex-spin" aria-hidden="true"></div><span>' + Hx('ce.loading') + '</span></div>';
    let r;
    try { r = await CE.api('POST', '/lessons/' + encodeURIComponent(LS.L.id) + '/complete', {}); } catch (e) { if (e.proRequired) { CE.locked(); return; } body.innerHTML = '<div class="ex-err"><p>' + esc(PX.msg(e)) + '</p><button class="ex-btn pri" data-r>' + Hx('wp.retry') + '</button></div>'; body.querySelector('[data-r]').onclick = () => paintBody(); return; }
    if (LS.section !== 'finish') return;
    if (!r.completed) {
      const need = { quiz: ['quiz', 'ce.fin.need_quiz'], practice: ['speaking', 'ce.fin.need_practice'] };
      body.innerHTML = '<section class="ex-card"><h3>' + Hx('ce.fin.not_yet') + '</h3><p>' + Hx('ce.fin.rule', { n: r.pass }) + '</p><ul class="ce-need">' + r.missing.map((m) => '<li><span>' + Hx(need[m][1]) + '</span><button class="ex-btn sm" data-to="' + need[m][0] + '">' + Hx('ce.fin.go') + '</button></li>').join('') + '</ul></section>';
      body.querySelectorAll('[data-to]').forEach((b) => { b.onclick = () => go(b.dataset.to); });
      return;
    }
    await saveProgress();
    let nxt = '';
    try { const c = await CE.api('GET', '/courses/' + encodeURIComponent(LS.cid)); CE.S.course = c; nxt = c.next_lesson; } catch (_) { nxt = ''; }
    CE.S.home = null;
    body.innerHTML = '<section class="px-hero ce-hero"><div class="px-hero-r"><b>' + Hx('ce.fin.done') + '</b><small>' + (r.terms_added ? Hx('ce.fin.terms_added', { n: r.terms_added }) : Hx('ce.fin.done_text')) + '</small></div></section>' +
      (nxt ? '<button class="ex-btn pri wide" data-nxt>' + Hx('ce.fin.next_lesson') + '</button>' : '<div class="ce-scope">' + Hx('ce.road.finished') + '</div>') +
      '<button class="ex-btn wide ghost" data-rev>' + Hx('ce.fin.review') + '</button><button class="ex-btn wide ghost" data-road>' + Hx('ce.fin.roadmap') + '</button>';
    const cid = LS.cid;
    const n = body.querySelector('[data-nxt]'); if (n) n.onclick = () => leave(() => CE.openLesson(nxt, cid));
    body.querySelector('[data-rev]').onclick = () => leave(() => CE.review(cid, 'road'));
    body.querySelector('[data-road]').onclick = () => leave(() => CE.roadmap(cid));
  }
})();
