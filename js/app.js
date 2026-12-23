/* =====================================================================
 * GymLog Pro — js/app.js
 * ---------------------------------------------------------------------
 * Interfața aplicației (Vanilla JS, fără framework):
 *   1. Antrenament — tabelul rapid pe exerciții, drop-set, notițe, salvare
 *   2. Cronometrul de pauză plutitor (+ alertă sonoră Web Audio)
 *   3. Istoric — lista antrenamentelor (editare / repetare / ștergere)
 *   4. Progres & Statistici — KPI, grafice, "Azi vs. Tura trecută"
 *   5. Corp — profil biometric, IMC, calorii, greutate corporală
 *   6. Setări — export/import, resetare, șabloane, săli
 *
 * Principii: o singură stare (`state`) salvată automat; evenimente delegate
 * pe document (data-action / data-field); randare prin template strings.
 * ===================================================================== */
(function () {
  'use strict';

  const D = window.GymData;
  const S = window.GymStorage;
  const St = window.GymStats;
  const C = window.GymCharts;
  const Sync = window.GymSync;
  const U = St.util;
  const { esc, num, fmtDate, isNum } = U;

  const APP_VERSION = '2.0.0';
  const BASE_TITLE = document.title;
  let state = null;
  let session = null;            // { mode: 'guest' } sau { mode: 'account', uid, email, name, username }
  let currentTab = null;
  let unlocked = false;          // aplicația e afișată doar după ce știm cine o folosește (invitat / cont verificat)
  let logRoute = 'picker';       // pe telefon: 'picker' (alegi ziua) sau 'session' (pagina antrenamentului)
  let lastRoute = { tab: null, sub: '' };
  const mqMobile = window.matchMedia('(max-width: 767px)');
  const isMobile = () => mqMobile.matches;
  let lastSaved = null;          // rezumatul ultimului antrenament salvat (banner)
  let autofillHintShown = false;
  // Alegeri de vizualizare valabile doar în sesiunea curentă (la redeschidere revin la implicit).
  let progressRange = 'all';     // perioada graficului pe exercițiu: 30 | 90 | 'all'
  let calMonth = null;           // luna afișată în calendarul din Istoric ('YYYY-MM')
  let measureSel = null;         // măsurătoarea afișată pe grafic (tab-ul Corp)
  const cache = { refs: new Map(), recs: new Map() };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtInput = (n) => (isNum(n) ? String(n).replace('.', ',') : '');
  const emptySet = () => ({ kg: null, reps: null, done: false, drops: [] });
  const emptyWarmup = () => ({ kg: null, reps: null, bw: false, done: false });
  const pairOk = (p) => p && isNum(p.reps) && p.reps > 0;

  /* ============================== ICONIȚE ============================== */
  const ICONS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
    login: '<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>',
    logout: '<path d="M14 7l-5 5 5 5"/><path d="M9 12h12"/><path d="M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4"/>',
    cloud: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 7l8.5 6 8.5-6"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    history: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    trophy: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
    chart: '<path d="M3 20h18"/><path d="M6 16v-4M11 16V8M16 16v-6"/><path d="M4 9l6-5 5 4 5-4"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    flame: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
    upload: '<path d="M12 16V5M7 10l5-5 5 5"/><path d="M5 20h14"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2h5"/>',
    note: '<path d="M5 4h14v12l-4 4H5z"/><path d="M9 9h6M9 13h4"/>',
    scale: '<rect x="3" y="4" width="18" height="16" rx="4"/><path d="M8.5 10a3.5 3.5 0 0 1 7 0"/><path d="M12 10l1.5-2"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    pie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    dumbbell: '<path d="M7 7v10M17 7v10M3.5 9.5v5M20.5 9.5v5M7 12h10"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    warn: '<path d="M12 3.5l9 16.5H3z"/><path d="M12 10v4.5M12 17.5h.01"/>',
    save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    gym: '<path d="M3 21V9l9-5 9 5v12"/><path d="M9 21v-7h6v7"/>',
    user: '<circle cx="12" cy="7" r="4"/><path d="M5 21c0-4 3.1-7 7-7s7 3 7 7"/>',
    phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    wifiOff: '<path d="M2 2l20 20"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 12.9a10 10 0 0 1 5.2-2.8"/><path d="M19 12.9a10 10 0 0 0-2.2-1.5"/><path d="M2 8.8a15 15 0 0 1 4.2-2.6"/><path d="M22 8.8a15 15 0 0 0-11.3-3.8"/><path d="M12 20h.01"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  };
  function icon(name, size = 18, cls = '') {
    return '<svg class="ico ' + cls + '" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  /* ============================== AJUTĂTOARE STARE ============================== */
  const EX_INDEX = new Map(D.EXERCISES.map((e) => [e.id, e]));
  /* Un exercițiu care nu mai există (ex: creat pe alt dispozitiv, încă nesincronizat) NU mai e
   * trecut pe ascuns la o grupă oarecare: apare ca „necunoscut” și e numărat separat. */
  function exInfo(id) {
    return EX_INDEX.get(id) || state.customExercises.find((e) => e.id === id) || { id, name: 'Exercițiu necunoscut', muscle: '', group: null, unknown: true };
  }
  const allExercises = () => D.EXERCISES.concat(state.customExercises);
  const NO_GROUP = { label: 'Fără grupă', color: '#64748b' };
  const groupOf = (exId) => D.GROUPS[exInfo(exId).group] || NO_GROUP;
  const tplById = (id) => state.templates.find((t) => t.id === id);
  const tplColor = (id) => (tplById(id) || {}).color || '#7b8cff';
  const tplName = (w) => (tplById(w.templateId) || {}).name || w.title || 'Antrenament';

  function commit() {
    S.scheduleSave(state);
    setSaveStatus('saving');
  }
  function clearCaches() { cache.refs.clear(); cache.recs.clear(); }

  const isAccount = () => !!(session && session.mode === 'account');

  /* Indicatorul din antet: "Salvat automat" (invitat) sau starea sincronizării (cont). */
  function setSaveStatus(kind) {
    const el = $('#save-status');
    if (!el) return;
    const txt = $('.txt', el);
    let label;
    let cls = '';
    if (kind === 'saving') { label = 'Se salvează…'; cls = 'is-saving'; }
    else if (kind === 'off') { label = 'Fără salvare automată'; cls = 'is-off'; }
    else if (isAccount()) {
      const st = Sync.status;
      const d = Sync.lastSyncAt;
      if (st === 'synced') label = 'Sincronizat' + (d ? ' · ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) : '');
      else if (st === 'offline') { label = 'Offline · se trimite când revine internetul'; cls = 'is-saving'; }
      else if (st === 'error') { label = 'Eroare de sincronizare'; cls = 'is-off'; }
      else { label = 'Se sincronizează…'; cls = 'is-saving'; }
    } else {
      const d = S.lastSavedAt || new Date();
      label = 'Salvat automat · ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }
    el.classList.toggle('is-saving', cls === 'is-saving');
    el.classList.toggle('is-off', cls === 'is-off');
    txt.textContent = label;
    el.title = label;
  }

  /* ============================== NAVIGAȚIE (hash) ============================== */
  const TABS = { log: 'antrenament', history: 'istoric', progress: 'progres', body: 'corp', settings: 'setari' };
  const HASH_TO_TAB = Object.fromEntries(Object.entries(TABS).map(([k, v]) => [v, k]));

  function go(tab) {
    const h = '#' + TABS[tab];
    if (location.hash === h) setTab(tab);
    else location.hash = h; // → hashchange → onRoute → setTab
  }

  /* #antrenament = alegerea zilei · #antrenament/sesiune = pagina antrenamentului (pe telefon) */
  function parseHash() {
    const [t, sub] = location.hash.slice(1).split('/');
    return { tab: HASH_TO_TAB[t] || null, sub: sub || '' };
  }
  function onRoute() {
    const { tab, sub } = parseHash();
    const prev = lastRoute;
    if (tab === 'log') {
      if (sub === 'sesiune' && state.draft) logRoute = 'session';
      else if (sub === 'sesiune') { logRoute = 'picker'; history.replaceState(null, '', '#antrenament'); }
      else if (state.draft && isMobile() && prev.tab !== 'log') {
        // Vii din alt tab și ai un antrenament în lucru → direct la el.
        logRoute = 'session';
        history.replaceState(null, '', '#antrenament/sesiune');
      } else logRoute = 'picker';
    }
    lastRoute = { tab: tab || 'log', sub: logRoute === 'session' && (tab || 'log') === 'log' ? 'sesiune' : '' };
    if (unlocked) setTab(tab || 'log');
  }
  /* Deschide pagina antrenamentului în lucru (pe telefon e o pagină separată, cu „înapoi”).
   * Din lista de zile intrăm cu pushState (marcat), ca „← Antrenamente” și butonul Înapoi
   * al telefonului să ducă exact înapoi la listă. */
  function openSession() {
    if (!state.draft) return;
    if (!isMobile()) { if (currentTab !== 'log') go('log'); else renderLog(); scrollToList(); return; }
    if (location.hash === '#antrenament/sesiune') { logRoute = 'session'; setTab('log'); return; }
    if (currentTab === 'log' && logRoute === 'picker') { history.pushState({ gl: 'from-picker' }, '', '#antrenament/sesiune'); onRoute(); }
    else location.hash = '#antrenament/sesiune';
  }
  function closeSession() {
    if (history.state && history.state.gl === 'from-picker') { history.back(); return; }
    history.replaceState(null, '', '#antrenament');
    onRoute();
  }
  function scrollToList() {
    requestAnimationFrame(() => { const l = $('#ex-list'); if (l) l.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  }

  function setTab(tab) {
    if (!TABS[tab]) tab = 'log';
    if (!unlocked) return;
    const changed = tab !== currentTab || tab === 'log';
    currentTab = tab;
    state.ui.tab = tab;
    $$('.tab').forEach((a) => {
      const on = a.dataset.tab === tab;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $$('.view').forEach((v) => v.classList.toggle('is-active', v.dataset.view === tab));
    render(tab);
    if (changed) window.scrollTo(0, 0);
    commit();
  }

  function render(tab = currentTab) {
    if (tab === 'log') renderLog();
    else if (tab === 'history') renderHistory();
    else if (tab === 'progress') renderProgress();
    else if (tab === 'body') renderBody();
    else if (tab === 'settings') renderSettings();
  }

  /* =====================================================================
   * 1. ANTRENAMENT — tabelul rapid
   * ===================================================================== */
  function refPred() {
    const d = state.draft;
    return (w) => w.id !== d.editingId && w.date <= d.date;
  }
  /* Referința "Ultima dată" (memorată, ca să nu recalculăm la fiecare tastă). */
  function getRef(wex) {
    const key = wex.exId + '|' + wex.gym + '|' + state.draft.date;
    if (!cache.refs.has(key)) cache.refs.set(key, St.lastReference(state.workouts, wex.exId, wex.gym, refPred()));
    return cache.refs.get(key);
  }
  function getRecord(wex) {
    const key = wex.exId + '|' + wex.gym + '|' + state.draft.date;
    if (!cache.recs.has(key)) cache.recs.set(key, St.recordFor(state.workouts.filter(refPred()), wex.exId, wex.gym, state.draft.editingId));
    return cache.recs.get(key);
  }
  const refSet = (ref, key) => (ref ? (key === 'w' ? ref.wex.warmup : ref.wex.sets[key]) : null);

  function renderLog() {
    const el = $('#view-log');
    const d = state.draft;
    const mobile = isMobile();
    if (d && mobile && logRoute === 'session') {
      el.innerHTML = sessionBarHTML(d) + draftHTML(d);
      Fab.update();
      return;
    }
    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="h1">${d && !mobile ? esc(d.title) : 'Antrenament nou'}</h1>
          <p class="lead">${d && !mobile
            ? 'Completează tabelul cu <b>kg × repetări</b>. Bifează ✓ seria ca să pornească pauza. Valorile gri = ce ai făcut data trecută.'
            : 'Alege ziua de azi — exercițiile se încarcă automat, împreună cu ce ai ridicat data trecută.'}</p>
        </div>
        <button type="button" class="btn btn-sm" data-action="go" data-tab="settings" data-focus="templates-card">${icon('edit', 15)} Creează / editează șabloane</button>
      </div>
      ${lastSaved && !d ? savedBannerHTML() : ''}
      ${d && mobile ? continueCardHTML(d) : ''}
      <div class="tpl-grid">${state.templates.map(tplCardHTML).join('')}</div>
      ${d ? (mobile ? '' : draftHTML(d)) : emptyLogHTML()}`;
    Fab.update();
  }

  /* Bara de sus a paginii de antrenament (telefon): înapoi la listă + progres. */
  function sessionBarHTML(d) {
    const st = draftStats();
    return `<div class="session-bar">
      <button type="button" class="session-back" data-action="session-back" aria-label="Înapoi la lista de antrenamente">${icon('left', 18)}<span>Antrenamente</span></button>
      <span class="tpl-badge session-title" style="--c:${esc(tplColor(d.templateId))}">${esc(d.title)}</span>
      <span class="session-prog" data-draft-prog title="Serii bifate">${st.done}/${st.total}</span>
    </div>`;
  }

  /* Pe telefon, în lista de zile: cardul care te duce înapoi la antrenamentul în lucru. */
  function continueCardHTML(d) {
    const st = draftStats();
    const mins = draftMinutes(d);
    return `<button type="button" class="continue-card" style="--c:${esc(tplColor(d.templateId))}" data-action="open-session">
      <span class="cc-ico">${icon('dumbbell', 20)}</span>
      <span class="cc-main"><span class="cc-title">Continuă: ${esc(d.title)}</span>
        <span class="cc-sub">${d.editingId ? 'Editezi un antrenament salvat · ' : 'În lucru · '}${st.done}/${st.total} serii bifate${mins ? ' · ' + mins + ' min' : ''}</span></span>
      <span class="cc-go">${icon('right', 18)}</span>
    </button>`;
  }

  function tplCardHTML(t, i) {
    const last = St.sortedWorkouts(state.workouts).reverse().find((w) => w.templateId === t.id);
    const active = state.draft && state.draft.templateId === t.id;
    return `<button type="button" class="tpl-card ${active ? 'is-active' : ''}" style="--c:${esc(t.color)}" data-action="start-template" data-id="${esc(t.id)}">
      ${active ? '<span class="tpl-active-tag">În lucru</span>' : ''}
      <span class="tpl-num">${i + 1}</span>
      <span class="tpl-name">${esc(t.name)}</span>
      <span class="tpl-sub">${esc(t.subtitle)}</span>
      <span class="tpl-meta"><span>${U.plural(t.items.length, 'exercițiu', 'exerciții')}</span><span>·</span><span>${last ? 'ultima dată ' + fmtDate(last.date) : 'încă nefolosit'}</span></span>
    </button>`;
  }

  function emptyLogHTML() {
    const recent = St.sortedWorkouts(state.workouts).slice(-3).reverse();
    return `<div class="card empty mt-5">
      <div class="empty-ico">${icon('dumbbell', 28)}</div>
      <h3>Alege o zi de antrenament</h3>
      <p class="max-w-[520px] mx-auto">Apasă pe unul dintre șabloanele de mai sus. Tabelul se completează cu exercițiile zilei, iar în capul fiecărui exercițiu vezi exact ce ai de bătut.</p>
      ${recent.length ? `<div class="flex flex-wrap justify-center gap-2 mt-5">${recent.map((w) => `<button type="button" class="chip" data-action="history-dup" data-id="${esc(w.id)}">${icon('copy', 13)} Repetă ${esc(tplName(w))} (${fmtDate(w.date)})</button>`).join('')}</div>` : ''}
    </div>`;
  }

  function savedBannerHTML() {
    const s = lastSaved;
    return `<div class="saved-banner mb-5">
      <span class="ok-ico">${icon('check', 22)}</span>
      <div class="flex-1 min-w-[220px]">
        <div class="font-bold">Antrenament salvat — ${esc(s.title)}, ${fmtDate(s.date)}</div>
        <div class="text-sm muted">${U.plural(s.exercises, 'exercițiu', 'exerciții')} · ${U.plural(s.sets, 'serie', 'serii')} · ${num(Math.round(s.volume))} kg ridicate${s.prs ? ` · <b class="t-gold">${U.plural(s.prs, 'record nou', 'recorduri noi')}</b>` : ''}</div>
      </div>
      <button type="button" class="btn btn-sm" data-action="see-progress" data-id="${esc(s.id)}">${icon('chart', 15)} Vezi progresul</button>
      <button type="button" class="icon-btn" data-action="dismiss-banner" aria-label="Închide mesajul">${icon('x', 16)}</button>
    </div>`;
  }

  function draftHTML(d) {
    const color = tplColor(d.templateId);
    const orig = d.editingId ? state.workouts.find((w) => w.id === d.editingId) : null;
    return `
      <div class="card draft-head ${isMobile() ? 'mt-3' : 'mt-5'}">
        <div class="flex flex-wrap items-center gap-3">
          ${isMobile() ? '' : `<span class="tpl-badge" style="--c:${esc(color)}">${esc(d.title)}</span>`}
          ${orig ? `<span class="badge badge-new">${icon('edit', 13)} Editezi antrenamentul din ${fmtDate(orig.date)}</span>` : ''}
          <span class="text-sm muted" data-draft-stats>${draftStatsText()}</span>
          <label class="flex items-center gap-2 ml-auto text-sm muted">${icon('calendar', 16)} Data
            <input type="date" class="input input-sm w-auto" data-draft="date" value="${esc(d.date)}" max="${U.addDays(U.today(), 1)}" aria-label="Data antrenamentului">
          </label>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="foot-label">${icon('note', 13)} Notă antrenament</span>
          <div class="chip-row">${D.NOTE_TAGS.map((t) => `<button type="button" class="chip ${d.tags.includes(t) ? 'is-on' : ''}" data-action="wtag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
          <input class="input input-sm flex-1 min-w-[180px]" data-draft="note" maxlength="2000" placeholder="Ex: am dormit puțin, sală aglomerată…" value="${esc(d.note)}" aria-label="Notă antrenament">
        </div>
      </div>
      <div class="ex-list mt-4" id="ex-list">${d.exercises.map(exCardHTML).join('')}</div>
      <button type="button" class="add-ex-btn" data-action="add-exercise">${icon('plus', 18)} Adaugă exercițiu</button>
      <div id="finish-slot">${finishCardHTML()}</div>`;
  }

  /* Starea unui exercițiu din antrenamentul în lucru:
   *   neînceput  – nicio valoare
   *   început    – are doar încălzire / valori incomplete, dar nicio serie de lucru
   *   în lucru   – are serii de lucru, nu toate bifate
   *   finalizat  – toate seriile completate sunt bifate (seriile goale rămase nu contează) */
  function exStatus(wex) {
    const valid = wex.sets.filter(pairOk);
    const half = wex.sets.filter((s) => !pairOk(s) && (isNum(s.kg) || isNum(s.reps)));
    const anyInput = valid.length || half.length || isNum(wex.warmup.kg) || isNum(wex.warmup.reps) || wex.warmup.done;
    if (!anyInput) return { key: 'neinceput', label: 'Neînceput' };
    if (!valid.length) return { key: 'inceput', label: pairOk(wex.warmup) ? 'Doar încălzire' : 'Început · fără serii' };
    const ticked = valid.filter((x) => x.done).length;
    if (ticked === valid.length && !half.length) return { key: 'gata', label: 'Finalizat · ' + U.plural(valid.length, 'serie', 'serii') };
    return { key: 'lucru', label: `În lucru · ${ticked}/${valid.length} bifate` };
  }
  const statusChipHTML = (wex) => { const st = exStatus(wex); return `<span class="ex-status st-${st.key}" data-ex-status>${esc(st.label)}</span>`; };

  function exCardHTML(wex, i) {
    const info = exInfo(wex.exId);
    const g = groupOf(wex.exId);
    const n = state.draft.exercises.length;
    const ref = getRef(wex);
    const complete = exStatus(wex).key === 'gata';
    return `<article class="ex-card ${complete ? 'is-complete' : ''}" data-ex="${i}" style="--c:${g.color}">
      <header class="ex-head">
        <div class="ex-title-row">
          <span class="ex-idx">${i + 1}</span>
          <div class="ex-title min-w-0">
            <h3 class="ex-name">${esc(info.name)}</h3>
            <div class="ex-muscle">${esc(info.muscle || g.label)}${info.muscle && !info.muscle.toLowerCase().includes(g.label.toLowerCase()) ? ' · ' + esc(g.label) : ''}${info.bodyweight ? ' · cu greutatea corpului' : ''} ${statusChipHTML(wex)}</div>
          </div>
          <div class="ex-tools">
            <select class="select gym-select ${wex.gym !== 'General' ? 'is-custom' : ''}" data-field="gym" aria-label="Sală / aparat" title="Sala sau aparatul (contează la scripeți)">
              ${state.gyms.map((gm) => `<option value="${esc(gm)}" ${gm === wex.gym ? 'selected' : ''}>${gm === 'General' ? 'Sală: General' : 'Sală: ' + esc(gm)}</option>`).join('')}
              <option value="__new">+ Sală nouă…</option>
            </select>
            <select class="select rest-select" data-field="rest" aria-label="Pauza după fiecare serie" title="Pauza după fiecare serie — ținută minte pentru acest exercițiu">
              ${D.REST_OPTIONS.map((v) => `<option value="${v}" ${v === restFor(wex.exId) ? 'selected' : ''}>Pauză ${v}s</option>`).join('')}
            </select>
            <button type="button" class="icon-btn" data-action="ex-up" ${i === 0 ? 'disabled' : ''} title="Mută mai sus" aria-label="Mută mai sus">${icon('up', 16)}</button>
            <button type="button" class="icon-btn" data-action="ex-down" ${i === n - 1 ? 'disabled' : ''} title="Mută mai jos" aria-label="Mută mai jos">${icon('down', 16)}</button>
            <button type="button" class="icon-btn danger" data-action="ex-remove" title="Șterge exercițiul" aria-label="Șterge exercițiul">${icon('trash', 16)}</button>
          </div>
        </div>
        ${refLineHTML(wex, ref)}
      </header>
      <div class="sets-grid">
        ${cellHTML(wex, 'w', wex.warmup, ref)}
        ${wex.sets.map((st, j) => cellHTML(wex, j, st, ref)).join('')}
        <button type="button" class="add-set" data-action="add-set">${icon('plus', 18)}<span>Adaugă serie</span></button>
      </div>
      <footer class="ex-foot">
        <span class="foot-label">${icon('note', 13)} Notiță</span>
        <div class="chip-row">${D.NOTE_TAGS.map((t) => `<button type="button" class="chip ${wex.tags.includes(t) ? 'is-on' : ''}" data-action="tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <input class="input note-input" data-field="note" maxlength="2000" placeholder="Text liber…" value="${esc(wex.note)}" aria-label="Notiță exercițiu">
      </footer>
    </article>`;
  }

  /* Rândul "Ultima dată (20 Nov): Înc: 50×12 | S1: 120×12 | ..." */
  function refLineHTML(wex, ref) {
    if (!ref) {
      return `<div class="last-ref is-empty">${icon('sparkle', 15)}<span>Prima dată la acest exercițiu${wex.gym !== 'General' ? ' în ' + esc(wex.gym) : ''} — azi stabilești reperul.</span></div>`;
    }
    const r = ref.wex;
    const parts = [];
    if (pairOk(r.warmup)) parts.push(`<span><em class="k">Înc:</em> ${r.warmup.bw ? '0' : num(r.warmup.kg || 0)}×${r.warmup.reps}</span>`);
    r.sets.forEach((s, i) => {
      if (!pairOk(s)) return;
      const drops = (s.drops || []).filter(pairOk).map((dp) => ' + ' + U.pair(dp.kg || 0, dp.reps)).join('');
      parts.push(`<span><em class="k">S${i + 1}:</em> ${U.pair(s.kg || 0, s.reps)}${drops}</span>`);
    });
    const where = ref.sameGym && r.gym !== 'General' ? ' · ' + esc(r.gym) : '';
    const warn = ref.sameGym ? '' : `<span class="warn">${icon('warn', 13)} altă sală (${esc(r.gym)}) — greutățile pot diferi</span>`;
    const tags = (r.tags || []).length ? `<span class="badge">${esc(r.tags.join(', '))}</span>` : '';
    const fill = parts.length ? `<button type="button" class="ref-fill" data-action="fill-last" title="Completează căsuțele goale cu valorile de data trecută">${icon('copy', 13)} Ca data trecută</button>` : '';
    return `<div class="last-ref">${icon('history', 15)}<span class="lr-title">Ultima dată (${fmtDate(ref.workout.date)}${where}):</span> ${parts.join('<i class="sep">|</i>') || '<span class="muted">doar notițe</span>'} ${tags} ${warn}${fill}</div>`;
  }

  /* Pauza după o serie: cea ținută minte pentru exercițiu, altfel cea implicită. */
  const restFor = (exId) => state.exerciseRest[exId] || state.settings.restSeconds;

  /* "Ca data trecută": completează DOAR căsuțele goale (încălzire, serii, drop-uri),
   * adaugă seriile / drop-urile care lipsesc și nu bifează nimic. Întoarce câte căsuțe a completat. */
  function fillFromRef(wex, r) {
    let n = 0;
    const fill = (dst, src, isWarmup) => {
      if (!pairOk(src)) return;
      if (isWarmup && src.bw && !dst.bw && !isNum(dst.kg) && !isNum(dst.reps)) { dst.bw = true; dst.kg = 0; n += 1; }
      if (!dst.bw && !isNum(dst.kg)) { dst.kg = isNum(src.kg) ? src.kg : 0; n += 1; }
      if (!isNum(dst.reps)) { dst.reps = src.reps; n += 1; }
    };
    fill(wex.warmup, r.warmup, true);
    r.sets.forEach((s, i) => {
      if (!pairOk(s)) return;
      while (wex.sets.length <= i) wex.sets.push(emptySet());
      const dst = wex.sets[i];
      fill(dst, s, false);
      (s.drops || []).forEach((dp, j) => {
        if (!pairOk(dp)) return;
        while (dst.drops.length <= j) dst.drops.push({ kg: null, reps: null });
        fill(dst.drops[j], dp, false);
      });
    });
    return n;
  }

  /* Durata antrenamentului în lucru, de la prima serie bifată (minute). */
  const draftMinutes = (d) => (d && d.firstDoneAt ? Math.max(1, Math.round((Date.now() - d.firstDoneAt) / 60000)) : null);

  /* O serie: eticheta, kg × repetări, bifa, drop-set-urile și insigna de progres.
   * Pe telefon devine un rând (S1 | kg × rep | ✓) — câmpurile au loc pentru valori ca 102,5. */
  function cellHTML(wex, key, set, ref) {
    const isW = key === 'w';
    const rset = refSet(ref, key);
    const label = isW ? 'Încălzire' : 'Seria ' + (key + 1);
    const short = isW ? 'Înc.' : 'S' + (key + 1);
    const bwEx = !!exInfo(wex.exId).bodyweight;
    const bw = isW && set.bw;
    const phKg = rset && pairOk(rset) ? (rset.bw ? '0' : num(rset.kg || 0)) : (bwEx ? 'liber' : '–');
    const phReps = rset && pairOk(rset) ? rset.reps : '–';
    return `<div class="set-cell ${isW ? 'is-warmup' : ''} ${set.done ? 'is-done' : ''}" data-set="${key}">
      <div class="cell-label-wrap">
        <span class="cell-label"><span class="cl-long">${label}</span><span class="cl-short" aria-hidden="true">${short}</span></span>
        ${isW ? '' : `<button type="button" class="icon-btn xs danger" data-action="remove-set" title="Șterge seria" aria-label="Șterge ${label}">${icon('x', 12)}</button>`}
      </div>
      <div class="pair">
        <label class="num-wrap"><input class="num" data-field="kg" inputmode="decimal" enterkeyhint="next" autocomplete="off" maxlength="7" placeholder="${bw ? 'liber' : phKg}" value="${bw ? '' : fmtInput(set.kg)}" ${bw ? 'disabled' : ''} aria-label="${label}: kilograme"><span class="unit">kg</span></label>
        <span class="times">×</span>
        <label class="num-wrap"><input class="num" data-field="reps" inputmode="numeric" enterkeyhint="next" autocomplete="off" maxlength="3" placeholder="${phReps}" value="${isNum(set.reps) ? set.reps : ''}" aria-label="${label}: repetări"><span class="unit">rep</span></label>
      </div>
      <button type="button" class="check-btn ${set.done ? 'is-on' : ''}" data-action="done" aria-pressed="${set.done}" title="${set.done ? 'Seria e bifată (apasă ca să o debifezi)' : 'Bifează seria și pornește pauza'}" aria-label="Bifează ${label}">${icon('check', 16)}</button>
      ${(set.drops || []).length ? `<div class="drops">${set.drops.map((dp, j) => dropHTML(dp, j, rset)).join('')}</div>` : ''}
      <div class="cell-foot">
        ${isW
          ? `<label class="bw-toggle"><input type="checkbox" data-field="bw" ${set.bw ? 'checked' : ''}> La liber / 0 kg</label>`
          : '<button type="button" class="drop-btn" data-action="add-drop" title="Adaugă un drop-set în aceeași serie">+ Drop</button>'}
        <span class="delta-slot">${isW ? '' : deltaHTML(wex, key, set, rset)}</span>
      </div>
    </div>`;
  }

  function dropHTML(dp, j, rset) {
    const rd = rset && rset.drops && rset.drops[j];
    return `<div class="drop-row" data-drop="${j}">
      <span class="drop-arrow" title="Drop-set">↳</span>
      <label class="num-wrap"><input class="num" data-field="drop-kg" inputmode="decimal" enterkeyhint="next" autocomplete="off" maxlength="7" placeholder="${rd && isNum(rd.kg) ? num(rd.kg) : '–'}" value="${fmtInput(dp.kg)}" aria-label="Drop ${j + 1}: kilograme"><span class="unit">kg</span></label>
      <span class="times">×</span>
      <label class="num-wrap"><input class="num" data-field="drop-reps" inputmode="numeric" enterkeyhint="next" autocomplete="off" maxlength="3" placeholder="${rd && isNum(rd.reps) ? rd.reps : '–'}" value="${isNum(dp.reps) ? dp.reps : ''}" aria-label="Drop ${j + 1}: repetări"><span class="unit">rep</span></label>
      <button type="button" class="icon-btn xs danger" data-action="remove-drop" title="Șterge drop-ul" aria-label="Șterge drop-ul ${j + 1}">${icon('x', 12)}</button>
    </div>`;
  }

  /* Insigna din colțul celulei: Record! / ▲ +5 kg / = egal / ▼ −1 rep */
  function deltaHTML(wex, key, set, rset) {
    if (!pairOk(set)) return '';
    const cur = { kg: isNum(set.kg) ? set.kg : 0, reps: set.reps };
    const rec = getRecord(wex);
    if (rec && (cur.kg > rec.kg || (cur.kg === rec.kg && cur.reps > rec.reps))) {
      return `<span class="delta pr" title="Record personal! Înainte: ${U.pair(rec.kg, rec.reps)} (${fmtDate(rec.date)})">${icon('trophy', 12)} Record!</span>`;
    }
    if (!pairOk(rset)) return '';
    const c = St.compareSets(cur, { kg: rset.kg || 0, reps: rset.reps });
    let txt;
    if (c.status === 'up') txt = '▲ ' + (c.dKg > 0 ? '+' + num(c.dKg) + ' kg' : '+' + c.dReps + ' rep');
    else if (c.status === 'down') txt = '▼ ' + (c.dKg < 0 ? '−' + num(-c.dKg) + ' kg' : '−' + -c.dReps + ' rep');
    else txt = c.dKg === 0 && c.dReps === 0 ? '= egal' : '≈ similar';
    return `<span class="delta ${c.status}" title="Față de data trecută: ${U.pair(rset.kg || 0, rset.reps)}">${txt}</span>`;
  }

  function draftStats() {
    let total = 0; let done = 0; let vol = 0;
    for (const wex of state.draft.exercises) {
      for (const st of wex.sets) {
        total += 1;
        if (st.done) done += 1;
        if (pairOk(st)) {
          vol += (st.kg || 0) * st.reps;
          for (const dp of st.drops || []) if (pairOk(dp)) vol += (dp.kg || 0) * dp.reps;
        }
      }
    }
    return { total, done, vol };
  }
  function draftStatsText() {
    const st = draftStats();
    const mins = draftMinutes(state.draft);
    return `${U.plural(state.draft.exercises.length, 'exercițiu', 'exerciții')} · <b>${st.done}/${st.total}</b> serii bifate${mins ? ` · <b data-duration>${mins}</b> min` : ''} · <b>${num(Math.round(st.vol))}</b> kg`;
  }

  /* Cardul de la finalul antrenamentului: rezumat + Salvează / Renunță (nu mai stă lipit pe ecran). */
  function finishCardHTML() {
    const d = state.draft;
    const st = draftStats();
    const editing = !!d.editingId;
    const mins = draftMinutes(d);
    const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
    const unworked = d.exercises.filter((e) => ['neinceput', 'inceput'].includes(exStatus(e).key));
    return `<section class="finish-card" id="finish-card" aria-label="Finalizează antrenamentul">
      <div class="fc-head">
        <span class="fc-ico">${icon('flag', 20)}</span>
        <div class="min-w-0"><h3 class="fc-title">${editing ? 'Gata cu modificările?' : 'Ai terminat antrenamentul?'}</h3>
          <p class="fc-sub">${st.done === st.total && st.total ? 'Toate seriile sunt bifate — salvează ca să apară în istoric și în progres.' : 'Poți salva oricând; seriile goale nu se salvează.'}</p></div>
      </div>
      <div class="fc-stats">
        <div class="stat-box"><div class="v">${st.done}/${st.total}</div><div class="l">serii bifate</div><div class="progress-mini mt-2" aria-hidden="true"><span style="width:${pct}%"></span></div></div>
        <div class="stat-box"><div class="v">${mins ? mins + ' min' : '–'}</div><div class="l">durată</div></div>
        <div class="stat-box"><div class="v">${num(Math.round(st.vol))}</div><div class="l">kg ridicate</div></div>
      </div>
      ${unworked.length ? `<p class="fc-note">${icon('info', 14)} <span><b>Fără serii de lucru:</b> ${unworked.map((e) => esc(shortName(exInfo(e.exId).name))).join(', ')} — ${unworked.length === 1 ? 'va fi trecut' : 'vor fi trecute'} în istoric ca <b>planificate, nelucrate</b> și nu se numără la progres.</span></p>` : ''}
      <div class="fc-actions">
        <button type="button" class="btn btn-ghost" data-action="discard">${editing ? 'Anulează' : 'Renunță'}</button>
        <button type="button" class="btn btn-primary btn-lg" data-action="save-workout">${icon('save', 17)}<span>${editing ? 'Salvează modificările' : 'Salvează antrenamentul'}</span></button>
      </div>
      <p class="fc-hint">${icon('check', 13)} Tot ce completezi se păstrează automat pe dispozitiv — poți închide aplicația și continui mai târziu.</p>
    </section>`;
  }
  /* Actualizează rezumatele (fără să redesenez câmpurile în care scrii). */
  function updateDraftUI() {
    if (!state.draft) return;
    const st = draftStats();
    $$('[data-draft-stats]').forEach((e) => { e.innerHTML = draftStatsText(); });
    $$('[data-draft-prog]').forEach((e) => { e.textContent = st.done + '/' + st.total; });
    const slot = $('#finish-slot');
    if (slot) slot.innerHTML = finishCardHTML();
    Fab.update();
  }
  const updateSaveBar = updateDraftUI;
  /* „Presă picioare (Leg press)” → „Presă picioare” (pentru etichete scurte). */
  const shortName = (name) => String(name).replace(/\s*\(.*\)\s*$/, '').replace(/\s+—.*$/, '');

  function rerenderEx(exIdx, focusSel) {
    const card = $('#ex-list [data-ex="' + exIdx + '"]');
    if (!card) return;
    card.outerHTML = exCardHTML(state.draft.exercises[exIdx], exIdx);
    updateSaveBar();
    if (focusSel) {
      const f = $('#ex-list [data-ex="' + exIdx + '"] ' + focusSel);
      if (f) f.focus();
    }
  }
  function rerenderExList() {
    const list = $('#ex-list');
    if (!list) return renderLog();
    list.innerHTML = state.draft.exercises.map(exCardHTML).join('');
    updateSaveBar();
  }

  /* Context pentru un element din tabel: exercițiu, serie, drop. */
  function ctxFrom(el) {
    const card = el.closest('[data-ex]');
    if (!card || !state.draft) return null;
    const exIdx = +card.dataset.ex;
    const wex = state.draft.exercises[exIdx];
    const cell = el.closest('[data-set]');
    const key = cell ? (cell.dataset.set === 'w' ? 'w' : +cell.dataset.set) : null;
    const set = key === null ? null : key === 'w' ? wex.warmup : wex.sets[key];
    const dropEl = el.closest('[data-drop]');
    return { exIdx, wex, cell, key, set, dropIdx: dropEl ? +dropEl.dataset.drop : null };
  }

  function newDraftExercise(exId, gym) {
    const g = gym || St.lastGymFor(state.workouts, exId);
    const wex = { uid: 'x' + U.uid(), exId, gym: g, tags: [], note: '', warmup: emptyWarmup(), sets: [] };
    const ref = getRef(wex);
    const n = Math.max(3, ref ? ref.wex.sets.filter(pairOk).length : 0);
    for (let i = 0; i < n; i++) wex.sets.push(emptySet());
    if (ref && ref.wex.warmup && ref.wex.warmup.bw) wex.warmup.bw = true;
    return wex;
  }

  function draftHasData(d) {
    if (!d) return false;
    if (d.note || d.tags.length) return true;
    return d.exercises.some((e) => isNum(e.warmup.reps) || isNum(e.warmup.kg) || e.note || e.sets.some((s) => isNum(s.kg) || isNum(s.reps)));
  }

  function createDraft({ templateId, title, items, date }) {
    clearCaches();
    lastSaved = null;
    state.draft = { id: null, editingId: null, date: date || U.today(), templateId, title, tags: [], note: '', exercises: [], createdAt: Date.now() };
    items.forEach((it) => state.draft.exercises.push(newDraftExercise(it.exId, it.gym)));
    commit();
    if (isMobile()) { openSession(); window.scrollTo(0, 0); return; }
    if (currentTab === 'log') renderLog(); else go('log');
    scrollToList();
  }

  async function startTemplate(id) {
    const t = tplById(id);
    if (!t) return;
    const d = state.draft;
    if (d && d.templateId === id && !d.editingId) { if (isMobile()) openSession(); else scrollToList(); return; }
    if (draftHasData(d)) {
      const ok = await confirmModal({
        title: 'Înlocuiești antrenamentul început?',
        message: `Ai date nesalvate în <b>${esc(d.title)}</b>. Dacă pornești <b>${esc(t.name)}</b>, ele se pierd.`,
        confirmText: 'Da, pornește ' + esc(t.name), danger: true,
      });
      if (!ok) return;
    }
    createDraft({ templateId: t.id, title: t.name, items: t.items });
  }

  function toggleDone(el) {
    const c = ctxFrom(el);
    if (!c || !c.set) return;
    const set = c.set;
    if (!set.done) {
      // Bifă rapidă: dacă celula e goală, preia valorile de data trecută.
      const rset = refSet(getRef(c.wex), c.key);
      if (!isNum(set.reps) && !isNum(set.kg) && pairOk(rset)) {
        if (c.key === 'w') { set.bw = !!rset.bw; set.kg = rset.bw ? 0 : rset.kg; } else set.kg = rset.kg;
        set.reps = rset.reps;
        if (!autofillHintShown) { toast('Am completat valorile de data trecută — modifică-le dacă ai făcut altfel.', 'info'); autofillHintShown = true; }
      }
      set.done = true;
      // Durata pornește la prima serie bifată (nu și când editezi un antrenament vechi).
      if (!state.draft.firstDoneAt && !state.draft.editingId) state.draft.firstDoneAt = Date.now();
      ensureAudio();
      const label = exInfo(c.wex.exId).name + ' · ' + (c.key === 'w' ? 'încălzire' : 'seria ' + (c.key + 1));
      Timer.start(c.key === 'w' ? 60 : restFor(c.wex.exId), label);
    } else {
      set.done = false;
    }
    commit();
    rerenderEx(c.exIdx);
  }

  function cleanEx(wex) {
    const sets = wex.sets.filter(pairOk).map((s) => ({
      kg: isNum(s.kg) ? s.kg : 0, reps: s.reps, done: !!s.done,
      drops: (s.drops || []).filter(pairOk).map((dp) => ({ kg: isNum(dp.kg) ? dp.kg : 0, reps: dp.reps })),
    }));
    const w = wex.warmup;
    const warmup = pairOk(w) ? { kg: w.bw || !isNum(w.kg) ? 0 : w.kg, reps: w.reps, bw: !!w.bw || !isNum(w.kg) || w.kg === 0, done: !!w.done } : null;
    if (!sets.length && !warmup) return null;
    return { uid: wex.uid, exId: wex.exId, gym: wex.gym || 'General', tags: wex.tags.slice(), note: (wex.note || '').trim(), warmup, sets };
  }

  async function saveWorkout() {
    const d = state.draft;
    if (!d) return;
    let exercises = d.exercises.map(cleanEx).filter(Boolean);
    if (!exercises.length) { toast('Completează cel puțin o serie (kg × repetări) înainte de salvare.', 'warn'); return; }
    // Serii completate, dar nebifate: le salvăm sau nu? (bifa = „am făcut seria”)
    const ticked = exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
    const unticked = exercises.reduce((a, e) => a + e.sets.filter((x) => !x.done).length, 0);
    if (unticked && ticked) {
      const choice = await choiceModal({
        title: 'Serii completate, dar nebifate',
        message: `Ai ${U.plural(unticked, 'serie completată', 'serii completate')} (kg × repetări) pe care nu ${unticked === 1 ? 'ai bifat-o' : 'le-ai bifat'}. Ce salvez?`,
        options: [
          { value: 'all', text: 'Salvează toate seriile completate', primary: true },
          { value: 'ticked', text: 'Doar seriile bifate' },
        ],
      });
      if (!choice) return;
      if (choice === 'ticked') {
        exercises = exercises.map((e) => Object.assign({}, e, { sets: e.sets.filter((x) => x.done) })).filter((e) => e.sets.length || e.warmup);
      }
    }
    const halfDone = d.exercises.reduce((a, e) => a + [e.warmup, ...e.sets].filter((s) => isNum(s.kg) && !isNum(s.reps)).length, 0);
    if (halfDone) {
      const ok = await confirmModal({
        title: 'Serii incomplete',
        message: `${U.plural(halfDone, 'serie are', 'serii au')} doar kilogramele, fără repetări, și nu ${halfDone === 1 ? 'va fi salvată' : 'vor fi salvate'}. Salvezi oricum?`,
        confirmText: 'Salvează oricum',
      });
      if (!ok) return;
    }
    const now = Date.now();
    const orig = d.editingId ? state.workouts.find((w) => w.id === d.editingId) : null;
    const w = {
      id: d.editingId || 'w-' + U.uid(), date: d.date, templateId: d.templateId, title: d.title,
      tags: d.tags.slice(), note: (d.note || '').trim(), exercises,
      // exercițiile planificate fără nicio serie de lucru (apar în istoric ca „nelucrate”)
      skipped: Array.from(new Set(d.exercises.map((e) => e.exId).filter((id) => !exercises.some((x) => x.exId === id && x.sets.length)))),
      // durata: de la prima serie bifată până acum; la editare se păstrează durata inițială
      durationMin: orig ? (orig.durationMin || null) : draftMinutes(d),
      createdAt: orig ? orig.createdAt : now, updatedAt: now,
    };
    if (orig) state.workouts[state.workouts.indexOf(orig)] = w; else state.workouts.push(w);
    state.workouts = St.sortedWorkouts(state.workouts);
    state.draft = null;
    clearCaches();
    const prs = St.detectPRs(state.workouts).filter((p) => p.workoutId === w.id).length;
    lastSaved = { id: w.id, title: tplName(w), date: w.date, exercises: exercises.length, sets: St.workoutSetCount(w), volume: St.workoutVolume(w), prs };
    S.saveNow(state);
    setSaveStatus('saved');
    if (isMobile() && logRoute === 'session') { logRoute = 'picker'; history.replaceState(null, '', '#antrenament'); lastRoute = { tab: 'log', sub: '' }; }
    renderLog();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast(prs ? `Antrenament salvat — ${U.plural(prs, 'record nou', 'recorduri noi')}!` : 'Antrenament salvat.', 'success');
  }

  async function discardDraft() {
    const d = state.draft;
    if (!d) return;
    if (draftHasData(d) && !d.editingId) {
      const ok = await confirmModal({ title: 'Renunți la antrenament?', message: 'Valorile completate în tabel se vor pierde.', confirmText: 'Da, renunță', danger: true });
      if (!ok) return;
    }
    state.draft = null;
    clearCaches();
    commit();
    if (logRoute === 'session') { logRoute = 'picker'; history.replaceState(null, '', '#antrenament'); lastRoute = { tab: 'log', sub: '' }; }
    renderLog();
  }

  async function addGymPrompt(onDone) {
    openModal({
      title: 'Sală / aparat nou',
      size: 'sm',
      body: `<label class="field"><span class="field-label">Nume</span><input class="input" id="new-gym-name" placeholder="Ex: World Class, Stay Fit…" autocomplete="off"></label>
             <p class="field-hint mt-2">Folosește tag-ul la aparatele unde greutățile diferă de la o sală la alta (de exemplu scripeții).</p>`,
      footer: '<button type="button" class="btn btn-ghost" data-action="modal-close">Anulează</button><button type="button" class="btn btn-primary" data-action="gym-create">Adaugă</button>',
    });
    pendingGymCallback = onDone;
    setTimeout(() => { const i = $('#new-gym-name'); if (i) i.focus(); }, 30);
  }
  let pendingGymCallback = null;
  function createGym(name) {
    const n = (name || '').trim();
    if (!n) { toast('Scrie un nume pentru sală.', 'warn'); return null; }
    const existing = state.gyms.find((g) => g.toLowerCase() === n.toLowerCase());
    if (!existing) state.gyms.push(n);
    commit();
    return existing || n;
  }

  /* ---------- Fereastra "Adaugă exercițiu" ---------- */
  const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  function pickerListHTML(q) {
    const inDraft = new Set(state.draft ? state.draft.exercises.map((e) => e.exId) : []);
    const nq = normTxt(q).trim();
    const words = nq.split(/\s+/).filter(Boolean);
    const match = (e) => { if (!words.length) return true; const t = normTxt(e.name + ' ' + (e.muscle || '') + ' ' + (e.aka || '') + ' ' + D.GROUPS[e.group].label); return words.every((w) => t.includes(w)); };
    const html = D.GROUP_ORDER.map((g) => {
      const items = allExercises().filter((e) => e.group === g && match(e));
      if (!items.length) return '';
      // ale tale primele, apoi alfabetic
      items.sort((a, b) => (b.custom ? 1 : 0) - (a.custom ? 1 : 0) || a.name.localeCompare(b.name, 'ro'));
      return `<div class="picker-group"><h4><i style="background:${D.GROUPS[g].color}"></i>${D.GROUPS[g].label} <small class="muted">${items.length}</small></h4>
        <div class="picker-grid">${items.map((e) => `<button type="button" class="picker-item ${inDraft.has(e.id) ? 'is-in' : ''}" data-action="pick-exercise" data-id="${esc(e.id)}"><span>${esc(e.name)}</span><small>${esc(e.muscle || D.GROUPS[e.group].label)}${e.bodyweight ? ' · corp' : ''}${inDraft.has(e.id) ? ' · deja în tabel' : ''}${e.custom ? ' · creat de tine' : ''}</small></button>`).join('')}</div></div>`;
    }).join('');
    return html || '<p class="muted text-center py-6">Niciun exercițiu găsit — îl poți crea mai jos.</p>';
  }
  const groupOptionsHTML = (sel) => `<option value="" ${sel ? '' : 'selected'} disabled>Alege grupa…</option>` +
    D.ZONE_ORDER.map((z) => `<optgroup label="${D.ZONES[z].label}">${D.GROUP_ORDER.filter((g) => D.GROUPS[g].zone === z).map((g) => `<option value="${g}" ${g === sel ? 'selected' : ''}>${D.GROUPS[g].label}</option>`).join('')}</optgroup>`).join('');
  function openExercisePicker() {
    openModal({
      title: 'Adaugă exercițiu în tabel',
      size: 'lg',
      body: `<label class="relative block mb-4">
          <span class="absolute left-3 top-1/2 -translate-y-1/2 muted">${icon('search', 16)}</span>
          <input class="input pl-9" id="picker-search" type="search" placeholder="Caută în română sau engleză… (ex: fluturări, leg curl, abdomen)" autocomplete="off" enterkeyhint="search">
        </label>
        <div id="picker-list">${pickerListHTML('')}</div>
        <div class="stat-box mt-2">
          <div class="font-bold text-sm mb-2">Nu găsești exercițiul? Creează-l:</div>
          <div class="grid sm:grid-cols-[1fr_180px] gap-2">
            <input class="input input-sm" id="new-ex-name" maxlength="60" placeholder="Nume exercițiu (ex: Presă unilaterală)" autocomplete="off">
            <select class="select select-sm" id="new-ex-group" aria-label="Grupa musculară" required>${groupOptionsHTML('')}</select>
          </div>
          <div class="flex flex-wrap items-center gap-3 mt-2">
            <label class="bw-toggle"><input type="checkbox" id="new-ex-bw"> Cu greutatea corpului</label>
            <button type="button" class="btn btn-sm btn-primary ml-auto" data-action="create-exercise">${icon('plus', 14)} Creează și adaugă</button>
          </div>
          <p class="field-hint mt-2" id="new-ex-hint">Grupa contează: după ea se calculează progresul pe grupe musculare.</p>
        </div>`,
      footer: '<button type="button" class="btn" data-action="modal-close">Închide</button>',
    });
    if (!isMobile()) setTimeout(() => { const i = $('#picker-search'); if (i) i.focus(); }, 30);
  }
  /* Validează un exercițiu nou / redenumit: nume, grupă, duplicate (în catalog sau în ale tale). */
  function exerciseProblem(name, group, exceptId) {
    const n = (name || '').trim();
    if (n.length < 2) return 'Scrie un nume de cel puțin 2 caractere.';
    if (n.length > 60) return 'Numele are maxim 60 de caractere.';
    if (!D.GROUPS[group]) return 'Alege grupa musculară — după ea se calculează progresul.';
    const key = normTxt(n).replace(/\s+/g, ' ');
    const dup = allExercises().find((e) => e.id !== exceptId && (normTxt(e.name).replace(/\s+/g, ' ') === key || normTxt(shortName(e.name)).replace(/\s+/g, ' ') === key));
    if (dup) return `Există deja „${dup.name}”${dup.custom ? ' (creat de tine)' : ''} — caută-l în listă.`;
    return '';
  }
  function addExerciseToDraft(exId) {
    state.draft.exercises.push(newDraftExercise(exId));
    commit();
    closeModal();
    rerenderExList();
    const idx = state.draft.exercises.length - 1;
    const card = $('#ex-list [data-ex="' + idx + '"]');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast(esc(exInfo(exId).name) + ' a fost adăugat în tabel.', 'success');
  }

  /* =====================================================================
   * 2. CRONOMETRU DE PAUZĂ
   * ===================================================================== */
  let audioCtx = null;
  function ensureAudio() {
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* fără sunet */ }
  }
  /* Trei bipuri scurte și discrete, generate (fără fișiere audio). */
  function beep() {
    if (!state.settings.sound) return;
    ensureAudio();
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime + 0.02;
    [0, 0.22, 0.44].forEach((off, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = i === 2 ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, t0 + off);
      g.gain.exponentialRampToValueAtTime(0.13, t0 + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.17);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0 + off);
      o.stop(t0 + off + 0.2);
    });
  }

  const CIRC = 2 * Math.PI * 44;
  const Timer = {
    total: 90, remaining: 90, endAt: 0, running: false, finished: false, label: '', iv: null, el: null,
    mount() { this.el = $('#rest-timer'); this.total = this.remaining = state.settings.restSeconds; this.render(); },
    isOpen() { return this.el.classList.contains('is-open'); },
    open() {
      this.el.classList.add('is-open');
      Fab.update();
      this.el.setAttribute('aria-hidden', 'false');
      if (!this.iv) this.iv = setInterval(() => this.tick(), 200);
    },
    start(sec, label) {
      this.total = sec; this.remaining = sec; this.endAt = Date.now() + sec * 1000;
      this.running = true; this.finished = false;
      if (label) this.label = label;
      this.open(); this.render();
    },
    toggle() { if (this.finished) this.start(this.total); else if (this.running) this.pause(); else this.resume(); },
    pause() { if (!this.running) return; this.remaining = Math.max(0, (this.endAt - Date.now()) / 1000); this.running = false; this.render(); },
    resume() { if (this.remaining <= 0) { this.start(this.total); return; } this.endAt = Date.now() + this.remaining * 1000; this.running = true; this.render(); },
    reset() { this.running = false; this.finished = false; this.remaining = this.total; this.render(); },
    add(s) {
      if (this.finished) { this.start(s); return; }
      if (this.running) this.endAt += s * 1000; else this.remaining += s;
      const left = this.running ? (this.endAt - Date.now()) / 1000 : this.remaining;
      this.total = Math.max(this.total, left);
      this.render();
    },
    close() {
      this.running = false; this.finished = false;
      this.el.classList.remove('is-open', 'is-finished', 'is-paused');
      Fab.update();
      this.el.setAttribute('aria-hidden', 'true');
      clearInterval(this.iv); this.iv = null;
      document.title = BASE_TITLE;
    },
    tick() {
      if (this.running) {
        this.remaining = (this.endAt - Date.now()) / 1000;
        if (this.remaining <= 0) {
          this.remaining = 0; this.running = false; this.finished = true;
          beep();
          if (navigator.vibrate) navigator.vibrate([180, 90, 180]);
        }
      }
      this.render();
    },
    render() {
      const el = this.el;
      if (!el) return;
      const r = Math.max(0, this.remaining);
      const secs = Math.ceil(r - 0.001);
      const t = Math.floor(secs / 60) + ':' + pad2(secs % 60);
      $('#rt-time').textContent = t;
      $('#rt-progress').style.strokeDashoffset = String(CIRC * (1 - (this.total ? r / this.total : 0)));
      el.classList.toggle('is-finished', this.finished);
      el.classList.toggle('is-paused', !this.running && !this.finished);
      const head = this.finished ? 'Gata — următoarea serie!' : this.running ? 'Pauză' : 'Pauză oprită';
      $('#rt-label').innerHTML = '<b>' + head + '</b><span>' + esc(this.label || 'Cronometru') + '</span>';
      $('#rt-toggle').textContent = this.finished ? 'Din nou' : this.running ? 'Pauză' : 'Pornește';
      $$('.rt-presets button', el).forEach((b) => b.classList.toggle('is-on', +b.dataset.sec === Math.round(this.total)));
      if (this.isOpen()) document.title = (this.finished ? '✓ Gata' : '⏱ ' + t) + ' · GymLog Pro';
    },
  };

  /* =====================================================================
   * 3. ISTORIC
   * ===================================================================== */
  function renderHistory() {
    const el = $('#view-history');
    const f = state.ui.historyFilter || 'all';
    const prByW = new Map();
    St.detectPRs(state.workouts).forEach((p) => {
      if (!prByW.has(p.workoutId)) prByW.set(p.workoutId, new Set());
      prByW.get(p.workoutId).add(p.exId);
    });
    const list = St.sortedWorkouts(state.workouts).reverse().filter((w) => f === 'all' || w.templateId === f);
    const totalVol = state.workouts.reduce((a, w) => a + St.workoutVolume(w), 0);
    let lastMonth = '';
    const items = list.map((w) => {
      const m = w.date.slice(0, 7);
      const head = m !== lastMonth ? `<div class="month-head">${U.monthLabel(w.date)}</div>` : '';
      lastMonth = m;
      return head + histCardHTML(w, prByW.get(w.id));
    }).join('');

    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="h1">Istoric antrenamente</h1>
          <p class="lead">${U.plural(state.workouts.length, 'antrenament salvat', 'antrenamente salvate')} · ${num(totalVol / 1000, 1)} tone ridicate în total</p>
        </div>
        <div class="chip-row" role="group" aria-label="Filtrează după zi">
          <button type="button" class="chip ${f === 'all' ? 'is-on' : ''}" data-action="history-filter" data-v="all">Toate</button>
          ${state.templates.map((t) => `<button type="button" class="chip ${f === t.id ? 'is-on' : ''}" data-action="history-filter" data-v="${esc(t.id)}">${esc(t.name)}</button>`).join('')}
        </div>
      </div>
      <div id="cal-wrap" class="mb-2">${calendarHTML()}</div>
      ${list.length ? `<div class="flex flex-col gap-3">${items}</div>` : `<div class="card empty"><div class="empty-ico">${icon('history', 28)}</div><h3>Niciun antrenament aici încă</h3><p>Salvează primul antrenament din tab-ul Antrenament${f !== 'all' ? ' sau schimbă filtrul' : ''}.</p></div>`}`;
  }

  /* Calendar lunar: zilele cu antrenament colorate după tipul zilei.
   * Pornește pe luna curentă dacă are antrenamente, altfel pe luna ultimului antrenament. */
  function calendarHTML() {
    const ws = St.sortedWorkouts(state.workouts);
    const today = U.today();
    if (!calMonth) {
      const cur = today.slice(0, 7);
      const latest = ws[ws.length - 1];
      calMonth = ws.some((w) => w.date.startsWith(cur)) || !latest ? cur : latest.date.slice(0, 7);
    }
    const [y, m] = calMonth.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7; // săptămâna începe luni
    const inMonth = ws.filter((w) => w.date.startsWith(calMonth));
    const byDate = new Map();
    inMonth.forEach((w) => { if (!byDate.has(w.date)) byDate.set(w.date, []); byDate.get(w.date).push(w); });

    const cells = [];
    for (let i = 0; i < offset; i++) cells.push('<span class="mc-day is-blank" aria-hidden="true"></span>');
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = calMonth + '-' + pad2(d);
      const day = byDate.get(iso);
      const isToday = iso === today ? ' is-today' : '';
      if (day) {
        const names = day.map((w) => tplName(w)).join(' + ');
        cells.push(`<button type="button" class="mc-day has-w${isToday}" style="--c:${esc(tplColor(day[0].templateId))}" data-action="cal-day" data-id="${esc(day[0].id)}" title="${esc(names)} · ${U.fmtDateLong(iso)}" aria-label="${d}: ${esc(names)}">
          <span>${d}</span><i class="mc-dots">${day.map((w) => `<b style="background:${esc(tplColor(w.templateId))}"></b>`).join('')}</i></button>`);
      } else {
        cells.push(`<span class="mc-day${isToday}"><span>${d}</span></span>`);
      }
    }

    const label = U.monthLabel(calMonth + '-01');
    const sets = inMonth.reduce((a, w) => a + St.workoutSetCount(w), 0);
    const vol = inMonth.reduce((a, w) => a + St.workoutVolume(w), 0);
    const counts = new Map();
    inMonth.forEach((w) => counts.set(w.templateId, (counts.get(w.templateId) || 0) + 1));
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
    const prMonth = St.detectPRs(state.workouts).filter((p) => p.date.startsWith(calMonth)).length;

    return `<div class="card mc-card">
      <div class="mc-main">
        <div class="mc-head">
          <button type="button" class="icon-btn" data-action="cal-nav" data-dir="-1" aria-label="Luna anterioară">${icon('left', 18)}</button>
          <h2 class="card-title mc-title">${label.charAt(0).toUpperCase() + label.slice(1)}</h2>
          <button type="button" class="icon-btn" data-action="cal-nav" data-dir="1" aria-label="Luna următoare">${icon('right', 18)}</button>
        </div>
        <div class="mc-grid">
          ${['L', 'Ma', 'Mi', 'J', 'V', 'S', 'D'].map((x) => `<span class="mc-dow">${x}</span>`).join('')}
          ${cells.join('')}
        </div>
      </div>
      <div class="mc-side">
        <div class="eyebrow mb-2">Luna pe scurt</div>
        ${inMonth.length ? `<div class="grid grid-cols-2 gap-2">
          <div class="stat-box"><div class="v">${inMonth.length}</div><div class="l">${inMonth.length === 1 ? 'antrenament' : 'antrenamente'}</div></div>
          <div class="stat-box"><div class="v">${sets}</div><div class="l">serii</div></div>
          <div class="stat-box"><div class="v">${num(vol / 1000, 1)} t</div><div class="l">ridicate</div></div>
          <div class="stat-box"><div class="v">${prMonth}</div><div class="l">${prMonth === 1 ? 'record' : 'recorduri'}</div></div>
        </div>
        <p class="text-sm muted mt-3">${top[1] > 1 || counts.size === 1
          ? `Cel mai des: <b style="color:var(--text)">${esc(tplName({ templateId: top[0] }))}</b> (${top[1] === 1 ? 'o dată' : 'de ' + top[1] + ' ori'}). `
          : 'Fiecare tip de zi o singură dată. '}Apasă pe o zi colorată ca s-o vezi în listă.</p>`
          : '<p class="text-sm muted">Niciun antrenament în această lună. Folosește săgețile ca să vezi alte luni.</p>'}
        <div class="mc-legend">${state.templates.map((t) => `<span><i style="background:${esc(t.color)}"></i>${esc(t.name)}</span>`).join('')}</div>
      </div>
    </div>`;
  }

  /* Clic pe o zi din calendar → sare la antrenamentul ei din listă și îl evidențiază. */
  function jumpToWorkout(id) {
    let card = document.getElementById('hist-' + id);
    if (!card && state.ui.historyFilter !== 'all') {
      state.ui.historyFilter = 'all';
      renderHistory();
      card = document.getElementById('hist-' + id);
    }
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('is-flash');
    void card.offsetWidth; // repornește animația
    card.classList.add('is-flash');
  }

  function histCardHTML(w, prSet) {
    const prCount = prSet ? prSet.size : 0;
    const exHTML = w.exercises.map((wex) => {
      const t = St.topSet(wex);
      const isPr = prSet && prSet.has(wex.exId);
      const val = t ? U.pair(t.kg, t.reps) : pairOk(wex.warmup) ? 'înc. ' + U.pair(wex.warmup.kg || 0, wex.warmup.reps) : '–';
      const gym = wex.gym !== 'General' ? ` <span class="badge badge-gym" style="height:18px;font-size:10.5px">${esc(wex.gym)}</span>` : '';
      return `<span class="hist-ex-item ${isPr ? 'is-pr' : ''}">${isPr ? icon('trophy', 13, 't-gold') : ''}${esc(exInfo(wex.exId).name)}${gym} <b>${val}</b></span>`;
    }).join('');
    const notes = [...(w.tags || []), w.note].filter(Boolean);
    const skipped = (w.skipped || []).filter((id) => !w.exercises.some((e) => e.exId === id));
    const warmOnly = w.exercises.filter((e) => !St.workSets(e).length);
    return `<article class="card hist-card" id="hist-${esc(w.id)}">
      <div class="hist-top">
        <span class="tpl-badge" style="--c:${esc(tplColor(w.templateId))}">${esc(tplName(w))}</span>
        <span class="hist-date">${U.fmtDateLong(w.date)}</span>
        ${prCount ? `<span class="badge badge-pr">${icon('trophy', 13)} ${U.plural(prCount, 'record', 'recorduri')}</span>` : ''}
        <div class="ml-auto flex items-center gap-1">
          <button type="button" class="btn btn-sm btn-ghost" data-action="history-dup" data-id="${esc(w.id)}" title="Pornește un antrenament nou cu aceleași exerciții">${icon('copy', 15)}<span class="hidden sm:inline">Repetă</span></button>
          <button type="button" class="btn btn-sm btn-ghost" data-action="history-edit" data-id="${esc(w.id)}" title="Editează valorile">${icon('edit', 15)}<span class="hidden sm:inline">Editează</span></button>
          <button type="button" class="icon-btn danger" data-action="history-delete" data-id="${esc(w.id)}" title="Șterge antrenamentul" aria-label="Șterge antrenamentul">${icon('trash', 16)}</button>
        </div>
      </div>
      <div class="hist-stats">
        <span><b>${w.exercises.length}</b> ${w.exercises.length === 1 ? 'exercițiu' : 'exerciții'}</span>
        <span><b>${St.workoutSetCount(w)}</b> serii</span>
        <span><b>${num(Math.round(St.workoutVolume(w)))}</b> kg ridicate</span>
        ${w.durationMin ? `<span>${icon('timer', 14)} <b>${w.durationMin}</b> min</span>` : ''}
      </div>
      <div class="hist-ex">${exHTML}</div>
      ${skipped.length || warmOnly.length ? `<div class="hist-skipped">${icon('info', 13)} <span>${skipped.length ? `<b>Planificat, nelucrat:</b> ${skipped.map((id) => esc(shortName(exInfo(id).name))).join(', ')}` : ''}${skipped.length && warmOnly.length ? ' · ' : ''}${warmOnly.length ? `<b>Doar încălzire:</b> ${warmOnly.map((e) => esc(shortName(exInfo(e.exId).name))).join(', ')}` : ''}</span></div>` : ''}
      ${notes.length ? `<div class="hist-note">${icon('note', 13)} ${esc(notes.join(' · '))}</div>` : ''}
    </article>`;
  }

  async function editWorkout(id) {
    const w = state.workouts.find((x) => x.id === id);
    if (!w) return;
    if (draftHasData(state.draft)) {
      const ok = await confirmModal({ title: 'Înlocuiești antrenamentul început?', message: 'Ai un antrenament nesalvat în lucru. Dacă editezi altul, valorile nesalvate se pierd.', confirmText: 'Da, editează', danger: true });
      if (!ok) return;
    }
    const d = JSON.parse(JSON.stringify(w));
    d.editingId = w.id;
    d.exercises.forEach((e) => {
      if (!e.warmup) e.warmup = emptyWarmup();
      e.sets.forEach((s) => { s.drops = s.drops || []; });
      if (!e.sets.length) e.sets.push(emptySet());
    });
    delete d.skipped;
    state.draft = d;
    // exercițiile sărite revin în tabel (goale), ca să le poți completa (după ce draftul există: referința „data trecută” depinde de dată)
    (w.skipped || []).forEach((id) => { if (!d.exercises.some((e) => e.exId === id)) d.exercises.push(newDraftExercise(id)); });
    lastSaved = null;
    clearCaches();
    commit();
    go('log');
  }

  async function duplicateWorkout(id) {
    const w = state.workouts.find((x) => x.id === id);
    if (!w) return;
    if (draftHasData(state.draft)) {
      const ok = await confirmModal({ title: 'Înlocuiești antrenamentul început?', message: 'Valorile nesalvate din tabel se vor pierde.', confirmText: 'Da, continuă', danger: true });
      if (!ok) return;
    }
    const items = w.exercises.map((e) => ({ exId: e.exId, gym: e.gym }));
    (w.skipped || []).forEach((id) => { if (!items.some((it) => it.exId === id)) items.push({ exId: id, gym: null }); });
    createDraft({ templateId: w.templateId, title: tplName(w), items });
  }

  async function deleteWorkout(id) {
    const w = state.workouts.find((x) => x.id === id);
    if (!w) return;
    const ok = await confirmModal({
      title: 'Ștergi antrenamentul?',
      message: `<b>${esc(tplName(w))}</b> din ${U.fmtDateLong(w.date)} va fi șters definitiv (poți face înainte un Export JSON din Setări).`,
      confirmText: 'Șterge', danger: true,
    });
    if (!ok) return;
    state.workouts = state.workouts.filter((x) => x.id !== id);
    if (state.draft && state.draft.editingId === id) state.draft = null;
    clearCaches();
    commit();
    render();
    toast('Antrenamentul a fost șters.', 'success');
  }

  /* =====================================================================
   * 4. PROGRES & STATISTICI
   * ===================================================================== */
  function kpiHTML(label, value, sub, ic, color, textValue) {
    return `<div class="card kpi" style="--c:${color}">
      <div class="kpi-top"><span class="kpi-label">${label}</span><span class="kpi-ico">${icon(ic, 17)}</span></div>
      <div class="kpi-value ${textValue ? 'is-text' : ''}">${value}</div>
      <div class="kpi-sub">${sub}</div>
    </div>`;
  }

  function renderProgress() {
    const el = $('#view-progress');
    const ws = state.workouts;
    const head = `<div class="page-head"><div><h1 class="h1">Progres &amp; Statistici</h1><p class="lead">Cum evoluezi, explicat simplu — fără formule.</p></div></div>`;
    if (!ws.length) {
      el.innerHTML = head + `<div class="card empty"><div class="empty-ico">${icon('chart', 28)}</div><h3>Încă nu există date</h3><p>Salvează primul antrenament sau încarcă datele reale din Setări.</p><button type="button" class="btn btn-primary mt-4" data-action="reset-demo">${icon('reset', 15)} Încarcă datele reale</button></div>`;
      return;
    }
    const k = St.kpis(ws);
    const isCurMonth = k.last.slice(0, 7) === U.today().slice(0, 7);
    const best = k.best && k.best.pct > 0 ? k.best : null;
    let bestSub = 'Mai adaugă sesiuni ca să-ți arăt progresul.';
    if (best) {
      const what = best.dKg > 0 ? `+${num(best.dKg)} kg (${num(best.first.top.kg)} → ${num(best.last.top.kg)} kg)` : `+${U.plural(best.dReps, 'repetare', 'repetări')} la ${num(best.last.top.kg)} kg`;
      bestSub = `<b class="t-up">${what}</b> · ${fmtDate(best.first.date)} → ${fmtDate(best.last.date)}`;
    }

    el.innerHTML = head + `
      <div class="kpi-grid">
        ${kpiHTML('Antrenamente totale', String(k.total), `din ${fmtDate(k.first)} până pe ${fmtDate(k.last)}`, 'dumbbell', '#7b8cff')}
        ${kpiHTML('Frecvență pe săptămână', num(k.perWeek, 1) + '<small>/ săpt.</small>', `ultimele 4 săpt.: ${U.plural(k.last4w, 'antrenament', 'antrenamente')}`, 'calendar', '#38bdf8')}
        ${kpiHTML(isCurMonth ? 'PR-uri doborâte luna aceasta' : 'PR-uri doborâte în ' + k.monthName, String(k.prMonth.length) + '<small>recorduri</small>', `${U.plural(k.prs.length, 'record', 'recorduri')} de la început`, 'trophy', '#fbbf24')}
        ${kpiHTML('Cel mai mare progres', best ? esc(exInfo(best.exId).name) : '—', bestSub, 'flame', '#34d399', true)}
      </div>

      <div class="grid lg:grid-cols-3 gap-4 mt-4 items-start">
        <div class="card lg:col-span-2" id="pc-card"></div>
        <div class="card" id="cmp-card"></div>
      </div>

      <div class="grid lg:grid-cols-3 gap-4 mt-4 items-start">
        <div class="card" id="donut-card"></div>
        <div class="card" id="weekly-card"></div>
        <div class="card" id="pr-card">${prCardInner(k.prs)}</div>
      </div>`;

    renderProgressChartCard();
    renderCompareCard();
    renderDonutCard();
    renderWeeklyCard();
  }

  function renderProgressChartCard() {
    const card = $('#pc-card');
    if (!card) return;
    const ws = state.workouts;
    const idx = St.buildIndex(ws);
    const exIds = Array.from(idx.keys()).filter((id) => idx.get(id).some((e) => e.hasWork));
    let sel = state.ui.progressEx;
    if (!exIds.includes(sel)) {
      const lastW = St.sortedWorkouts(ws).pop();
      const first = lastW.exercises.find((e) => St.hasWork(e));
      sel = first ? first.exId : exIds[0];
      state.ui.progressEx = sel;
    }
    const gyms = St.gymsFor(ws, sel);
    let gymSel = state.ui.progressGym || 'all';
    if (gymSel !== 'all' && !gyms.includes(gymSel)) gymSel = 'all';
    state.ui.progressGym = gymSel;
    // Filtrul de perioadă se numără de azi; "Tot" = tot istoricul (implicit).
    const allSeries = St.progressSeries(ws, sel, gymSel);
    const since = progressRange === 'all' ? null : U.addDays(U.today(), -progressRange);
    const series = since ? allSeries.filter((p) => p.date >= since) : allSeries;
    const sum = series.length ? St.progressSummary(series) : null;
    const name = exInfo(sel).name;
    const verdictTxt = sum ? { up: '▲ Progres', same: '= Stabil', down: '▼ În scădere', new: '★ Început' }[sum.verdict] : '';
    const rangeLabel = { 30: 'ultimele 30 de zile', 90: 'ultimele 3 luni' }[progressRange];
    const prs = St.prHistory(ws, sel, gymSel);
    const prCount = prs.filter((p) => p.type !== 'base').length;

    const options = D.GROUP_ORDER.concat(['__none']).map((g) => {
      const list = exIds.filter((id) => (g === '__none' ? !D.GROUPS[exInfo(id).group] : exInfo(id).group === g)).sort((a, b) => exInfo(a).name.localeCompare(exInfo(b).name, 'ro'));
      if (!list.length) return '';
      return `<optgroup label="${g === '__none' ? 'Fără grupă' : D.GROUPS[g].label}">${list.map((id) => {
        const n = idx.get(id).filter((e) => e.hasWork).length;
        return `<option value="${esc(id)}" ${id === sel ? 'selected' : ''}>${esc(exInfo(id).name)} · ${U.plural(n, 'sesiune', 'sesiuni')}</option>`;
      }).join('')}</optgroup>`;
    }).join('');

    card.innerHTML = `
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('chart', 18)} Evoluție pe exercițiu</h2>
          <p class="card-sub">Linia = cea mai grea serie (kg) · Barele = repetări totale · <span class="t-gold">◆</span> = record personal</p>
        </div>
        <select class="select w-full sm:w-auto sm:min-w-[270px]" data-role="progress-ex" aria-label="Alege exercițiul">${options}</select>
      </div>
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <div class="seg" role="group" aria-label="Perioada graficului">
          ${[[30, '30 de zile'], [90, '3 luni'], ['all', 'Tot']].map(([v, l]) => `<button type="button" class="${v === progressRange ? 'is-on' : ''}" data-action="progress-range" data-v="${v}">${l}</button>`).join('')}
        </div>
        ${gyms.length > 1 ? `<span class="badge badge-same">${icon('warn', 13)} Făcut în săli diferite</span>
        <div class="chip-row">${['all', ...gyms].map((g) => `<button type="button" class="chip ${g === gymSel ? 'is-on' : ''}" data-action="progress-gym" data-v="${esc(g)}">${g === 'all' ? 'Toate sălile' : esc(g)}</button>`).join('')}</div>` : ''}
      </div>
      ${sum ? `<div class="chart-box h-[290px] lg:h-[310px]"><canvas id="chart-progress" role="img" aria-label="Grafic: evoluția la ${esc(name)}"></canvas></div>
      <div class="summary">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="font-bold">${esc(name)} — pe scurt${rangeLabel ? ` <span class="muted font-normal">(${rangeLabel})</span>` : ''}</span>
          <span class="verdict ${sum.verdict}">${verdictTxt}</span>
        </div>
        <ul>${sum.lines.map((l) => '<li>' + l + '</li>').join('')}</ul>
        <div class="stat-chips">
          <span class="stat-chip">${icon('trophy', 14, 't-gold')} Cea mai bună serie: <b>${num(sum.best.maxKg)} kg × ${sum.best.topReps}</b> (${fmtDate(sum.best.date)})</span>
          <span class="stat-chip">${icon('calendar', 14)} <b>${U.plural(sum.sessions, 'sesiune', 'sesiuni')}</b></span>
          <span class="stat-chip">${icon('dumbbell', 14)} Ultima dată ai ridicat în total <b>${num(Math.round(sum.last.volume))} kg</b></span>
        </div>
      </div>` : `<div class="chart-fallback">Nicio sesiune la ${esc(name)} în ${rangeLabel}. Alege „3 luni” sau „Tot”.</div>`}
      <div class="pr-hist">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span class="font-bold">${icon('trophy', 16, 't-gold')} Recorduri la ${esc(name)}</span>
          <span class="badge badge-pr">${U.plural(prCount, 'record', 'recorduri')}</span>
        </div>
        <div class="pr-hist-list">${prs.map((p) => {
          const what = p.type === 'base' ? '<span class="badge">reper inițial</span>'
            : p.type === 'kg' ? `<span class="badge badge-up">+${num(p.delta)} kg</span>`
              : `<span class="badge badge-up">+${U.plural(p.delta, 'repetare', 'repetări')}</span>`;
          const gymTag = p.gym !== 'General' ? `<span class="badge badge-gym">${esc(p.gym)}</span>` : '';
          return `<div class="pr-hist-row ${p.type === 'base' ? 'is-base' : ''}"><span class="pr-hist-date">${U.fmtDateYear(p.date)}</span><b class="num-font">${num(p.kg)} kg × ${p.reps}</b>${what}${gymTag}</div>`;
        }).join('')}</div>
      </div>`;
    if (sum) C.renderProgress($('#chart-progress'), series);
  }

  function cmpBadges(r) {
    if (r.status === 'new') return '<span class="badge badge-new">★ Nou</span>';
    const out = [];
    if (r.dKg > 0) out.push(`<span class="badge badge-up">▲ +${num(r.dKg)} kg</span>`);
    if (r.dKg < 0) out.push(`<span class="badge badge-down">▼ −${num(-r.dKg)} kg</span>`);
    if (r.dReps > 0) out.push(`<span class="badge badge-up">▲ +${r.dReps} rep</span>`);
    if (r.dReps < 0) out.push(`<span class="badge badge-down">▼ −${-r.dReps} rep</span>`);
    if (!out.length) out.push('<span class="badge badge-same">= constant</span>');
    return out.join('');
  }

  function renderCompareCard() {
    const card = $('#cmp-card');
    if (!card) return;
    const sorted = St.sortedWorkouts(state.workouts);
    const w = sorted.find((x) => x.id === state.ui.compareId) || sorted[sorted.length - 1];
    const rows = St.compareWorkout(state.workouts, w);
    const cnt = { up: 0, same: 0, down: 0, new: 0 };
    rows.forEach((r) => { cnt[r.status] += 1; });

    const rowHTML = (r) => {
      const name = esc(exInfo(r.wex.exId).name);
      const gymTag = r.wex.gym !== 'General' ? ' · ' + esc(r.wex.gym) : '';
      const sub = r.status === 'new'
        ? 'prima dată' + gymTag
        : `înainte (${fmtDate(r.prevDate)}): ${U.pair(r.prev.kg, r.prev.reps)}${r.sameGym ? gymTag : ' · <span class="t-same">altă sală</span>'}`;
      return `<tr class="${r.status}">
        <td><div class="cmp-name">${name}</div><div class="cmp-sub">${sub}</div></td>
        <td class="cmp-val"><b>${U.pair(r.cur.kg, r.cur.reps)}</b></td>
        <td><span class="cmp-badges">${cmpBadges(r)}</span></td>
      </tr>`;
    };

    card.innerHTML = `
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('target', 18)} Azi vs. tura trecută</h2>
          <p class="card-sub">Cea mai grea serie a fiecărui exercițiu, comparată cu sesiunea lui anterioară</p>
        </div>
      </div>
      <select class="select select-sm mb-2" data-role="compare-workout" aria-label="Alege antrenamentul">
        ${sorted.slice().reverse().map((x) => `<option value="${esc(x.id)}" ${x.id === w.id ? 'selected' : ''}>${U.fmtDateLong(x.date)} · ${esc(tplName(x))}</option>`).join('')}
      </select>
      ${rows.length ? `<table class="cmp-table">
        <thead><tr><th>Exercițiu</th><th>Azi</th><th style="text-align:right">Diferență</th></tr></thead>
        <tbody>${rows.map(rowHTML).join('')}</tbody>
      </table>` : '<p class="muted text-sm py-4">Antrenamentul nu are serii de lucru de comparat.</p>'}
      <div class="cmp-legend">
        <span><i style="background:var(--up)"></i>${cnt.up} mai bine</span>
        <span><i style="background:var(--same)"></i>${cnt.same} constant</span>
        <span><i style="background:var(--down)"></i>${cnt.down} mai slab</span>
        ${cnt.new ? `<span><i style="background:var(--brand)"></i>${cnt.new} ${cnt.new === 1 ? 'nou' : 'noi'}</span>` : ''}
      </div>`;
  }

  function renderDonutCard() {
    const card = $('#donut-card');
    if (!card) return;
    const range = ['last', 7, 30, 90, 0].includes(state.ui.donutRange) ? state.ui.donutRange : 30;
    const view = state.ui.donutView === 'zones' ? 'zones' : 'groups';
    const dist = St.groupDistribution(state.workouts, {
      range, resolve: exInfo, groups: D.GROUPS, order: D.GROUP_ORDER,
      zones: view === 'zones' ? D.ZONES : null, zoneOrder: view === 'zones' ? D.ZONE_ORDER : null,
    });
    const labelOf = (k) => (view === 'zones' ? D.ZONES[k] : D.GROUPS[k] || {}).label || k;
    const nonZero = dist.items.filter((i) => i.sets > 0 && i.key !== '__none').sort((a, b) => b.sets - a.sets);
    const most = nonZero[0];
    const last = St.sortedWorkouts(state.workouts).slice(-1)[0];
    const rangeTxt = range === 'last'
      ? (dist.end ? 'Ultimul antrenament (' + fmtDate(dist.end) + ')' : 'Ultimul antrenament')
      : range ? `Ultimele ${range} zile, până azi` : 'Tot istoricul';
    let insight;
    if (!dist.total) {
      insight = last
        ? `Nicio serie de lucru în această perioadă. Ultimul antrenament salvat: <b>${fmtDate(last.date)}</b>. <button type="button" class="link-btn" data-action="donut-range" data-v="0">Vezi tot istoricul</button>`
        : 'Încă nu ai antrenamente salvate — graficul se completează după primul antrenament.';
    } else {
      insight = `Cel mai mult ai lucrat <b>${esc(most.label)}</b> (${Math.round(most.pct * 100)}% din seriile de lucru).`;
      const unw = dist.unworked.filter((k) => !dist.planned.includes(k));
      if (dist.planned.length) insight += ` <b>Planificat, dar nelucrat:</b> ${dist.planned.map((k) => esc(labelOf(k))).join(', ')}.`;
      if (unw.length && unw.length < dist.items.length) insight += ` <b>Nelucrat în perioadă:</b> ${unw.map((k) => esc(labelOf(k))).join(', ')}.`;
    }
    const notes = [];
    if (state.draft && draftHasData(state.draft)) notes.push(`${icon('info', 13)} Antrenamentul în lucru (${esc(state.draft.title)}) se numără după ce îl salvezi.`);
    if (dist.unknownSets) notes.push(`${icon('warn', 13)} ${U.plural(dist.unknownSets, 'serie', 'serii')} de la exerciții fără grupă (exercițiu șters sau încă nesincronizat).`);
    const tag = (i) => (i.key === '__none' ? '' : dist.planned.includes(i.key) ? '<em class="lg-tag is-planned" title="Planificat în antrenament, dar fără serii de lucru">sărit</em>' : i.sets === 0 ? '<em class="lg-tag">nelucrat</em>' : '');
    card.innerHTML = `
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('pie', 18)} Grupe musculare lucrate</h2>
          <p class="card-sub">${rangeTxt} · ${U.plural(dist.workouts || 0, 'antrenament', 'antrenamente')} · doar seriile de lucru (fără încălzire)</p>
        </div>
        <div class="flex flex-wrap gap-2 justify-end">
          <div class="seg" role="group" aria-label="Detaliu">
            ${[['groups', 'Grupe'], ['zones', 'Zone']].map(([v, l]) => `<button type="button" class="${v === view ? 'is-on' : ''}" aria-pressed="${v === view}" data-action="donut-view" data-v="${v}">${l}</button>`).join('')}
          </div>
          <div class="seg" role="group" aria-label="Perioadă">
            ${[['last', 'Ultimul'], [7, '7 z'], [30, '30 z'], [90, '90 z'], [0, 'Tot']].map(([v, l]) => `<button type="button" class="${v === range ? 'is-on' : ''}" aria-pressed="${v === range}" data-action="donut-range" data-v="${v}">${l}</button>`).join('')}
          </div>
        </div>
      </div>
      <div class="donut-grid">
        <div class="chart-box">${dist.total ? '<canvas id="chart-donut" role="img" aria-label="Distribuția seriilor de lucru pe grupe musculare"></canvas>' : '<div class="donut-empty">0<br><small>serii</small></div>'}</div>
        <div class="legend-list ${view === 'groups' ? 'is-dense' : ''}">${dist.items.map((i) => `<div class="legend-item ${i.sets ? '' : 'is-zero'}" title="${esc(i.label)}: ${U.plural(i.sets, 'serie', 'serii')} în ${U.plural(i.sessions, 'antrenament', 'antrenamente')}">
            <span class="legend-dot" style="background:${i.color}"></span><span class="lg-name">${esc(i.label)} ${tag(i)}</span><b class="num-font">${i.sets ? Math.round(i.pct * 100) + '%' : '0'}</b>
            <div class="legend-bar"><span style="width:${(i.pct * 100).toFixed(1)}%;background:${i.color}"></span></div>
          </div>`).join('')}</div>
      </div>
      <div class="info-box">${insight}</div>
      ${notes.length ? `<div class="donut-notes">${notes.map((n) => `<p>${n}</p>`).join('')}</div>` : ''}`;
    if (dist.total) C.renderDonut($('#chart-donut'), dist);
  }

  function renderWeeklyCard() {
    const card = $('#weekly-card');
    if (!card) return;
    const weeks = St.weeklyCounts(state.workouts, 10);
    const active = weeks.filter((w) => w.count > 0).length;
    card.innerHTML = `
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('calendar', 18)} Constanță</h2>
          <p class="card-sub">Antrenamente pe săptămână (ultimele 10)</p>
        </div>
      </div>
      <div class="chart-box h-[176px]"><canvas id="chart-weekly" role="img" aria-label="Antrenamente pe săptămână"></canvas></div>
      <div class="info-box">Ai fost la sală în <b>${active} din 10</b> săptămâni. Pentru progres constant, ținta e <b>2–4 antrenamente</b> pe săptămână — barele verzi arată săptămânile în care ai atins-o.</div>`;
    C.renderWeekly($('#chart-weekly'), weeks);
  }

  function prCardInner(prs) {
    const recent = prs.slice(-6).reverse();
    return `
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('trophy', 18)} Recorduri recente</h2>
          <p class="card-sub">Comparate doar cu aceeași sală / același aparat</p>
        </div>
        <span class="badge badge-pr">${prs.length} total</span>
      </div>
      ${recent.length ? `<div class="pr-list">${recent.map((p) => `<div class="pr-item">
          <span class="pr-ico">${icon('trophy', 16)}</span>
          <div class="pr-main">
            <div class="pr-name">${esc(exInfo(p.exId).name)}</div>
            <div class="pr-sub">${fmtDate(p.date)} · ${p.type === 'kg' ? `greutate nouă: +${num(p.delta)} kg` : `+${U.plural(p.delta, 'repetare', 'repetări')} la aceeași greutate`}</div>
          </div>
          <b class="num-font">${U.pair(p.kg, p.reps)}</b>
        </div>`).join('')}</div>` : '<p class="muted text-sm">Primul record apare când bați prima sesiune la un exercițiu.</p>'}`;
  }

  /* =====================================================================
   * 5. CORP — profil biometric
   * ===================================================================== */
  const currentWeight = () => (state.weightLog.length ? state.weightLog[state.weightLog.length - 1].kg : null);

  function upsertWeight(date, kg) {
    const e = state.weightLog.find((x) => x.date === date);
    if (e) e.kg = kg; else state.weightLog.push({ date, kg });
    state.weightLog.sort((a, b) => a.date.localeCompare(b.date));
  }

  function renderBody() {
    const el = $('#view-body');
    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="h1">Profil biometric &amp; corp</h1>
          <p class="lead">Datele tale de bază, cu explicații pe înțelesul tuturor. Se salvează automat.</p>
        </div>
      </div>
      <div class="grid lg:grid-cols-3 gap-4 items-start">
        <div class="card" id="profile-card">${profileFormHTML()}</div>
        <div class="lg:col-span-2 flex flex-col gap-4">
          <div class="grid md:grid-cols-2 gap-4 items-start" id="body-metrics">${metricsHTML()}</div>
          <div class="card" id="weight-card"></div>
          <div class="card" id="measure-card"></div>
        </div>
      </div>`;
    renderWeightCard();
    renderMeasureCard();
  }

  function profileFormHTML() {
    const p = state.profile;
    const w = currentWeight();
    const last = state.weightLog[state.weightLog.length - 1];
    return `
      <div class="card-head"><div><h2 class="card-title">${icon('user', 18)} Datele tale</h2><p class="card-sub">Folosite pentru IMC și necesarul caloric</p></div></div>
      <div class="flex flex-col gap-4">
        <div class="field"><span class="field-label">Sex</span>
          <div class="seg full" role="group" aria-label="Sex">${[['M', 'Masculin'], ['F', 'Feminin']].map(([v, l]) => `<button type="button" class="${p.sex === v ? 'is-on' : ''}" data-action="profile-set" data-k="sex" data-v="${v}">${l}</button>`).join('')}</div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <label class="field"><span class="field-label">Vârstă (ani)</span><input class="input" inputmode="numeric" data-profile="age" value="${p.age ?? ''}" placeholder="ex: 22"></label>
          <label class="field"><span class="field-label">Înălțime (cm)</span><input class="input" inputmode="numeric" data-profile="height" value="${p.height ?? ''}" placeholder="ex: 180"></label>
        </div>
        <label class="field"><span class="field-label">Greutate actuală (kg)</span>
          <input class="input" inputmode="decimal" data-profile="weight" value="${fmtInput(w)}" placeholder="ex: 78,5">
          <span class="field-hint">${last ? `Ultima cântărire: ${fmtDate(last.date)}. O valoare nouă se adaugă în istoric cu data de azi.` : 'Se adaugă în istoricul greutății cu data de azi.'}</span>
        </label>
        <label class="field"><span class="field-label">Greutate țintă (kg)</span>
          <input class="input" inputmode="decimal" data-profile="targetWeight" value="${fmtInput(p.targetWeight)}" placeholder="opțional, ex: 82">
          <span class="field-hint">Îți arăt cât mai ai și când o atingi, în ritmul actual. Lasă gol dacă nu ai o țintă.</span>
        </label>
        <div class="field"><span class="field-label">Obiectiv</span>
          <div class="seg full" role="group" aria-label="Obiectiv">${Object.entries(St.GOALS).map(([k, g]) => `<button type="button" class="${p.goal === k ? 'is-on' : ''}" data-action="profile-set" data-k="goal" data-v="${k}">${g.label}</button>`).join('')}</div>
        </div>
        <label class="field"><span class="field-label">Nivel de activitate</span>
          <select class="select" data-profile="activity">${St.ACTIVITY.map((a) => `<option value="${a.v}" ${a.v === p.activity ? 'selected' : ''}>${a.label}</option>`).join('')}</select>
        </label>
      </div>`;
  }

  function metricsHTML() {
    const p = state.profile;
    const w = currentWeight();
    const b = St.bmi(p.height, w);
    const cal = St.calories(p, w);

    let bmiCard;
    if (!b) {
      bmiCard = `<div class="card"><div class="card-head"><h2 class="card-title">${icon('scale', 18)} IMC</h2></div><p class="muted">Completează înălțimea și greutatea ca să calculez indicele de masă corporală.</p></div>`;
    } else {
      const explain = {
        under: 'Ești sub greutatea recomandată. Pentru masă musculară mănâncă în surplus caloric și pune accent pe proteine.',
        normal: p.goal === 'hipertrofie'
          ? 'Ești în zona sănătoasă și ai loc să adaugi masă musculară — un surplus mic de calorii e ideal.'
          : 'Ești în zona sănătoasă. Menține-te activ și urmărește progresul la sală.',
        over: 'Atenție: IMC-ul <b>nu face diferența între mușchi și grăsime</b>. Dacă ridici greu și ai talia subțire, valoarea vine probabil din masă musculară.',
        obese: 'Valoare ridicată. Antrenamentul cu greutăți plus un deficit caloric moderat ajută; un medic sau un nutriționist te poate ghida.',
      }[b.cat.key];
      bmiCard = `<div class="card">
        <div class="card-head"><div><h2 class="card-title">${icon('scale', 18)} Indicele de masă corporală</h2><p class="card-sub">IMC = greutate ÷ înălțime² (în metri)</p></div></div>
        <div class="flex flex-wrap items-end gap-3">
          <span class="bmi-value" style="color:${b.cat.color}">${num(b.value, 1)}</span>
          <span class="badge mb-1" style="color:${b.cat.color};background:color-mix(in srgb, ${b.cat.color} 15%, transparent)">${b.cat.label}</span>
        </div>
        <div class="bmi-bar" aria-hidden="true">
          <span class="bmi-seg" style="flex:17.5;background:#60a5fa"></span>
          <span class="bmi-seg" style="flex:32.5;background:#34d399"></span>
          <span class="bmi-seg" style="flex:25;background:#fbbf24"></span>
          <span class="bmi-seg" style="flex:25;background:#f87171"></span>
          <span class="bmi-marker" style="left:${(b.pct * 100).toFixed(1)}%" data-v="${num(b.value, 1)}"></span>
        </div>
        <div class="bmi-scale" style="grid-template-columns:17.5fr 32.5fr 25fr 25fr">
          <span>Sub<br>&lt;18,5</span><span>Normal<br>18,5–25</span><span>Supraponderal / mușchi<br>25–30</span><span>Obezitate<br>30+</span>
        </div>
        <div class="info-box">${explain}</div>
      </div>`;
    }

    let calCard;
    if (!cal) {
      calCard = `<div class="card"><div class="card-head"><h2 class="card-title">${icon('flame', 18)} Necesar caloric</h2></div><p class="muted">Completează vârsta, înălțimea și greutatea.</p></div>`;
    } else {
      const g = cal.goal;
      const explain = p.goal === 'definire'
        ? `<b>Pe înțeles:</b> corpul tău consumă cam <b>${num(cal.maintenance)} kcal</b> pe zi. Ca să arzi grăsime, mănânci puțin sub (≈ ${num(cal.target)} kcal), cu multe proteine, ca să nu pierzi mușchi.`
        : p.goal === 'forta'
          ? `<b>Pe înțeles:</b> corpul tău consumă cam <b>${num(cal.maintenance)} kcal</b> pe zi. Un mic plus (≈ ${num(cal.target)} kcal) susține recuperarea și creșterea forței.`
          : `<b>Pe înțeles:</b> corpul tău consumă cam <b>${num(cal.maintenance)} kcal</b> pe zi. Ca să construiești mușchi îi dai puțin în plus (≈ ${num(cal.target)} kcal) — „material de construcție”, fără să pui multă grăsime.`;
      calCard = `<div class="card">
        <div class="card-head"><div><h2 class="card-title">${icon('flame', 18)} Necesar caloric zilnic</h2><p class="card-sub">Estimare (Mifflin-St Jeor × nivel de activitate)</p></div></div>
        <div class="cal-grid">
          <div class="cal-item"><div class="eyebrow">Menținere</div><div class="cal-num">${num(cal.maintenance)}<small>kcal</small></div><div class="text-xs muted">greutatea rămâne la fel</div></div>
          <div class="cal-item is-goal"><div class="eyebrow">${esc(g.label)}</div><div class="cal-num">${num(cal.target)}<small>kcal</small></div><div class="text-xs muted">${cal.delta > 0 ? '+' : '−'}${Math.abs(cal.delta)} kcal față de menținere</div></div>
        </div>
        <div class="grid grid-cols-2 gap-2 mt-2">
          <div class="stat-box"><div class="v">${cal.protein} g</div><div class="l">proteine / zi (${num(cal.proteinPerKg)} g/kg)</div></div>
          <div class="stat-box"><div class="v">${num(cal.bmr)}</div><div class="l">kcal în repaus total</div></div>
        </div>
        <div class="info-box">${explain}</div>
      </div>`;
    }
    return bmiCard + calCard;
  }

  function renderWeightCard() {
    const card = $('#weight-card');
    if (!card) return;
    const log = state.weightLog;
    const tr = St.weightTrend(log, state.profile.goal);
    const sub = tr
      ? `De la ${fmtDate(tr.first.date)}: <b class="${tr.diff >= 0 ? 't-up' : 't-down'}">${U.signed(tr.diff)} kg</b> (${num(tr.first.kg)} → ${num(tr.last.kg)} kg)`
      : 'Adaugă cel puțin două cântăriri ca să vezi evoluția.';
    card.innerHTML = `
      <div class="card-head">
        <div><h2 class="card-title">${icon('chart', 18)} Evoluția greutății corporale</h2><p class="card-sub">${sub}</p></div>
        <div class="flex flex-wrap items-center gap-2">
          <input type="date" class="input input-sm w-auto" id="w-date" value="${U.today()}" aria-label="Data cântăririi">
          <input class="input input-sm w-[88px]" id="w-kg" inputmode="decimal" placeholder="kg" aria-label="Greutate în kg">
          <button type="button" class="btn btn-sm btn-primary" data-action="weight-add">${icon('plus', 14)} Adaugă</button>
        </div>
      </div>
      ${log.length ? `<div class="chart-box h-[230px]"><canvas id="chart-weight" role="img" aria-label="Grafic: evoluția greutății corporale"></canvas></div>` : `<div class="empty">${icon('scale', 26)}<p class="mt-2">Nicio cântărire încă.</p></div>`}
      ${targetHTML(log)}
      ${tr ? `<div class="info-box"><span class="badge ${tr.status === 'ok' ? 'badge-up' : 'badge-same'}">${U.signed(tr.perWeek, 2)} kg / săpt.</span> ${tr.advice}</div>` : ''}
      ${log.length ? `<details class="mt-3"><summary class="text-sm muted cursor-pointer select-none">Toate cântăririle (${log.length})</summary>
        <div class="weight-list mt-2">${log.slice().reverse().map((e) => `<div class="weight-row"><span>${U.fmtDateLong(e.date)}</span><span class="flex items-center gap-2"><b>${num(e.kg)} kg</b><button type="button" class="icon-btn xs danger" data-action="weight-delete" data-date="${e.date}" aria-label="Șterge cântărirea">${icon('x', 12)}</button></span></div>`).join('')}</div>
      </details>` : ''}`;
    if (log.length) C.renderWeight($('#chart-weight'), log, state.profile.targetWeight);
  }

  /* Caseta "Greutate țintă": cât mai ai și când o atingi, în ritmul ultimelor 8 săptămâni. */
  function targetHTML(log) {
    const target = state.profile.targetWeight;
    if (!(target > 0)) return '';
    const badge = `<span class="badge badge-new">${icon('flag', 13)} Țintă ${num(target)} kg</span>`;
    if (!log.length) return `<div class="info-box">${badge} Adaugă o cântărire ca să-ți arăt cât mai ai.</div>`;
    const e = St.targetEta(log, target);
    if (e.reached) return `<div class="info-box">${badge} <b class="t-up">Ai atins ținta!</b> Ești la ${num(e.current)} kg.</div>`;
    const left = e.remaining > 0 ? `Mai ai de pus <b>${num(e.remaining)} kg</b>` : `Mai ai de dat jos <b>${num(-e.remaining)} kg</b>`;
    const pace = e.perWeek !== undefined ? ` (${U.signed(e.perWeek, 2)} kg/săpt.)` : '';
    const how = {
      eta: `În ritmul actual${pace} o atingi în ~${U.plural(e.weeksLeft, 'săptămână', 'săptămâni')}, pe la <b>${e.date ? U.fmtDateYear(e.date) : ''}</b>.`,
      away: `În ritmul actual${pace} te <b class="t-down">îndepărtezi</b> de țintă.`,
      flat: 'Greutatea a fost stabilă în ultimele săptămâni, așa că nu pot estima o dată.',
      noTrend: 'Adaugă cântăriri regulate, pe cel puțin o săptămână, ca să estimez când o atingi.',
    }[e.status];
    return `<div class="info-box">${badge} ${left}. ${how}</div>`;
  }

  /* ---------- Măsurători corporale ---------- */
  function renderMeasureCard() {
    const card = $('#measure-card');
    if (!card) return;
    const types = visibleMeasures();
    const log = state.measureLog;
    if (!measureSel || !types.some((t) => t.id === measureSel)) {
      const withData = types.find((t) => log.some((e) => e.values[t.id] > 0));
      measureSel = (withData || types[0] || {}).id || null;
    }
    const sel = types.find((t) => t.id === measureSel);
    const series = sel ? St.measureSeries(log, sel.id) : [];
    const last = log[log.length - 1];
    let summary = '';
    if (series.length >= 2) {
      const a = series[0];
      const b = series[series.length - 1];
      const d = U.round(b.value - a.value, 1);
      summary = `${esc(sel.label)}: <b class="${d > 0 ? 't-up' : d < 0 ? 't-down' : ''}">${U.signed(d)} cm</b> de la ${fmtDate(a.date)} (${num(a.value)} → ${num(b.value)} cm).`;
    } else if (series.length === 1) {
      summary = `${esc(sel.label)}: ${num(series[0].value)} cm (${fmtDate(series[0].date)}). Mai adaugă o măsurătoare ca să vezi evoluția.`;
    }
    const valuesTxt = (e) => types.filter((t) => e.values[t.id] > 0).map((t) => `${esc(t.label)} <b>${num(e.values[t.id])}</b>`).join(' · ') || '<span class="muted">măsurători scoase din listă</span>';

    card.innerHTML = `
      <div class="card-head">
        <div><h2 class="card-title">${icon('ruler', 18)} Măsurători corporale</h2><p class="card-sub">În centimetri — de exemplu o dată pe lună, la aceeași oră.</p></div>
        <button type="button" class="btn btn-sm btn-ghost" data-action="measure-edit">${icon('edit', 14)} Editează lista</button>
      </div>
      ${types.length ? `<div class="measure-form">
        <label class="field"><span class="field-label">Data</span><input type="date" class="input input-sm" id="m-date" value="${U.today()}" aria-label="Data măsurătorii"></label>
        ${types.map((t) => `<label class="field"><span class="field-label">${esc(t.label)}</span><span class="num-wrap"><input class="input input-sm" inputmode="decimal" autocomplete="off" data-measure="${esc(t.id)}" placeholder="${last && last.values[t.id] ? num(last.values[t.id]) : '–'}" aria-label="${esc(t.label)} în centimetri"><span class="unit">cm</span></span></label>`).join('')}
        <button type="button" class="btn btn-sm btn-primary" data-action="measure-save">${icon('plus', 14)} Salvează</button>
      </div>` : '<p class="muted text-sm">Lista de măsurători e goală — adaugă din „Editează lista”.</p>'}
      ${log.length ? `
        <div class="chip-row mt-4">${types.map((t) => `<button type="button" class="chip ${t.id === measureSel ? 'is-on' : ''}" data-action="measure-sel" data-id="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div>
        ${series.length ? `<div class="chart-box h-[210px] mt-3"><canvas id="chart-measure" role="img" aria-label="Grafic: ${esc(sel.label)}"></canvas></div><div class="info-box">${summary}</div>`
          : `<p class="muted text-sm mt-3">Nicio valoare pentru ${esc(sel ? sel.label : '')} încă.</p>`}
        <details class="mt-3"><summary class="text-sm muted cursor-pointer select-none">Toate măsurătorile (${log.length})</summary>
          <div class="weight-list mt-2">${log.slice().reverse().map((e) => `<div class="weight-row"><span>${U.fmtDateLong(e.date)}</span><span class="flex items-center gap-2 text-right"><span class="text-xs">${valuesTxt(e)}</span><button type="button" class="icon-btn xs danger" data-action="measure-delete" data-date="${e.date}" aria-label="Șterge măsurătorile din această zi">${icon('x', 12)}</button></span></div>`).join('')}</div>
        </details>`
        : `<div class="empty py-6">${icon('ruler', 26)}<p class="mt-2">Nicio măsurătoare încă. Completează câmpurile de mai sus și apasă „Salvează”.</p></div>`}`;
    if (series.length) C.renderMeasure($('#chart-measure'), series, sel.label);
  }

  /* Editorul listei de măsurători (adaugi / redenumești / scoți). Valorile vechi se păstrează. */
  const visibleMeasures = () => state.measureTypes.filter((t) => !t.hidden);
  let mtDraft = null;
  function openMeasureEditor() {
    mtDraft = visibleMeasures().map((t) => Object.assign({}, t));
    openModal({
      title: 'Lista de măsurători',
      body: '<div id="mt-editor"></div>',
      footer: `<button type="button" class="btn btn-ghost" data-action="modal-close">Anulează</button><button type="button" class="btn btn-primary" data-action="mt-save">${icon('save', 15)} Salvează lista</button>`,
    });
    renderMeasureEditor();
  }
  function renderMeasureEditor() {
    const box = $('#mt-editor');
    if (!box) return;
    box.innerHTML = `
      <div class="flex flex-col gap-2">${mtDraft.map((t, i) => `<div class="flex items-center gap-2" data-i="${i}">
          <input class="input input-sm" data-mt="label" value="${esc(t.label)}" aria-label="Numele măsurătorii ${i + 1}">
          <button type="button" class="icon-btn danger" data-action="mt-remove" aria-label="Scoate ${esc(t.label)}">${icon('trash', 15)}</button>
        </div>`).join('') || '<p class="muted text-sm">Nicio măsurătoare în listă.</p>'}</div>
      <div class="flex gap-2 mt-3">
        <input class="input input-sm" id="mt-new" placeholder="Măsurătoare nouă, ex: Șolduri" autocomplete="off">
        <button type="button" class="btn btn-sm" data-action="mt-add">${icon('plus', 14)} Adaugă</button>
      </div>
      <p class="field-hint mt-3">Dacă scoți o măsurătoare, valorile ei notate deja nu se șterg; reapar dacă o adaugi înapoi cu același nume.</p>`;
  }
  const slug = (s) => normTxt(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'm';

  function refreshBody(withWeight) {
    const m = $('#body-metrics');
    if (m) m.innerHTML = metricsHTML();
    if (withWeight) renderWeightCard();
  }

  /* =====================================================================
   * 6. SETĂRI
   * ===================================================================== */
  function renderSettings() {
    const el = $('#view-settings');
    const avail = S.isAvailable();
    el.innerHTML = `
      <div class="page-head"><div><h1 class="h1">Setări &amp; date</h1><p class="lead">Cont, backup, resetare, cronometru, șabloane și săli.</p></div></div>
      <div class="grid lg:grid-cols-2 gap-4 items-start">
        ${accountCardHTML()}
        <div class="card">
          <div class="card-head"><div><h2 class="card-title">${icon('save', 18)} Datele tale</h2><p class="card-sub">${isAccount() ? 'Salvate pe acest dispozitiv și sincronizate cu contul tău' : avail ? 'Salvate automat în acest browser (localStorage)' : 'localStorage indisponibil — folosește Export JSON'}</p></div></div>
          <div class="grid grid-cols-3 gap-2 mb-3">
            <div class="stat-box"><div class="v">${state.workouts.length}</div><div class="l">antrenamente</div></div>
            <div class="stat-box"><div class="v">${state.weightLog.length}</div><div class="l">cântăriri</div></div>
            <div class="stat-box"><div class="v">${num(S.sizeKB(), 1)} KB</div><div class="l">spațiu folosit</div></div>
          </div>
          <div class="set-row"><div><div class="set-row-title">Export JSON</div><div class="set-row-sub">Descarcă un fișier de backup cu tot istoricul.</div></div><button type="button" class="btn btn-sm" data-action="export">${icon('download', 15)} Export</button></div>
          <div class="set-row"><div><div class="set-row-title">Import JSON</div><div class="set-row-sub">Încarcă un backup (înlocuiește datele actuale).</div></div><button type="button" class="btn btn-sm" data-action="import">${icon('upload', 15)} Import</button></div>
          <div class="set-row"><div><div class="set-row-title">Resetează / Încarcă date reale</div><div class="set-row-sub">Readuce cele ${D.REAL_HISTORY_COUNT} sesiuni reale (22 Sept – 20 Nov) și profilul demo.</div></div><button type="button" class="btn btn-sm btn-success" data-action="reset-demo">${icon('reset', 15)} Încarcă</button></div>
          <div class="set-row"><div><div class="set-row-title">Șterge tot</div><div class="set-row-sub">Pornești de la zero. Șabloanele rămân.</div></div><button type="button" class="btn btn-sm btn-danger" data-action="clear-all">${icon('trash', 15)} Șterge tot</button></div>
        </div>

        ${pwaCardHTML()}

        <div class="card">
          <div class="card-head"><div><h2 class="card-title">${icon('timer', 18)} Cronometru de pauză</h2><p class="card-sub">Pornește automat când bifezi o serie</p></div></div>
          <div class="set-row"><div><div class="set-row-title">Pauză implicită</div><div class="set-row-sub">Încălzirea folosește 60s.</div></div>
            <div class="seg">${[60, 90, 120, 180].map((v) => `<button type="button" class="${state.settings.restSeconds === v ? 'is-on' : ''}" data-action="rest-default" data-v="${v}">${v}s</button>`).join('')}</div></div>
          <div class="set-row"><div><div class="set-row-title">Alertă sonoră la final</div><div class="set-row-sub">Trei bipuri scurte, discrete (+ vibrație pe telefon).</div></div>
            <div class="flex items-center gap-2"><button type="button" class="btn btn-sm btn-ghost" data-action="test-sound">Testează</button><label class="switch"><input type="checkbox" data-setting="sound" ${state.settings.sound ? 'checked' : ''} aria-label="Alertă sonoră"><span></span></label></div></div>
        </div>

        <div class="card" id="templates-card">
          <div class="card-head"><div><h2 class="card-title">${icon('dumbbell', 18)} Șabloane de antrenament</h2><p class="card-sub">Zilele afișate în pagina Antrenament</p></div>
            <button type="button" class="btn btn-sm btn-primary" data-action="tpl-new">${icon('plus', 14)} Șablon nou</button></div>
          <div class="flex flex-col gap-2">${state.templates.map((t) => `<div class="tpl-row">
              <span class="dot" style="background:${esc(t.color)}"></span>
              <div class="min-w-0 flex-1"><div class="font-semibold text-sm">${esc(t.name)}</div><div class="text-xs muted truncate">${esc(t.subtitle)} · ${U.plural(t.items.length, 'exercițiu', 'exerciții')}</div></div>
              <button type="button" class="btn btn-sm btn-ghost" data-action="tpl-edit" data-id="${esc(t.id)}">${icon('edit', 14)}<span class="hidden sm:inline">Editează</span></button>
              <button type="button" class="icon-btn danger" data-action="tpl-delete" data-id="${esc(t.id)}" aria-label="Șterge șablonul">${icon('trash', 15)}</button>
            </div>`).join('') || '<p class="muted text-sm">Niciun șablon.</p>'}</div>
          <button type="button" class="btn btn-sm btn-ghost mt-3" data-action="tpl-restore">${icon('reset', 14)} Restaurează șabloanele implicite</button>
        </div>

        ${myExercisesCardHTML()}

        <div class="card">
          <div class="card-head"><div><h2 class="card-title">${icon('gym', 18)} Săli / aparate</h2><p class="card-sub">Tag-uri pentru aparatele unde greutățile diferă</p></div></div>
          <div class="chip-row mb-3">${state.gyms.map((g) => `<span class="chip">${esc(g)}${g !== 'General' ? `<button type="button" class="icon-btn xs" data-action="gym-remove" data-gym="${esc(g)}" aria-label="Elimină ${esc(g)}">${icon('x', 11)}</button>` : ''}</span>`).join('')}</div>
          <div class="flex gap-2"><input class="input input-sm" id="gym-new" placeholder="Ex: World Class" autocomplete="off"><button type="button" class="btn btn-sm" data-action="gym-add">${icon('plus', 14)} Adaugă</button></div>
          <div class="info-box">Recordurile și comparațiile se fac <b>doar între sesiuni din aceeași sală</b>: 50 kg la scripetele din „Salsa” nu e același lucru cu 50 kg la „Columbia”.</div>
        </div>
      </div>
      <p class="text-center text-xs muted mt-8">GymLog Pro v${APP_VERSION} · HTML5 + Tailwind CSS + Chart.js + Vanilla JavaScript · Proiect TPI — „Claude AI and web development”</p>`;
  }

  /* ---------- Exercițiile create de utilizator ---------- */
  function exerciseUsage(id) {
    const inW = state.workouts.filter((w) => w.exercises.some((e) => e.exId === id) || (w.skipped || []).includes(id)).length;
    const inT = state.templates.filter((t) => t.items.some((it) => it.exId === id)).length;
    const inD = state.draft && state.draft.exercises.some((e) => e.exId === id) ? 1 : 0;
    return { inW, inT, inD, used: inW + inT + inD > 0 };
  }
  function myExercisesCardHTML() {
    const list = state.customExercises.slice().sort((a, b) => a.name.localeCompare(b.name, 'ro'));
    return `<div class="card" id="myex-card">
      <div class="card-head"><div><h2 class="card-title">${icon('list', 18)} Exercițiile mele</h2><p class="card-sub">Create de tine · catalogul are ${D.EXERCISES.length} exerciții în ${D.GROUP_ORDER.length} grupe</p></div></div>
      <div class="flex flex-col gap-2">${list.map((e) => {
        const u = exerciseUsage(e.id);
        const g = D.GROUPS[e.group] || NO_GROUP;
        return `<div class="tpl-row">
          <span class="dot" style="background:${g.color}"></span>
          <div class="min-w-0 flex-1"><div class="font-semibold text-sm truncate">${esc(e.name)}</div>
            <div class="text-xs muted">${esc(g.label)}${e.bodyweight ? ' · corp' : ''} · ${u.inW ? U.plural(u.inW, 'antrenament', 'antrenamente') : 'nefolosit încă'}${u.inT ? ' · în ' + U.plural(u.inT, 'șablon', 'șabloane') : ''}</div></div>
          <button type="button" class="btn btn-sm btn-ghost" data-action="cx-edit" data-id="${esc(e.id)}">${icon('edit', 14)}<span class="hidden sm:inline">Editează</span></button>
          <button type="button" class="icon-btn danger" data-action="cx-delete" data-id="${esc(e.id)}" ${u.used ? 'disabled title="Folosit în istoric / șabloane — nu se poate șterge (istoricul rămâne intact)"' : 'title="Șterge exercițiul"'} aria-label="Șterge exercițiul">${icon('trash', 15)}</button>
        </div>`;
      }).join('') || '<p class="muted text-sm">Nu ai creat exerciții. Le poți adăuga din tabelul de antrenament → „Adaugă exercițiu”.</p>'}</div>
      ${list.length ? '<div class="info-box">Grupa unui exercițiu decide unde se numără seriile în graficul „Grupe musculare”. Dacă o schimbi, se recalculează și istoricul.</div>' : ''}
    </div>`;
  }
  function openCustomExerciseEditor(id) {
    const e = state.customExercises.find((x) => x.id === id);
    if (!e) return;
    openModal({
      title: 'Editează exercițiul',
      size: 'sm',
      body: `<label class="field"><span class="field-label">Nume</span><input class="input" id="cx-name" maxlength="60" value="${esc(e.name)}" autocomplete="off"></label>
        <label class="field mt-3"><span class="field-label">Grupa musculară</span><select class="select" id="cx-group">${groupOptionsHTML(D.GROUPS[e.group] ? e.group : '')}</select></label>
        <label class="bw-toggle mt-3"><input type="checkbox" id="cx-bw" ${e.bodyweight ? 'checked' : ''}> Cu greutatea corpului</label>
        <p class="field-hint mt-3">Istoricul rămâne legat de acest exercițiu și după redenumire.</p>`,
      footer: `<button type="button" class="btn btn-ghost" data-action="modal-close">Anulează</button><button type="button" class="btn btn-primary" data-action="cx-save" data-id="${esc(e.id)}">Salvează</button>`,
    });
  }

  /* =====================================================================
   * 7. APLICAȚIE PE TELEFON (PWA) — instalare + funcționare fără internet
   * Service worker-ul (sw.js) merge doar de pe https sau localhost, nu din file://.
   * ===================================================================== */
  const PWA = {
    prompt: null,
    offlineReady: false,
    fromFile: location.protocol === 'file:',
    isIOS: /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    installed: (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true,
    init() {
      if (this.fromFile || !('serviceWorker' in navigator) || !window.isSecureContext) return;
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('[GymLog] Service worker neînregistrat:', e));
      // Versiune nouă a aplicației preluată de service worker → propunem reîncărcarea.
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || this.updateShown) return;
        this.updateShown = true;
        toast('Există o versiune nouă a aplicației. <button type="button" class="link-btn" data-action="reload-app">Reîncarcă</button>', 'info', 12000);
      });
      navigator.serviceWorker.ready.then(() => { this.offlineReady = true; this.refresh(); });
      // Chrome / Edge: păstrăm evenimentul ca să afișăm butonul "Instalează aplicația".
      window.addEventListener('beforeinstallprompt', (e) => { this.prompt = e; this.refresh(); });
      window.addEventListener('appinstalled', () => {
        this.prompt = null;
        this.installed = true;
        this.refresh();
        toast('GymLog a fost instalat — îl găsești pe ecranul principal.', 'success');
      });
      // Cere browserului să nu șteargă datele (localStorage) când are nevoie de spațiu.
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    },
    refresh() { const c = $('#pwa-card'); if (c) c.outerHTML = pwaCardHTML(); },
    async install() {
      if (!this.prompt) return;
      this.prompt.prompt();
      try { await this.prompt.userChoice; } catch (e) { /* închis de utilizator */ }
      this.prompt = null;
      this.refresh();
    },
  };

  const PUBLIC_URL = 'https://ionescuandrei1409.github.io/gymlog-pro/';

  function pwaCardHTML() {
    const ok = (t) => `<div class="flex items-center gap-2 text-sm">${icon('check', 16, 't-up')}<span>${t}</span></div>`;
    // Cod QR către link-ul public: vizibil pe ecrane mari, ca să-l scanezi cu telefonul.
    const qr = PWA.installed ? '' : `<div class="hidden sm:flex items-center gap-4 mt-4 stat-box">
        <img src="icons/qr.png" alt="Cod QR către ${PUBLIC_URL}" width="112" height="112" style="border-radius:10px;flex-shrink:0">
        <div class="min-w-0"><div class="font-bold text-sm">Scanează cu camera telefonului</div>
          <div class="text-sm muted mt-1">sau deschide <a href="${PUBLIC_URL}" target="_blank" rel="noopener" style="color:var(--brand)">${PUBLIC_URL.replace('https://', '')}</a>, apoi instalează aplicația.</div></div>
      </div>`;
    let body;
    if (PWA.fromFile) {
      body = `<div class="info-box mt-0">Acum aplicația e deschisă <b>din fișier</b> (dublu-click). Pe telefon o deschizi de pe link-ul public <b>${PUBLIC_URL.replace('https://', '')}</b> și o instalezi de acolo.</div>${qr}`;
    } else {
      const rows = [];
      if (PWA.installed) rows.push(ok('Instalată — rulează ca aplicație, pe tot ecranul'));
      if (PWA.offlineReady) rows.push(ok('Funcționează <b>fără internet</b> (fișierele sunt salvate pe dispozitiv)'));
      else rows.push(`<div class="flex items-center gap-2 text-sm muted">${icon('wifiOff', 16)}<span>Se pregătește modul offline…</span></div>`);
      let how = '';
      if (!PWA.installed) {
        if (PWA.prompt) how = `<button type="button" class="btn btn-primary mt-3" data-action="pwa-install">${icon('download', 16)} Instalează aplicația</button>`;
        else if (PWA.isIOS) how = '<div class="info-box">Pe iPhone: în <b>Safari</b> apasă <b>Partajează</b> → <b>Adaugă pe ecranul principal</b>.</div>';
        else how = '<div class="info-box">În Chrome: meniul <b>⋮</b> → <b>Instalează aplicația</b> (sau <b>Adaugă pe ecranul de pornire</b>).</div>';
      }
      body = `<div class="flex flex-col gap-2">${rows.join('')}</div>${how}${qr}`;
    }
    return `<div class="card" id="pwa-card">
      <div class="card-head"><div><h2 class="card-title">${icon('phone', 18)} Aplicație pe telefon</h2><p class="card-sub">Se instalează cu iconiță proprie și merge fără internet</p></div></div>
      ${body}
      <p class="field-hint mt-3">Datele stau doar pe dispozitivul pe care le notezi. Pentru backup sau mutare pe alt dispozitiv: Export / Import JSON.</p>
    </div>`;
  }

  /* ---------- Editor de șabloane ---------- */
  let tplDraft = null;
  function exerciseOptionsHTML() {
    return D.GROUP_ORDER.map((g) => `<optgroup label="${D.GROUPS[g].label}">${allExercises().filter((e) => e.group === g).sort((a, b) => a.name.localeCompare(b.name, 'ro')).map((e) => `<option value="${esc(e.id)}">${esc(e.name)}${e.custom ? ' ★' : ''}</option>`).join('')}</optgroup>`).join('');
  }
  function openTemplateEditor(id) {
    const t = id ? tplById(id) : null;
    tplDraft = t ? JSON.parse(JSON.stringify(t)) : { id: null, name: '', subtitle: '', color: D.TEMPLATE_COLORS[state.templates.length % D.TEMPLATE_COLORS.length], items: [] };
    openModal({
      title: t ? 'Editează șablonul' : 'Șablon nou',
      size: 'lg',
      body: '<div id="tpl-editor"></div>',
      footer: `<button type="button" class="btn btn-ghost" data-action="modal-close">Anulează</button><button type="button" class="btn btn-primary" data-action="tpl-save">${icon('save', 15)} Salvează șablonul</button>`,
    });
    renderTplEditor();
  }
  function renderTplEditor() {
    const t = tplDraft;
    const box = $('#tpl-editor');
    if (!box) return;
    box.innerHTML = `
      <div class="grid sm:grid-cols-2 gap-3">
        <label class="field"><span class="field-label">Nume</span><input class="input" data-tpl="name" value="${esc(t.name)}" placeholder="Ex: Push Day" autocomplete="off"></label>
        <label class="field"><span class="field-label">Descriere (grupe)</span><input class="input" data-tpl="subtitle" value="${esc(t.subtitle)}" placeholder="Ex: Piept + Umeri + Triceps" autocomplete="off"></label>
      </div>
      <div class="field mt-3"><span class="field-label">Culoare</span>
        <div class="swatch-row">${D.TEMPLATE_COLORS.map((c) => `<button type="button" class="swatch ${c === t.color ? 'is-on' : ''}" style="background:${c}" data-action="tpl-color" data-color="${c}" aria-label="Culoarea ${c}"></button>`).join('')}</div>
      </div>
      <div class="field mt-4"><span class="field-label">Exerciții (${t.items.length})</span>
        <div class="flex flex-col gap-2">${t.items.map((it, i) => `<div class="tpl-ex-row" data-i="${i}">
            <span class="muted text-sm font-bold">${i + 1}</span>
            <span class="text-sm font-semibold truncate">${esc(exInfo(it.exId).name)}</span>
            <select class="select select-sm" data-tpl="gym" aria-label="Sala pentru ${esc(exInfo(it.exId).name)}">
              <option value="">Sala: automat (ultima folosită)</option>
              ${state.gyms.map((g) => `<option value="${esc(g)}" ${it.gym === g ? 'selected' : ''}>Sala: ${esc(g)}</option>`).join('')}
            </select>
            <span class="flex">
              <button type="button" class="icon-btn" data-action="tpl-ex-move" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Mută sus">${icon('up', 15)}</button>
              <button type="button" class="icon-btn" data-action="tpl-ex-move" data-dir="1" ${i === t.items.length - 1 ? 'disabled' : ''} aria-label="Mută jos">${icon('down', 15)}</button>
              <button type="button" class="icon-btn danger" data-action="tpl-ex-remove" aria-label="Elimină">${icon('trash', 15)}</button>
            </span>
          </div>`).join('') || '<p class="muted text-sm">Niciun exercițiu încă — adaugă din lista de mai jos.</p>'}</div>
        <div class="flex gap-2 mt-2">
          <select class="select select-sm" id="tpl-add-select" aria-label="Exercițiu de adăugat">${exerciseOptionsHTML()}</select>
          <button type="button" class="btn btn-sm" data-action="tpl-ex-add">${icon('plus', 14)} Adaugă</button>
        </div>
      </div>`;
  }
  function saveTemplate() {
    const t = tplDraft;
    t.name = t.name.trim();
    if (!t.name) { toast('Dă-i un nume șablonului.', 'warn'); return; }
    if (!t.items.length) { toast('Adaugă cel puțin un exercițiu.', 'warn'); return; }
    if (t.id) {
      const i = state.templates.findIndex((x) => x.id === t.id);
      state.templates[i] = t;
    } else {
      t.id = 't-' + U.uid();
      state.templates.push(t);
    }
    commit();
    closeModal();
    render();
    toast('Șablonul „' + esc(t.name) + '” a fost salvat.', 'success');
  }

  /* =====================================================================
   * BUTONUL PLUTITOR „la seria curentă”
   * ---------------------------------------------------------------------
   * Te duce la următoarea serie nebifată (după ultima bifată), la nevoie la
   * finalul antrenamentului. Se poate minimiza într-o etichetă mică pe margine.
   * Apare doar cât ai un antrenament în lucru pe ecran; dispare când scrii
   * (tastatura deschisă) sau când e deschisă o fereastră.
   * ===================================================================== */
  const Fab = {
    el: null,
    mount() {
      const el = document.createElement('div');
      el.id = 'fab-root';
      el.className = 'fab-root';
      el.hidden = true;
      document.body.appendChild(el);
      this.el = el;
      document.addEventListener('focusin', () => this.update());
      let raf = 0;
      window.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; this.update(); }); }, { passive: true });
      document.addEventListener('focusout', () => setTimeout(() => this.update(), 0));
    },
    /* Ținta: { kind: 'set', exIdx, key, label } sau { kind: 'finish' } */
    target() {
      const d = state && state.draft;
      if (!d) return null;
      const flat = [];
      d.exercises.forEach((wex, i) => wex.sets.forEach((st, j) => flat.push({ i, j, st, wex })));
      let lastDone = -1;
      flat.forEach((f, k) => { if (f.st.done) lastDone = k; });
      let t = flat.slice(lastDone + 1).find((f) => !f.st.done) || flat.find((f) => !f.st.done);
      if (!t) return { kind: 'finish', label: 'Gata — salvează antrenamentul' };
      return { kind: 'set', exIdx: t.i, key: t.j, label: 'Seria ' + (t.j + 1) + ' · ' + shortName(exInfo(t.wex.exId).name) };
    },
    visible() {
      if (!this.el || !unlocked || currentTab !== 'log' || !state || !state.draft) return false;
      if (isMobile() && logRoute !== 'session') return false;
      if (document.body.classList.contains('auth-open') || $('#modal-backdrop')) return false;
      const a = document.activeElement;
      if (isMobile() && a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return false;
      // la finalul paginii (cardul de salvare e pe ecran) butonul nu mai e necesar
      const fc = $('#finish-card');
      if (fc) { const r = fc.getBoundingClientRect(); if (r.top < window.innerHeight - 40 && r.bottom > 0) return false; }
      return !!$('#ex-list');
    },
    update() {
      if (!this.el) return;
      const show = this.visible();
      if (this.el.hidden !== !show) this.el.hidden = !show;
      document.body.classList.toggle('rt-open', !!(Timer.el && Timer.isOpen()));
      if (Timer.el && Timer.isOpen()) document.body.style.setProperty('--rt-h', Timer.el.offsetHeight + 'px');
      if (!show) return;
      const t = this.target();
      const min = !!state.settings.fabMin;
      this.el.classList.toggle('is-min', min);
      // redesenez doar dacă s-a schimbat ceva (altfel butonul apăsat ar dispărea între mousedown și click)
      const html = min
        ? `<button type="button" class="fab-tab" data-action="fab-max" aria-label="Arată butonul către seria curentă" title="Arată butonul către seria curentă">${icon(t.kind === 'finish' ? 'flag' : 'down', 16)}</button>`
        : `<div class="fab">
            <button type="button" class="fab-main" data-action="fab-go" aria-label="Mergi la ${esc(t.label)}">
              <span class="fab-ico">${icon(t.kind === 'finish' ? 'flag' : 'down', 17)}</span>
              <span class="fab-txt"><small>${t.kind === 'finish' ? 'Toate seriile sunt bifate' : 'Seria curentă'}</small><b>${esc(t.kind === 'finish' ? 'Salvează antrenamentul' : t.label)}</b></span>
            </button>
            <button type="button" class="fab-min" data-action="fab-min" aria-label="Minimizează" title="Minimizează">${icon('x', 13)}</button>
          </div>`;
      if (html !== this.html) { this.html = html; this.el.innerHTML = html; }
    },
    go() {
      const t = this.target();
      if (!t) return;
      let el;
      if (t.kind === 'finish') el = $('#finish-card');
      else el = $(`#ex-list [data-ex="${t.exIdx}"] [data-set="${t.key}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.remove('is-target');
      void el.offsetWidth;
      el.classList.add('is-target');
      setTimeout(() => el.classList.remove('is-target'), 1600);
    },
    setMin(v) { state.settings.fabMin = v; commit(); this.update(); },
  };

  /* =====================================================================
   * MODAL & TOAST
   * ===================================================================== */
  let modalResolve = null;
  function openModal({ title, body, footer = '', size = '' }) {
    if (modalResolve) { const r = modalResolve; modalResolve = null; r(false); }
    $('#modal-root').innerHTML = `<div class="modal-backdrop" id="modal-backdrop">
      <div class="modal ${size}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-head"><h2 id="modal-title">${title}</h2><button type="button" class="icon-btn" data-action="modal-close" aria-label="Închide">${icon('x', 18)}</button></div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
      </div></div>`;
    document.body.style.overflow = 'hidden';
  }
  function closeModal(result) {
    $('#modal-root').innerHTML = '';
    document.body.style.overflow = '';
    if (modalResolve) { const r = modalResolve; modalResolve = null; r(typeof result === 'string' ? result : !!result); }
    Fab.update();
  }
  /* Fereastră cu mai multe variante; întoarce valoarea aleasă sau false (Anulează). */
  function choiceModal({ title, message, options }) {
    return new Promise((resolve) => {
      openModal({
        title, size: 'sm',
        body: `<p class="leading-relaxed" style="color:var(--text-2)">${message}</p>
          <div class="choice-list">${options.map((o) => `<button type="button" class="btn ${o.primary ? 'btn-primary' : ''} w-full justify-center" data-action="modal-choice" data-value="${esc(o.value)}">${esc(o.text)}</button>`).join('')}</div>`,
        footer: '<button type="button" class="btn btn-ghost" data-action="modal-close">Anulează</button>',
      });
      modalResolve = resolve;
      setTimeout(() => { const b = $('[data-action="modal-choice"]'); if (b) b.focus(); }, 20);
    });
  }
  function confirmModal({ title, message, confirmText = 'Confirmă', danger = false }) {
    return new Promise((resolve) => {
      openModal({
        title, size: 'sm',
        body: `<p class="leading-relaxed" style="color:var(--text-2)">${message}</p>`,
        footer: `<button type="button" class="btn btn-ghost" data-action="modal-close">Anulează</button><button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="modal-confirm">${confirmText}</button>`,
      });
      modalResolve = resolve;
      setTimeout(() => { const b = $('[data-action="modal-confirm"]'); if (b) b.focus(); }, 20);
    });
  }

  function toast(msg, type = 'info', ms = 3400) {
    const root = $('#toast-root');
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = icon({ success: 'check', warn: 'warn', error: 'warn' }[type] || 'info', 18) + '<span>' + msg + '</span>';
    root.appendChild(el);
    while (root.children.length > 3) root.firstChild.remove();
    setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 300); }, ms);
  }

  /* =====================================================================
   * EVENIMENTE (delegate pe document)
   * ===================================================================== */
  const ACTIONS = {
    'go': (el) => {
      go(el.dataset.tab);
      if (el.dataset.focus) setTimeout(() => { const t = document.getElementById(el.dataset.focus); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
    },

    /* --- antrenament --- */
    'start-template': (el) => startTemplate(el.dataset.id),
    'fill-last': (el) => {
      const c = ctxFrom(el);
      const ref = c && getRef(c.wex);
      if (!ref) return;
      const n = fillFromRef(c.wex, ref.wex);
      commit();
      rerenderEx(c.exIdx);
      toast(n
        ? `Am completat ${U.plural(n, 'căsuță goală', 'căsuțe goale')} cu valorile din ${fmtDate(ref.workout.date)}.`
        : 'Nu e nimic de completat — toate căsuțele au deja valori.', n ? 'success' : 'info');
    },
    'add-set': (el) => {
      const c = ctxFrom(el);
      c.wex.sets.push(emptySet());
      commit();
      rerenderEx(c.exIdx, '[data-set="' + (c.wex.sets.length - 1) + '"] [data-field="kg"]');
    },
    'remove-set': (el) => {
      const c = ctxFrom(el);
      c.wex.sets.splice(c.key, 1);
      commit();
      rerenderEx(c.exIdx);
    },
    'add-drop': (el) => {
      const c = ctxFrom(el);
      c.set.drops.push({ kg: null, reps: null });
      commit();
      rerenderEx(c.exIdx, '[data-set="' + c.key + '"] [data-drop="' + (c.set.drops.length - 1) + '"] [data-field="drop-kg"]');
    },
    'remove-drop': (el) => {
      const c = ctxFrom(el);
      c.set.drops.splice(c.dropIdx, 1);
      commit();
      rerenderEx(c.exIdx);
    },
    'done': toggleDone,
    'tag': (el) => {
      const c = ctxFrom(el);
      const t = el.dataset.tag;
      c.wex.tags = c.wex.tags.includes(t) ? c.wex.tags.filter((x) => x !== t) : c.wex.tags.concat(t);
      el.classList.toggle('is-on');
      commit();
    },
    'wtag': (el) => {
      const d = state.draft;
      const t = el.dataset.tag;
      d.tags = d.tags.includes(t) ? d.tags.filter((x) => x !== t) : d.tags.concat(t);
      el.classList.toggle('is-on');
      commit();
    },
    'ex-up': (el) => moveExercise(ctxFrom(el).exIdx, -1),
    'ex-down': (el) => moveExercise(ctxFrom(el).exIdx, 1),
    'ex-remove': async (el) => {
      const c = ctxFrom(el);
      const hasData = isNum(c.wex.warmup.reps) || c.wex.sets.some((s) => isNum(s.kg) || isNum(s.reps));
      if (hasData) {
        const ok = await confirmModal({ title: 'Ștergi exercițiul?', message: `<b>${esc(exInfo(c.wex.exId).name)}</b> are valori completate care se vor pierde.`, confirmText: 'Șterge', danger: true });
        if (!ok) return;
      }
      state.draft.exercises.splice(c.exIdx, 1);
      commit();
      rerenderExList();
    },
    'add-exercise': () => openExercisePicker(),
    'pick-exercise': (el) => addExerciseToDraft(el.dataset.id),
    'create-exercise': () => {
      const name = ($('#new-ex-name').value || '').trim().replace(/\s+/g, ' ');
      const group = $('#new-ex-group').value;
      const problem = exerciseProblem(name, group);
      if (problem) { toast(esc(problem), 'warn'); (D.GROUPS[group] || !name ? $('#new-ex-name') : $('#new-ex-group')).focus(); return; }
      const ex = { id: 'c-' + U.uid(), name, muscle: '', group, bodyweight: !!($('#new-ex-bw') && $('#new-ex-bw').checked), custom: true };
      state.customExercises.push(ex);
      addExerciseToDraft(ex.id);
    },
    'cx-edit': (el) => openCustomExerciseEditor(el.dataset.id),
    'cx-save': (el) => {
      const e = state.customExercises.find((x) => x.id === el.dataset.id);
      if (!e) return;
      const name = ($('#cx-name').value || '').trim().replace(/\s+/g, ' ');
      const group = $('#cx-group').value;
      const problem = exerciseProblem(name, group, e.id);
      if (problem) { toast(esc(problem), 'warn'); return; }
      const regroup = e.group !== group;
      e.name = name; e.group = group; e.bodyweight = $('#cx-bw').checked;
      clearCaches();
      commit();
      closeModal();
      render();
      toast(regroup ? 'Exercițiul a fost actualizat — progresul pe grupe s-a recalculat.' : 'Exercițiul a fost actualizat.', 'success');
    },
    'cx-delete': async (el) => {
      const e = state.customExercises.find((x) => x.id === el.dataset.id);
      if (!e) return;
      if (exerciseUsage(e.id).used) { toast('Exercițiul e folosit în istoric sau în șabloane, așa că nu îl șterg.', 'warn'); return; }
      const ok = await confirmModal({ title: 'Ștergi exercițiul?', message: `„${esc(e.name)}” nu apare în niciun antrenament sau șablon.`, confirmText: 'Șterge', danger: true });
      if (!ok) return;
      state.customExercises = state.customExercises.filter((x) => x.id !== e.id);
      commit();
      render();
    },
    'save-workout': () => saveWorkout(),
    'discard': () => discardDraft(),
    'dismiss-banner': () => { lastSaved = null; renderLog(); },
    'see-progress': (el) => {
      const w = state.workouts.find((x) => x.id === el.dataset.id);
      if (w) {
        state.ui.compareId = w.id;
        const first = w.exercises.find((e) => St.hasWork(e));
        if (first) { state.ui.progressEx = first.exId; state.ui.progressGym = 'all'; }
      }
      go('progress');
    },

    /* --- cronometru --- */
    'timer-preset': (el) => { ensureAudio(); Timer.start(+el.dataset.sec); },
    'timer-toggle': () => { ensureAudio(); Timer.toggle(); },
    'timer-reset': () => Timer.reset(),
    'timer-add': () => Timer.add(15),
    'timer-close': () => Timer.close(),

    /* --- istoric --- */
    'cal-day': (el) => jumpToWorkout(el.dataset.id),
    'cal-nav': (el) => {
      const [y, m] = calMonth.split('-').map(Number);
      const d = new Date(y, m - 1 + +el.dataset.dir, 1);
      calMonth = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
      $('#cal-wrap').innerHTML = calendarHTML();
    },
    'history-filter': (el) => { state.ui.historyFilter = el.dataset.v; commit(); renderHistory(); },
    'history-edit': (el) => editWorkout(el.dataset.id),
    'history-dup': (el) => duplicateWorkout(el.dataset.id),
    'history-delete': (el) => deleteWorkout(el.dataset.id),

    /* --- progres --- */
    'progress-range': (el) => { progressRange = el.dataset.v === 'all' ? 'all' : +el.dataset.v; renderProgressChartCard(); },
    'progress-gym': (el) => { state.ui.progressGym = el.dataset.v; commit(); renderProgressChartCard(); },
    'donut-range': (el) => { state.ui.donutRange = el.dataset.v === 'last' ? 'last' : +el.dataset.v; commit(); renderDonutCard(); },
    'donut-view': (el) => { state.ui.donutView = el.dataset.v === 'zones' ? 'zones' : 'groups'; commit(); renderDonutCard(); },

    /* --- corp --- */
    'profile-set': (el) => {
      state.profile[el.dataset.k] = el.dataset.v;
      $$('[data-action="profile-set"][data-k="' + el.dataset.k + '"]').forEach((b) => b.classList.toggle('is-on', b === el));
      commit();
      refreshBody(el.dataset.k === 'goal');
    },
    'weight-add': () => {
      const date = $('#w-date').value;
      const kg = U.parseNum($('#w-kg').value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(kg >= 30 && kg <= 300)) { toast('Introdu o dată și o greutate validă (30–300 kg).', 'warn'); return; }
      upsertWeight(date, kg);
      commit();
      renderBody();
      toast('Cântărirea din ' + fmtDate(date) + ' a fost adăugată.', 'success');
    },
    'measure-save': () => {
      const date = ($('#m-date') || {}).value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) { toast('Alege o dată validă.', 'warn'); return; }
      const values = {};
      let bad = false;
      $$('[data-measure]').forEach((inp) => {
        if (!inp.value.trim()) return;
        const v = U.parseNum(inp.value);
        if (v >= 5 && v <= 300) values[inp.dataset.measure] = v; else bad = true;
      });
      if (bad) { toast('Valorile trebuie să fie în centimetri, între 5 și 300.', 'warn'); return; }
      if (!Object.keys(values).length) { toast('Completează cel puțin o măsurătoare.', 'warn'); return; }
      const entry = state.measureLog.find((e) => e.date === date);
      if (entry) Object.assign(entry.values, values); else state.measureLog.push({ date, values });
      state.measureLog.sort((a, b) => a.date.localeCompare(b.date));
      commit();
      renderMeasureCard();
      toast(`Am salvat ${U.plural(Object.keys(values).length, 'măsurătoare', 'măsurători')} pentru ${fmtDate(date)}.`, 'success');
    },
    'measure-sel': (el) => { measureSel = el.dataset.id; renderMeasureCard(); },
    'measure-delete': (el) => {
      state.measureLog = state.measureLog.filter((e) => e.date !== el.dataset.date);
      commit();
      renderMeasureCard();
    },
    'measure-edit': () => openMeasureEditor(),
    'mt-add': () => {
      const inp = $('#mt-new');
      const label = (inp.value || '').trim();
      if (!label) { toast('Scrie numele măsurătorii.', 'warn'); inp.focus(); return; }
      if (mtDraft.some((t) => normTxt(t.label) === normTxt(label))) { toast('Măsurătoarea există deja în listă.', 'warn'); return; }
      // Dacă a mai existat (ascunsă), o readucem cu valorile ei.
      const old = state.measureTypes.find((t) => t.hidden && normTxt(t.label) === normTxt(label));
      mtDraft.push(old ? { id: old.id, label } : { id: slug(label) + '-' + U.uid().slice(-4), label });
      renderMeasureEditor();
      const next = $('#mt-new');
      if (next) next.focus();
    },
    'mt-remove': (el) => { mtDraft.splice(+el.closest('[data-i]').dataset.i, 1); renderMeasureEditor(); },
    'mt-save': () => {
      const labels = mtDraft.map((t) => t.label.trim());
      if (labels.some((l) => !l)) { toast('Fiecare măsurătoare are nevoie de un nume.', 'warn'); return; }
      if (new Set(labels.map(normTxt)).size !== labels.length) { toast('Ai două măsurători cu același nume.', 'warn'); return; }
      const keep = new Set(mtDraft.map((t) => t.id));
      const hidden = state.measureTypes.filter((t) => !keep.has(t.id)).map((t) => ({ id: t.id, label: t.label, hidden: true }));
      state.measureTypes = mtDraft.map((t) => ({ id: t.id, label: t.label.trim() })).concat(hidden);
      commit();
      closeModal();
      renderMeasureCard();
      toast('Lista de măsurători a fost salvată.', 'success');
    },
    'weight-delete': (el) => {
      state.weightLog = state.weightLog.filter((e) => e.date !== el.dataset.date);
      commit();
      renderBody();
    },

    /* --- setări --- */
    'export': () => { const f = S.exportJSON(state); toast('Backup descărcat: ' + esc(f), 'success'); },
    'import': () => { const inp = $('#import-file'); inp.value = ''; inp.click(); },
    'reset-demo': async () => {
      const ok = await confirmModal({
        title: 'Încarci datele reale?',
        message: `Istoricul actual ${isAccount() ? '<b>din contul tău (pe toate dispozitivele)</b> ' : ''}va fi înlocuit cu cele <b>${D.REAL_HISTORY_COUNT} sesiuni reale</b> (22 Sept – 20 Nov) și profilul demo. Fă un Export JSON înainte dacă vrei să păstrezi ce ai acum.`,
        confirmText: 'Da, încarcă datele reale',
      });
      if (!ok) return;
      const keep = { settings: state.settings };
      state = D.createDemoState();
      Object.assign(state, keep);
      afterDataReplace('Am încărcat cele ' + D.REAL_HISTORY_COUNT + ' antrenamente reale.');
    },
    'clear-all': async () => {
      const ok = await confirmModal({
        title: 'Ștergi tot?',
        message: `Se șterg <b>toate antrenamentele, cântăririle, măsurătorile și profilul</b>${isAccount() ? ' <b>din contul tău, pe toate dispozitivele</b>' : ''}. Șabloanele implicite rămân. Acțiunea nu poate fi anulată (decât dintr-un backup JSON).`,
        confirmText: 'Da, șterge tot', danger: true,
      });
      if (!ok) return;
      const keep = { settings: state.settings };
      state = D.createEmptyState();
      Object.assign(state, keep);
      afterDataReplace('Toate datele au fost șterse.');
    },
    'rest-default': (el) => {
      state.settings.restSeconds = +el.dataset.v;
      $$('[data-action="rest-default"]').forEach((b) => b.classList.toggle('is-on', b === el));
      commit();
      toast('Pauza implicită: ' + el.dataset.v + ' secunde.', 'success');
    },
    'test-sound': () => {
      ensureAudio();
      const prev = state.settings.sound;
      state.settings.sound = true;
      beep();
      state.settings.sound = prev;
    },
    'pwa-install': () => PWA.install(),
    'reload-app': () => { S.flush(); location.reload(); },

    /* --- conturi --- */
    'auth-open': () => openWelcome({ closable: true }),
    'auth-close': () => closeWelcome(),
    'auth-view': (el) => {
      const e = $('#auth-email');
      if (e) authEmail = e.value.trim();
      const u = $('#auth-username');
      if (u) authUser = u.value.trim();
      if (authView === el.dataset.v) return;
      authView = el.dataset.v;
      renderWelcome();
    },
    'auth-retry': () => { const saved = S.getSession(); if (saved && saved.mode === 'account') resumeAccount(saved); else openWelcome({ closable: false }); },
    'auth-switch': () => { S.setSession(null); session = null; openWelcome({ closable: false }); },
    'auth-logout-now': async () => {
      const uid = session && session.uid;
      try { await Sync.signOut(); } catch (e) { console.warn(e); }
      S.setSession(null);
      session = null;
      if (uid) try { localStorage.removeItem('gymlog-pro/greeted/' + uid); } catch (e) { /* */ }
      openWelcome({ closable: false });
    },
    'username-change': () => { authUser = ''; openWelcome({ closable: true, view: 'username' }); authData = { mandatory: false }; renderWelcome(); },
    'username-save': () => saveUsername(),
    'username-skip': () => { authUser = ''; enterApp(true); },
    'auth-submit': () => authSubmit(),
    'auth-google': () => authGoogle(),
    'auth-guest': () => enterGuest(),
    'auth-logout': () => logout(),
    'sync-now': () => { Sync.syncNow(); toast('Sincronizez acum…', 'info'); },
    'tpl-new': () => openTemplateEditor(null),
    'tpl-edit': (el) => openTemplateEditor(el.dataset.id),
    'tpl-delete': async (el) => {
      const t = tplById(el.dataset.id);
      const ok = await confirmModal({ title: 'Ștergi șablonul?', message: `Șablonul <b>${esc(t.name)}</b> va fi șters. Antrenamentele deja salvate rămân în istoric.`, confirmText: 'Șterge', danger: true });
      if (!ok) return;
      state.templates = state.templates.filter((x) => x.id !== t.id);
      commit();
      renderSettings();
    },
    'tpl-restore': async () => {
      const ok = await confirmModal({ title: 'Restaurezi șabloanele implicite?', message: 'Cele 4 zile implicite (Chest, Leg, Brațe + Umeri + Abd, Back) revin la forma inițială. Șabloanele create de tine rămân.', confirmText: 'Restaurează' });
      if (!ok) return;
      const defs = D.defaultTemplates();
      const custom = state.templates.filter((t) => !defs.some((d) => d.id === t.id));
      state.templates = defs.concat(custom);
      commit();
      renderSettings();
      toast('Șabloanele implicite au fost restaurate.', 'success');
    },
    'tpl-color': (el) => { tplDraft.color = el.dataset.color; renderTplEditor(); },
    'tpl-ex-add': () => { tplDraft.items.push({ exId: $('#tpl-add-select').value, gym: null }); renderTplEditor(); },
    'tpl-ex-remove': (el) => { tplDraft.items.splice(+el.closest('[data-i]').dataset.i, 1); renderTplEditor(); },
    'tpl-ex-move': (el) => {
      const i = +el.closest('[data-i]').dataset.i;
      const j = i + +el.dataset.dir;
      const it = tplDraft.items;
      [it[i], it[j]] = [it[j], it[i]];
      renderTplEditor();
    },
    'tpl-save': () => saveTemplate(),
    'gym-add': () => { const v = createGym($('#gym-new').value); if (v) { renderSettings(); toast('Sala „' + esc(v) + '” a fost adăugată.', 'success'); } },
    'gym-remove': (el) => { state.gyms = state.gyms.filter((g) => g !== el.dataset.gym); commit(); renderSettings(); },
    'gym-create': () => {
      const v = createGym($('#new-gym-name').value);
      if (!v) return;
      const cb = pendingGymCallback;
      pendingGymCallback = null;
      closeModal();
      if (cb) cb(v);
    },

    /* --- modal --- */
    'modal-close': () => closeModal(false),
    'modal-confirm': () => closeModal(true),
    'modal-choice': (el) => closeModal(el.dataset.value),
    'open-session': () => openSession(),
    'session-back': () => closeSession(),
    'fab-go': () => Fab.go(),
    'fab-min': () => Fab.setMin(true),
    'fab-max': () => Fab.setMin(false),
  };

  function moveExercise(i, dir) {
    const arr = state.draft.exercises;
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    commit();
    rerenderExList();
  }

  function afterDataReplace(msg) {
    lastSaved = null;
    clearCaches();
    S.saveNow(state);
    setSaveStatus('saved');
    Timer.close();
    render();
    toast(msg, 'success');
  }

  /* =====================================================================
   * 8. CONTURI ȘI INVITAT
   * ---------------------------------------------------------------------
   * Regula de bază: nimic din datele unui cont nu se afișează înainte ca
   * Firebase să confirme că sesiunea e validă pentru exact acel cont.
   * Cât timp ecranul de logare e deschis, aplicația din spate e goală și
   * „inertă” (nu primește click / focus / Tab).
   * ===================================================================== */
  const syncHooks = {
    getState: () => state,
    onRemoteChange: () => {
      clearCaches();
      S.scheduleSave(state);
      // Nu redesenăm tabelul cât timp completezi un antrenament (ți-ar fura cursorul).
      if (!(currentTab === 'log' && state.draft)) render();
    },
    onProfile: (p) => {
      if (!isAccount()) return;
      const u = p && p.username;
      if (u && u !== session.username) { session.username = u; S.setSession(session); renderAcctChip(); refreshAccountCard(); }
    },
  };
  let authUnwatch = null;

  /* Blochează aplicația: golește ecranele (datele nu rămân în pagină) și o face inertă. */
  function lockApp() {
    unlocked = false;
    Sync.stop();
    Timer.close();
    if (modalResolve || $('#modal-backdrop')) closeModal(false);
    $$('.view').forEach((v) => { v.innerHTML = ''; v.classList.remove('is-active'); });
    currentTab = null;
    lastSaved = null;
    Fab.update();
  }
  function unlockApp() {
    unlocked = true;
    document.body.classList.remove('booting');
    renderAcctChip();
    setSaveStatus(S.isAvailable() ? 'saved' : 'off');
    onRoute();
  }
  function setInert(on) {
    ['.topbar', '#main', '#rest-timer', '#fab-root'].forEach((sel) => { const el = $(sel); if (el) el.inert = on; });
  }

  /* Încarcă datele spațiului (invitat / cont) și deschide aplicația. */
  function openSpace(newSession) {
    session = newSession;
    state = S.load(isAccount() ? session.uid : 'guest').state;
    lastSaved = null;
    calMonth = null;
    measureSel = null;
    clearCaches();
    closeWelcome();
    unlockApp();
    if (isAccount()) {
      Sync.start(session.uid, syncHooks).catch((e) => console.warn('[GymLog] Sincronizarea nu a pornit:', e));
      watchSession(session.uid);
    }
  }

  /* Dacă sesiunea Firebase dispare (ieșire în alt tab, cont dezactivat, token revocat) → blocăm. */
  function watchSession(uid) {
    if (authUnwatch) { authUnwatch(); authUnwatch = null; }
    Sync.watchAuth((u) => {
      if (!isAccount() || session.uid !== uid) return;
      if (!u || u.uid !== uid) {
        lockApp();
        S.setSession(null);
        session = null;
        openWelcome({ closable: false, notice: 'Sesiunea contului s-a încheiat — intră din nou în cont.' });
      }
    }).then((off) => { authUnwatch = off; }).catch(() => {});
  }

  /* Pornire cu o sesiune de cont salvată: verificăm întâi cu Firebase (merge și offline). */
  async function resumeAccount(saved) {
    showAuthState('checking');
    let u;
    try {
      u = await withTimeout(Sync.currentUser(), 12000);
    } catch (e) {
      console.warn('[GymLog] Verificarea sesiunii a eșuat:', e);
      showAuthState('verify-failed', { saved });
      return;
    }
    if (!u || u.uid !== saved.uid) {
      // Sesiune locală fără sesiune Firebase validă: datele contului NU se afișează.
      S.setSession(null);
      session = null;
      openWelcome({ closable: false, notice: u ? '' : 'Sesiunea a expirat — intră din nou în cont.' });
      return;
    }
    const sess = { mode: 'account', uid: u.uid, email: u.email, name: u.name, username: saved.username || null };
    S.setSession(sess);
    await afterAccountVerified(sess, { fresh: false });
  }

  /* După logare / verificare: username (obligatoriu) → salut → antrenament. */
  async function afterAccountVerified(sess, { fresh }) {
    let profile;
    try { profile = await withTimeout(Sync.getAccountProfile(sess.uid), fresh ? 6000 : 3500); } catch (e) { profile = undefined; }
    if (profile && profile.username) sess.username = profile.username;
    S.setSession(sess);
    session = sess;
    if (profile !== undefined && !sess.username) {
      // Cont fără username (cont vechi sau logare cu Google) → îl alege acum.
      showAuthState('username', { mandatory: true });
      return;
    }
    enterApp(fresh);
  }

  /* Intră în aplicație; salutul apare la logare și o dată pe zi la deschidere. */
  function enterApp(fresh) {
    const key = 'gymlog-pro/greeted/' + session.uid;
    let last = null;
    try { last = localStorage.getItem(key); } catch (e) { /* */ }
    const greet = !!session.username && (fresh || last !== U.today());
    if (!greet) { openSpace(session); return; }
    try { localStorage.setItem(key, U.today()); } catch (e) { /* */ }
    showGreeting(session.username, () => {
      if (location.hash.split('/')[0] !== '#antrenament') history.replaceState(null, '', '#antrenament');
      openSpace(session);
    });
  }

  function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  }

  function enterGuest() {
    lockApp();
    S.setSession({ mode: 'guest' });
    if (location.hash.split('/')[0] === '') history.replaceState(null, '', '#antrenament');
    openSpace({ mode: 'guest' });
    toast('Folosești aplicația ca invitat — datele rămân doar pe acest dispozitiv.', 'info', 4200);
  }

  /* Logare reușită (email / Google / cont nou). */
  async function enterAccount(user, { username } = {}) {
    lockApp();
    const sess = { mode: 'account', uid: user.uid, email: user.email, name: user.name, username: username || null };
    S.setSession(sess);
    session = sess;
    if (username) { enterApp(true); return; }
    showAuthState('checking', { text: 'Se încarcă profilul…' });
    await afterAccountVerified(sess, { fresh: true });
  }

  async function logout() {
    const pending = Sync.status === 'offline' || Sync.status === 'error' || Sync.status === 'syncing';
    const warnDraft = draftHasData(state.draft)
      ? '<br><br><b style="color:var(--same)">Ai un antrenament început și nesalvat</b> — el există doar pe acest dispozitiv și se pierde la ieșire. Salvează-l întâi.' : '';
    const warnSync = pending ? '<br><br><b style="color:var(--same)">Unele modificări nu au ajuns încă în cloud</b> (fără internet). Dacă ieși acum, se pierd.' : '';
    const ok = await confirmModal({
      title: 'Ieși din cont?',
      message: `Datele contului <b>${esc(session.username ? '@' + session.username : session.email)}</b> rămân în cloud; le regăsești când intri din nou. De pe acest dispozitiv se șterge copia locală.${warnDraft}${warnSync}`,
      confirmText: warnDraft || warnSync ? 'Ies oricum' : 'Ieși din cont', danger: !!(warnDraft || warnSync),
    });
    if (!ok) return;
    const uid = session.uid;
    S.flush();
    if (authUnwatch) { authUnwatch(); authUnwatch = null; }
    lockApp();
    try { await Sync.signOut(); } catch (e) { console.warn(e); }
    Sync.forgetLocal(uid);
    try {
      // și copiile de siguranță făcute la migrare + marcajul salutului: nimic din cont nu rămâne pe dispozitiv
      Object.keys(localStorage).filter((k) => k.startsWith('gymlog-pro/backup/' + uid + '/') || k === 'gymlog-pro/greeted/' + uid).forEach((k) => localStorage.removeItem(k));
    } catch (e) { /* */ }
    S.setSession(null);
    session = null;
    openWelcome({ closable: false });
  }

  /* ---------- Cipul din antet ---------- */
  function renderAcctChip() {
    const el = $('#acct-chip');
    if (!el) return;
    if (isAccount()) {
      const who = session.username ? '@' + session.username : (session.email || session.name || 'Cont');
      el.innerHTML = `<span class="acct-avatar">${esc((session.username || who).replace('@', '').charAt(0).toUpperCase())}</span><span class="acct-name">${esc(who)}</span>`;
      el.title = 'Conectat ca ' + who + (session.email && session.username ? ' (' + session.email + ')' : '') + ' — deschide setările contului';
    } else if (session) {
      el.innerHTML = `${icon('user', 15)}<span class="acct-name">Invitat</span>`;
      el.title = 'Folosești aplicația ca invitat — intră în cont din Setări';
    } else {
      el.innerHTML = '';
    }
  }
  function refreshAccountCard() {
    const card = $('#account-card');
    if (card && currentTab === 'settings') card.outerHTML = accountCardHTML();
  }

  /* ---------- Cardul "Cont" din Setări ---------- */
  function accountCardHTML() {
    if (!isAccount()) {
      const can = Sync.available();
      return `<div class="card" id="account-card">
        <div class="card-head"><div><h2 class="card-title">${icon('user', 18)} Cont</h2><p class="card-sub">Folosești aplicația ca <b>invitat</b></p></div></div>
        <div class="info-box mt-0">Ca invitat, datele stau doar pe acest dispozitiv. Cu un cont le ai pe telefon și pe laptop, sincronizate automat — și merg în continuare fără internet.</div>
        ${can ? `<button type="button" class="btn btn-primary mt-3" data-action="auth-open">${icon('login', 16)} Intră în cont / Creează cont</button>`
          : `<p class="field-hint mt-3">${esc(Sync.unavailableReason())}</p>`}
      </div>`;
    }
    const st = Sync.status;
    const d = Sync.lastSyncAt;
    const stTxt = {
      synced: `${icon('check', 15, 't-up')} Sincronizat${d ? ' la ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) : ''}`,
      syncing: `${icon('cloud', 15)} Se sincronizează…`,
      offline: `${icon('wifiOff', 15)} Offline — modificările se trimit când revine internetul`,
      error: `${icon('warn', 15, 't-down')} Sincronizarea a eșuat — încearcă din nou`,
      off: `${icon('cloud', 15)} Se conectează…`,
    }[st] || '';
    return `<div class="card" id="account-card">
      <div class="card-head"><div><h2 class="card-title">${icon('user', 18)} Cont</h2>
        <p class="card-sub">${session.username ? `<b>@${esc(session.username)}</b> · ` : ''}${esc(session.email || session.name || '')}</p></div></div>
      <div class="flex items-center gap-2 text-sm" id="sync-line">${stTxt}</div>
      <p class="field-hint mt-2">Datele se salvează întâi pe dispozitiv, apoi în cont. Pe orice telefon sau laptop pe care intri în cont vezi aceleași antrenamente.</p>
      <div class="flex flex-wrap gap-2 mt-3">
        <button type="button" class="btn btn-sm" data-action="sync-now">${icon('reset', 14)} Sincronizează acum</button>
        <button type="button" class="btn btn-sm" data-action="username-change">${icon('edit', 14)} ${session.username ? 'Schimbă username-ul' : 'Alege un username'}</button>
        <button type="button" class="btn btn-sm btn-ghost" data-action="auth-logout">${icon('logout', 14)} Ieși din cont</button>
      </div>
    </div>`;
  }

  /* ---------- Ecranul de logare ----------
   * Ecranul (fundal opac) se creează O SINGURĂ DATĂ; la trecerea Intră în cont ↔ Cont nou
   * se schimbă doar conținutul cardului — fără animații refăcute, fără să se vadă ce e în spate. */
  let authView = 'login';          // login | signup | reset | checking | verify-failed | username | greeting
  let authOpts = { closable: false };
  let authEmail = '';
  let authUser = '';
  let authData = {};

  function openWelcome(opts = {}) {
    authOpts = Object.assign({ closable: false, notice: '' }, opts);
    if (!authOpts.closable) lockApp();
    authView = authOpts.view || 'login';
    authData = {};
    renderWelcome();
  }
  function showAuthState(view, data = {}) {
    authView = view;
    authData = data;
    if (view === 'username' && data.closable) authOpts = { closable: true, notice: '' };
    else if (view !== 'username') authOpts = Object.assign({}, authOpts, { closable: false });
    renderWelcome();
  }
  function closeWelcome() {
    const r = $('#auth-root');
    if (r) r.innerHTML = '';
    document.body.classList.remove('auth-open');
    setInert(false);
  }

  const GOOGLE_SVG = '<svg class="ico" width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.6 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

  function authCardHTML() {
    const can = Sync.available();
    const v = authView;
    const brand = `<div class="auth-brand"><span class="brand-mark">${icon('dumbbell', 22)}</span><span class="brand-name">GymLog <b>Pro</b></span></div>`;
    const close = authOpts.closable ? `<button type="button" class="icon-btn auth-close" data-action="auth-close" aria-label="Închide">${icon('x', 18)}</button>` : '';
    const notice = authOpts.notice ? `<div class="info-box mt-0 mb-3">${icon('info', 15)} ${esc(authOpts.notice)}</div>` : '';

    if (v === 'checking') {
      return `${brand}<div class="auth-wait" role="status"><span class="spinner" aria-hidden="true"></span><p>${esc(authData.text || 'Se verifică sesiunea…')}</p></div>`;
    }
    if (v === 'verify-failed') {
      return `${brand}<h1 class="auth-title" id="auth-title">Nu pot verifica sesiunea</h1>
        <p class="auth-lead">Nu am reușit să încarc modulul de conturi (probabil nu ai internet). Datele contului se afișează doar după verificare.</p>
        <button type="button" class="btn btn-primary btn-lg w-full" data-action="auth-retry">${icon('reset', 17)} Încearcă din nou</button>
        <button type="button" class="btn w-full mt-2" data-action="auth-switch">${icon('login', 16)} Intră cu alt cont / ca invitat</button>`;
    }
    if (v === 'greeting') {
      return `<div class="greet" role="status" aria-live="polite">
        <span class="greet-mark">${icon('dumbbell', 30)}</span>
        <h1 class="greet-title" id="auth-title">Salut, ${esc(authData.name)}!</h1>
        <p class="greet-sub">Gata pentru antrenamentul de azi?</p>
        <span class="greet-skip">Atinge ca să continui</span>
      </div>`;
    }
    if (v === 'username') {
      const st = authData.status || '';
      return `${close}${brand}<h1 class="auth-title" id="auth-title">${authData.mandatory ? 'Alege-ți username-ul' : 'Schimbă username-ul'}</h1>
        <p class="auth-lead">${authData.mandatory ? 'Contul tău nu are încă un username. ' : ''}E unic, apare în aplicație și îl poți schimba oricând din Setări.</p>
        <div class="auth-form">
          <label class="field"><span class="field-label">Username</span>
            <span class="input-prefix"><span>@</span><input class="input" id="auth-username" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(authUser || session && session.username || '')}" placeholder="ex: andrei.fit"></span>
            <span class="field-hint" id="auth-user-hint" data-st="${esc(st)}">3–20 caractere: litere mici, cifre, „.” și „_”; începe cu o literă.</span></label>
          <div class="auth-error" id="auth-error" role="alert"></div>
          <button type="button" class="btn btn-primary btn-lg w-full" data-action="username-save">${icon('check', 17)} Salvează username-ul</button>
          ${authData.allowSkip ? '<button type="button" class="btn w-full" data-action="username-skip">Continuă fără username deocamdată</button>' : ''}
          ${authData.mandatory ? `<button type="button" class="auth-link" data-action="auth-logout-now">${icon('logout', 14)} Ieși din cont</button>` : ''}
        </div>`;
    }

    const titles = { login: 'Bine ai venit!', signup: 'Creează un cont', reset: 'Resetează parola' };
    const leads = {
      login: 'Intră în cont ca să ai antrenamentele pe toate dispozitivele — sau continuă ca invitat.',
      signup: 'Contul pornește gol, doar cu cele 4 tipuri de antrenament. Datele se sincronizează pe telefon și laptop.',
      reset: 'Îți trimitem pe email un link cu care îți alegi o parolă nouă.',
    };
    let form = '';
    if (!can) {
      form = `<div class="info-box mt-0">${esc(Sync.unavailableReason())}</div>`;
    } else if (v === 'reset') {
      form = `<label class="field"><span class="field-label">Email</span><input class="input" type="email" id="auth-email" autocomplete="email" maxlength="254" value="${esc(authEmail)}" placeholder="nume@exemplu.ro"></label>
        <div class="auth-error" id="auth-error" role="alert"></div>
        <button type="button" class="btn btn-primary btn-lg w-full" data-action="auth-submit">${icon('mail', 17)} Trimite emailul de resetare</button>
        <button type="button" class="auth-link" data-action="auth-view" data-v="login">${icon('left', 14)} Înapoi la logare</button>`;
    } else {
      const signup = v === 'signup';
      form = `<div class="seg full" role="tablist">
          <button type="button" role="tab" aria-selected="${!signup}" class="${!signup ? 'is-on' : ''}" data-action="auth-view" data-v="login">Intră în cont</button>
          <button type="button" role="tab" aria-selected="${signup}" class="${signup ? 'is-on' : ''}" data-action="auth-view" data-v="signup">Cont nou</button>
        </div>
        ${signup ? `<label class="field"><span class="field-label">Username</span>
            <span class="input-prefix"><span>@</span><input class="input" id="auth-username" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(authUser)}" placeholder="ex: andrei.fit"></span>
            <span class="field-hint" id="auth-user-hint">3–20 caractere: litere mici, cifre, „.” și „_”; începe cu o literă.</span></label>` : ''}
        <label class="field"><span class="field-label">Email</span><input class="input" type="email" id="auth-email" autocomplete="email" maxlength="254" value="${esc(authEmail)}" placeholder="nume@exemplu.ro"></label>
        <label class="field"><span class="field-label">Parolă</span><input class="input" type="password" id="auth-pass" maxlength="128" autocomplete="${signup ? 'new-password' : 'current-password'}" placeholder="${signup ? 'minim 8 caractere, cu litere și cifre' : ''}"></label>
        ${signup ? '<label class="field"><span class="field-label">Repetă parola</span><input class="input" type="password" id="auth-pass2" maxlength="128" autocomplete="new-password"></label>' : ''}
        <div class="auth-error" id="auth-error" role="alert"></div>
        <button type="button" class="btn btn-primary btn-lg w-full" data-action="auth-submit">${icon('login', 17)} ${signup ? 'Creează contul' : 'Intră în cont'}</button>
        ${!signup ? '<button type="button" class="auth-link" data-action="auth-view" data-v="reset">Am uitat parola</button>' : ''}`;
    }
    return `${close}${brand}${notice}
      <h1 class="auth-title" id="auth-title">${titles[v]}</h1>
      <p class="auth-lead">${leads[v]}</p>
      <div class="auth-form">${form}</div>
      ${can && v !== 'reset' ? `<div class="auth-or"><span>sau</span></div>
        <button type="button" class="btn btn-google w-full" data-action="auth-google">${GOOGLE_SVG} Continuă cu Google</button>` : ''}
      ${v !== 'reset' && !authOpts.closable ? `<div class="auth-or"><span>${can ? 'sau fără cont' : ''}</span></div>
        <button type="button" class="btn w-full" data-action="auth-guest">${icon('user', 16)} Continuă ca invitat</button>
        <p class="field-hint text-center mt-2">Ca invitat, datele stau doar pe acest dispozitiv. Îți poți face cont oricând din Setări.</p>` : ''}`;
  }

  function renderWelcome() {
    const root = $('#auth-root');
    if (!root) return;
    let screen = $('.auth-screen', root);
    if (!screen) {
      root.innerHTML = `<div class="auth-screen" role="dialog" aria-modal="true" aria-labelledby="auth-title"><div class="auth-card" id="auth-card"></div></div>`;
      screen = $('.auth-screen', root);
    }
    screen.classList.toggle('is-greeting', authView === 'greeting');
    screen.classList.toggle('is-overlay', !!authOpts.closable);
    $('#auth-card').innerHTML = authCardHTML();
    document.body.classList.add('auth-open');
    document.body.classList.remove('booting');
    setInert(true);
    const first = authView === 'username' || authView === 'signup' ? $('#auth-username') : $('#auth-email');
    if (first && !first.value && !isMobile()) setTimeout(() => first.focus(), 30);
    if (authView === 'username' && $('#auth-username') && $('#auth-username').value) checkUsernameLive($('#auth-username'));
  }

  /* Salutul de după logare: scurt (≈1,3 s), se poate sări cu o atingere; fără animație dacă
   * sistemul cere „mișcare redusă”. */
  let greetTimer = null;
  let greetDone = null;
  function showGreeting(name, done) {
    showAuthState('greeting', { name });
    greetDone = done;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    clearTimeout(greetTimer);
    greetTimer = setTimeout(finishGreeting, reduce ? 900 : 1350);
  }
  function finishGreeting() {
    if (!greetDone) return;
    clearTimeout(greetTimer);
    const done = greetDone;
    greetDone = null;
    const screen = $('.auth-screen');
    done();                                   // aplicația se desenează sub ecranul de salut
    if (screen) {
      const root = $('#auth-root');
      root.innerHTML = '';
      root.appendChild(screen);
      screen.classList.add('is-leaving');
      setTimeout(() => { if (screen.parentNode) screen.remove(); }, 260);
    }
  }

  function authError(msg) {
    const el = $('#auth-error');
    if (el) { el.textContent = msg; el.classList.toggle('is-on', !!msg); }
  }
  function authBusy(btn, busy, text) {
    if (!btn) return;
    if (busy) { btn.dataset.label = btn.innerHTML; btn.textContent = text; btn.disabled = true; } else if (btn.dataset.label) { btn.innerHTML = btn.dataset.label; btn.disabled = false; }
  }
  /* Parolă: minim 8 caractere, cel puțin o literă și o cifră (aceeași politică se poate
   * impune și din Firebase Console → Authentication → Settings → Password policy). */
  function passwordProblem(p) {
    if (p.length < 8) return 'Parola trebuie să aibă minim 8 caractere.';
    if (p.length > 128) return 'Parola are maxim 128 de caractere.';
    if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return 'Parola trebuie să conțină cel puțin o literă și o cifră.';
    return '';
  }

  /* Verificare live a username-ului (format imediat, disponibilitate după o scurtă pauză). */
  let userCheckTimer = null;
  let userCheckSeq = 0;
  function setUserHint(text, st) {
    const h = $('#auth-user-hint');
    if (h) { h.textContent = text; h.dataset.st = st || ''; }
  }
  function checkUsernameLive(input) {
    const raw = input.value;
    const name = Sync.normUsername(raw);
    if (raw !== name && raw.toLowerCase() === name) input.value = name;
    clearTimeout(userCheckTimer);
    const seq = ++userCheckSeq;
    const problem = Sync.usernameProblem(name);
    if (!name) { setUserHint('3–20 caractere: litere mici, cifre, „.” și „_”; începe cu o literă.', ''); return; }
    if (problem) { setUserHint(problem, 'bad'); return; }
    if (session && session.username === name) { setUserHint('Acesta e username-ul tău actual.', 'ok'); return; }
    setUserHint('Se verifică…', 'wait');
    userCheckTimer = setTimeout(async () => {
      const free = await Sync.usernameAvailable(name, session && session.uid);
      if (seq !== userCheckSeq) return;
      if (free === true) setUserHint('@' + name + ' e liber.', 'ok');
      else if (free === false) setUserHint('@' + name + ' e deja folosit — alege altul.', 'bad');
      else setUserHint('Nu am putut verifica acum; se verifică la salvare.', '');
    }, 450);
  }

  async function authSubmit() {
    if (authView === 'username') { saveUsername(); return; }
    const btn = $('.auth-screen [data-action="auth-submit"]');
    const email = (($('#auth-email') || {}).value || '').trim();
    authEmail = email;
    authError('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) { authError('Scrie o adresă de email validă.'); return; }
    if (authView === 'reset') {
      authBusy(btn, true, 'Se trimite…');
      try {
        await Sync.resetPassword(email);
        authView = 'login';
        renderWelcome();
        toast(`Dacă există un cont pentru ${esc(email)}, ți-am trimis un email de resetare (verifică și Spam).`, 'success', 6000);
      } catch (e) { authBusy(btn, false); authError(Sync.friendly(e)); }
      return;
    }
    const pass = ($('#auth-pass') || {}).value || '';
    let username = null;
    if (authView === 'signup') {
      username = Sync.normUsername(($('#auth-username') || {}).value);
      authUser = username;
      const up = Sync.usernameProblem(username);
      if (up) { authError(up); $('#auth-username').focus(); return; }
      const pp = passwordProblem(pass);
      if (pp) { authError(pp); return; }
      if (pass !== (($('#auth-pass2') || {}).value || '')) { authError('Parolele nu coincid.'); return; }
      authBusy(btn, true, 'Se verifică username-ul…');
      const free = await Sync.usernameAvailable(username, null);
      if (free === false) { authBusy(btn, false); authError('Username-ul @' + username + ' e deja folosit — alege altul.'); return; }
    } else if (!pass) { authError('Scrie parola.'); return; }
    authBusy(btn, true, authView === 'signup' ? 'Se creează contul…' : 'Se conectează…');
    try {
      if (authView === 'signup') {
        const user = await Sync.signUpEmail(email, pass);
        try {
          await Sync.claimUsername(user.uid, username);
        } catch (e) {
          // Contul s-a creat; username-ul îl alegi pe ecranul următor (ocupat între timp / reguli vechi).
          lockApp();
          session = { mode: 'account', uid: user.uid, email: user.email, name: user.name, username: null };
          S.setSession(session);
          showAuthState('username', { mandatory: true, allowSkip: e.code === 'gymlog/rules-outdated' });
          authError(e.message || Sync.friendly(e));
          return;
        }
        enterAccount(user, { username });
      } else {
        enterAccount(await Sync.signInEmail(email, pass));
      }
    } catch (e) {
      authBusy(btn, false);
      authError(Sync.friendly(e));
    }
  }

  async function saveUsername() {
    const btn = $('.auth-screen [data-action="username-save"]');
    const input = $('#auth-username');
    const name = Sync.normUsername(input && input.value);
    authUser = name;
    authError('');
    const problem = Sync.usernameProblem(name);
    if (problem) { authError(problem); return; }
    if (!isAccount()) return;
    authBusy(btn, true, 'Se salvează…');
    try {
      await Sync.claimUsername(session.uid, name);
    } catch (e) {
      authBusy(btn, false);
      authError(e.message || Sync.friendly(e));
      if (e.code === 'gymlog/rules-outdated' || e.code === 'unavailable') { authData.allowSkip = true; const keep = name; renderWelcome(); authError(e.message || Sync.friendly(e)); $('#auth-username').value = keep; }
      return;
    }
    const wasMandatory = !!authData.mandatory;
    session.username = name;
    S.setSession(session);
    authUser = '';
    if (wasMandatory) { enterApp(true); return; }
    closeWelcome();
    renderAcctChip();
    refreshAccountCard();
    toast('Username-ul tău este acum @' + esc(name) + '.', 'success');
  }

  async function authGoogle() {
    const btn = $('.auth-screen [data-action="auth-google"]');
    authError('');
    authBusy(btn, true, 'Se deschide Google…');
    try {
      enterAccount(await Sync.signInGoogle());
    } catch (e) {
      authBusy(btn, false);
      authError(Sync.friendly(e));
    }
  }

  function onClick(e) {
    if (e.target.id === 'modal-backdrop') { closeModal(false); return; }
    if (authView === 'greeting' && greetDone && e.target.closest('.auth-screen')) { finishGreeting(); return; }
    const el = e.target.closest('[data-action]');
    if (!el || el.tagName === 'INPUT' || el.tagName === 'SELECT') return;
    if (el.disabled) return;
    const fn = ACTIONS[el.dataset.action];
    if (fn) { e.preventDefault(); fn(el, e); }
  }

  function onInput(e) {
    const t = e.target;

    // --- celulele din tabel ---
    const field = t.dataset.field;
    if (field && state.draft && t.closest('#ex-list')) {
      const c = ctxFrom(t);
      if (!c) return;
      if (field === 'note') { c.wex.note = t.value; commit(); return; }
      if (field === 'gym' || field === 'bw' || field === 'rest') return; // tratate la "change"
      const isReps = field === 'reps' || field === 'drop-reps';
      const clean = isReps ? t.value.replace(/[^0-9]/g, '') : t.value.replace(/[^0-9.,]/g, '');
      if (clean !== t.value) t.value = clean;
      const v = U.parseNum(clean);
      if (field === 'kg' || field === 'reps') c.set[field] = v;
      else if (field === 'drop-kg') c.set.drops[c.dropIdx].kg = v;
      else if (field === 'drop-reps') c.set.drops[c.dropIdx].reps = v;
      if (c.key !== 'w') {
        const slot = $('.delta-slot', c.cell);
        if (slot) slot.innerHTML = deltaHTML(c.wex, c.key, c.set, refSet(getRef(c.wex), c.key));
      }
      t.classList.toggle('is-invalid', !!clean && !validField(field, v));
      refreshExMeta(c.exIdx);
      updateSaveBar();
      commit();
      return;
    }
    if (t.dataset.draft === 'note' && state.draft) { state.draft.note = t.value; commit(); return; }

    if (t.id === 'auth-username') { checkUsernameLive(t); return; }

    // --- căutare exerciții ---
    if (t.id === 'picker-search') { $('#picker-list').innerHTML = pickerListHTML(t.value); return; }

    // --- editor șabloane ---
    if (t.dataset.tpl === 'name' || t.dataset.tpl === 'subtitle') { tplDraft[t.dataset.tpl] = t.value; return; }
    if (t.dataset.mt === 'label' && mtDraft) { mtDraft[+t.closest('[data-i]').dataset.i].label = t.value; return; }

    // --- profil (vârstă / înălțime: actualizare live) ---
    if (t.dataset.profile === 'age' || t.dataset.profile === 'height') {
      const v = U.parseNum(t.value);
      const ok = t.dataset.profile === 'age' ? v >= 10 && v <= 100 : v >= 100 && v <= 250;
      t.style.borderColor = t.value && !ok ? 'var(--down)' : '';
      state.profile[t.dataset.profile] = ok ? v : null;
      commit();
      refreshBody(false);
    }
  }

  /* Starea exercițiului (chip + chenar verde) fără să redesenez câmpurile. */
  function refreshExMeta(exIdx) {
    const card = $('#ex-list [data-ex="' + exIdx + '"]');
    const wex = state.draft && state.draft.exercises[exIdx];
    if (!card || !wex) return;
    const chip = $('[data-ex-status]', card);
    if (chip) chip.outerHTML = statusChipHTML(wex);
    card.classList.toggle('is-complete', exStatus(wex).key === 'gata');
  }
  /* kg: 0–1000 (zecimale cu virgulă sau punct); repetări: 1–999, numere întregi. */
  function validField(field, v) {
    if (field === 'reps' || field === 'drop-reps') return Number.isInteger(v) && v >= 1 && v <= 999;
    return Number.isFinite(v) && v >= 0 && v <= 1000;
  }
  /* La ieșirea din câmp: afișarea uniformă a valorii (41.5 → 41,5; 41,50 → 41,5). */
  function onFocusOut(e) {
    const t = e.target;
    if (!t.classList || !t.classList.contains('num') || !t.closest('#ex-list')) return;
    const c = ctxFrom(t);
    if (!c || !c.set) return;
    const f = t.dataset.field;
    const holder = f === 'drop-kg' || f === 'drop-reps' ? c.set.drops[c.dropIdx] : c.set;
    if (!holder) return;
    const key = f === 'kg' || f === 'drop-kg' ? 'kg' : 'reps';
    let v = holder[key];
    if (isNum(v) && !validField(f, v)) {
      // valoare în afara limitelor → nu o păstrăm (altfel ar strica statisticile)
      holder[key] = null;
      v = null;
      t.value = '';
      t.classList.remove('is-invalid');
      toast(key === 'kg' ? 'Greutatea trebuie să fie între 0 și 1000 kg.' : 'Repetările trebuie să fie un număr între 1 și 999.', 'warn');
      commit();
      refreshExMeta(c.exIdx);
      updateDraftUI();
      return;
    }
    if (key === 'kg' && isNum(v)) { holder.kg = Math.round(v * 100) / 100; t.value = fmtInput(holder.kg); }
    t.classList.remove('is-invalid');
  }

  function onChange(e) {
    const t = e.target;
    if (t.id === 'import-file') { handleImport(t.files[0]); return; }

    if (t.dataset.field === 'gym' && state.draft) {
      const c = ctxFrom(t);
      if (t.value === '__new') {
        t.value = c.wex.gym;
        addGymPrompt((name) => { c.wex.gym = name; commit(); rerenderExList(); });
        return;
      }
      c.wex.gym = t.value;
      commit();
      rerenderEx(c.exIdx);
      return;
    }
    if (t.dataset.field === 'rest' && state.draft) {
      const c = ctxFrom(t);
      state.exerciseRest[c.wex.exId] = +t.value;
      commit();
      toast(`Pauza la ${esc(exInfo(c.wex.exId).name)}: ${t.value}s — o țin minte și data viitoare.`, 'success');
      return;
    }
    if (t.dataset.field === 'bw' && state.draft) {
      const c = ctxFrom(t);
      c.set.bw = t.checked;
      if (t.checked) c.set.kg = 0;
      commit();
      rerenderEx(c.exIdx, '[data-set="w"] [data-field="reps"]');
      return;
    }
    if (t.dataset.draft === 'date' && state.draft) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(t.value)) { state.draft.date = t.value; clearCaches(); commit(); rerenderExList(); }
      return;
    }
    if (t.dataset.role === 'progress-ex') { state.ui.progressEx = t.value; state.ui.progressGym = 'all'; commit(); renderProgressChartCard(); return; }
    if (t.dataset.role === 'compare-workout') { state.ui.compareId = t.value; commit(); renderCompareCard(); return; }
    if (t.dataset.profile === 'activity') { state.profile.activity = parseFloat(t.value); commit(); refreshBody(false); return; }
    if (t.dataset.profile === 'targetWeight') {
      const raw = t.value.trim();
      const v = U.parseNum(raw);
      if (raw && !(v >= 30 && v <= 300)) { toast('Greutatea țintă trebuie să fie între 30 și 300 kg.', 'warn'); return; }
      state.profile.targetWeight = raw ? v : null;
      commit();
      renderWeightCard();
      toast(raw ? `Greutatea țintă: ${num(v)} kg.` : 'Greutatea țintă a fost ștearsă.', 'success');
      return;
    }
    if (t.dataset.profile === 'weight') {
      const v = U.parseNum(t.value);
      if (!(v >= 30 && v <= 300)) { toast('Greutatea trebuie să fie între 30 și 300 kg.', 'warn'); return; }
      upsertWeight(U.today(), v);
      commit();
      refreshBody(true);
      toast('Greutatea de azi (' + num(v) + ' kg) a fost salvată.', 'success');
      return;
    }
    if (t.dataset.setting === 'sound') { state.settings.sound = t.checked; commit(); return; }
    if (t.dataset.tpl === 'gym') { tplDraft.items[+t.closest('[data-i]').dataset.i].gym = t.value || null; }
  }

  function onKeydown(e) {
    if (e.key === 'Escape' && $('#modal-backdrop')) { closeModal(false); return; }
    const t = e.target;
    if (e.key !== 'Enter') return;
    // Enter în tabel → următoarea căsuță (kg → rep → seria următoare)
    if (t.classList && t.classList.contains('num') && t.closest('#ex-list')) {
      e.preventDefault();
      const all = $$('#ex-list .num:not(:disabled)');
      const next = all[all.indexOf(t) + 1];
      if (next) { next.focus(); next.select(); }
      return;
    }
    if (t.id === 'picker-search') { const first = $('#picker-list .picker-item'); if (first) first.click(); return; }
    if (t.id === 'new-gym-name') { ACTIONS['gym-create'](); return; }
    if (t.id === 'gym-new') { ACTIONS['gym-add'](); return; }
    if (t.id === 'w-kg') { ACTIONS['weight-add'](); return; }
    if (t.dataset.measure) { ACTIONS['measure-save'](); return; }
    if (t.closest && t.closest('.auth-screen') && t.tagName === 'INPUT') { e.preventDefault(); authSubmit(); return; }
    if (t.id === 'mt-new') { ACTIONS['mt-add'](); return; }
    if (t.id === 'new-ex-name') { ACTIONS['create-exercise'](); }
  }

  async function handleImport(file) {
    if (!file) return;
    try {
      const imported = await S.readImportFile(file);
      const ok = await confirmModal({
        title: 'Importi backup-ul?',
        message: `Fișierul <b>${esc(file.name)}</b> conține <b>${U.plural(imported.workouts.length, 'antrenament', 'antrenamente')}</b> și ${U.plural(imported.weightLog.length, 'cântărire', 'cântăriri')}. Datele actuale (${U.plural(state.workouts.length, 'antrenament', 'antrenamente')}) vor fi înlocuite.`,
        confirmText: 'Importă',
      });
      if (!ok) return;
      state = imported;
      afterDataReplace('Backup importat cu succes.');
    } catch (err) {
      toast('Import eșuat: ' + esc(err.message), 'error', 5000);
    }
  }

  /* ============================== PORNIRE ============================== */
  function init() {
    C.init();
    PWA.init();
    state = D.createEmptyState();          // nimic afișat până nu știm cine folosește aplicația
    Timer.mount();
    Fab.mount();

    S.onSaved(() => { setSaveStatus('saved'); if (isAccount() && unlocked) Sync.notifyChange(); });
    Sync.onStatus(() => { if (!unlocked) return; setSaveStatus('saved'); refreshAccountCard(); });

    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('focusout', onFocusOut);
    window.addEventListener('hashchange', onRoute);
    mqMobile.addEventListener('change', () => { if (unlocked && currentTab === 'log') onRoute(); });

    // Durata antrenamentului în lucru se actualizează în rezumat.
    setInterval(() => {
      if (!unlocked || !state || !state.draft) return;
      const m = draftMinutes(state.draft);
      $$('[data-duration]').forEach((el) => { if (m) el.textContent = m; });
    }, 15000);

    // Sesiunea: invitat sau cont. Din fișier (dublu-click) conturile nu merg → direct invitat.
    const saved = S.getSession();
    const p = parseHash();
    lastRoute = { tab: p.tab, sub: p.sub };
    if (saved && saved.mode === 'account' && Sync.available()) {
      session = null;
      resumeAccount(saved);
    } else if (saved || location.protocol === 'file:') {
      session = { mode: 'guest' };
      const res = S.load('guest');
      state = res.state;
      lastRoute = { tab: null, sub: '' };
      unlockApp();
      if (res.source === 'corrupt') toast('Datele salvate erau corupte — am pornit de la zero.', 'warn', 5000);
    } else {
      session = null;
      openWelcome({ closable: false });   // prima deschidere: cont sau invitat
    }
    if (!S.isAvailable()) toast('Salvarea automată nu e disponibilă în acest browser — folosește Export JSON.', 'warn', 6000);

    // Expus pentru depanare și pentru testele automate.
    window.GymApp = { get state() { return state; }, get session() { return session; }, get unlocked() { return unlocked; }, go, Timer, toast, render, PWA, Sync, version: APP_VERSION };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
