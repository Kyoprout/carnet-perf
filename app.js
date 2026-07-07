/* app.js — État (localStorage), rendu du DOM, événements, PWA.
 * Architecture : 2 écrans (Séance / Progrès) + nav basse.
 *  - Séance : sélecteur de séances, anneau de progression du jour,
 *    liste accordéon des exos (steppers −/+, un seul ouvert à la fois), swipe.
 *  - Progrès : stats d'assiduité, heatmap 21 j, records + sparklines.
 * Dépend de PROGRAM / EXERCISES_BY_ID (data.js) et de Logic (logic.js). */
(() => {
  'use strict';

  const STORAGE_KEY = 'carnet-perf-v1';
  const SCHEMA = 1;
  const APP_VERSION = 'v13'; // affiché dans le menu — à bumper avec sw.js
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- État ---------------- */
  const emptyState = () => ({
    schema: SCHEMA,
    programStart: Logic.todayISO(), // ancre de la rotation des blocs (2 mois)
    logs: {},        // exId -> [ {date, weight?, sets:[...]}, ... ] trié par date (compat: reps/seconds)
    mobDone: {},     // exId -> [ 'YYYY-MM-DD', ... ]
    done: [],        // [ {date, sessionId}, ... ]
    notes: {},       // exId -> note libre (hauteur de box, réglages…)
    pending: {},     // exId -> { weight?, sets:[...] } séries validées de l'exo en cours
    profile: { name: '' }, // profil local (aucun compte, aucun serveur)
    sessionOrder: PROGRAM.map((s) => s.id), // ordre des onglets / du balayage
    // Semaine type (lundi → dimanche) : séance prévue ou null = repos.
    weekPlan: ['bas-a', 'haut-a', 'mobilite', 'bas-b', 'haut-b', null, null],
    ui: { view: 'seance', session: PROGRAM[0].id },
  });

  let state = load();
  let openEx = null;        // exo actuellement déplié (transient)
  let profileEdit = false;  // édition du prénom en cours (transient)
  let orderEdit = false;    // réorganisation des séances en cours (transient)
  let planMonth = null;     // { y, m } du mois affiché dans Planning (transient)

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyState();
      const p = JSON.parse(raw);
      const s = emptyState();
      return {
        ...s, ...p,
        logs: p.logs || {}, mobDone: p.mobDone || {}, done: p.done || [],
        notes: p.notes || {}, pending: p.pending || {},
        profile: { name: '', ...(p.profile || {}) },
        sessionOrder: Array.isArray(p.sessionOrder) && p.sessionOrder.length ? p.sessionOrder : s.sessionOrder,
        weekPlan: Array.isArray(p.weekPlan) && p.weekPlan.length === 7 ? p.weekPlan : s.weekPlan,
        ui: { ...s.ui, ...(p.ui || {}) },
      };
    } catch {
      return emptyState();
    }
  }
  function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

  /* ---------------- Helpers données ---------------- */
  const historyOf = (exId) => state.logs[exId] || [];

  // Upsert d'un log : une seule entrée par jour (on remplace le geste du jour).
  function putLog(exId, entry) {
    const list = state.logs[exId] ? [...state.logs[exId]] : [];
    const i = list.findIndex((e) => e.date === entry.date);
    if (i >= 0) list[i] = entry; else list.push(entry);
    list.sort((a, b) => a.date.localeCompare(b.date));
    state.logs[exId] = list;
    save();
  }

  function toggleMob(exId) {
    const t = Logic.todayISO();
    const list = state.mobDone[exId] ? [...state.mobDone[exId]] : [];
    const i = list.indexOf(t);
    if (i >= 0) list.splice(i, 1); else list.push(t);
    list.sort();
    state.mobDone[exId] = list;
    save();
  }

  function toggleSessionDone(sessionId) {
    const t = Logic.todayISO();
    const i = state.done.findIndex((s) => s.sessionId === sessionId && s.date === t);
    if (i >= 0) state.done.splice(i, 1);
    else state.done.push({ date: t, sessionId });
    save();
  }

  const sessionById = (id) => PROGRAM.find((s) => s.id === id) || PROGRAM[0];

  // Séances dans l'ordre choisi par l'utilisateur (les inconnues à la fin).
  function orderedSessions() {
    const by = Object.fromEntries(PROGRAM.map((s) => [s.id, s]));
    const seen = new Set();
    const out = [];
    for (const id of state.sessionOrder || []) {
      if (by[id] && !seen.has(id)) { out.push(by[id]); seen.add(id); }
    }
    for (const s of PROGRAM) if (!seen.has(s.id)) out.push(s);
    return out;
  }

  /* ---------------- Blocs / rotation des variantes ---------------- */
  const currentBlock = () => Logic.blockIndex(state.programStart);
  const activeEx = (slot) => slot.variants[currentBlock() % slot.variants.length];

  // Nombre de séries prévues : premier nombre de la cible ("4 × 8" → 4).
  const nsets = (ex) => parseInt(ex.target, 10) || 3;

  // Repos conseillé (secondes) selon la catégorie — l'explosif récupère à fond.
  const REST_BY_CAT = { explosif: 150, compose: 120, isolation: 90, coiffe: 60 };
  const restFor = (ex) => (ex.type === 'hold' ? 60 : (REST_BY_CAT[ex.cat] || 90));

  /* ---------------- Minuteur de repos ---------------- */
  let restState = null;   // { endAt, total }
  let restTimer = null;
  let audioCtx = null;    // créé lors d'un geste utilisateur (contrainte iOS)

  function ensureAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch { /* pas d'audio : le minuteur reste visuel */ }
  }
  function beep() {
    if (!audioCtx) return;
    try {
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t = audioCtx.currentTime;
      [0, .18, .36].forEach((off, i) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.frequency.value = i === 2 ? 1318 : 880;
        o.connect(g); g.connect(audioCtx.destination);
        g.gain.setValueAtTime(.001, t + off);
        g.gain.exponentialRampToValueAtTime(.35, t + off + .02);
        g.gain.exponentialRampToValueAtTime(.001, t + off + .16);
        o.start(t + off); o.stop(t + off + .18);
      });
    } catch { /* silencieux */ }
  }

  function restEl() {
    let el = $('#rest');
    if (!el) {
      el = document.createElement('div');
      el.id = 'rest';
      el.innerHTML = `<button class="rest-inner" data-action="rest-skip">
        <span class="rest-line"><i></i></span>
        <span class="rest-row"><b class="rest-time">0:00</b><span class="rest-lbl">repos — tape pour passer</span></span>
      </button>`;
      document.body.appendChild(el);
    }
    return el;
  }

  function startRest(ex) {
    const total = restFor(ex);
    restState = { endAt: Date.now() + total * 1000, total };
    const el = restEl();
    el.classList.add('show'); el.classList.remove('over');
    clearInterval(restTimer);
    restTimer = setInterval(tickRest, 200);
    tickRest();
  }
  function tickRest() {
    if (!restState) return;
    const el = restEl();
    const left = Math.max(0, restState.endAt - Date.now());
    const s = Math.ceil(left / 1000);
    $('.rest-time', el).textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('.rest-line i', el).style.width = (left / (restState.total * 1000) * 100) + '%';
    if (left <= 0) {
      clearInterval(restTimer); restTimer = null; restState = null;
      el.classList.add('over');
      $('.rest-lbl', el).textContent = 'go !';
      beep();
      if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
      setTimeout(() => el.classList.remove('show', 'over'), 2200);
    }
  }
  function stopRest() {
    clearInterval(restTimer); restTimer = null; restState = null;
    const el = $('#rest'); if (el) el.classList.remove('show', 'over');
  }

  // L'exo a-t-il été loggé aujourd'hui ?
  const loggedToday = (ex) => {
    if (ex.type === 'mob') return (state.mobDone[ex.id] || []).includes(Logic.todayISO());
    const h = historyOf(ex.id);
    return h.length > 0 && h[h.length - 1].date === Logic.todayISO();
  };

  // Progression du jour sur la séance : { done, total }.
  function sessionProgress(s) {
    let done = 0, total = 0;
    for (const slot of s.exercises) { total++; if (loggedToday(activeEx(slot))) done++; }
    return { done, total };
  }

  /* ---------------- Utils DOM ---------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html2el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  const CAT_LABEL = { explosif: 'Explosif', compose: 'Composé', isolation: 'Isolation', coiffe: 'Coiffe (épaule)' };
  const TREND_GLYPH = { up: '↑', down: '↓', flat: '→' };

  function animateCount(el, to, from = 0) {
    if (!el) return;
    if (reducedMotion || from === to || document.hidden) { el.textContent = to; return; }
    const dur = 600, t0 = performance.now();
    let done = false;
    const finish = () => { if (!done) { done = true; el.textContent = to; } };
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step); else finish();
    };
    requestAnimationFrame(step);
    setTimeout(finish, dur + 120);
  }

  function playEnter(scope) {
    if (reducedMotion) return;
    [...scope.querySelectorAll('[data-enter]')].forEach((el, i) => {
      const d = (i * 0.04) + 's';
      el.style.animationDelay = d;
      el.style.setProperty('--d', d); // pour les animations des enfants (filets, sparklines)
      el.classList.add('card-enter');
    });
  }

  let toastTimer = null;
  function toast(msg) {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1600);
  }

  /* ================= ÉCRAN SÉANCE ================= */

  function renderPicker() {
    const chips = orderedSessions().map((s) => {
      const active = s.id === state.ui.session;
      const dot = Logic.doneThisWeek(state.done, s.id) ? '<span class="chip-dot"></span>' : '';
      return `<button class="pick${active ? ' active' : ''}" data-action="select-session" data-session="${s.id}">
        ${esc(s.name)}${dot}</button>`;
    }).join('');
    return `<nav class="picker" id="picker" data-enter>${chips}</nav>`;
  }

  // Fine ligne de progression du jour sous l'en-tête (langage "filets", pas de boîte).
  function daylineHTML(done, total, doneWeek) {
    const pct = total ? Math.round((done / total) * 100) : 0;
    const full = total > 0 && done === total;
    return `
    <div class="dayline" aria-hidden="true"><span class="dayline-fill${full ? ' full' : ''}" style="width:${pct}%"></span></div>
    <div class="dayline-lbl">
      <span id="day-count"${full ? ' class="on"' : ''}>${full ? '✓ tous les exos faits' : `${done}/${total} exos aujourd'hui`}</span>
      <span id="session-week" class="wk${doneWeek ? ' on' : ''}">${doneWeek ? '✓ cette semaine' : 'pas encore cette semaine'}</span>
    </div>`;
  }

  function updateDayProgress() {
    const s = sessionById(state.ui.session);
    const { done, total } = sessionProgress(s);
    const full = total > 0 && done === total;
    const fill = $('.dayline-fill'), lbl = $('#day-count');
    if (fill) {
      fill.style.width = (total ? Math.round((done / total) * 100) : 0) + '%';
      fill.classList.toggle('full', full);
    }
    if (lbl) {
      lbl.textContent = full ? '✓ tous les exos faits' : `${done}/${total} exos aujourd'hui`;
      lbl.classList.toggle('on', full);
    }
  }

  function sessionDoBtn(doneToday) {
    return doneToday
      ? `<button class="linkbtn done" data-action="toggle-done"><span>✓ Séance validée aujourd'hui</span></button>`
      : `<button class="linkbtn" data-action="toggle-done"><span>Valider la séance</span><span class="arrow">⟶</span></button>`;
  }

  // Champ à steppers −/+.
  function stepField(label, field, value, step, decimal) {
    return `
    <div class="stepfield">
      <span class="stepfield-lbl">${label}</span>
      <div class="stepfield-row">
        <button class="step-btn" data-action="step" data-step="${-step}" aria-label="moins">−</button>
        <input data-field="${field}" inputmode="${decimal ? 'decimal' : 'numeric'}" value="${value ?? ''}" placeholder="—">
        <button class="step-btn" data-action="step" data-step="${step}" aria-label="plus">+</button>
      </div>
    </div>`;
  }

  function renderExRow(ex) {
    const done = loggedToday(ex);

    // Mobilité : la ligne entière est la coche.
    if (ex.type === 'mob') {
      return `
      <li class="exrow mob${done ? ' logged' : ''}" data-ex="${ex.id}" data-enter>
        <button class="exrow-head" data-action="mark-mob" data-ex="${ex.id}">
          <div class="exrow-main">
            <span class="exname">${esc(ex.name)}</span>
            <span class="extarget">${esc(ex.target)}</span>
          </div>
          <span class="excheck">${done ? '✓' : ''}</span>
        </button>
      </li>`;
    }

    const hist = historyOf(ex.id);
    const tr = Logic.trend(ex, hist);
    const last = Logic.lastLabel(ex, hist);
    const sg = Logic.suggest(ex, hist);
    const catDot = ex.cat ? `<i class="catdot cat-${ex.cat}" title="${CAT_LABEL[ex.cat]}"></i>` : '';

    // Côté droit de la ligne repliée : coche du jour, ou dernière perf + tendance.
    const side = done
      ? `<span class="excheck">✓</span>`
      : `<div class="exlast-mini">${last ? `<b>${esc(last)}</b>` : '<b class="muted">—</b>'}
          ${tr ? `<span class="trend ${tr}">${TREND_GLYPH[tr]}</span>` : ''}</div>`;

    // Séries en cours (validées une à une) + champs selon le type.
    const pend = state.pending[ex.id] || null;
    const k = pend ? pend.sets.length : 0;
    const n = nsets(ex);
    // Prochaine série pré-remplie : valeur de la série précédente, sinon suggestion.
    const nextVal = pend && pend.sets.length ? pend.sets[pend.sets.length - 1] : null;
    let fields = '';
    if (ex.type === 'charge') {
      fields = stepField('Charge · kg', 'weight', pend && pend.weight != null ? pend.weight : sg.prefill.weight, ex.inc || 2.5, true)
             + stepField(`Reps${ex.perSide ? ' · côté' : ''}`, 'reps', nextVal ?? sg.prefill.reps, 1, false);
    } else if (ex.type === 'reps') {
      fields = stepField(`Reps${ex.perSide ? ' · côté' : ''}`, 'reps', nextVal ?? sg.prefill.reps, 1, false);
    } else if (ex.type === 'hold') {
      fields = stepField(`Secondes${ex.perSide ? ' · côté' : ''}`, 'seconds', nextVal ?? sg.prefill.seconds, 5, false);
    }

    // Ligne d'avancement des séries : chips validées + points restants.
    const chips = Array.from({ length: n }, (_, i) =>
      i < k ? `<span class="setchip on">${pend.sets[i]}</span>` : `<span class="setchip">·</span>`
    ).join('');
    const setline = `
      <div class="setline">
        <span class="setline-lbl">Série ${Math.min(k + 1, n)}/${n}</span>
        <div class="setchips">${chips}</div>
        ${k > 0 ? `<button class="setundo" data-action="undo-set" data-ex="${ex.id}" aria-label="annuler la dernière série">↩</button>` : ''}
      </div>`;
    const validateLbl = k + 1 >= n ? 'Valider la dernière série' : `Valider la série ${k + 1}/${n}`;
    const finishLink = k > 0 && k < n
      ? `<button class="finish-link" data-action="finish-ex" data-ex="${ex.id}">Terminer l'exo maintenant (${k} série${k > 1 ? 's' : ''})</button>`
      : '';

    const reminders = (sg.reminders || []).map((r) => `<li>${esc(r)}</li>`).join('');
    const plan = (sg.plan && sg.plan.length)
      ? `<div class="plan"><span class="plan-lbl">Ensuite</span>${
          sg.plan.map((p) => `<span class="plan-step">${Logic.fmtKg(p.weight)}<em>kg</em>×${p.reps}</span>`).join('<span class="plan-arrow">→</span>')
        }</div>` : '';
    const oneRM = sg.oneRM != null
      ? `<div class="onerm">1RM estimé ≈ <b>${Logic.fmtKg(sg.oneRM)} kg</b> · ne teste pas ton vrai max</div>` : '';
    const sgLabel = sg.stalled ? 'Plateau' : (sg.resumed ? 'Reprise' : 'Suggestion');

    const histRows = hist.slice(-6).reverse().map((e) => {
      const sets = Logic.setsOf(e).join('·');
      let v = '';
      if (ex.type === 'charge') v = `${Logic.fmtKg(e.weight)} kg × ${sets}`;
      else if (ex.type === 'reps') v = `${sets} reps`;
      else if (ex.type === 'hold') v = `${sets} s`;
      return `<li><span>${Logic.fmtDateShort(e.date)}</span><b>${v}</b></li>`;
    }).join('');

    return `
    <li class="exrow${done ? ' logged' : ''}" data-ex="${ex.id}" data-enter>
      <button class="exrow-head" data-action="toggle-ex" data-ex="${ex.id}">
        <div class="exrow-main">
          <span class="exname">${esc(ex.name)}${catDot}</span>
          <span class="extarget">${esc(ex.target)}</span>
        </div>
        <div class="exrow-side">${side}<span class="chev">›</span></div>
      </button>
      <div class="exrow-body"><div class="exrow-inner"><div class="exrow-pad">
        <div class="suggest${sg.stalled ? ' stall' : ''}">
          <span class="suggest-lbl">${sgLabel}</span>
          <div class="suggest-main">${esc(sg.text)}</div>
          ${reminders ? `<ul class="reminders">${reminders}</ul>` : ''}
          ${plan}
          ${oneRM}
        </div>
        <div class="steps">${fields}</div>
        ${setline}
        <button class="linkbtn strong" data-action="validate-set" data-ex="${ex.id}"><span>${validateLbl}</span><span class="arrow">⟶</span></button>
        ${finishLink}
        ${hist.length ? `<details class="hist"><summary>Historique · ${hist.length}</summary><ul class="hist-list">${histRows}</ul></details>` : ''}
        <input class="note-input" data-note="${ex.id}" value="${esc(state.notes[ex.id] || '')}" placeholder="✎ note — hauteur de box, réglages…">
      </div></div></div>
    </li>`;
  }

  function renderSeance() {
    const s = sessionById(state.ui.session);
    const { done, total } = sessionProgress(s);
    const doneToday = Logic.doneToday(state.done, s.id);
    const doneWeek = Logic.doneThisWeek(state.done, s.id);
    const rotates = s.exercises.some((slot) => slot.variants.length > 1);
    const blockTxt = rotates
      ? ` · Bloc ${currentBlock() + 1} · rotation dans ${Logic.daysUntil(Logic.nextRotationISO(state.programStart))} j`
      : '';
    const rows = s.exercises.map((slot) => renderExRow(activeEx(slot))).join('');

    return `
      ${renderPicker()}
      <header class="sess-head" data-enter>
        <h2 class="sess-title">${esc(s.name)}</h2>
        <div class="sess-meta">${esc(s.subtitle)}${blockTxt}</div>
        ${daylineHTML(done, total, doneWeek)}
      </header>
      <div class="session-do" id="session-do" data-enter>${sessionDoBtn(doneToday)}</div>
      <ul class="exlist" id="exlist">${rows}</ul>
      <div class="swipe-hint" data-enter>‹ balaye pour changer de séance ›</div>`;
  }

  function rebuildExList() {
    const s = sessionById(state.ui.session);
    const list = $('#exlist');
    if (list) list.innerHTML = s.exercises.map((slot) => renderExRow(activeEx(slot))).join('');
  }

  /* ================= ÉCRAN PROGRÈS ================= */

  function sparkline(scores, w = 76, h = 26) {
    if (scores.length < 2) return '<span class="spark-empty"></span>';
    const min = Math.min(...scores), max = Math.max(...scores);
    const span = (max - min) || 1;
    const pad = 3;
    const pts = scores.map((s, i) => [
      (pad + (i / (scores.length - 1)) * (w - 2 * pad)).toFixed(1),
      (h - pad - ((s - min) / span) * (h - 2 * pad)).toFixed(1),
    ]);
    const [lx, ly] = pts[pts.length - 1];
    const atRecord = scores[scores.length - 1] >= max - 1e-9;
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
      <polyline pathLength="1" points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${lx}" cy="${ly}" r="2.5" class="${atRecord ? 'dot-rec' : 'dot'}"/></svg>`;
  }

  function recordsLast30() {
    let n = 0;
    const cutoff = Logic.addDays(new Date(), -30);
    for (const s of PROGRAM) for (const slot of s.exercises) for (const ex of slot.variants) {
      if (ex.type === 'mob') continue;
      let best = -Infinity, first = true;
      for (const e of historyOf(ex.id)) {
        const sc = Logic.scoreOf(ex, e);
        if (sc == null) continue;
        if (sc > best + 1e-9) {
          if (!first && Logic.parseISO(e.date) >= cutoff) n++;
          best = sc;
        }
        first = false;
      }
    }
    return n;
  }

  // Grande courbe d'un exercice : tout l'historique, records marqués en vert.
  function bigChart(ex, hist) {
    const pts = hist
      .map((e) => ({ date: e.date, score: Logic.scoreOf(ex, e) }))
      .filter((p) => p.score != null);
    if (pts.length < 2) return '';
    const W = 340, H = 110, padX = 6, padT = 14, padB = 22;
    const min = Math.min(...pts.map((p) => p.score));
    const max = Math.max(...pts.map((p) => p.score));
    const span = (max - min) || 1;
    const X = (i) => padX + (i / (pts.length - 1)) * (W - 2 * padX);
    const Y = (s) => H - padB - ((s - min) / span) * (H - padT - padB);
    // repère les nouveaux records au fil du temps
    let best = -Infinity;
    const dots = pts.map((p, i) => {
      const isRec = p.score > best + 1e-9;
      if (isRec) best = p.score;
      return `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.score).toFixed(1)}" r="${isRec ? 3 : 2}" class="${isRec ? 'bc-rec' : 'bc-dot'}"/>`;
    }).join('');
    const line = pts.map((p, i) => `${X(i).toFixed(1)},${Y(p.score).toFixed(1)}`).join(' ');
    const area = `${padX},${H - padB} ${line} ${(W - padX).toFixed(1)},${H - padB}`;
    const fmtY = (s) => ex.type === 'charge' ? `${Logic.fmtKg(s)} kg (e1RM)` : (ex.type === 'hold' ? `${Math.round(s)} s` : `${Math.round(s)} reps`);
    return `
    <svg class="bigchart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="bcg-${ex.id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#4ADE80" stop-opacity=".16"/>
        <stop offset="1" stop-color="#4ADE80" stop-opacity="0"/>
      </linearGradient></defs>
      <polygon points="${area}" fill="url(#bcg-${ex.id})"/>
      <line x1="${padX}" y1="${H - padB}" x2="${W - padX}" y2="${H - padB}" class="bc-base"/>
      <polyline pathLength="1" points="${line}" class="bc-line"/>
      ${dots}
      <text x="${padX}" y="${H - 7}" class="bc-txt">${Logic.fmtDateShort(pts[0].date)}</text>
      <text x="${W - padX}" y="${H - 7}" text-anchor="end" class="bc-txt">${Logic.fmtDateShort(pts[pts.length - 1].date)}</text>
      <text x="${W - padX}" y="${padT - 4}" text-anchor="end" class="bc-txt bc-max">max ${fmtY(max)}</text>
    </svg>`;
  }

  function recordRow(ex, isActive) {
    const activeDot = isActive ? '<span class="rec-active" title="au programme ce bloc"></span>' : '';
    if (ex.type === 'mob') {
      const dates = state.mobDone[ex.id] || [];
      if (!dates.length) return '';
      return `<div class="rec-row">
        <div class="rec-info"><div class="rec-name">${esc(ex.name)}</div>
          <div class="rec-sub">dernière ${Logic.fmtAgo(dates[dates.length - 1])}</div></div>
        <div class="rec-val"><div class="rec-num">${dates.length}<em>×</em></div></div>
      </div>`;
    }
    const hist = historyOf(ex.id);
    if (!hist.length) return '';
    const rec = Logic.bestRecord(ex, hist);
    if (!rec) return '';
    let val = '', sub = '';
    const bestReps = Logic.maxSet(rec.entry);
    if (ex.type === 'charge') {
      val = `${Logic.fmtKg(rec.entry.weight)}<em>kg</em> × ${bestReps}`;
      if (ex.cat === 'compose' || ex.cat === 'explosif') sub = `e1RM ≈ ${Logic.fmtKg(rec.score)} kg`;
    } else if (ex.type === 'reps') {
      val = `${bestReps}<em>reps</em>`;
    } else if (ex.type === 'hold') {
      val = `${bestReps}<em>s</em>`;
    }
    const scores = hist.map((e) => Logic.scoreOf(ex, e)).filter((s) => s != null);
    const chart = bigChart(ex, hist);
    const row = `<div class="rec-row${chart ? ' openable' : ''}"${chart ? ` data-action="toggle-chart" data-ex="${ex.id}"` : ''}>
      <div class="rec-info"><div class="rec-name">${esc(ex.name)}${activeDot}</div>
        <div class="rec-sub">record ${Logic.fmtAgo(rec.date)}</div></div>
      ${sparkline(scores)}
      <div class="rec-val"><div class="rec-num">${val}</div>${sub ? `<div class="rec-sub">${sub}</div>` : ''}</div>
      ${chart ? '<span class="chev">›</span>' : ''}
    </div>`;
    if (!chart) return row;
    // ligne dépliable : tap → grande courbe (même mécanique accordéon que la séance)
    return `<div class="rec-item">${row}
      <div class="rec-chartwrap"><div class="rec-chartinner"><div class="rec-chartpad">${chart}</div></div></div>
    </div>`;
  }

  function renderProgres() {
    const month = Logic.sessionsThisMonth(state.done);
    const streak = Logic.weekStreak(state.done);
    const band = Logic.activityBand(state.done, 21);
    const n30 = recordsLast30();

    const heatRows = [0, 1, 2].map((r) =>
      `<div class="heat-row">${band.slice(r * 7, r * 7 + 7).map((d, i) =>
        `<span class="heat-cell${d.active ? ' on' : ''}${d.isToday ? ' today' : ''}" style="animation-delay:${(r * 7 + i) * 20}ms" title="${d.date}"></span>`
      ).join('')}</div>`
    ).join('');

    const groups = orderedSessions().map((s) => {
      const rows = s.exercises.map((slot) => {
        const act = activeEx(slot);
        return slot.variants.map((v) => recordRow(v, slot.variants.length > 1 && v.id === act.id)).join('');
      }).join('');
      if (!rows) return '';
      return `<section class="rec-group" data-enter>
        <div class="rec-group-title">${esc(s.name)} · ${esc(s.subtitle)}</div>${rows}
      </section>`;
    }).join('');

    return `
      <header class="sess-head" data-enter>
        <h2 class="sess-title">Progrès</h2>
        <div class="sess-meta">Assiduité · records · long terme
          <span class="rec-badge${n30 ? ' on' : ''}">· ${n30} record${n30 > 1 ? 's' : ''} en 30 j</span></div>
      </header>
      <section class="stats intro" data-enter aria-label="Assiduité">
        <div class="stat"><span class="stat-num" id="stat-month" data-val="${month}">0</span>
          <span class="stat-lbl">séances<br>ce mois</span></div>
        <div class="stat"><span class="stat-num" id="stat-streak" data-val="${streak}">0</span>
          <span class="stat-lbl">semaines<br>de série</span></div>
      </section>
      <section class="dots intro" data-enter>
        <div class="heat" id="band" aria-label="21 derniers jours">${heatRows}</div>
        <div class="heat-legend"><span>il y a 21 j</span><span>aujourd'hui</span></div>
      </section>
      ${groups || `<div class="rec-empty" data-enter>Aucune perf enregistrée pour l'instant.<br>Logge tes premières séances et tes records apparaîtront ici.</div>`}
      <div class="foot-note" data-enter>Données stockées sur cet appareil · aucun compte, aucun serveur.</div>`;
  }

  /* ================= ÉCRAN PLANNING ================= */

  // Initiales d'une séance : "Bas A" → "BA", "Mobilité" → "M".
  const initialsOf = (s) => s.name.split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 2);
  const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

  function renderPlanning() {
    const now = new Date();
    const y = planMonth ? planMonth.y : now.getFullYear();
    const m = planMonth ? planMonth.m : now.getMonth();
    const todayIso = Logic.todayISO();

    // séances faites par date (dans le mois affiché)
    const doneByDate = new Map();
    for (const d of state.done) {
      if (!doneByDate.has(d.date)) doneByDate.set(d.date, []);
      doneByDate.get(d.date).push(d.sessionId);
    }

    // grille : du lundi de la 1re semaine au dimanche de la dernière
    const first = new Date(y, m, 1);
    const start = Logic.addDays(first, -((first.getDay() + 6) % 7));
    const cells = [];
    let plannedCount = 0, doneCount = 0;
    for (let i = 0; i < 42; i++) {
      const d = Logic.addDays(start, i);
      if (i >= 35 && d.getMonth() !== m && d.getDate() <= 7) break; // 6e semaine inutile
      const iso = Logic.toISO(d);
      const inMonth = d.getMonth() === m;
      const isToday = iso === todayIso;
      const plannedId = state.weekPlan[(d.getDay() + 6) % 7];
      const doneIds = doneByDate.get(iso) || [];
      if (inMonth && plannedId) plannedCount++;
      if (inMonth && doneIds.length) doneCount++;

      let tag = '';
      if (doneIds.length) {
        tag = `<span class="cal-tag done">✓ ${esc(initialsOf(sessionById(doneIds[0])))}</span>`;
      } else if (plannedId) {
        const missed = inMonth && iso < todayIso;
        tag = `<span class="cal-tag ${missed ? 'miss' : 'plan'}">${esc(initialsOf(sessionById(plannedId)))}</span>`;
      }
      cells.push(`<div class="cal-day${inMonth ? '' : ' out'}${isToday ? ' today' : ''}">
        <span class="cal-num">${d.getDate()}</span>${tag}</div>`);
    }

    const monthName = first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    const wd = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((l) => `<span class="cal-wd">${l}</span>`).join('');

    // semaine type (tape pour faire défiler : repos → séances…)
    const wpRows = WEEKDAYS.map((day, i) => {
      const id = state.weekPlan[i];
      const s = id ? sessionById(id) : null;
      return `<button class="wp-row" data-action="wp-cycle" data-day="${i}" data-enter>
        <span class="wp-day">${day}</span>
        <span class="wp-val${s ? '' : ' off'}">${s ? esc(s.name) + ' · ' + esc(s.subtitle) : 'Repos'}</span>
      </button>`;
    }).join('');

    return `
      <header class="sess-head" data-enter>
        <h2 class="sess-title">Planning</h2>
        <div class="sess-meta">Prévisionnel du mois · semaine type</div>
      </header>
      <div class="cal" data-enter>
        <div class="cal-head">
          <button class="cal-nav" data-action="plan-prev" aria-label="mois précédent">‹</button>
          <span class="cal-month">${esc(monthName)}</span>
          <button class="cal-nav" data-action="plan-next" aria-label="mois suivant">›</button>
        </div>
        <div class="cal-sum">${plannedCount} séance${plannedCount > 1 ? 's' : ''} prévue${plannedCount > 1 ? 's' : ''} · ${doneCount} jour${doneCount > 1 ? 's' : ''} fait${doneCount > 1 ? 's' : ''}</div>
        <div class="cal-grid">${wd}${cells.join('')}</div>
      </div>
      <section class="wp" data-enter>
        <div class="rec-group-title">Semaine type — tape un jour pour changer</div>
        ${wpRows}
      </section>
      <div class="foot-note" data-enter>Le calendrier projette ta semaine type ; ✓ = séance validée ce jour-là.</div>`;
  }

  /* ================= ÉCRAN RÉORGANISATION ================= */

  function renderOrderScreen() {
    const ord = orderedSessions();
    const rows = ord.map((s, i) => `
      <div class="order-row" data-enter>
        <div class="order-name">${esc(s.name)}<span class="order-sub">${esc(s.subtitle)}</span></div>
        <div class="order-btns">
          <button class="order-btn" data-action="order-up" data-id="${s.id}" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="order-btn" data-action="order-down" data-id="${s.id}" ${i === ord.length - 1 ? 'disabled' : ''}>↓</button>
        </div>
      </div>`).join('');
    return `
    <section class="order">
      <div class="login-kicker" data-enter>Séances</div>
      <h2 class="login-title" data-enter>Réorganise.</h2>
      <p class="login-sub" data-enter>Cet ordre s'applique aux onglets et au balayage.</p>
      ${rows}
      <button class="linkbtn strong" data-action="order-done" data-enter><span>Terminé</span><span class="arrow">⟶</span></button>
    </section>`;
  }

  function attendanceIntro() {
    const m = $('#stat-month'), s = $('#stat-streak');
    if (m) animateCount(m, Number(m.dataset.val), 0);
    if (s) animateCount(s, Number(s.dataset.val), 0);
  }

  /* ================= RENDU GLOBAL & NAV ================= */

  const VIEWS = ['seance', 'planning', 'progres'];
  function syncNav() {
    const v = state.ui.view;
    const idx = Math.max(0, VIEWS.indexOf(v));
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    $('#nav-ind').style.transform = `translateX(${idx * 100}%)`;
  }

  /* ---------------- Mire de connexion (profil local) ---------------- */
  function renderLogin() {
    const cur = (state.profile && state.profile.name) || '';
    return `
    <section class="login">
      <div class="login-kicker" data-enter>${cur ? 'Profil' : 'Bienvenue'}</div>
      <h2 class="login-title" data-enter>${cur ? 'Change ton prénom.' : 'Ton carnet t\'attend.'}</h2>
      <p class="login-sub" data-enter>Ton prénom s'affiche en haut de l'app. Tout reste sur ton téléphone — aucun compte, aucun serveur.</p>
      <input class="login-input" id="login-name" data-enter value="${esc(cur)}" placeholder="Ton prénom"
        maxlength="20" autocomplete="given-name" autocapitalize="words" enterkeyhint="go">
      <button class="linkbtn strong" data-action="login" data-enter><span>${cur ? 'Enregistrer' : 'C\'est parti'}</span><span class="arrow">⟶</span></button>
      ${cur ? `<button class="login-cancel" data-action="login-cancel" data-enter>Annuler</button>` : ''}
    </section>`;
  }

  // Prénom dans la barre du haut.
  function syncWho() {
    const who = $('#who');
    if (!who) return;
    const name = (state.profile && state.profile.name) || '';
    who.textContent = name;
    who.hidden = !name || document.body.classList.contains('login-mode');
  }

  function render() {
    openEx = null;
    const app = $('#app');
    // Pas encore de profil (ou édition demandée) → mire de connexion.
    if (!(state.profile && state.profile.name) || profileEdit) {
      document.body.classList.add('login-mode');
      app.innerHTML = renderLogin();
      playEnter(app);
      syncWho();
      return;
    }
    // Réorganisation des séances (plein écran, nav masquée).
    if (orderEdit) {
      document.body.classList.add('login-mode');
      app.innerHTML = renderOrderScreen();
      playEnter(app);
      syncWho();
      return;
    }
    document.body.classList.remove('login-mode');
    app.innerHTML =
      state.ui.view === 'progres' ? renderProgres()
      : state.ui.view === 'planning' ? renderPlanning()
      : renderSeance();
    playEnter(app);
    syncNav();
    syncWho();
    if (state.ui.view === 'progres') attendanceIntro();
    const pick = $('.pick.active');
    if (pick) pick.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  // Transition directionnelle : sortie brève du contenu, puis entrée depuis le
  // côté opposé (dir 1 = on va "vers la droite", -1 = vers la gauche).
  function transitionTo(dir, apply) {
    const app = $('#app');
    if (reducedMotion) { apply(); render(); return; }
    app.classList.remove('view-in-right', 'view-in-left');
    app.classList.add(dir > 0 ? 'view-out-left' : 'view-out-right');
    setTimeout(() => {
      apply(); render();
      app.classList.remove('view-out-left', 'view-out-right');
      app.classList.add(dir > 0 ? 'view-in-right' : 'view-in-left');
      setTimeout(() => app.classList.remove('view-in-right', 'view-in-left'), 450);
    }, 170);
  }

  function setView(v) {
    if (state.ui.view === v) return;
    const dir = VIEWS.indexOf(v) > VIEWS.indexOf(state.ui.view) ? 1 : -1;
    transitionTo(dir, () => { state.ui.view = v; save(); });
    window.scrollTo({ top: 0 });
  }

  function selectSession(id) {
    if (id === state.ui.session) return;
    const ord = orderedSessions();
    const oldIdx = ord.findIndex((s) => s.id === state.ui.session);
    const newIdx = ord.findIndex((s) => s.id === id);
    transitionTo(newIdx > oldIdx ? 1 : -1, () => { state.ui.session = id; save(); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- Formulaire (une série) ---------------- */
  function readSetInput(exId) {
    const ex = EXERCISES_BY_ID[exId];
    const row = document.querySelector(`.exrow[data-ex="${exId}"]`);
    const num = (sel) => {
      const el = $(sel, row);
      if (!el) return null;
      const v = el.value.trim().replace(',', '.');
      if (v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    if (ex.type === 'charge') {
      const w = num('[data-field=weight]'), r = num('[data-field=reps]');
      if (w == null || r == null || w < 0 || r <= 0) { toast('Renseigne charge et reps'); return null; }
      return { weight: Logic.round05(w), val: Math.round(r) };
    }
    if (ex.type === 'reps') {
      const r = num('[data-field=reps]');
      if (r == null || r <= 0) { toast('Renseigne les reps'); return null; }
      return { val: Math.round(r) };
    }
    if (ex.type === 'hold') {
      const sec = num('[data-field=seconds]');
      if (sec == null || sec <= 0) { toast('Renseigne les secondes'); return null; }
      return { val: Math.round(sec) };
    }
    return null;
  }

  // Re-rend une seule ligne en la gardant dépliée (entre deux séries).
  function refreshRowOpen(exId) {
    const old = document.querySelector(`.exrow[data-ex="${exId}"]`);
    if (!old) return;
    const fresh = html2el(renderExRow(EXERCISES_BY_ID[exId]));
    old.replaceWith(fresh);
    if (openEx === exId) fresh.classList.add('open');
  }

  // Fin d'exo : écrit l'entrée du jour à partir des séries validées.
  function finalizeEx(exId) {
    const ex = EXERCISES_BY_ID[exId];
    const pend = state.pending[exId];
    if (!pend || !pend.sets.length) return;
    const entry = { date: Logic.todayISO(), sets: pend.sets };
    if (ex.type === 'charge') entry.weight = pend.weight;
    delete state.pending[exId];
    putLog(exId, entry); // putLog sauvegarde aussi l'état
    toast('Exo terminé ✓');
    openEx = null;
    rebuildExList();
    updateDayProgress();
    const row = document.querySelector(`.exrow[data-ex="${exId}"]`);
    if (row && !reducedMotion) row.classList.add('just-saved');
  }

  /* ---------------- Événements ---------------- */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const action = t.dataset.action;

    if (action === 'nav') {
      setView(t.dataset.view);

    } else if (action === 'select-session') {
      selectSession(t.dataset.session);

    } else if (action === 'toggle-ex') {
      const row = t.closest('.exrow');
      const wasOpen = row.classList.contains('open');
      document.querySelectorAll('.exrow.open').forEach((r) => r.classList.remove('open'));
      if (!wasOpen) row.classList.add('open');
      openEx = wasOpen ? null : row.dataset.ex;

    } else if (action === 'step') {
      // Stepper − / + : ajuste l'input voisin.
      const rowEl = t.closest('.stepfield-row');
      const input = $('input', rowEl);
      const step = Number(t.dataset.step);
      const cur = Number(String(input.value).trim().replace(',', '.')) || 0;
      let next = cur + step;
      if (next < 0) next = 0;
      input.value = input.dataset.field === 'weight' ? Logic.round05(next) : Math.round(next);
      // le chiffre "roule" dans le sens de l'ajustement (+ monte, − descend)
      input.classList.remove('roll-up', 'roll-down'); void input.offsetWidth;
      input.classList.add(step > 0 ? 'roll-up' : 'roll-down');

    } else if (action === 'validate-set') {
      const exId = t.dataset.ex;
      const ex = EXERCISES_BY_ID[exId];
      const input = readSetInput(exId);
      if (!input) return;
      ensureAudio(); // contexte audio créé sur le geste (contrainte iOS)
      const pend = state.pending[exId] || { sets: [] };
      if (input.weight != null) pend.weight = input.weight;
      pend.sets.push(input.val);
      state.pending[exId] = pend;
      save();
      if (pend.sets.length >= nsets(ex)) {
        finalizeEx(exId);
        startRest(ex); // repos avant l'exo suivant
      } else {
        refreshRowOpen(exId);
        startRest(ex);
      }

    } else if (action === 'undo-set') {
      const exId = t.dataset.ex;
      const pend = state.pending[exId];
      if (pend && pend.sets.length) {
        pend.sets.pop();
        if (!pend.sets.length) delete state.pending[exId];
        save();
        refreshRowOpen(exId);
      }

    } else if (action === 'finish-ex') {
      finalizeEx(t.dataset.ex);

    } else if (action === 'rest-skip') {
      stopRest();

    } else if (action === 'toggle-chart') {
      const item = t.closest('.rec-item');
      if (item) item.classList.toggle('open');

    } else if (action === 'mark-mob') {
      const exId = t.dataset.ex;
      toggleMob(exId);
      const old = document.querySelector(`.exrow[data-ex="${exId}"]`);
      if (old) old.replaceWith(html2el(renderExRow(EXERCISES_BY_ID[exId])));
      updateDayProgress();

    } else if (action === 'toggle-done') {
      toggleSessionDone(state.ui.session);
      const s = sessionById(state.ui.session);
      const doneToday = Logic.doneToday(state.done, s.id);
      const doneWeek = Logic.doneThisWeek(state.done, s.id);
      const doEl = $('#session-do');
      if (doEl) doEl.innerHTML = sessionDoBtn(doneToday);
      const wk = $('#session-week');
      if (wk) { wk.textContent = doneWeek ? '✓ cette semaine' : 'pas encore cette semaine'; wk.classList.toggle('on', doneWeek); }
      const pick = document.querySelector(`.pick[data-session="${s.id}"]`);
      if (pick) {
        let dot = pick.querySelector('.chip-dot');
        if (doneWeek && !dot) { dot = document.createElement('span'); dot.className = 'chip-dot'; pick.appendChild(dot); }
        else if (!doneWeek && dot) dot.remove();
      }
      toast(doneToday ? 'Séance validée ✓' : 'Séance retirée');

    } else if (action === 'plan-prev' || action === 'plan-next') {
      const now = new Date();
      const cur = planMonth || { y: now.getFullYear(), m: now.getMonth() };
      const d = new Date(cur.y, cur.m + (action === 'plan-next' ? 1 : -1), 1);
      planMonth = { y: d.getFullYear(), m: d.getMonth() };
      render();

    } else if (action === 'wp-cycle') {
      // Fait défiler la séance du jour de la semaine type : repos → séances → repos.
      const i = Number(t.dataset.day);
      const ids = [null, ...orderedSessions().map((s) => s.id)];
      const cur = ids.indexOf(state.weekPlan[i]);
      state.weekPlan[i] = ids[(cur + 1) % ids.length];
      save(); render();

    } else if (action === 'order-edit') {
      orderEdit = true; $('#menu').classList.remove('open'); render();
      window.scrollTo({ top: 0 });

    } else if (action === 'order-up' || action === 'order-down') {
      const ord = orderedSessions().map((s) => s.id);
      const i = ord.indexOf(t.dataset.id);
      const j = action === 'order-up' ? i - 1 : i + 1;
      if (i >= 0 && j >= 0 && j < ord.length) {
        [ord[i], ord[j]] = [ord[j], ord[i]];
        state.sessionOrder = ord;
        save(); render();
      }

    } else if (action === 'order-done') {
      orderEdit = false; render();

    } else if (action === 'login') {
      const input = $('#login-name');
      const v = input ? input.value.trim() : '';
      if (!v) { toast('Dis-moi ton prénom'); return; }
      state.profile = { ...state.profile, name: v };
      profileEdit = false;
      save(); render();
      toast(`Salut ${v} 👋`);

    } else if (action === 'login-cancel') {
      profileEdit = false; render();

    } else if (action === 'profile') {
      profileEdit = true; render();
      window.scrollTo({ top: 0 });

    } else if (action === 'menu-toggle') {
      $('#menu').classList.toggle('open');
    } else if (action === 'export') {
      exportJSON(); $('#menu').classList.remove('open');
    } else if (action === 'import') {
      $('#import-file').click(); $('#menu').classList.remove('open');
    } else if (action === 'reset') {
      doReset(); $('#menu').classList.remove('open');
    } else if (action === 'install') {
      doInstall();
    }
  });

  // Entrée dans le champ prénom = valider.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.id === 'login-name') {
      e.preventDefault();
      const b = document.querySelector('[data-action=login]');
      if (b) b.click();
    }
  });

  // Notes par exercice : sauvegarde automatique (légèrement différée) à la frappe.
  let noteTimer = null;
  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-note]');
    if (!el) return;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      const v = el.value.trim();
      if (v) state.notes[el.dataset.note] = v;
      else delete state.notes[el.dataset.note];
      save();
    }, 350);
  });

  // Fermer le menu si on clique ailleurs.
  document.addEventListener('click', (e) => {
    const menu = $('#menu');
    if (menu && menu.classList.contains('open') && !e.target.closest('#menu') && !e.target.closest('[data-action=menu-toggle]')) {
      menu.classList.remove('open');
    }
  });

  // Swipe horizontal = changer de séance (écran Séance uniquement).
  let touchX = null, touchY = null;
  document.addEventListener('touchstart', (e) => {
    if (state.ui.view !== 'seance' || document.body.classList.contains('login-mode')) { touchX = null; return; }
    const t = e.touches[0];
    touchX = t.clientX; touchY = t.clientY;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (touchX == null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchX, dy = t.clientY - touchY;
    touchX = null;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 50) {
      const ord = orderedSessions();
      const idx = ord.findIndex((s) => s.id === state.ui.session);
      const ni = dx < 0 ? idx + 1 : idx - 1;
      if (ni >= 0 && ni < ord.length) selectSession(ord[ni].id);
    }
  }, { passive: true });

  /* ---------------- Export / Import / Reset ---------------- */
  function exportJSON() {
    const data = JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `carnet-perf-${Logic.todayISO()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Export téléchargé');
  }

  function importJSON(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const p = JSON.parse(reader.result);
        if (typeof p !== 'object' || !p) throw new Error('format');
        if (!confirm('Remplacer toutes les données actuelles par ce fichier ?')) return;
        const s = emptyState();
        state = {
          ...s, ...p,
          logs: p.logs || {}, mobDone: p.mobDone || {}, done: p.done || [],
          notes: p.notes || {}, pending: p.pending || {},
          profile: { name: '', ...(p.profile || {}) },
          sessionOrder: Array.isArray(p.sessionOrder) && p.sessionOrder.length ? p.sessionOrder : s.sessionOrder,
          weekPlan: Array.isArray(p.weekPlan) && p.weekPlan.length === 7 ? p.weekPlan : s.weekPlan,
          ui: { ...s.ui, ...(p.ui || {}) },
        };
        save(); render(); toast('Données importées ✓');
      } catch {
        toast('Fichier invalide');
      }
    };
    reader.readAsText(file);
  }

  function doReset() {
    if (!confirm('Réinitialiser TOUT le carnet ? Cette action est irréversible.')) return;
    if (!confirm('Vraiment sûr ? Pense à exporter avant.')) return;
    state = emptyState(); save(); render(); toast('Carnet réinitialisé');
  }

  /* ---------------- PWA : service worker + installation ---------------- */
  let deferredPrompt = null;
  function initPWA() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
      // Quand un nouveau SW prend la main (mise à jour déployée) : au démarrage on
      // recharge direct pour servir la nouvelle version ; en pleine séance, on
      // prévient sans interrompre.
      const startTs = Date.now();
      let hadController = !!navigator.serviceWorker.controller;
      let refreshed = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) { hadController = true; return; } // prise de contrôle initiale : rien à recharger
        if (refreshed) return;
        refreshed = true;
        if (Date.now() - startTs < 60000) location.reload();
        else toast('Mise à jour prête — rouvre l\'app pour l\'appliquer');
      });
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      const b = $('#install-btn');
      if (b) b.hidden = false;
    });
    window.addEventListener('appinstalled', () => {
      const b = $('#install-btn'); if (b) b.hidden = true;
      toast('Installé ✓');
    });
  }
  async function doInstall() {
    if (!deferredPrompt) { toast('Menu du navigateur → « Ajouter à l\'écran d\'accueil »'); return; }
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    const b = $('#install-btn'); if (b) b.hidden = true;
  }

  /* ---------------- Init ---------------- */
  function init() {
    render();
    // Splash d'intro : on laisse l'animation se jouer puis on l'efface.
    const splash = $('#splash');
    if (splash) {
      const dur = reducedMotion ? 150 : 1500;
      setTimeout(() => {
        splash.classList.add('hide');
        setTimeout(() => splash.remove(), 600);
      }, dur);
    }
    // Signale le passage à un nouveau bloc (exercices renouvelés).
    const blk = currentBlock();
    if (state.ui.lastBlock == null) { state.ui.lastBlock = blk; save(); }
    else if (state.ui.lastBlock !== blk) {
      state.ui.lastBlock = blk; save();
      setTimeout(() => toast(`Nouveau bloc ${blk + 1} — exercices renouvelés`), 600);
    }
    const fileInput = $('#import-file');
    if (fileInput) fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) importJSON(e.target.files[0]);
      e.target.value = '';
    });
    // Version affichée en bas du menu (diagnostic mises à jour).
    const menu = $('#menu');
    if (menu && !$('.menu-version', menu)) {
      const v = document.createElement('div');
      v.className = 'menu-version';
      v.textContent = `Carnet ${APP_VERSION}`;
      menu.appendChild(v);
    }
    initPWA();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
