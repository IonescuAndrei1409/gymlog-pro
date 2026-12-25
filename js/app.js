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
  const K = window.GymCoach;
  const V = window.GymVisuals;
  const C = window.GymCharts;
  const Sync = window.GymSync;
  const U = St.util;
  const { esc, num, fmtDate, isNum } = U;

  const APP_VERSION = '2.5.2';
  const BASE_TITLE = document.title;
  let state = null;
  let session = null;            // { mode: 'guest' } sau { mode: 'account', uid, email, name, username }
  let currentTab = null;
  let unlocked = false;          // aplicația e afișată doar după ce știm cine o folosește (invitat / cont verificat)
  let logRoute = 'picker';       // 'picker' (alegi ziua) sau 'session' (pagina antrenamentului), pe orice ecran
  let lastRoute = { tab: null, sub: '' };
  let shownRoute = null;         // ce arată acum secțiunea Antrenament ('picker' / 'session'), pentru direcția animației
  const mqMobile = window.matchMedia('(max-width: 767px)');
  const isMobile = () => mqMobile.matches;
  let lastSaved = null;          // rezumatul ultimului antrenament salvat (banner)
  // Alegeri de vizualizare valabile doar în sesiunea curentă (la redeschidere revin la implicit).
  let progressRange = 'all';     // perioada graficului pe exercițiu: 30 | 90 | 'all'
  let calMonth = null;           // luna afișată în calendarul din Istoric ('YYYY-MM')
  let measureSel = null;         // măsurătoarea afișată pe grafic (tab-ul Corp)
  const cache = { refs: new Map(), recs: new Map(), tgts: new Map() };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtInput = (n) => (isNum(n) ? String(n).replace('.', ',') : '');
  const emptySet = () => ({ kg: null, reps: null, done: false, drops: [] });
  const emptyWarmup = () => ({ kg: null, reps: null, bw: false, done: false });
  const pairOk = (p) => p && isNum(p.reps) && p.reps > 0;

  /* Un sfat scurt, arătat o singură dată pe dispozitiv. */
  function hintOnce(key, msg) {
    try {
      if (localStorage.getItem('gymlog-pro/sfat/' + key)) return;
      localStorage.setItem('gymlog-pro/sfat/' + key, '1');
    } catch (e) { return; }
    toast(msg, 'info', 6500);
  }

  /* ---------- Explicații ----------
   * Lângă un termen mai greu stă un ⓘ mic; explicația se deschide doar dacă o ceri. Aceleași nume în toată aplicația. */
  const EXPLAIN = {
    max: ['Greutate maximă estimată', 'Greutatea pe care ai putea să o ridici <b>o singură dată</b>, calculată din seriile tale. În alte aplicații îi zice <b>1RM</b>.', 'E o estimare, din serii de cel mult 12 repetări (formula Epley). Nu o încerca singur, fără cineva lângă tine.'],
    volum: ['Volum', 'Câte kilograme ai ridicat <b>în total</b> la exercițiu într-un antrenament: greutatea × repetările, adunate pe toate seriile.', 'Exemplu: 3 serii de 50 kg × 10 repetări înseamnă 1.500 kg. Încălzirea nu se numără.'],
    recup: ['Refacere', 'Cât s-au odihnit mușchii de la ultimul antrenament. <b>100%</b> înseamnă că îi poți lucra din nou.', 'E o estimare: o zi, plus 4 ore pentru fiecare serie, cel mult 4 zile. Seriile în care mușchiul doar ajută contează pe jumătate, iar cele duse până la limită cer mai mult timp. Somnul și mâncarea nu intră în calcul, așa că ascultă-ți corpul.'],
    serii: ['Serii pe săptămână', 'Câte serii ai făcut pentru fiecare mușchi, de luni până duminică, față de ținta ta.', 'O serie se numără întreagă la mușchiul principal și pe jumătate la cei care doar ajută, cum e tricepsul la împins. Ținta de la început, 12–20 de serii, vine din studii pe bărbați tineri antrenați și e orientativă; o schimbi din Setări.'],
    imc: ['Indicele de masă corporală (IMC)', 'Arată dacă greutatea e potrivită pentru înălțimea ta: greutatea împărțită la înălțimea la pătrat.', 'Nu face diferența între mușchi și grăsime. Dacă ai mulți mușchi, poate ieși mai mare fără să fie o problemă.'],
    kcal: ['Câte calorii îți trebuie', '<b>Menținere</b> = cât consumă corpul tău într-o zi obișnuită. Dacă mănânci atât, greutatea rămâne la fel.', 'Se calculează din vârstă, înălțime, greutate și cât de activ ești (formula Mifflin-St Jeor). E un punct de pornire: urmărește cântarul și ajustează.'],
  };
  const infoBtn = (k) => `<button type="button" class="info-btn" data-action="explain" data-k="${k}" aria-label="Ce înseamnă: ${EXPLAIN[k][0]}">${icon('info', 16)}</button>`;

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
    place: '<path d="M12 21.5s7-6.4 7-12a7 7 0 0 0-14 0c0 5.6 7 12 7 12z"/><circle cx="12" cy="9.5" r="2.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 1.9"/>',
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
    pause: '<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="3"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
    chevron: '<path d="M6 9l6 6 6-6"/>',
    dots: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    swap: '<path d="M4 8h14M14 4l4 4-4 4"/><path d="M20 16H6M10 12l-4 4 4 4"/>',
    pin: '<path d="M9 3h6l-1 6 4 4H6l4-4z"/><path d="M12 13v8"/>',
    plate: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="17.5" cy="6" r="2.5"/><circle cx="17.5" cy="18" r="2.5"/><path d="M8.3 10.9l7-3.7M8.3 13.1l7 3.7"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
    body: '<circle cx="12" cy="5" r="2.5"/><path d="M6 9.5h12M9 9.5V21M15 9.5V21M9 15h6"/>',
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
  const tplColor = (id) => (tplById(id) || {}).color || '#8b7cff';
  const tplName = (w) => (tplById(w.templateId) || {}).name || w.title || 'Antrenament';

  /* Secțiunile deja desenate cu datele de acum: la întoarcere se arată direct, fără redesenare.
   * Orice schimbare de date le golește lista (commit / clearCaches). Ziua contează: „azi” se schimbă la miezul nopții. */
  const fresh = new Map();       // tab → ziua în care a fost desenat
  const REUSE = ['history', 'progress', 'body'];

  function commit() {
    fresh.clear();
    S.scheduleSave(state);
    setSaveStatus('saving');
  }
  function clearCaches() { fresh.clear(); cache.refs.clear(); cache.recs.clear(); cache.tgts.clear(); }

  const isAccount = () => !!(session && session.mode === 'account');

  /* Starea salvării (invitat) sau a sincronizării (cont). Se vede în pagina Cont; în antet apare
   * doar când ceva nu merge și ai putea pierde date. */
  let saveLabel = '';
  let saveFailed = false;
  function setSaveStatus(kind) {
    Wake.update();
    let bad = false;
    if (saveFailed) kind = 'off';
    if (kind === 'saving') saveLabel = 'Se salvează…';
    else if (kind === 'off') { saveLabel = 'Fără salvare automată'; bad = true; }
    else if (isAccount()) {
      const st = Sync.status;
      const d = Sync.lastSyncAt;
      if (st === 'synced') saveLabel = 'Sincronizat' + (d ? ' · ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) : '');
      else if (st === 'offline') saveLabel = 'Offline · se trimite când revine internetul';
      else if (st === 'error') { saveLabel = 'Eroare de sincronizare'; bad = true; }
      else saveLabel = 'Se sincronizează…';
    } else {
      const d = S.lastSavedAt || new Date();
      saveLabel = 'Salvat automat · ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }
    const line = $('#save-line');
    if (line) line.textContent = saveLabel;
    const el = $('#save-status');
    if (!el || kind === 'saving') return;          // problema rămâne afișată până se rezolvă
    el.hidden = !bad;
    el.innerHTML = bad ? `${icon('warn', 17)}<span class="txt">${saveLabel}</span>` : '';
    el.title = bad ? saveLabel : '';
  }

  /* ============================== NAVIGAȚIE (hash) ============================== */
  const TABS = { log: 'antrenament', history: 'istoric', progress: 'progres', body: 'corp', account: 'cont', settings: 'setari' };
  const HASH_TO_TAB = Object.fromEntries(Object.entries(TABS).map(([k, v]) => [v, k]));

  /* Setările nu au buton în bara de jos: se deschid din Cont, care rămâne marcat. */
  const navTab = (tab) => (tab === 'settings' ? 'account' : tab);
  let settingsCard = null;       // partea din Setări care se arată singură (ex: 'timer-card'); null = toate
  let settingsFrom = null;       // de unde ai ajuns în Setări, pentru butonul de întoarcere

  let nextCard = null;
  function go(tab, focus) {
    const h = '#' + TABS[tab];
    nextCard = focus || null;
    fresh.delete(tab);
    if (location.hash === h) setTab(tab);
    else location.hash = h; // → hashchange → onRoute → setTab
  }

  /* #antrenament = alegerea zilei · #antrenament/sesiune = pagina antrenamentului (telefon și calculator) */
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
      else if (state.draft && prev.tab !== 'log') {
        // Vii din alt tab și ai un antrenament în lucru → direct la el.
        logRoute = 'session';
        history.replaceState(null, '', '#antrenament/sesiune');
      } else logRoute = 'picker';
    } else if (!tab) logRoute = 'picker';     // adresă fără secțiune (pornirea de pe iconiță) = lista de antrenamente
    lastRoute = { tab: tab || 'log', sub: logRoute === 'session' && (tab || 'log') === 'log' ? 'sesiune' : '' };
    if (unlocked) setTab(tab || 'log');
  }
  /* Deschide pagina antrenamentului în lucru (o pagină separată, cu „înapoi”).
   * Din lista de zile intrăm cu pushState (marcat), ca „← Antrenamente” și butonul Înapoi
   * al telefonului să ducă exact înapoi la listă. */
  function openSession() {
    if (!state.draft) return;
    if (location.hash === '#antrenament/sesiune') { logRoute = 'session'; setTab('log'); return; }
    if (currentTab === 'log' && logRoute === 'picker') { history.pushState({ gl: 'from-picker' }, '', '#antrenament/sesiune'); onRoute(); }
    else location.hash = '#antrenament/sesiune';
  }
  function closeSession() {
    if (history.state && history.state.gl === 'from-picker') { history.back(); return; }
    history.replaceState(null, '', '#antrenament');
    onRoute();
  }

  function setTab(tab) {
    if (!TABS[tab]) tab = 'log';
    if (!unlocked) return;
    const prev = currentTab;
    const changed = tab !== prev || tab === 'log';
    if (tab === 'settings') { settingsCard = nextCard; if (prev !== 'settings') settingsFrom = prev; }
    nextCard = null;
    const y = window.scrollY;
    currentTab = tab;
    state.ui.tab = tab;
    $$('.tab').forEach((a) => {
      const on = a.dataset.tab === navTab(tab);
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    movePill();
    if (slideEnd) slideEnd();
    $$('.view').forEach((v) => v.classList.toggle('is-active', v.dataset.view === tab));
    if (prev !== tab) ringAt = 0;
    const order = Object.keys(TABS);
    const route = tab === 'log' ? logRoute : null;
    let dir = 0;                 // 1 = vine din dreapta, -1 = din stânga, 0 = fără animație
    if (prev && prev !== tab) dir = order.indexOf(tab) > order.indexOf(prev) ? 1 : -1;
    else if (route && shownRoute && route !== shownRoute) dir = route === 'session' ? 1 : -1;
    if (calmMotion.matches || !Element.prototype.animate) dir = 0;
    holdCharts = !!dir;
    if (prev === tab || !REUSE.includes(tab) || fresh.get(tab) !== U.today()) render(tab);
    if (changed) window.scrollTo({ top: 0, behavior: 'instant' });
    if (dir) slideViews(prev !== tab ? $('#view-' + prev) : null, $('#view-' + tab), dir, y);
    shownRoute = route || shownRoute;
    tickTotal();
    S.scheduleSave(state);       // doar secțiunea aleasă; datele nu s-au schimbat
    setSaveStatus('saving');
  }

  /* Pastila din bara de navigare alunecă sub secțiunea aleasă. */
  function movePill() {
    const nav = $('#tabs');
    const on = $('.tab.is-active', nav);
    if (!on || !on.offsetWidth) return;
    nav.style.setProperty('--tx', on.offsetLeft + 'px');
    nav.style.setProperty('--tw', on.offsetWidth + 'px');
    if (!nav.classList.contains('is-ready')) requestAnimationFrame(() => requestAnimationFrame(() => nav.classList.add('is-ready')));
  }

  window.addEventListener('resize', movePill);
  if (document.fonts) document.fonts.ready.then(movePill);

  /* Trecerea între secțiuni: cea nouă alunecă din partea tab-ului ei, cea veche iese în același timp
   * (nu mai rămâne ecranul gol între ele). Se animă doar transform + opacity. Secțiunea nouă e deja
   * desenată și se poate atinge din prima clipă; o apăsare nouă oprește animația în curs. */
  const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let slideEnd = null;
  function slideViews(from, to, dir, y) {
    const main = $('#main');
    const dx = dir * (isMobile() ? 40 : 56);
    main.classList.add('is-switching');
    const runs = [];
    if (from) {
      from.style.top = parseFloat(getComputedStyle(main).paddingTop) - y + 'px';
      from.classList.add('is-leaving');
      runs.push(from.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translate3d(${-dx * 0.6}px,0,0)` }], { duration: 120, easing: 'ease-in', fill: 'forwards' }));
    }
    const enter = to.animate([{ opacity: 0, transform: `translate3d(${dx}px,0,0)` }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    runs.push(enter);
    slideEnd = () => {
      slideEnd = null;
      runs.forEach((r) => r.cancel());
      main.classList.remove('is-switching');
      if (from) { from.classList.remove('is-leaving'); from.style.top = ''; }
      holdCharts = false;
      if (chartQueue.length) requestAnimationFrame(nextChart);
    };
    enter.onfinish = () => { if (slideEnd) slideEnd(); };
  }
  /* Graficele sunt partea grea a unei secțiuni. Cât pagina alunecă așteaptă, apoi se desenează
   * unul pe cadru; în rest (schimbi exercițiul, perioada…) se desenează pe loc. */
  let holdCharts = false;
  const chartQueue = [];
  function drawChart(tab, fn) { if (holdCharts) chartQueue.push({ tab, fn }); else fn(); }
  function nextChart() {
    if (holdCharts || !chartQueue.length) return;
    const job = chartQueue.shift();
    if (job.tab === currentTab) job.fn(); else fresh.delete(job.tab);   // ai plecat deja: se desenează la întoarcere
    if (chartQueue.length) requestAnimationFrame(nextChart);
  }

  function render(tab = currentTab) {
    fresh.set(tab, U.today());
    if (tab === 'log') renderLog();
    else if (tab === 'history') renderHistory();
    else if (tab === 'progress') renderProgress();
    else if (tab === 'body') renderBody();
    else if (tab === 'account') renderAccount();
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
  const asSession = (wex) => (state.draft.gym && state.draft.gym === wex.gym ? wex.gym : null);   // sala întregului antrenament, nu eticheta unui aparat
  const refKey = (wex) => wex.exId + '|' + wex.gym + '|' + (asSession(wex) ? 's' : '') + '|' + state.draft.date;
  function getRef(wex) {
    const key = refKey(wex);
    if (!cache.refs.has(key)) cache.refs.set(key, St.lastReference(state.workouts, wex.exId, wex.gym, refPred(), false, asSession(wex)));
    return cache.refs.get(key);
  }
  function getRecord(wex) {
    const key = refKey(wex);
    if (!cache.recs.has(key)) cache.recs.set(key, St.recordFor(state.workouts.filter(refPred()), wex.exId, wex.gym, state.draft.editingId, asSession(wex)));
    return cache.recs.get(key);
  }
  /* Ținta de azi (progresie dublă) + stagnarea, memorate la fel ca referința. */
  const deloadOn = (iso) => !!(state.settings.deloadUntil && state.settings.deloadUntil >= iso);
  const prefsOf = (exId) => K.prefsFor(state.settings, exInfo(exId));
  function getTarget(wex) {
    if (!state.settings.target || state.draft.editingId) return null;
    const key = refKey(wex);
    if (!cache.tgts.has(key)) {
      const past = state.workouts.filter(refPred());
      const t = K.targets({ ref: getRef(wex), info: exInfo(wex.exId), prefs: prefsOf(wex.exId), today: state.draft.date, workouts: past, deload: deloadOn(state.draft.date) });
      if (t && t.mode === 'progress') t.plateau = K.plateau(past, wex.exId, wex.gym, asSession(wex));
      cache.tgts.set(key, t);
    }
    return cache.tgts.get(key);
  }
  const refSet = (ref, key) => (ref ? (key === 'w' ? ref.wex.warmup : ref.wex.sets[key]) : null);

  /* ---------- Sala antrenamentului ----------
   * Se alege o singură dată, pe antrenament, și se notează la toate exercițiile lui (de acolo o iau recordurile
   * și comparațiile, ca înainte). În date, „General” = fără sală notată. */
  const NO_GYM = 'General';
  const gymName = (g) => (!g || g === NO_GYM ? 'fără sală notată' : g);
  const workoutGym = (w) => St.sessionGym(w) || (w.exercises.length === 1 && w.exercises[0].gym !== NO_GYM ? w.exercises[0].gym : null);
  let pickedGym;                 // alegerea de pe prima pagină (null = fără sală); undefined = sala ultimului antrenament
  function nextGym() {
    if (pickedGym !== undefined) return pickedGym;
    const last = St.sortedWorkouts(state.workouts).pop();
    const g = last ? workoutGym(last) : null;
    return g && state.gyms.includes(g) ? g : null;
  }
  function gymSelectHTML(role, cur) {
    const list = state.gyms.filter((g) => g !== NO_GYM);
    if (cur && !list.includes(cur)) list.unshift(cur);
    const none = cur || pickedGym === null || state.workouts.some(workoutGym) ? 'Fără sală' : role === 'session-gym' ? 'Alege sala' : 'Sala (opțional)';
    return `<label class="gym-pick ${cur ? 'is-on' : ''}" title="Se aplică la toate exercițiile din antrenament">${icon('place', 17)}
      <select class="select" data-role="${role}" aria-label="Sala antrenamentului">
        <option value="">${none}</option>${list.map((g) => `<option value="${esc(g)}" ${g === cur ? 'selected' : ''}>${esc(g)}</option>`).join('')}<option value="__new">+ Sală nouă…</option>
      </select></label>`;
  }
  function setNextGym(g) {
    pickedGym = g || null;
    const box = $('[data-role="next-gym"]');
    if (box) box.closest('.gym-pick').outerHTML = gymSelectHTML('next-gym', pickedGym);
  }
  /* Sala aleasă ajunge la toate exercițiile. „Fără sală” o scoate doar de la cele care o aveau de la antrenament. */
  function setSessionGym(g) {
    const d = state.draft;
    const old = d.gym || null;
    if (g) d.gym = g; else delete d.gym;
    d.exercises.forEach((e) => {
      if (g) e.gym = g;
      else if (e.gym === old) e.gym = d.editingId ? NO_GYM : St.ownGymFor(state.workouts, e.exId);
    });
    commit();
    const box = $('[data-role="session-gym"]');
    if (box) box.closest('.gym-pick').outerHTML = gymSelectHTML('session-gym', d.gym);
    rerenderExList();
    toast(g ? `Sala <b>${esc(g)}</b> e notată la toate exercițiile.` : 'Antrenamentul nu mai are o sală notată.', 'success', 2400);
  }

  /* ---------- Durata antrenamentului ----------
   * De la „Începe antrenamentul” până la salvare, cu tot cu pauzele dintre serii. Nu se numără secunde: draftul ține
   * ora de început, deci durata rămâne corectă cu aplicația închisă sau cu telefonul blocat.
   * Lipsește când editezi un antrenament salvat și când notezi un antrenament din altă zi.
   * Dacă trec peste 2 ore fără nicio serie (ai uitat să salvezi), întreruperea nu se pune la socoteală. */
  const IDLE_MS = 2 * 3600e3;
  const clock = (ts) => { const x = new Date(ts); return x.getHours() + ':' + pad2(x.getMinutes()); };
  function total(d) {
    if (!d || d.editingId) return null;
    const t0 = d.startedAt || d.createdAt;
    const now = Date.now();
    if (!t0 || t0 > now || U.toISO(new Date(t0)) !== d.date) return null;
    const last = Math.max(d.lastAt || 0, d.firstDoneAt || 0);
    const idle = last > 0 && now - last > IDLE_MS;
    return { t0, last, idle, ms: Math.max(0, (idle ? last : now) - t0 - (d.idle || 0)) };
  }
  function totalText(ms) {
    const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600);
    return (h ? h + ':' + pad2(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + pad2(s % 60);
  }
  /* Minutele salvate. Valori scrise repede, fără nicio bifă = antrenament notat după ce s-a terminat: fără durată. */
  function draftMinutes(d) {
    const t = total(d);
    if (!t || (!d.firstDoneAt && t.ms < 10 * 60000)) return null;
    return U.clamp(Math.round(t.ms / 60000), 1, 600);
  }
  /* Orice serie completată sau bifată. */
  function touchDraft() {
    const d = state.draft;
    if (!d || d.editingId) return;
    const now = Date.now();
    const last = Math.max(d.lastAt || 0, d.firstDoneAt || 0);
    if (!last && now - (d.startedAt || d.createdAt) > IDLE_MS) d.startedAt = now;      // deschis dimineața, început seara
    else if (last && now - last > IDLE_MS) d.idle = (d.idle || 0) + (now - last);
    d.lastAt = now;
  }
  /* Un antrenament deschis ieri, în care n-ai scris nimic, începe azi. */
  function wakeDraft() {
    const d = state.draft;
    if (!d || d.editingId || draftHasData(d) || d.date >= U.today() || d.date !== U.toISO(new Date(d.startedAt || d.createdAt))) return;
    d.date = U.today(); d.startedAt = Date.now(); clearCaches(); S.scheduleSave(state);
  }
  function tickTotal() {
    if (!unlocked || !state || document.hidden) return;
    const t = total(state.draft);
    if (t) $$('[data-total]').forEach((e) => { const x = totalText(t.ms); if (e.textContent !== x) e.textContent = x; });
    const m = draftMinutes(state.draft);
    if (m) $$('[data-duration]').forEach((e) => { if (e.textContent !== String(m)) e.textContent = m; });
    const live = $('#tab-live');
    const show = !!t && currentTab !== 'log';
    const txt = show ? Math.floor(t.ms / 60000) + ' min' : '';
    if (live.hidden === show || live.textContent !== txt) { live.hidden = !show; live.textContent = txt; movePill(); }   // pe calculator, minutele lățesc meniul
  }
  const totalHTML = (d) => { const t = total(d); return t ? `<button type="button" class="session-total" data-action="total-open" title="Durata antrenamentului, cu tot cu pauze"><b data-total>${totalText(t.ms)}</b><small>${icon('clock', 11)} durată</small></button>` : ''; };
  function openTotal() {
    const t = total(state.draft);
    if (!t) return;
    openModal({
      title: 'Durata antrenamentului', size: 'sm',
      body: `<div class="total-big num-font" data-total>${totalText(t.ms)}</div>
        <p class="total-say">Numără de când ai început antrenamentul, cu tot cu pauze, și se oprește când salvezi. Merge și cu telefonul blocat sau cu aplicația închisă.</p>
        <label class="field"><span class="field-label">Am început la ora</span><input class="input" type="time" id="total-start" value="${pad2(new Date(t.t0).getHours())}:${pad2(new Date(t.t0).getMinutes())}"></label>`,
      footer: '<button type="button" class="btn btn-ghost" data-action="total-now">Pornește de acum</button><button type="button" class="btn btn-primary" data-action="total-save">Salvează</button>',
    });
  }
  function setTotalStart(ts) {
    const d = state.draft;
    d.startedAt = ts; delete d.idle;
    if (d.firstDoneAt && d.firstDoneAt < ts) d.firstDoneAt = ts;
    if (d.lastAt && d.lastAt < ts) d.lastAt = ts;
    commit(); closeModal(true); refreshBar(); updateDraftUI();
  }
  function refreshBar() { const bar = $('.session-bar'); if (bar && state.draft) { bar.outerHTML = sessionBarHTML(state.draft); Fab.update(); } }

  function renderLog() {
    const el = $('#view-log');
    wakeDraft();
    const d = state.draft;
    if (d && logRoute === 'session') {
      el.innerHTML = sessionBarHTML(d) + draftHTML(d);
      Fab.update();
      return;
    }
    nextTpl = K.nextTemplate(state.templates, state.workouts, exInfo, Date.now());
    const first = nextTpl ? tplById(nextTpl.id) : state.templates[0];
    el.innerHTML = `<div class="home">
      <div class="home-head">
        <div class="home-hi">Salut${isAccount() && session.username ? ', ' + esc(session.username) : ''}!</div>
        <h1 class="h1">Gata de antrenament?</h1>
        <p class="lead">Construiește progresul, antrenament după antrenament.</p>
      </div>
      ${lastSaved && !d ? savedBannerHTML() : ''}
      <div class="home-top">
        ${weekHTML()}
        ${d ? continueCardHTML(d) : first ? heroHTML(first) : ''}
      </div>
      ${deloadHTML()}
      <div class="sect-head"><h2 class="h2">Antrenamentele tale</h2>
        <button type="button" class="sect-link" title="Schimbă exercițiile sau adaugă un antrenament" data-action="go" data-tab="settings" data-focus="templates-card">${icon('edit', 15)} Editează</button></div>
      ${state.templates.length ? `<div class="tpl-grid">${state.templates.map(tplCardHTML).join('')}</div>` : '<div class="card empty"><h3>Niciun antrenament în listă</h3><p>Alege un nume (de exemplu „Ziua 1”) și exercițiile lui.</p></div>'}
      ${d ? '' : repeatHTML()}
      ${monthHTML()}
    </div>`;
    Fab.update();
  }

  /* ---------- Săptămâna aceasta: inel, zile, obiectiv ---------- */
  const RING = 251.33;           // 2π × 40 (raza inelului)
  let ringAt = 0;                // cât era umplut inelul ultima dată (0–1): animația pornește de acolo
  const DOW = ['L', 'Ma', 'Mi', 'J', 'V', 'S', 'D'];
  const DOW_LONG = ['luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă', 'duminică'];
  function weekText(g) {
    if (g.extra) return `Obiectiv depășit cu ${g.extra}. Și ce faci în plus se numără.`;
    if (!g.left) return 'Obiectiv atins! Ce mai faci de acum e în plus și se numără.';
    const days = g.daysLeft === 1 ? 'azi e ultima zi' : `mai sunt ${g.daysLeft}\u00a0zile`;
    return g.count ? `Mai ai ${g.left === 1 ? 'unul' : g.left} pentru obiectiv și ${days}.` : `Hai la primul, ${days} din săptămână!`;
  }
  function weekHTML() {
    const today = U.today();
    const g = K.weekGoal(state.workouts, state.settings.weekGoal, today);
    const p = Math.min(1, g.count / g.goal);
    const from = ringAt;
    ringAt = p;
    const days = K.weekDays(state.workouts, today).map((x, i) => {
      const n = x.workouts.length;
      const what = n ? x.workouts.map(tplName).join(', ') : x.isFuture ? 'urmează' : 'fără antrenament';
      return `<li class="day ${n ? 'is-done' : ''} ${x.isToday ? 'is-today' : ''}" title="${esc(DOW_LONG[i] + ': ' + what)}"><span aria-hidden="true">${DOW[i]}</span><i aria-hidden="true">${n > 1 ? n : n ? icon('check', 16) : U.parseDate(x.date).getDate()}</i><span class="sr-only">${esc(DOW_LONG[i] + ': ' + what)}</span></li>`;
    }).join('');
    return `<section class="card week" aria-label="Săptămâna aceasta">
      <div class="week-head"><span>Săptămâna aceasta</span>
        <button type="button" class="week-goal" data-action="goal-edit" aria-label="Schimbă obiectivul săptămânal, acum ${g.goal}">Obiectiv: ${g.goal} ${icon('edit', 14)}</button></div>
      <div class="week-main">
        <div class="week-ring ${g.left ? '' : 'is-full'}" style="--from:${(RING * (1 - from)).toFixed(1)};--to:${(RING * (1 - p)).toFixed(1)}">
          <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="bg" cx="50" cy="50" r="40"/><circle class="fg ${p ? '' : 'is-zero'}" cx="50" cy="50" r="40"/></svg>
          <div class="ring-num ${g.count >= g.goal ? 'is-3' : ''}">${Math.round((g.count / g.goal) * 100)}%</div>
        </div>
        <div class="week-txt">
          <div class="week-title">${g.count} din ${U.plural(g.goal, 'antrenament', 'antrenamente')}</div>
          <div class="week-sub">${weekText(g)}</div>
          ${g.streak > 1 ? `<div class="week-streak">${icon('flame', 15)} ${U.plural(g.streak, 'săptămână', 'săptămâni')} la rând</div>` : ''}
        </div>
      </div>
      <ul class="days">${days}</ul>
    </section>`;
  }
  function openGoalPicker() {
    const now = state.settings.weekGoal;
    openModal({
      title: 'Obiectiv săptămânal', size: 'sm',
      body: `<p class="leading-relaxed" style="margin:0;color:var(--text-2)">Câte antrenamente vrei să faci pe săptămână? Dacă faci mai multe, se numără toate.</p>
        <div class="goal-pick">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" class="${n === now ? 'is-on' : ''}" data-action="goal-set" data-v="${n}" aria-pressed="${n === now}" aria-label="${U.plural(n, 'antrenament', 'antrenamente')} pe săptămână">${n}</button>`).join('')}</div>`,
    });
  }
  function setWeekGoal(n) {
    state.settings.weekGoal = n;
    commit();
    toast(`Obiectiv: ${U.plural(n, 'antrenament', 'antrenamente')} pe săptămână.`, 'success');
  }

  /* ---------- Următorul antrenament ---------- */
  /* Grupele lucrate de un șablon: una pe exercițiu (pentru desen) și fără dubluri (pentru text). */
  function tplGroups(t) {
    const all = t.items.map((it) => exInfo(it.exId).group).filter((g) => D.GROUPS[g]);
    return { all, uniq: Array.from(new Set(all)) };
  }
  function heroHTML(t) {
    const g = tplGroups(t);
    const nx = nextTpl;
    const mins = K.estimateMinutes(t, state.workouts, restFor);
    const ago = nx && nx.date ? U.daysBetween(nx.date, U.today()) : null;
    const when = ago === null ? '' : ago === 0 ? 'Făcut azi' : `Făcut acum ${U.plural(ago, 'zi', 'zile')}`;
    const tired = nx ? nx.tired.map((k) => D.GROUPS[k].label.toLowerCase()).join(', ') : '';
    return `<section class="hero" aria-label="Următorul antrenament">
      <div class="hero-fig">${V.focusFigure(g.all, esc(t.color), true)}</div>
      <span class="hero-badge">${nx || state.workouts.length ? 'Următorul antrenament' : 'Primul antrenament'}</span>
      <h2 class="hero-title ${t.name.length > 12 ? 'is-long' : ''}">${esc(t.name)}</h2>
      <p class="hero-groups">${esc(g.uniq.map((k) => D.GROUPS[k].label).join(' · ') || t.subtitle)}</p>
      <ul class="hero-stats">
        <li><b>${t.items.length}</b> ${t.items.length === 1 ? 'exercițiu' : 'exerciții'}</li>
        ${mins ? `<li title="Estimat din antrenamentele tale"><b>≈ ${mins}</b> minute</li>` : ''}
        ${g.uniq.length ? `<li><b>${g.uniq.length}</b> ${g.uniq.length === 1 ? 'grupă' : 'grupe'}</li>` : ''}
      </ul>
      ${nx ? `<p class="hero-state ${tired ? 'is-tired' : ''}"><span>${when ? when + ' · ' : ''}${tired ? 'încă obosit: ' + esc(tired) : when ? 'mușchii par refăcuți' : 'Mușchii par refăcuți'}</span></p>` : ''}
      <div class="hero-go">${gymSelectHTML('next-gym', nextGym())}
        <button type="button" class="btn btn-primary btn-lg" data-action="start-template" data-id="${esc(t.id)}">Începe antrenamentul</button></div>
    </section>`;
  }

  /* Săptămâna mai ușoară (descărcare): activă sau recomandată. */
  function deloadHTML() {
    if (!state.workouts.length) return '';
    const dl = K.deloadAdvice(state.workouts, state.settings, U.today());
    if (!dl.active && !dl.suggest) return '';
    return `<div class="coach-strip"><div class="cs-item is-deload"><span class="cs-ico">${icon('moon', 17)}</span><div class="min-w-0">${dl.active
      ? `<div class="cs-title">Săptămână mai ușoară</div><div class="cs-sub">până pe ${fmtDate(dl.until)}: 10% mai puțină greutate și jumătate din serii · <button type="button" class="link-btn" data-action="deload-stop">Oprește</button></div>`
      : `<div class="cs-title">${dl.weeks} săptămâni fără pauză</div><div class="cs-sub">Poate e momentul unei săptămâni mai ușoare. <button type="button" class="link-btn" data-action="deload-start">Începe una</button></div>`}</div></div></div>`;
  }

  /* Luna aceasta: apare doar dacă există antrenamente în lună; durata, doar dacă a fost măsurată. */
  function monthHTML() {
    const m = St.monthSummary(state.workouts, U.today().slice(0, 7));
    if (!m.count) return '';
    const tile = (v, l) => `<div><div class="stat-v">${v}</div><div class="stat-l">${l}</div></div>`;
    return `<div class="sect-head"><h2 class="h2">Luna aceasta</h2></div>
      <div class="card month">
        ${tile(m.count, `${m.count === 1 ? 'antrenament' : 'antrenamente'} în ${U.plural(m.days, 'zi', 'zile')}`)}
        ${tile(m.volume >= 10000 ? num(m.volume / 1000, 1) + ' <small>tone</small>' : num(Math.round(m.volume)) + ' <small>kg</small>', 'ridicate în total')}
        ${tile(m.prs, m.prs === 1 ? 'record nou' : 'recorduri noi')}
        ${m.avgMin ? tile(m.avgMin + ' <small>min</small>', 'durata medie') : tile(m.sets, 'serii')}
      </div>`;
  }

  /* Bara de sus a paginii de antrenament: înapoi la listă + progres. */
  function sessionBarHTML(d) {
    const st = draftStats();
    return `<div class="session-bar">
      <button type="button" class="session-back" data-action="session-back" aria-label="Înapoi la lista de antrenamente">${icon('left', 18)}<span>Antrenamente</span></button>
      <span class="tpl-badge session-title" style="--c:${esc(tplColor(d.templateId))}">${esc(d.title)}</span>
      <span class="session-go" id="session-go"></span>
      ${totalHTML(d)}
      <span class="session-prog"><b data-draft-prog>${st.done}/${st.total}</b><small>serii</small></span>
    </div>`;
  }

  /* În lista de zile: cardul care te duce înapoi la antrenamentul în lucru. */
  function continueCardHTML(d) {
    const st = draftStats();
    const t = total(d);
    return `<section class="hero continue-card" data-action="open-session" aria-label="Antrenament în lucru">
      <div class="hero-fig">${V.focusFigure(d.exercises.map((e) => exInfo(e.exId).group).filter((g) => D.GROUPS[g]), esc(tplColor(d.templateId)), true)}</div>
      <span class="hero-badge">${d.editingId ? 'Editezi un antrenament salvat' : 'Antrenament în lucru'}</span>
      <h2 class="hero-title ${d.title.length > 12 ? 'is-long' : ''}">${esc(d.title)}</h2>
      <p class="hero-groups">${st.done} din ${st.total} serii bifate${d.gym ? '<br>' + esc(d.gym) : ''}</p>
      ${t ? `<p class="hero-total">${icon('clock', 16)} <b data-total>${totalText(t.ms)}</b> de la început</p>` : ''}
      <div class="hero-bar" style="--p:${st.total ? (st.done / st.total).toFixed(3) : 0}"><span></span></div>
      <button type="button" class="btn btn-primary btn-lg" data-action="open-session">Continuă antrenamentul</button>
    </section>`;
  }

  let nextTpl = null;            // șablonul propus ca „urmează” (calculat la fiecare afișare a listei)
  function tplCardHTML(t, i) {
    const last = St.sortedWorkouts(state.workouts).reverse().find((w) => w.templateId === t.id);
    const active = state.draft && state.draft.templateId === t.id;
    const next = !state.draft && nextTpl && t.id === nextTpl.id;
    return `<button type="button" class="tpl-card ${active ? 'is-active' : ''} ${next ? 'is-next' : ''}" style="--c:${esc(t.color)}" data-action="start-template" data-id="${esc(t.id)}">
      <span class="tpl-top"><span class="tpl-ico">${V.focusFigure(tplGroups(t).all, esc(t.color))}</span>
        ${active ? '<span class="tpl-active-tag">În lucru</span>' : next ? '<span class="tpl-active-tag">Urmează</span>' : `<span class="tpl-num">${i + 1}</span>`}</span>
      <span class="tpl-name">${esc(t.name)}</span>
      <span class="tpl-sub">${esc(t.subtitle.replace(/ \+ /g, ' · '))}</span>
      <span class="tpl-meta"><span>${U.plural(t.items.length, 'exercițiu', 'exerciții')}</span><span title="${last ? 'Ultima dată' : ''}">${last ? fmtDate(last.date) : 'nou'}</span></span>
    </button>`;
  }

  /* Repetă exact unul dintre ultimele 3 antrenamente. */
  function repeatHTML() {
    const recent = St.sortedWorkouts(state.workouts).slice(-3).reverse();
    if (!recent.length) return '<p class="lead">Apasă pe o zi: exercițiile ei se încarcă automat. De la al doilea antrenament vezi la fiecare exercițiu ce ai ridicat data trecută.</p>';
    return `<div class="sect-head"><h2 class="h2">Repetă un antrenament</h2></div>
      <div class="repeat-row">${recent.map((w) => `<button type="button" class="chip" data-action="history-dup" data-id="${esc(w.id)}">${icon('copy', 14)} ${esc(tplName(w))}, ${fmtDate(w.date)}</button>`).join('')}</div>`;
  }

  function savedBannerHTML() {
    const s = lastSaved;
    return `<div class="saved-banner mb-5">
      <span class="ok-ico">${icon('check', 22)}</span>
      <div class="flex-1 min-w-[220px]">
        <div class="font-bold">Antrenament salvat: ${esc(s.title)}, ${fmtDate(s.date)}</div>
        <div class="text-sm muted">${s.minutes ? `<b class="sb-dur">${s.minutes} min</b> · ` : ''}${U.plural(s.exercises, 'exercițiu', 'exerciții')} · ${U.plural(s.sets, 'serie', 'serii')} · ${num(Math.round(s.volume))} kg ridicate${s.gym ? ' · ' + esc(s.gym) : ''}${s.prs ? ` · <b class="t-gold">${U.plural(s.prs, 'record nou', 'recorduri noi')}</b>` : ''}${s.extra ? ` · <b class="t-gold">greutate maximă estimată mai mare la ${U.plural(s.extra, 'exercițiu', 'exerciții')}</b>` : ''}</div>
      </div>
      <button type="button" class="btn btn-sm" data-action="see-progress" data-id="${esc(s.id)}">${icon('chart', 15)} Vezi progresul</button>
      <button type="button" class="btn btn-sm" data-action="share-workout" data-id="${esc(s.id)}">${icon('share', 15)} Imagine</button>
      ${s.tplDiff ? `<button type="button" class="btn btn-sm" data-action="tpl-update" data-id="${esc(s.id)}" title="Ai schimbat exercițiile. Data viitoare antrenamentul pornește cu cele de azi.">${icon('reset', 15)} Ține minte exercițiile de azi</button>` : ''}
      <button type="button" class="icon-btn" data-action="dismiss-banner" aria-label="Închide mesajul">${icon('x', 16)}</button>
    </div>`;
  }

  /* Telefon: nota antrenamentului stă restrânsă, ca prima serie să fie pe ecran. Ce ai scris se vede pe buton. */
  let noteOpen = false;
  function noteToggleHTML(d) {
    const sum = noteOpen ? '' : [...d.tags, d.note].filter(Boolean).join(' · ');
    return `<button type="button" class="note-toggle ${sum ? 'has-note' : ''}" data-action="note-toggle" aria-expanded="${noteOpen}" aria-controls="draft-note">${icon('note', 15)}<span class="nt-txt">${sum ? esc(sum) : 'Notă'}</span>${icon('chevron', 15, 'nt-chev')}</button>`;
  }

  const dayText = (iso) => (iso === U.today() ? 'Azi' : iso === U.addDays(U.today(), -1) ? 'Ieri' : fmtDate(iso));
  function draftHTML(d) {
    const orig = d.editingId ? state.workouts.find((w) => w.id === d.editingId) : null;
    return `
      <div class="card draft-head mt-3 ${noteOpen ? 'is-note' : ''}">
        <div class="dh-top flex flex-wrap items-center gap-3">
          ${orig ? `<span class="badge badge-new">${icon('edit', 13)} Editezi antrenamentul din ${fmtDate(orig.date)}</span>` : ''}
          ${gymSelectHTML('session-gym', d.gym)}
          <span class="text-sm muted" data-draft-stats>${draftStatsText()}</span>
          ${noteToggleHTML(d)}
          <label class="dh-date flex items-center gap-2 ml-auto text-sm muted"><span class="dh-lbl">${icon('calendar', 16)} Data</span><span class="dh-day" data-draft-day>${dayText(d.date)}</span>
            <input type="date" class="input input-sm w-auto" data-draft="date" value="${esc(d.date)}" max="${U.addDays(U.today(), 1)}" aria-label="Data antrenamentului">
          </label>
        </div>
        <div class="dh-note" id="draft-note">
          <span class="foot-label">${icon('note', 13)} Notă antrenament</span>
          <div class="chip-row">${D.NOTE_TAGS.map((t) => `<button type="button" class="chip ${d.tags.includes(t) ? 'is-on' : ''}" data-action="wtag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
          <input class="input input-sm flex-1 min-w-[180px]" data-draft="note" maxlength="2000" placeholder="Ex: am dormit puțin, sală aglomerată…" value="${esc(d.note)}" aria-label="Notă antrenament">
        </div>
      </div>
      <div class="ex-list mt-4" id="ex-list">${d.exercises.map(exCardHTML).join('')}</div>
      <button type="button" class="add-ex-btn" data-action="add-exercise">${icon('plus', 18)} Adaugă exercițiu</button>
      <div id="finish-slot">${finishCardHTML()}</div>`;
  }

  /* Starea unui exercițiu din antrenamentul în lucru. Contează toate seriile de lucru din tabel, așa cum
   * sunt acum (planificate sau adăugate de tine); încălzirea nu intră la socoteală:
   *   neînceput  – nicio valoare și nicio bifă
   *   început    – doar încălzire, bife sau valori incomplete, nicio serie de lucru
   *   în lucru   – mai e cel puțin o serie goală, incompletă sau nebifată
   *   finalizat  – toate seriile din tabel sunt completate și bifate (una pe care n-o mai faci se șterge cu ×) */
  function exStatus(wex) {
    const valid = wex.sets.filter(pairOk);
    const started = wex.sets.some((s) => s.done || isNum(s.kg) || isNum(s.reps)) || isNum(wex.warmup.kg) || isNum(wex.warmup.reps) || wex.warmup.done;
    if (!started) return { key: 'neinceput', label: 'Neînceput' };
    if (!valid.length) return { key: 'inceput', label: pairOk(wex.warmup) ? 'Doar încălzire' : 'Început · fără serii' };
    const ticked = valid.filter((x) => x.done).length;
    if (ticked === wex.sets.length) return { key: 'gata', label: 'Finalizat · ' + U.plural(ticked, 'serie', 'serii') };
    return { key: 'lucru', label: `În lucru · ${ticked}/${wex.sets.length} bifate` };
  }
  const statusChipHTML = (wex) => { const st = exStatus(wex); return `<span class="ex-status st-${st.key}" data-ex-status>${esc(st.label)}</span>`; };

  function exCardHTML(wex, i) {
    const info = exInfo(wex.exId);
    const g = groupOf(wex.exId);
    const n = state.draft.exercises.length;
    const ref = getRef(wex);
    const complete = exStatus(wex).key === 'gata';
    const ss = ssLabel(state.draft.exercises, i);
    const pin = prefsOf(wex.exId).pin;
    return `<article class="ex-card ${complete ? 'is-complete' : ''} ${ss ? 'in-ss' : ''}" data-ex="${i}" style="--c:${g.color}">
      <header class="ex-head">
        <div class="ex-title-row">
          <span class="ex-idx">${i + 1}</span>
          <div class="ex-title min-w-0">
            <h3 class="ex-name">${esc(info.name)}</h3>
            <div class="ex-muscle">${esc(info.muscle || g.label)}${info.muscle && !info.muscle.toLowerCase().includes(g.label.toLowerCase()) ? ' · ' + esc(g.label) : ''}${info.bodyweight ? ' · cu greutatea corpului' : ''} ${statusChipHTML(wex)}${ss ? `<span class="ss-chip" title="Superset: faci seriile pe rând, fără pauză între exerciții">${icon('link', 11)} Superset ${ss}</span>` : ''}${wex.gym !== (state.draft.gym || NO_GYM) ? `<span class="ss-chip is-gym" title="Doar acest exercițiu are altă sală sau alt aparat (se schimbă din ⋯)">${icon('place', 11)} ${esc(gymName(wex.gym))}</span>` : ''}</div>
          </div>
          <button type="button" class="icon-btn ex-more" data-action="ex-options" title="Înlocuiește, superset, încălzire, discuri, recorduri, sală, obiectiv" aria-label="Opțiuni pentru ${esc(info.name)}">${icon('dots', 18)}</button>
          <div class="ex-tools">
            <select class="select rest-select" data-field="rest" aria-label="Pauza după fiecare serie" title="Pauza după fiecare serie — ținută minte pentru acest exercițiu">
              ${D.REST_OPTIONS.map((v) => `<option value="${v}" ${v === restFor(wex.exId) ? 'selected' : ''}>Pauză ${v}s</option>`).join('')}
            </select>
            <button type="button" class="icon-btn" data-action="ex-up" ${i === 0 ? 'disabled' : ''} title="Mută mai sus" aria-label="Mută mai sus">${icon('up', 16)}</button>
            <button type="button" class="icon-btn" data-action="ex-down" ${i === n - 1 ? 'disabled' : ''} title="Mută mai jos" aria-label="Mută mai jos">${icon('down', 16)}</button>
            <button type="button" class="icon-btn danger" data-action="ex-remove" title="Șterge exercițiul" aria-label="Șterge exercițiul">${icon('trash', 16)}</button>
          </div>
        </div>
        ${pin ? `<div class="ex-pin">${icon('pin', 13)} <span>${esc(pin)}</span></div>` : ''}
        ${refLineHTML(wex, ref)}
        ${targetLineHTML(wex)}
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

  /* Valorile seriilor, în ordine. Numărul seriei apare doar dacă lipsește vreuna, altfel ordinea ajunge. */
  const setTag = (list, i) => (list.slice(0, i).every(Boolean) ? '' : `<em class="k">seria ${i + 1}:</em> `);
  /* Rândul "Ultima dată (20 Nov): încălzire 50×12 | 120×12 | 130×10 …" */
  function refLineHTML(wex, ref) {
    if (!ref) {
      return `<div class="last-ref is-empty">${icon('sparkle', 15)}<span>Prima dată la acest exercițiu${wex.gym !== 'General' ? ' în ' + esc(wex.gym) : ''}. Data viitoare vezi aici ce ai ridicat azi.</span></div>`;
    }
    const r = ref.wex;
    const parts = [];
    if (pairOk(r.warmup)) parts.push(`<span><em class="k">încălzire</em> ${r.warmup.bw ? '0' : num(r.warmup.kg || 0)}×${r.warmup.reps}${(r.warmup.drops || []).filter(pairOk).map((dp) => ', ' + U.pair(dp.kg || 0, dp.reps)).join('')}</span>`);
    r.sets.forEach((s, i) => {
      if (!pairOk(s)) return;
      const drops = (s.drops || []).filter(pairOk).map((dp) => ' + ' + U.pair(dp.kg || 0, dp.reps)).join('');
      parts.push(`<span title="Seria ${i + 1}">${setTag(r.sets.map(pairOk), i)}${U.pair(s.kg || 0, s.reps)}${drops}</span>`);
    });
    if (state.settings.rir && r.sets.some((s) => pairOk(s) && isNum(s.rir))) parts.push(`<span class="lr-rir" title="Repetări în rezervă la fiecare serie: câte mai puteai face"><em class="k">în rezervă</em> ${r.sets.filter(pairOk).map((s) => (isNum(s.rir) ? rirNum(s.rir) : '–')).join(' · ')}</span>`);
    const where = ref.sameGym && r.gym !== 'General' ? ' · ' + esc(r.gym) : '';
    const warn = ref.sameGym ? '' : `<span class="warn">${icon('warn', 13)} altă sală (${esc(gymName(r.gym))}): greutățile pot diferi</span>`;
    const tags = (r.tags || []).length ? `<span class="badge">${esc(r.tags.join(', '))}</span>` : '';
    const fill = parts.length ? `<button type="button" class="ref-fill" data-action="fill-last" title="Completează căsuțele goale cu valorile de data trecută">${icon('copy', 13)} Ca data trecută</button>` : '';
    return `<div class="last-ref">${icon('history', 15)}<span class="lr-title">Ultima dată (${fmtDate(ref.workout.date)}${where}):</span> <span class="lr-parts">${parts.join('<i class="sep">|</i>') || '<span class="muted">doar notițe</span>'}</span> ${tags} ${warn}${fill}</div>`;
  }

  /* Rândul „Ținta de azi”: ce încerci la fiecare serie, după regula de progresie dublă. */
  const setTxt = (s, info) => (info.timed ? s.reps + ' s' + (s.kg > 0 ? ' +' + num(s.kg) + ' kg' : '') : s.kg > 0 || !info.bodyweight ? U.pair(s.kg, s.reps) : s.reps + ' rep.');
  function targetLineHTML(wex) {
    const t = getTarget(wex);
    if (!t || !t.sets.some(Boolean)) return '';
    const info = exInfo(wex.exId);
    const parts = t.sets.map((s, i) => (s ? `<span class="${s.change === 'kg' ? 'is-kg' : ''}" title="Seria ${i + 1}">${setTag(t.sets, i)}${setTxt(s, info)}${s.change === 'kg' ? ' ▲' : ''}</span>` : '')).filter(Boolean);
    const title = t.mode === 'deload' ? 'Azi, mai ușor' : t.mode === 'repeat' ? 'Reia de unde ai rămas' : 'Ținta de azi';
    const pl = t.plateau ? `<div class="target-note">${icon('warn', 13)} <span>${U.plural(t.plateau.sessions, 'antrenament', 'antrenamente')} fără să depășești ${U.pair(t.plateau.best.kg, t.plateau.best.reps)} (${fmtDate(t.plateau.best.date)}).</span> <button type="button" class="link-btn" data-action="target-back">Încearcă cu 10% mai puțin</button></div>` : '';
    return `<div class="target-line is-${t.mode}" title="${esc(t.reason)}">${icon(t.mode === 'deload' ? 'moon' : 'target', 15)}<span class="lr-title">${title}:</span> <span class="lr-parts">${parts.join('<i class="sep">|</i>')}</span>
      <button type="button" class="ref-fill is-target" data-action="target-fill" title="Completează căsuțele goale cu ținta">${icon('check', 13)} Folosește</button>
      <span class="target-why">${esc(t.reason)}</span>${pl}</div>`;
  }

  /* ---------- Superset ----------
   * Exercițiile vecine cu același `ss` formează un superset: le faci pe rând, fără pauză între ele. */
  const newSs = () => 's' + U.uid().slice(-7);
  function fixSupersets(list) {
    const seen = new Set();
    for (let i = 0; i < list.length;) {
      const id = list[i].ss;
      if (!id) { i += 1; continue; }
      let j = i;
      while (j < list.length && list[j].ss === id) j += 1;
      if (j - i < 2) delete list[i].ss;
      else if (seen.has(id)) { const n = newSs(); for (let k = i; k < j; k++) list[k].ss = n; seen.add(n); } else seen.add(id);
      i = j;
    }
    return list;
  }
  /* Membrii supersetului din care face parte exercițiul i (indici), sau [i]. */
  function ssMembers(list, i) {
    const id = list[i].ss;
    if (!id) return [i];
    let a = i; let b = i;
    while (a > 0 && list[a - 1].ss === id) a -= 1;
    while (b < list.length - 1 && list[b + 1].ss === id) b += 1;
    return Array.from({ length: b - a + 1 }, (_, k) => a + k);
  }
  function ssLabel(list, i) {
    if (!list[i].ss) return '';
    const ids = [];
    list.forEach((e) => { if (e.ss && !ids.includes(e.ss)) ids.push(e.ss); });
    return String.fromCharCode(65 + (ids.indexOf(list[i].ss) % 26)) + (ssMembers(list, i).indexOf(i) + 1);
  }

  /* Pauza după o serie: cea ținută minte pentru exercițiu, altfel cea implicită. */
  const restFor = (exId) => state.exerciseRest[exId] || state.settings.restSeconds;
  const restOn = () => state.settings.restAuto !== false;      // pauza pornește singură după o serie bifată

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
    if (r.warmup && !(wex.warmup.drops || []).length) {
      const steps = (r.warmup.drops || []).filter(pairOk);
      if (steps.length) { wex.warmup.drops = steps.map((dp) => ({ kg: dp.kg, reps: dp.reps })); n += steps.length * 2; }
    }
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

  /* O serie: eticheta, kg × repetări, bifa, drop-set-urile și insigna de progres.
   * Pe telefon devine un rând (Seria 1 | kg × rep | ✓) — câmpurile au loc pentru valori ca 102,5. */
  function cellHTML(wex, key, set, ref) {
    const isW = key === 'w';
    const rset = refSet(ref, key);
    const label = isW ? 'Încălzire' : 'Seria ' + (key + 1);
    const short = isW ? 'Încălzire' : `Seria <b>${key + 1}</b>`;
    const bwEx = !!exInfo(wex.exId).bodyweight;
    const bw = isW && set.bw;
    const phKg = rset && pairOk(rset) ? (rset.bw ? '0' : num(rset.kg || 0)) : (bwEx ? 'liber' : '–');
    const phReps = rset && pairOk(rset) ? rset.reps : '–';
    const timed = !!exInfo(wex.exId).timed;
    const unit = timed ? 's' : 'rep';
    return `<div class="set-cell ${isW ? 'is-warmup' : ''} ${set.done ? 'is-done' : ''}" data-set="${key}">
      <div class="cell-label-wrap">
        <span class="cell-label"><span class="cl-long">${label}</span><span class="cl-short" aria-hidden="true">${short}</span></span>
        ${isW ? '' : `<button type="button" class="icon-btn xs danger" data-action="remove-set" title="Șterge seria" aria-label="Șterge ${label}">${icon('x', 12)}</button>`}
      </div>
      <div class="pair">
        <label class="num-wrap"><input class="num" data-field="kg" inputmode="decimal" enterkeyhint="next" autocomplete="off" maxlength="7" placeholder="${bw ? 'liber' : phKg}" value="${bw ? '' : fmtInput(set.kg)}" ${bw ? 'disabled' : ''} aria-label="${label}: kilograme"><span class="unit">kg</span></label>
        <span class="times">×</span>
        <label class="num-wrap"><input class="num" data-field="reps" inputmode="numeric" enterkeyhint="next" autocomplete="off" maxlength="3" placeholder="${phReps}" value="${isNum(set.reps) ? set.reps : ''}" aria-label="${label}: ${timed ? 'secunde' : 'repetări'}"><span class="unit">${unit}</span></label>
      </div>
      <button type="button" class="check-btn ${set.done ? 'is-on' : ''}" data-action="done" aria-pressed="${set.done}" title="${set.done ? 'Seria e bifată (apasă ca să o debifezi)' : restOn() ? 'Bifează seria și pornește pauza' : 'Bifează seria'}" aria-label="Bifează ${label}">${icon('check', 16)}</button>
      ${(set.drops || []).length ? `<div class="drops">${set.drops.map((dp, j) => dropHTML(dp, j, rset, isW)).join('')}</div>` : ''}
      <div class="cell-foot">
        ${isW
          ? `<label class="bw-toggle"><input type="checkbox" data-field="bw" ${set.bw ? 'checked' : ''}> Fără greutate</label><button type="button" class="drop-btn" data-action="add-drop" title="Încă o serie de încălzire, cu altă greutate">+ Încălzire</button>`
          : (timed ? `<button type="button" class="drop-btn" data-action="hold-open" title="Cronometrează seria">${icon('timer', 13)} Cronometru</button>` : '<button type="button" class="drop-btn" data-action="add-drop" title="Drop-set: scazi greutatea imediat, fără pauză, și continui aceeași serie">+ Drop-set</button>') + rirHTML(set, label)}
        <span class="delta-slot">${isW ? '' : deltaHTML(wex, key, set, rset)}</span>
      </div>
    </div>`;
  }

  /* Repetări în rezervă (RIR): câte mai puteai face înainte să nu mai poți continua. Opțional.
   * Textul vizibil e scurt; întrebarea întreagă apare în lista telefonului (selectul stă transparent deasupra). */
  const RIR_Q = 'Câte repetări crezi că mai puteai face înainte să nu mai poți continua?';
  const RIR_LABELS = ['0 · niciuna', '1 · încă una', '2 · încă două', '3 · încă trei', '4 sau mai multe'];
  const rirNum = (v) => (v >= 4 ? '4+' : String(v));
  const rirText = (v) => (isNum(v) ? 'În rezervă: ' + rirNum(v) : 'În rezervă?');
  function rirHTML(set, label) {
    if (!state.settings.rir) return '';
    const on = isNum(set.rir);
    return `<span class="rir ${on ? 'is-set' : ''} ${set.rir === 0 ? 'is-fail' : ''}" title="Repetări în rezervă: ${RIR_Q}"><span class="rir-txt" aria-hidden="true">${rirText(set.rir)}</span><select class="rir-select" data-field="rir" aria-label="${label}: repetări în rezervă. ${RIR_Q}">
      <optgroup label="${RIR_Q}"><option value="">Nu notez</option>${RIR_LABELS.map((l, v) => `<option value="${v}" ${set.rir === v ? 'selected' : ''}>${l}</option>`).join('')}</optgroup></select></span>`;
  }

  function dropHTML(dp, j, rset, isW) {
    const what = isW ? 'Încălzirea ' + (j + 2) : 'Drop-set ' + (j + 1);
    const rd = rset && rset.drops && rset.drops[j];
    return `<div class="drop-row" data-drop="${j}">
      <span class="drop-arrow" title="${isW ? 'Încălzirea ' + (j + 2) : 'Drop-set'}">↳</span>
      <label class="num-wrap"><input class="num" data-field="drop-kg" inputmode="decimal" enterkeyhint="next" autocomplete="off" maxlength="7" placeholder="${rd && isNum(rd.kg) ? num(rd.kg) : '–'}" value="${fmtInput(dp.kg)}" aria-label="${what}: kilograme"><span class="unit">kg</span></label>
      <span class="times">×</span>
      <label class="num-wrap"><input class="num" data-field="drop-reps" inputmode="numeric" enterkeyhint="next" autocomplete="off" maxlength="3" placeholder="${rd && isNum(rd.reps) ? rd.reps : '–'}" value="${isNum(dp.reps) ? dp.reps : ''}" aria-label="${what}: repetări"><span class="unit">rep</span></label>
      <button type="button" class="icon-btn xs danger" data-action="remove-drop" title="Șterge" aria-label="Șterge: ${what}">${icon('x', 12)}</button>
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
    // Ai făcut exact ce propune ținta (de exemplu mai greu, cu mai puține repetări): nu e un pas înapoi.
    const t = c.status !== 'up' && isNum(key) ? getTarget(wex) : null;
    const goal = t && t.mode === 'progress' ? t.sets[key] : null;
    if (goal && goal.change === 'kg' && cur.kg >= (goal.kg || 0) && cur.reps >= goal.reps) return `<span class="delta up" title="Ținta de azi: ${U.pair(goal.kg || 0, goal.reps)}">✓ Ținta</span>`;
    // Mai multe kilograme cu mai puține repetări (sau invers): arată ambele, ca în „Față de data trecută”.
    if (c.dKg * c.dReps < 0) {
      const part = (v, unit) => `<b class="${v > 0 ? 'is-plus' : 'is-minus'}">${v > 0 ? '+' : '−'}${num(Math.abs(v))} ${unit}</b>`;
      return `<span class="delta mixed" title="Față de data trecută: ${U.pair(rset.kg || 0, rset.reps)}">${part(c.dKg, 'kg')}${part(c.dReps, 'rep')}</span>`;
    }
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
    return `${U.plural(state.draft.exercises.length, 'exercițiu', 'exerciții')} · <b>${st.done}/${st.total}</b> serii bifate · <b>${num(Math.round(st.vol))}</b> kg ridicate`;
  }

  /* Cardul de la finalul antrenamentului: rezumat + Salvează / Renunță (nu mai stă lipit pe ecran). */
  function finishCardHTML() {
    const d = state.draft;
    const st = draftStats();
    const editing = !!d.editingId;
    const mins = draftMinutes(d);
    const t = total(d);
    const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
    const unworked = d.exercises.filter((e) => ['neinceput', 'inceput'].includes(exStatus(e).key));
    return `<section class="finish-card" id="finish-card" aria-label="Finalizează antrenamentul">
      <div class="fc-head">
        <span class="fc-ico">${icon('flag', 20)}</span>
        <div class="min-w-0"><h3 class="fc-title">${editing ? 'Gata cu modificările?' : 'Ai terminat antrenamentul?'}</h3>
          <p class="fc-sub">${st.done === st.total && st.total ? 'Toate seriile sunt bifate. Salvează ca să apară în Istoric și în Progres.' : 'Poți salva oricând. Seriile goale nu se salvează.'}</p></div>
      </div>
      <div class="fc-stats">
        <div class="stat-box"><div class="v">${st.done}/${st.total}</div><div class="l">serii bifate</div><div class="progress-mini mt-2" aria-hidden="true"><span style="width:${pct}%"></span></div></div>
        <div class="stat-box"><div class="v">${mins ? `<span data-duration>${mins}</span> min` : '–'}</div><div class="l">durată, cu pauze</div></div>
        <div class="stat-box"><div class="v">${num(Math.round(st.vol))}</div><div class="l">kg ridicate</div></div>
      </div>
      ${mins && t.idle ? `<p class="fc-note">${icon('clock', 14)} <span>Ultima serie e de la <b>${clock(t.last)}</b>, așa că durata se oprește acolo.</span></p>` : ''}
      ${unworked.length ? `<p class="fc-note">${icon('info', 14)} <span><b>Nefăcute:</b> ${unworked.map((e) => esc(shortName(exInfo(e.exId).name))).join(', ')}. ${unworked.length === 1 ? 'Apare' : 'Apar'} în Istoric ca ${unworked.length === 1 ? 'nefăcut' : 'nefăcute'} și nu se numără la progres.</span></p>` : ''}
      <div class="fc-actions">
        <button type="button" class="btn btn-ghost" data-action="discard">${editing ? 'Anulează' : 'Renunță'}</button>
        <button type="button" class="btn btn-primary btn-lg" data-action="save-workout">${icon('save', 17)}<span>${editing ? 'Salvează modificările' : 'Salvează antrenamentul'}</span></button>
      </div>
      <p class="fc-hint">${icon('check', 13)} Tot ce scrii se păstrează automat. Poți închide aplicația și continui mai târziu.</p>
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

  function newDraftExercise(exId, gym, ss) {
    const g = state.draft.gym || gym || St.ownGymFor(state.workouts, exId);
    const wex = { uid: 'x' + U.uid(), exId, gym: g, tags: [], note: '', warmup: emptyWarmup(), sets: [] };
    if (ss) wex.ss = ss;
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

  /* Singurul loc prin care antrenamentul în lucru începe, se înlocuiește sau se termină (null).
   * Cronometrul de pauză ține de sesiune: se oprește odată cu ea. Dacă doar ieși din pagina ei
   * (la lista de antrenamente, în Istoric), sesiunea continuă și pauza la fel. */
  function setDraft(d) {
    state.draft = d;
    noteOpen = false;
    pickedGym = undefined;
    if (Timer.isOpen()) Timer.close();
    tickTotal();
  }

  function createDraft({ templateId, title, items, gym }) {
    clearCaches();
    lastSaved = null;
    const g = gym === undefined ? nextGym() : gym;
    const now = Date.now();
    setDraft(Object.assign({ id: null, editingId: null, date: U.today(), templateId, title, tags: [], note: '', exercises: [], createdAt: now, startedAt: now }, g ? { gym: g } : {}));
    items.forEach((it) => state.draft.exercises.push(newDraftExercise(it.exId, it.gym, it.ss)));
    fixSupersets(state.draft.exercises);
    commit();
    openSession();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  async function startTemplate(id) {
    const t = tplById(id);
    if (!t) return;
    const d = state.draft;
    if (d && d.templateId === id && !d.editingId) { openSession(); return; }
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
        hintOnce('bifa', 'Am completat valorile de data trecută. Schimbă-le dacă ai făcut altfel.');
      }
      set.done = true;
      touchDraft();
      if (!state.draft.firstDoneAt && !state.draft.editingId) state.draft.firstDoneAt = Date.now();
      ensureAudio();
      const label = exInfo(c.wex.exId).name + ' · ' + (c.key === 'w' ? 'încălzire' : 'seria ' + (c.key + 1));
      const mates = c.key === 'w' ? [] : ssMembers(state.draft.exercises, c.exIdx);
      const next = mates.filter((k) => k > c.exIdx).find((k) => { const st = state.draft.exercises[k].sets[c.key]; return st && !st.done; });
      if (next !== undefined) {
        // Superset: fără pauză, treci direct la exercițiul pereche.
        superNext = { exIdx: next, key: c.key };
        toast(`Superset: acum <b>${esc(shortName(exInfo(state.draft.exercises[next].exId).name))}</b>, seria ${c.key + 1}, fără pauză.`, 'info', 2600);
      } else {
        const rest = Math.max(...(mates.length ? mates : [c.exIdx]).map((k) => restFor(state.draft.exercises[k].exId)));
        if (restOn()) Timer.start(c.key === 'w' ? 60 : rest, label);
      }
    } else {
      set.done = false;
    }
    commit();
    rerenderEx(c.exIdx);
    if (superNext) { const t = superNext; superNext = null; Fab.goTo(`#ex-list [data-ex="${t.exIdx}"] [data-set="${t.key}"]`); }
  }
  let superNext = null;

  function cleanEx(wex) {
    const cleanDrops = (a) => (a || []).filter(pairOk).map((dp) => ({ kg: isNum(dp.kg) ? dp.kg : 0, reps: dp.reps }));
    const sets = wex.sets.filter(pairOk).map((s) => Object.assign(
      { kg: isNum(s.kg) ? s.kg : 0, reps: s.reps, done: !!s.done, drops: cleanDrops(s.drops) },
      isNum(s.rir) ? { rir: s.rir } : {},
    ));
    const w = wex.warmup;
    const warmup = pairOk(w) ? { kg: w.bw || !isNum(w.kg) ? 0 : w.kg, reps: w.reps, bw: !!w.bw || !isNum(w.kg) || w.kg === 0, done: !!w.done } : null;
    if (!sets.length && !warmup) return null;
    const steps = warmup ? cleanDrops(w.drops) : [];
    if (steps.length) warmup.drops = steps;
    return Object.assign({ uid: wex.uid, exId: wex.exId, gym: wex.gym || 'General', tags: wex.tags.slice(), note: (wex.note || '').trim(), warmup, sets }, wex.ss ? { ss: wex.ss } : {});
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
    fixSupersets(exercises);
    const now = Date.now();
    const orig = d.editingId ? state.workouts.find((w) => w.id === d.editingId) : null;
    const w = {
      id: d.editingId || 'w-' + U.uid(), date: d.date, templateId: d.templateId, title: d.title,
      tags: d.tags.slice(), note: (d.note || '').trim(), exercises,
      // exercițiile planificate fără nicio serie de lucru (apar în istoric ca „nelucrate”)
      skipped: Array.from(new Set(d.exercises.map((e) => e.exId).filter((id) => !exercises.some((x) => x.exId === id && x.sets.length)))),
      // de la începutul antrenamentului până acum, cu pauze; la editare se păstrează durata inițială
      durationMin: orig ? (orig.durationMin || null) : draftMinutes(d),
      createdAt: orig ? orig.createdAt : now, updatedAt: now,
    };
    if (orig) state.workouts[state.workouts.indexOf(orig)] = w; else state.workouts.push(w);
    state.workouts = St.sortedWorkouts(state.workouts);
    setDraft(null);
    clearCaches();
    const prs = St.detectPRs(state.workouts).filter((p) => p.workoutId === w.id).length;
    lastSaved = { id: w.id, title: tplName(w), date: w.date, exercises: exercises.length, sets: St.workoutSetCount(w), volume: St.workoutVolume(w), minutes: orig ? null : w.durationMin, gym: workoutGym(w), prs, extra: orig ? 0 : K.extraRecords(state.workouts, w).filter((x) => x.type === 'e1rm').length, tplDiff: !orig && templateDiffers(w) };
    S.saveNow(state);
    setSaveStatus('saved');
    if (logRoute === 'session') { logRoute = 'picker'; history.replaceState(null, '', '#antrenament'); lastRoute = { tab: 'log', sub: '' }; }
    renderLog();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast(prs ? `Antrenament salvat — ${U.plural(prs, 'record nou', 'recorduri noi')}!` : 'Antrenament salvat.', 'success');
  }

  /* Exercițiile făcute diferă de șablon (adăugate, înlocuite, altă ordine)? Atunci propunem actualizarea lui. */
  const workoutItems = (w) => w.exercises.map((e) => Object.assign({ exId: e.exId, gym: null }, e.ss ? { ss: e.ss } : {}));
  function templateDiffers(w) {
    const t = tplById(w.templateId);
    if (!t) return false;
    const done = w.exercises.map((e) => e.exId);
    const extra = done.some((id) => !t.items.some((it) => it.exId === id));
    const common = t.items.map((it) => it.exId).filter((id) => done.includes(id));
    return extra || common.join() !== done.filter((id) => common.includes(id)).join();
  }
  /* Șablonul devine lista de azi: întâi ce ai lucrat, în ordinea de azi, apoi ce a fost în tabel și ai sărit
   * (inclusiv un înlocuitor pe care nu l-ai mai făcut — altfel s-ar pierde și el, și exercițiul inițial). */
  function updateTemplateFrom(w) {
    const t = tplById(w.templateId);
    if (!t) return;
    const old = new Map(t.items.map((it) => [it.exId, it]));
    const items = workoutItems(w).map((it) => Object.assign(it, { gym: (old.get(it.exId) || {}).gym || null }));
    (w.skipped || []).forEach((id) => { if (!items.some((x) => x.exId === id)) items.push(Object.assign({}, old.get(id) || { exId: id, gym: null })); });
    t.items = fixSupersets(items);
    commit();
  }

  async function discardDraft() {
    const d = state.draft;
    if (!d) return;
    if (draftHasData(d) && !d.editingId) {
      const ok = await confirmModal({ title: 'Renunți la antrenament?', message: 'Valorile completate în tabel se vor pierde.', confirmText: 'Da, renunță', danger: true });
      if (!ok) return;
    }
    setDraft(null);
    clearCaches();
    commit();
    if (logRoute === 'session') { logRoute = 'picker'; history.replaceState(null, '', '#antrenament'); lastRoute = { tab: 'log', sub: '' }; }
    renderLog();
  }

  async function addGymPrompt(onDone) {
    openModal({
      title: 'Sală nouă',
      size: 'sm',
      body: `<label class="field"><span class="field-label">Nume</span><input class="input" id="new-gym-name" placeholder="Ex: World Class, Stay Fit…" autocomplete="off"></label>
             <p class="field-hint mt-2">Recordurile și comparațiile țin cont de sală: aceeași greutate poate fi mai ușoară pe alt aparat.</p>`,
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
      return `<div class="picker-group"><h4><span class="tpl-ico" style="--c:${D.GROUPS[g].color}" aria-hidden="true">${V.focusFigure([g], D.GROUPS[g].color)}</span>${D.GROUPS[g].label} <small class="muted">${items.length}</small></h4>
        <div class="picker-grid">${items.map((e) => `<button type="button" class="picker-item ${inDraft.has(e.id) ? 'is-in' : ''}" data-action="pick-exercise" data-id="${esc(e.id)}"><span>${esc(e.name)}</span><small>${esc(e.muscle || D.GROUPS[e.group].label)}${e.bodyweight ? ' · fără greutate' : ''}${inDraft.has(e.id) ? ' · deja adăugat' : ''}${e.custom ? ' · creat de tine' : ''}</small></button>`).join('')}</div></div>`;
    }).join('');
    return html || '<p class="muted text-center py-6">Niciun exercițiu găsit. Îl poți crea mai jos.</p>';
  }
  const groupOptionsHTML = (sel) => `<option value="" ${sel ? '' : 'selected'} disabled>Alege grupa…</option>` +
    D.ZONE_ORDER.map((z) => `<optgroup label="${D.ZONES[z].label}">${D.GROUP_ORDER.filter((g) => D.GROUPS[g].zone === z).map((g) => `<option value="${g}" ${g === sel ? 'selected' : ''}>${D.GROUPS[g].label}</option>`).join('')}</optgroup>`).join('');
  let swapUid = null;   // uid-ul exercițiului care se înlocuiește (null = adăugare)
  function openExercisePicker(swap) {
    swapUid = swap || null;
    openModal({
      title: swapUid ? 'Cu ce îl înlocuiești?' : 'Adaugă un exercițiu',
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
          <p class="field-hint mt-2" id="new-ex-hint">După grupă știe aplicația ce mușchi ai lucrat.</p>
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
  async function replaceExercise(uid, exId) {
    const list = state.draft.exercises;
    const i = list.findIndex((e) => e.uid === uid);
    if (i < 0) return;
    const old = list[i];
    if (isNum(old.warmup.reps) || old.sets.some((x) => isNum(x.kg) || isNum(x.reps))) {
      const ok = await confirmModal({ title: 'Înlocuiești exercițiul?', message: `<b>${esc(exInfo(old.exId).name)}</b> are valori completate care se vor pierde.`, confirmText: 'Înlocuiește', danger: true });
      if (!ok) return;
    }
    list[i] = newDraftExercise(exId, null, old.ss);
    commit();
    closeModal();
    rerenderExList();
    toast(`Azi faci <b>${esc(exInfo(exId).name)}</b> în loc de ${esc(shortName(exInfo(old.exId).name))}. Data viitoare rămâne cel dinainte.`, 'success');
  }
  function addExerciseToDraft(exId) {
    if (swapUid) { const u = swapUid; swapUid = null; replaceExercise(u, exId); return; }
    state.draft.exercises.push(newDraftExercise(exId));
    commit();
    closeModal();
    rerenderExList();
    const idx = state.draft.exercises.length - 1;
    const card = $('#ex-list [data-ex="' + idx + '"]');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast(esc(exInfo(exId).name) + ' a fost adăugat.', 'success');
  }

  /* =====================================================================
   * 1b. OPȚIUNILE UNUI EXERCIȚIU (butonul ⋯ din tabel)
   * superset · înlocuire · încălzire · discuri pe bară · recorduri · ordine și ștergere (pe telefon, doar aici) ·
   * pauză, altă sală, repetări pe serie, pas de greutate, notă fixă, obiectiv
   * ===================================================================== */
  const draftEx = (uid) => (state.draft ? state.draft.exercises.find((e) => e.uid === uid) : null);
  /* Fereastra poate fi deschisă și pentru un exercițiu care nu e în tabel (din Progres). */
  const exIdOf = (uid, exId) => { const w = draftEx(uid); return w ? w.exId : exId; };
  function afterPrefs(msg) {
    clearCaches();
    commit();
    closeModal();
    if (currentTab === 'log') rerenderExList(); else render();
    toast(msg, 'success');
  }

  function openExOptions(uid, exId) {
    const w = draftEx(uid);
    const id = exIdOf(uid, exId);
    if (!id) return;
    const list = w ? state.draft.exercises : [];
    const i = list.indexOf(w);
    const info = exInfo(id);
    const p = prefsOf(id);
    const next = list[i + 1]; const prev = list[i - 1];
    const mates = w ? ssMembers(list, i) : [];
    const opt = (action, ic, title, sub, attrs = '') => `<button type="button" class="opt-item" data-action="${action}" data-uid="${esc(uid)}" ${attrs}><span class="opt-ico">${icon(ic, 18)}</span><span class="min-w-0"><b>${title}</b><small>${sub}</small></span></button>`;
    const ssOpts = [];
    if (w && next && !mates.includes(i + 1)) ssOpts.push(opt('ss-link', 'link', 'Superset cu următorul', 'fără pauză între ele: ' + esc(shortName(exInfo(next.exId).name)), 'data-dir="1"'));
    if (prev && !mates.includes(i - 1)) ssOpts.push(opt('ss-link', 'link', 'Superset cu precedentul', 'fără pauză între ele: ' + esc(shortName(exInfo(prev.exId).name)), 'data-dir="-1"'));
    if (w && w.ss) ssOpts.push(opt('ss-unlink', 'x', 'Scoate din superset', `acum e ${ssLabel(list, i)}`));
    const unit = info.timed ? 'secunde' : 'repetări';
    openModal({
      title: esc(info.name),
      body: `<div class="opt-grid" ${w ? '' : 'hidden'}>
          ${ssOpts.join('')}
          ${opt('swap-open', 'swap', 'Înlocuiește azi', 'aparat ocupat? alt exercițiu pentru aceiași mușchi')}
          ${info.timed ? '' : opt('warm-open', 'flame', 'Încălzire', 'greutăți calculate pentru tine')}
          ${info.timed || info.bodyweight ? '' : opt('plates-open', 'plate', 'Discuri pe bară', 'ce pui pe fiecare parte')}
          ${opt('records-open', 'trophy', 'Recorduri', 'cele mai bune rezultate ale tale', `data-id="${esc(id)}"`)}
          ${w ? opt('ex-up', 'up', 'Mută mai sus', `acum e ${i + 1} din ${list.length}`, i === 0 ? 'disabled' : '') + opt('ex-down', 'down', 'Mută mai jos', `acum e ${i + 1} din ${list.length}`, i === list.length - 1 ? 'disabled' : '') + opt('ex-remove', 'trash', 'Scoate din antrenament', 'doar azi') : ''}
        </div>
        <div class="opt-form">
          <div class="field"><span class="field-label">Câte ${unit} vrei pe serie</span>
            <div class="flex items-center gap-2"><input class="input input-sm num-center" id="op-min" inputmode="numeric" maxlength="3" value="${p.min}" aria-label="Minim"><span class="muted">–</span><input class="input input-sm num-center" id="op-max" inputmode="numeric" maxlength="3" value="${p.max}" aria-label="Maxim"></div></div>
          <label class="field"><span class="field-label">Cu cât crești greutatea</span>
            <select class="select select-sm" id="op-step">${Array.from(new Set(K.STEP_OPTIONS.concat(p.step))).sort((a, b) => a - b).map((v) => `<option value="${v}" ${v === p.step ? 'selected' : ''}>+${num(v, 2)} kg</option>`).join('')}</select></label>
          <div class="field"><span class="field-label">Obiectiv (opțional)</span>
            <div class="flex items-center gap-2"><input class="input input-sm num-center" id="op-gkg" inputmode="decimal" maxlength="6" placeholder="kg" value="${fmtInput(p.goalKg)}" aria-label="Obiectiv: kilograme"><span class="muted">×</span><input class="input input-sm num-center" id="op-greps" inputmode="numeric" maxlength="3" placeholder="rep" value="${p.goalReps || ''}" aria-label="Obiectiv: repetări"></div></div>
          <label class="field"><span class="field-label">Pauza după o serie</span>
            <select class="select select-sm" id="op-rest">${Array.from(new Set(D.REST_OPTIONS.concat(restFor(id)))).sort((a, b) => a - b).map((v) => `<option value="${v}" ${v === restFor(id) ? 'selected' : ''}>${v} s</option>`).join('')}</select></label>
          ${w ? `<label class="field opt-wide"><span class="field-label">Sala, doar la acest exercițiu</span>
            <select class="select select-sm" id="op-gym" data-uid="${esc(uid)}">
              <option value="__same">Ca la tot antrenamentul (${esc(state.draft.gym || 'fără sală')})</option>
              ${state.gyms.concat(state.gyms.includes(w.gym) ? [] : [w.gym]).filter((g) => g !== (state.draft.gym || NO_GYM)).map((g) => `<option value="${esc(g)}" ${g === w.gym ? 'selected' : ''}>${esc(g === NO_GYM ? 'Fără sală' : g)}</option>`).join('')}
              <option value="__new">+ Altă sală sau alt aparat…</option></select>
            <span class="field-hint">Util la aparate pe care aceeași greutate se simte altfel. Recordurile lor se țin separat.</span></label>` : ''}
          <label class="field opt-wide"><span class="field-label">Notă fixă (apare mereu sub numele exercițiului)</span>
            <input class="input input-sm" id="op-pin" maxlength="160" placeholder="Ex: scaunul pe 4, priză îngustă" value="${esc(p.pin)}" autocomplete="off"></label>
        </div>`,
      footer: `<button type="button" class="btn btn-ghost" data-action="opt-reset" data-uid="${esc(uid || '')}" data-id="${esc(id)}">Revino la inițial</button><button type="button" class="btn btn-primary" data-action="opt-save" data-uid="${esc(uid || '')}" data-id="${esc(id)}">Salvează</button>`,
    });
  }
  function saveExOptions(uid, exId) {
    const id = exIdOf(uid, exId);
    if (!id) return;
    const info = exInfo(id);
    const def = K.prefsFor(Object.assign({}, state.settings, { exPrefs: {} }), info);
    const min = U.parseNum($('#op-min').value); const max = U.parseNum($('#op-max').value);
    const step = +$('#op-step').value;
    const gkRaw = $('#op-gkg').value.trim(); const grRaw = $('#op-greps').value.trim();
    const gk = U.parseNum(gkRaw); const gr = U.parseNum(grRaw);
    if (!(Number.isInteger(min) && Number.isInteger(max) && min >= 1 && max <= 100 && min < max)) { toast('Repetările pe serie se scriu ca 8–12: întâi numărul mai mic, apoi cel mai mare (cel mult 100).', 'warn', 4500); return; }
    if ((gkRaw || grRaw) && !(gk >= 0 && gk <= 1000 && gkRaw && Number.isInteger(gr) && gr >= 1 && gr <= 999)) { toast('Obiectivul are nevoie de kg și de repetări (ex: 100 × 5).', 'warn'); return; }
    const out = {};
    if (min !== def.min || max !== def.max) { out.min = min; out.max = max; }
    if (step !== def.step) out.step = step;
    const pin = $('#op-pin').value.trim().slice(0, 160);
    if (pin) out.pin = pin;
    if (gkRaw) { out.goalKg = Math.round(gk * 100) / 100; out.goalReps = gr; }
    if (Object.keys(out).length) state.settings.exPrefs[id] = out; else delete state.settings.exPrefs[id];
    const rest = +$('#op-rest').value;
    if (rest !== restFor(id)) state.exerciseRest[id] = rest;
    const w = draftEx(uid); const g = $('#op-gym');
    if (w && g && g.value !== '__new') w.gym = g.value === '__same' ? state.draft.gym || NO_GYM : g.value;
    afterPrefs('Opțiunile pentru ' + esc(shortName(info.name)) + ' au fost salvate.');
  }
  const backBtn = (uid) => (draftEx(uid) ? `<button type="button" class="btn btn-ghost" data-action="opt-back" data-uid="${esc(uid)}">${icon('left', 15)} Înapoi</button>` : '');

  /* ---------- Înlocuire cu o alternativă ---------- */
  function openSwap(uid) {
    const w = draftEx(uid);
    if (!w) return;
    const inDraft = new Set(state.draft.exercises.map((e) => e.exId));
    const alts = K.alternatives(w.exId, allExercises(), state.workouts, 12).filter((a) => !inDraft.has(a.e.id)).slice(0, 8);
    openModal({
      title: 'Înlocuiește: ' + esc(shortName(exInfo(w.exId).name)),
      body: `<p class="text-sm muted mb-3">Alte exerciții pentru ${esc(groupOf(w.exId).label.toLowerCase())}, întâi cele mai asemănătoare. Se schimbă doar antrenamentul de azi.</p>
        <div class="picker-grid">${alts.map((a) => `<button type="button" class="picker-item" data-action="swap-pick" data-uid="${esc(uid)}" data-id="${esc(a.e.id)}"><span>${esc(a.e.name)}</span><small>${esc(a.e.muscle || groupOf(a.e.id).label)}${a.used ? ' · făcut de ' + U.plural(a.used, 'dată', 'ori') : ''}</small></button>`).join('') || '<p class="muted text-sm">Nu am alt exercițiu pentru grupa asta.</p>'}</div>`,
      footer: `${backBtn(uid)}<button type="button" class="btn" data-action="swap-all" data-uid="${esc(uid)}">${icon('search', 15)} Caută în toate exercițiile</button>`,
    });
  }

  /* ---------- Încălzire în trepte ---------- */
  let warmList = [];
  let warmUid = null;
  function openWarmup(uid) {
    const w = draftEx(uid);
    if (!w) return;
    warmUid = uid;
    const t = getTarget(w); const ref = getRef(w);
    const first = w.sets.find((x) => isNum(x.kg) && x.kg > 0) || (t && t.sets.find((x) => x && x.kg > 0)) || (ref && ref.wex.sets.find((x) => x.kg > 0));
    openModal({
      title: 'Încălzire', size: 'sm',
      body: `<label class="field"><span class="field-label">Cu ce greutate începi prima serie (kg)</span><input class="input" id="warm-kg" inputmode="decimal" maxlength="7" value="${first ? fmtInput(first.kg) : ''}" placeholder="Ex: 80" autocomplete="off"></label>
        <div id="warm-out" class="mt-3"></div>
        <p class="field-hint mt-3">Urci treptat: 40%, 60%, apoi 80% din greutate${D.equipOf(exInfo(w.exId)) === 'bara' ? ', dar niciodată sub greutatea barei' : ''}. La exercițiile ușoare ajunge adesea o singură încălzire.</p>`,
      footer: `${backBtn(uid)}<button type="button" class="btn btn-primary" id="warm-apply" data-action="warm-apply" data-uid="${esc(uid)}">Pune la încălzire</button>`,
    });
    renderWarmup();
  }
  function renderWarmup() {
    const w = draftEx(warmUid);
    const out = $('#warm-out');
    if (!w || !out) return;
    const kg = U.parseNum($('#warm-kg').value);
    const isBar = D.equipOf(exInfo(w.exId)) === 'bara';
    warmList = kg > 0 && kg <= 1000 ? K.warmupSteps(kg, { step: prefsOf(w.exId).step, bar: isBar ? state.settings.bar : 0 }) : [];
    out.innerHTML = warmList.length
      ? `<div class="warm-steps">${warmList.map((x, i) => `<div class="warm-step"><span class="muted">${i + 1}</span><b class="num-font">${num(x.kg, 2)} kg × ${x.reps}</b><small>${x.pct}%</small></div>`).join('')}<div class="warm-step is-work"><span class="muted">${icon('dumbbell', 14)}</span><b class="num-font">${num(kg, 2)} kg</b><small>seria 1</small></div></div>`
      : `<p class="muted text-sm">${kg > 0 ? 'Greutatea e mică: ajung câteva repetări ușoare.' : 'Scrie greutatea cu care începi.'}</p>`;
    $('#warm-apply').disabled = !warmList.length;
  }

  /* ---------- Discuri pe bară ---------- */
  let platesBar = 20; let platesKeep = false;   // la aparate pornim „fără bară” și nu schimbăm bara ținută minte
  function openPlates(uid) {
    const w = draftEx(uid);
    platesKeep = !w || D.equipOf(exInfo(w.exId)) === 'bara';
    platesBar = platesKeep ? state.settings.bar : 0;
    const t = w && getTarget(w); const ref = w && getRef(w);
    const s1 = w && (w.sets.find((x) => !x.done && x.kg > 0) || w.sets.find((x) => x.kg > 0) || (t && t.sets.find((x) => x && x.kg > 0)) || (ref && ref.wex.sets.find((x) => x.kg > 0)));
    openModal({
      title: 'Discuri pe bară', size: 'sm',
      body: `<div class="grid grid-cols-2 gap-3">
          <label class="field"><span class="field-label">Greutatea totală (kg)</span><input class="input" id="plates-kg" inputmode="decimal" maxlength="7" value="${s1 ? fmtInput(s1.kg) : ''}" placeholder="Ex: 82,5" autocomplete="off"></label>
          <label class="field"><span class="field-label">Bara</span><select class="select" id="plates-bar">${D.BARS.map((b) => `<option value="${b.kg}" ${b.kg === platesBar ? 'selected' : ''}>${b.label}</option>`).join('')}</select></label>
        </div>
        <div id="plates-out" class="mt-4"></div>
        <div class="field mt-4"><span class="field-label">Discurile din sala ta (kg)</span>
          <div class="chip-row">${D.PLATES.map((v) => `<button type="button" class="chip ${state.settings.plates.includes(v) ? 'is-on' : ''}" data-action="plate-toggle" data-v="${v}">${num(v, 2)}</button>`).join('')}</div></div>`,
      footer: `${backBtn(uid)}<button type="button" class="btn" data-action="modal-close">Închide</button>`,
    });
    renderPlates();
  }
  function renderPlates() {
    const out = $('#plates-out');
    if (!out) return;
    const kg = U.parseNum($('#plates-kg').value);
    const bar = platesBar;
    if (!(kg > 0 && kg <= 1000)) { out.innerHTML = '<p class="muted text-sm">Scrie greutatea totală, cu tot cu bară.</p>'; return; }
    const r = K.plates(kg, bar, state.settings.plates);
    if (!r) { out.innerHTML = `<p class="muted text-sm">${num(kg, 2)} kg e sub greutatea barei (${num(bar)} kg).</p>`; return; }
    const count = new Map();
    r.perSide.forEach((p) => count.set(p, (count.get(p) || 0) + 1));
    out.innerHTML = `<div class="barbell" role="img" aria-label="Pe o parte: ${r.perSide.map((p) => num(p, 2)).join(' + ') || 'niciun disc'}"><i class="bb-bar"></i>${r.perSide.map((p) => `<span class="bb-plate" style="--h:${Math.round(34 + Math.sqrt(p / 25) * 46)}px">${num(p, 2)}</span>`).join('')}<i class="bb-end"></i></div>
      <p class="text-center mt-2">${r.perSide.length ? 'Pe fiecare parte: <b>' + Array.from(count).map(([p, n]) => (n > 1 ? n + ' × ' : '') + num(p, 2)).join(' + ') + ' kg</b>' : '<b>Doar bara</b>, fără discuri'}</p>
      ${r.exact ? '' : `<p class="text-center text-sm t-same">Cu discurile alese ajungi la ${num(r.loaded, 2)} kg (lipsesc ${num(r.missing, 2)} kg).</p>`}`;
  }

  /* ---------- Recorduri, greutate maximă estimată, obiectiv ---------- */
  function openRecords(exId, uid) {
    const id = exIdOf(uid, exId);
    const info = exInfo(id);
    const w = draftEx(uid);
    const gyms = St.gymsFor(state.workouts, id);
    const gym = w && gyms.includes(w.gym) ? w.gym : gyms.length > 1 ? St.lastGymFor(state.workouts, id) : null;
    const r = K.records(state.workouts, id, gym, w ? asSession(w) : null);
    const p = prefsOf(id);
    const row = (l, v, d) => (v ? `<div class="stat-box"><div class="v">${v}</div><div class="l">${l}${d ? ' · ' + fmtDate(d) : ''}</div></div>` : '');
    const goal = p.goalReps ? K.goalProgress(state.workouts, id, p.goalKg, p.goalReps) : null;
    openModal({
      title: 'Recorduri: ' + esc(shortName(info.name)),
      body: r.sessions ? `${gym && gyms.length > 1 ? `<p class="text-sm muted mb-3">${gym === NO_GYM ? 'Doar din antrenamentele fără o sală notată la acest exercițiu.' : `Doar pentru sala <b>${esc(gym)}</b>. În alte săli greutățile pot diferi.`}</p>` : ''}
        <div class="grid grid-cols-2 gap-2">
          ${row('cea mai grea serie', r.kg ? (r.kg.kg > 0 ? U.pair(r.kg.kg, r.kg.reps) : r.kg.reps + (info.timed ? ' s' : ' rep.')) : '', r.kg && r.kg.date)}
          ${row('greutate maximă estimată', r.e1rm ? num(r.e1rm.value) + ' kg' : '', r.e1rm && r.e1rm.date)}
          ${row('cel mai mult ridicat într-o serie', r.setVol ? num(Math.round(r.setVol.value)) + ' kg' : '', r.setVol && r.setVol.date)}
          ${row('cel mai mult ridicat într-un antrenament', r.sessionVol ? num(Math.round(r.sessionVol.value)) + ' kg' : '', r.sessionVol && r.sessionVol.date)}
        </div>
        ${goal ? goalBarHTML(id, p, goal) : ''}
        <div class="grid sm:grid-cols-2 gap-4 mt-4">
          ${r.repRecords.length && r.kg.kg > 0 ? `<div><div class="eyebrow mb-2">Cel mai greu, după repetări</div><table class="mini-table"><tbody>${r.repRecords.map((x) => `<tr><td>${x.reps} rep.</td><td><b>${num(x.kg, 2)} kg</b></td><td class="muted">${fmtDate(x.date)}</td></tr>`).join('')}</tbody></table></div>` : ''}
          ${r.e1rm ? `<div><div class="eyebrow mb-2">Cât crezi că poți ridica (estimare)</div><table class="mini-table"><tbody>${K.repMaxTable(r.e1rm.value).filter((x) => [1, 2, 3, 5, 6, 8, 10, 12].includes(x.reps)).map((x) => `<tr><td>${x.reps} rep.</td><td><b>${num(x.kg)} kg</b></td><td class="muted">${x.pct}%</td></tr>`).join('')}</tbody></table></div>` : ''}
        </div>
        ${r.e1rm ? '<p class="field-hint mt-3">Greutatea maximă estimată (1RM) = cât ai putea să ridici o singură dată, calculat din serii de cel mult 12 repetări. E orientativă: nu o încerca singur, fără cineva lângă tine.</p>' : ''}`
        : `<p class="muted">Încă nu ai serii salvate la acest exercițiu.</p>`,
      footer: `${backBtn(uid)}<button type="button" class="btn" data-action="modal-close">Închide</button>`,
    });
  }
  function goalBarHTML(id, p, g) {
    return `<div class="goal-row"><div class="flex flex-wrap items-center justify-between gap-2"><span class="font-semibold text-sm">${icon('flag', 14)} Obiectiv: ${num(p.goalKg, 2)} kg × ${p.goalReps}</span><span class="text-sm ${g.done ? 't-up font-bold' : 'muted'}">${g.done ? 'atins pe ' + fmtDate(g.done.date) : g.pct + '%'}</span></div>
      <div class="goal-bar"><span style="width:${g.pct}%"></span></div>${g.best && !g.done ? `<small class="muted">cel mai aproape: ${U.pair(g.best.kg, g.best.reps)} (${fmtDate(g.best.date)})</small>` : ''}</div>`;
  }

  /* ---------- Cronometru pentru serii pe timp (plank): 3 s de pregătire, apoi numără în sus ---------- */
  const Hold = {
    iv: null, uid: null, key: 0, t0: 0, phase: 'idle',
    open(uid, key) {
      this.uid = uid; this.key = key; this.phase = 'idle';
      openModal({
        title: 'Seria ' + (key + 1) + ' · ' + esc(shortName(exInfo(draftEx(uid).exId).name)), size: 'sm',
        body: '<div class="hold-time num-font" id="hold-time" role="timer">0</div><p class="text-center muted text-sm" id="hold-hint">Apasă Pornește: ai 3 secunde să te așezi.</p>',
        footer: '<button type="button" class="btn btn-primary btn-lg w-full justify-center" id="hold-btn" data-action="hold-toggle">Pornește</button>',
      });
    },
    toggle() {
      if (this.phase === 'idle') {
        ensureAudio(); this.phase = 'run'; this.t0 = Date.now() + 3000;
        $('#hold-btn').textContent = 'Stop și salvează';
        this.iv = setInterval(() => this.tick(), 100); this.tick(); return;
      }
      const sec = Math.floor((Date.now() - this.t0) / 1000);
      const w = draftEx(this.uid);
      this.stop(); closeModal();
      if (!w || !w.sets[this.key] || sec < 1) return;
      const set = w.sets[this.key];
      set.reps = Math.min(sec, 999); if (!isNum(set.kg)) set.kg = 0;
      const i = state.draft.exercises.indexOf(w);
      set.done = false;
      rerenderEx(i);
      const btn = $(`#ex-list [data-ex="${i}"] [data-set="${this.key}"] [data-action="done"]`);
      if (btn) toggleDone(btn);
    },
    tick() {
      const el = $('#hold-time');
      if (!el) { this.stop(); return; }                       // fereastra a fost închisă
      const s = (Date.now() - this.t0) / 1000;
      if (s >= 0 && el.classList.contains('is-ready')) beep();
      el.classList.toggle('is-ready', s < 0);
      el.textContent = s < 0 ? String(Math.ceil(-s)) : Math.floor(s) + ' s';
      $('#hold-hint').textContent = s < 0 ? 'Pregătește-te…' : 'Ține poziția.';
    },
    stop() { clearInterval(this.iv); this.iv = null; this.phase = 'idle'; },
  };

  /* ---------- Ecranul rămâne aprins în timpul antrenamentului ----------
   * Screen Wake Lock: dacă browserul nu îl are sau îl refuză (baterie slabă), nu se întâmplă nimic. */
  const Wake = {
    lock: null, busy: false,
    wanted() { return !!(unlocked && state && state.draft && !state.draft.editingId && state.draft.firstDoneAt && state.settings.wakeLock && currentTab === 'log' && document.visibilityState === 'visible'); },
    async update() {
      if (!('wakeLock' in navigator) || this.busy) return;
      const want = this.wanted();
      if (want === !!this.lock) return;
      this.busy = true;
      try {
        if (want) { this.lock = await navigator.wakeLock.request('screen'); this.lock.addEventListener('release', () => { this.lock = null; }); }
        else { const l = this.lock; this.lock = null; await l.release(); }
      } catch (e) { this.lock = null; }
      this.busy = false;
    },
  };

  /* ---------- Banda de sus: săptămâna, ziua următoare, descărcarea ---------- */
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
      this.base = this.total = this.remaining = sec; this.endAt = Date.now() + sec * 1000;
      this.running = true; this.finished = false;
      if (label) this.label = label;
      this.open(); this.render();
    },
    toggle() { if (this.finished) this.start(this.base); else if (this.running) this.pause(); else this.resume(); },
    pause() { if (!this.running) return; this.remaining = Math.max(0, (this.endAt - Date.now()) / 1000); this.running = false; this.render(); },
    resume() { if (this.remaining <= 0) { this.start(this.total); return; } this.endAt = Date.now() + this.remaining * 1000; this.running = true; this.render(); },
    /* „De la capăt”: numără din nou durata aleasă, fără secundele adăugate între timp. */
    reset() { this.total = this.base || this.total; this.remaining = this.total; this.finished = false; this.endAt = Date.now() + this.total * 1000; this.running = true; this.render(); },
    add(s) {
      if (this.finished) { const b = this.base; this.start(s); this.base = b; return; }
      if (this.running) this.endAt += s * 1000; else this.remaining += s;
      const left = this.running ? (this.endAt - Date.now()) / 1000 : this.remaining;
      this.total = Math.max(this.total, left);
      this.render();
    },
    /* Telefon: arată / ascunde rândul cu durata și Reset. */
    more(on) {
      this.el.classList.toggle('is-more', on);
      $('.rt-more', this.el).setAttribute('aria-expanded', String(on));
      Fab.update();
    },
    close() {
      this.running = false; this.finished = false;
      this.el.classList.remove('is-open', 'is-finished', 'is-paused');
      this.more(false);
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
      const part = this.total ? r / this.total : 0;
      $('#rt-progress').style.strokeDashoffset = String(CIRC * (1 - part));
      el.style.setProperty('--left', part.toFixed(4));
      el.classList.toggle('is-finished', this.finished);
      el.classList.toggle('is-paused', !this.running && !this.finished);
      const head = this.finished ? 'Gata — următoarea serie!' : this.running ? 'Pauză între serii' : 'Pauză oprită';
      $('#rt-label').innerHTML = '<b>' + head + '</b><span>' + esc(this.label || 'Următoarea serie') + '</span>';
      const word = this.finished ? 'Din nou' : this.running ? 'Oprește' : 'Continuă';
      const tg = $('#rt-toggle');
      if (tg.dataset.word !== word) {      // nu la fiecare tic: butonul apăsat nu are voie să se schimbe sub deget
        tg.dataset.word = word;
        tg.setAttribute('aria-label', word);
        tg.innerHTML = icon({ 'Din nou': 'reset', 'Oprește': 'pause', 'Continuă': 'play' }[word], 18) + '<span>' + word + '</span>';
      }
      $$('.rt-presets button', el).forEach((b) => b.classList.toggle('is-on', +b.dataset.sec === Math.round(this.total)));
      if (this.isOpen()) document.title = (this.finished ? '✓ Gata' : '⏱ ' + t) + ' · GymLog Pro';
    },
  };

  /* =====================================================================
   * 3. ISTORIC
   * ===================================================================== */
  const HIST_PAGE = 40;          // cu sute de antrenamente (ex: după un import CSV) lista întreagă bloca telefonul secunde bune
  let histLimit = HIST_PAGE;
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
    const items = list.slice(0, histLimit).map((w) => {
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
      ${list.length ? `<div class="flex flex-col gap-3">${items}</div>${list.length > histLimit ? `<button type="button" class="btn w-full mt-4" data-action="history-more">${icon('down', 16)} Arată mai vechi (încă ${list.length - histLimit})</button>` : ''}` : `<div class="card empty"><div class="empty-ico">${icon('history', 28)}</div><h3>Niciun antrenament aici încă</h3><p>Primul antrenament salvat din pagina Antrenament apare aici${f !== 'all' ? '. Sau schimbă filtrul de sus' : ''}.</p></div>`}`;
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
          : 'Fiecare tip de zi o singură dată. '}Apasă pe o zi colorată ca să vezi antrenamentul.</p>`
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
    if (!card) {   // ziua e mai veche decât partea afișată a listei
      const i = St.sortedWorkouts(state.workouts).reverse().findIndex((w) => w.id === id);
      if (i >= 0) { histLimit = Math.ceil((i + 1) / HIST_PAGE) * HIST_PAGE; renderHistory(); card = document.getElementById('hist-' + id); }
    }
    if (!card) return;
    $('#view-history').classList.add('is-laid');              // înălțimile reale ale tuturor cardurilor, ca saltul să nimerească
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('is-flash');
    void card.offsetWidth; // repornește animația
    card.classList.add('is-flash');
  }

  function histCardHTML(w, prSet) {
    const prCount = prSet ? prSet.size : 0;
    const place = workoutGym(w);
    const exHTML = w.exercises.map((wex, k) => {
      const t = St.topSet(wex);
      const isPr = prSet && prSet.has(wex.exId);
      const val = t ? U.pair(t.kg, t.reps) : pairOk(wex.warmup) ? 'înc. ' + U.pair(wex.warmup.kg || 0, wex.warmup.reps) : '–';
      const gym = wex.gym !== (place || NO_GYM) ? ` <span class="badge badge-gym" style="height:18px;font-size:10.5px">${esc(gymName(wex.gym))}</span>` : '';
      return `<span class="hist-ex-item ${isPr ? 'is-pr' : ''}">${isPr ? icon('trophy', 13, 't-gold') : ''}${esc(exInfo(wex.exId).name)}${wex.ss ? ` <span class="badge badge-new" style="height:18px;font-size:10.5px">Superset ${ssLabel(w.exercises, k)}</span>` : ''}${gym} <b>${val}</b></span>`;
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
          <button type="button" class="icon-btn" data-action="share-workout" data-id="${esc(w.id)}" title="Imagine de distribuit" aria-label="Imagine de distribuit">${icon('share', 16)}</button>
          <button type="button" class="icon-btn danger" data-action="history-delete" data-id="${esc(w.id)}" title="Șterge antrenamentul" aria-label="Șterge antrenamentul">${icon('trash', 16)}</button>
        </div>
      </div>
      <div class="hist-stats">
        <span>${U.plural(w.exercises.length, 'exercițiu', 'exerciții').replace(/^\d+/, '<b>$&</b>')}</span>
        <span>${U.plural(St.workoutSetCount(w), 'serie', 'serii').replace(/^\d+/, '<b>$&</b>')}</span>
        <span><b>${num(Math.round(St.workoutVolume(w)))}</b> kg ridicate</span>
        ${w.durationMin ? `<span class="hs-ico">${icon('clock', 14)} <b>${w.durationMin}</b> min</span>` : ''}
        ${place ? `<span class="hs-ico">${icon('place', 14)} ${esc(place)}</span>` : ''}
      </div>
      <div class="hist-ex">${exHTML}</div>
      ${skipped.length || warmOnly.length ? `<div class="hist-skipped">${icon('info', 13)} <span>${skipped.length ? `<b>Nefăcute:</b> ${skipped.map((id) => esc(shortName(exInfo(id).name))).join(', ')}` : ''}${skipped.length && warmOnly.length ? ' · ' : ''}${warmOnly.length ? `<b>Doar încălzire:</b> ${warmOnly.map((e) => esc(shortName(exInfo(e.exId).name))).join(', ')}` : ''}</span></div>` : ''}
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
    const gym = workoutGym(w);
    if (gym) d.gym = gym;
    d.exercises.forEach((e) => {
      if (!e.warmup) e.warmup = emptyWarmup();
      e.sets.forEach((s) => { s.drops = s.drops || []; });
      if (!e.sets.length) e.sets.push(emptySet());
    });
    delete d.skipped;
    setDraft(d);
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
    const was = workoutGym(w);
    const gym = pickedGym !== undefined ? pickedGym : nextGym() || was;
    const items = w.exercises.map((e) => ({ exId: e.exId, gym: e.gym === was ? null : e.gym, ss: e.ss }));
    (w.skipped || []).forEach((id) => { if (!items.some((it) => it.exId === id)) items.push({ exId: id, gym: null }); });
    createDraft({ templateId: w.templateId, title: tplName(w), items, gym });
  }

  async function deleteWorkout(id) {
    const w = state.workouts.find((x) => x.id === id);
    if (!w) return;
    const ok = await confirmModal({
      title: 'Ștergi antrenamentul?',
      message: `<b>${esc(tplName(w))}</b> din ${U.fmtDateLong(w.date)} se șterge definitiv. Dacă vrei, salvează întâi o copie: Cont → Datele tale.`,
      confirmText: 'Șterge', danger: true,
    });
    if (!ok) return;
    state.workouts = state.workouts.filter((x) => x.id !== id);
    if (state.draft && state.draft.editingId === id) setDraft(null);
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

  /* ---------- Părți care se restrâng ----------
   * Pe telefon pagina avea 6–9 ecrane. Cifrele generale și graficul exercițiului rămân deschise; restul se văd
   * ca rânduri cu un rezumat și se deschid la atingere. Pe calculator nu se schimbă nimic (vezi .fold în CSS).
   * Ce ai deschis se ține minte pe dispozitiv, separat de datele antrenamentelor. */
  const FOLD_KEY = 'gymlog-pro/progres-deschis';
  const folds = new Set();
  try { JSON.parse(localStorage.getItem(FOLD_KEY) || '[]').forEach((id) => folds.add(String(id))); } catch (e) { /* stocare indisponibilă */ }
  const foldCls = (id) => 'card fold' + (folds.has(id) ? ' is-open' : '');
  const foldShown = (id) => !isMobile() || folds.has(id);      // graficele dintr-o parte închisă se desenează la deschidere
  const foldBtn = (id, title) => `<button type="button" class="fold-btn" data-action="fold" data-id="${id}" aria-expanded="${folds.has(id)}" aria-controls="${id}" aria-label="${esc(title)}">${icon('chevron', 20)}</button>`;
  function toggleFold(id) {
    const box = document.getElementById(id);
    if (!box) return;
    if (folds.has(id)) folds.delete(id); else folds.add(id);
    try { localStorage.setItem(FOLD_KEY, JSON.stringify([...folds])); } catch (e) { /* */ }
    box.classList.toggle('is-open', folds.has(id));
    if (id === 'donut-card' && folds.has(id)) renderDonutCard();
    if (id === 'weekly-card' && folds.has(id)) renderWeeklyCard();
    const btn = $('.fold-btn', box);
    btn.setAttribute('aria-expanded', String(folds.has(id)));
    btn.focus({ preventScroll: true });
  }

  function renderProgress() {
    const el = $('#view-progress');
    const ws = state.workouts;
    const head = `<div class="page-head"><div><h1 class="h1">Progres</h1><p class="lead">Cum evoluezi, pe înțelesul tău.</p></div></div>`;
    if (!ws.length) {
      el.innerHTML = head + `<div class="card empty"><div class="empty-ico">${icon('chart', 28)}</div><h3>Încă nu există date</h3><p>Salvează primul antrenament sau încarcă antrenamentele exemplu.</p><button type="button" class="btn btn-primary mt-4" data-action="reset-demo">${icon('reset', 15)} Încarcă exemplul</button></div>`;
      return;
    }
    const k = St.kpis(ws);
    const isCurMonth = k.last.slice(0, 7) === U.today().slice(0, 7);
    const best = k.best && k.best.pct > 0 ? k.best : null;
    let bestSub = 'Mai adaugă antrenamente ca să-ți arăt progresul.';
    if (best) {
      const what = best.dKg > 0 ? `+${num(best.dKg)} kg (${num(best.first.top.kg)} → ${num(best.last.top.kg)} kg)` : `+${U.plural(best.dReps, 'repetare', 'repetări')} la ${num(best.last.top.kg)} kg`;
      bestSub = `<b class="t-up">${what}</b> · ${fmtDate(best.first.date)} → ${fmtDate(best.last.date)}`;
    }

    el.innerHTML = head + `
      <div class="kpi-grid">
        ${kpiHTML('Antrenamente', String(k.total), `din ${fmtDate(k.first)} până pe ${fmtDate(k.last)}`, 'dumbbell', '#8b7cff')}
        ${kpiHTML('Antrenamente pe săptămână', num(k.perWeek, 1) + '<small>în medie</small>', `${U.plural(k.last4w, 'antrenament', 'antrenamente')} în ultimele 4 săptămâni`, 'calendar', '#38bdf8')}
        ${kpiHTML(isCurMonth ? 'Recorduri luna aceasta' : 'Recorduri în ' + k.monthName, String(k.prMonth.length), `${k.prs.length} de la început`, 'trophy', '#fbbf24')}
        ${kpiHTML('Cel mai mare progres', best ? esc(shortName(exInfo(best.exId).name)) : '—', bestSub, 'flame', '#32d6a0', true)}
      </div>

      <div class="card progress-row" id="pc-card"></div>

      <div class="progress-row grid lg:grid-cols-3 items-start">
        <div class="${foldCls('cmp-card')} lg:order-2" id="cmp-card"></div>
        <div class="pc-stack lg:col-span-2"><div class="${foldCls('muscle-card')}" id="muscle-card"></div><div class="${foldCls('goals-card')}" id="goals-card"></div></div>
      </div>

      <div class="progress-row grid lg:grid-cols-3 items-start">
        <div class="${foldCls('donut-card')}" id="donut-card"></div>
        <div class="${foldCls('weekly-card')}" id="weekly-card"></div>
        <div class="${foldCls('pr-card')}" id="pr-card">${prCardInner(k.prs)}</div>
      </div>`;

    renderProgressChartCard();
    renderCompareCard();
    renderMuscleCard();
    renderGoalsCard();
    renderDonutCard();
    renderWeeklyCard();
  }

  /* ---------- Harta mușchilor: refacere estimată / volum săptămânal ----------
   * Culorile (portocaliu / albastru / verde) se disting și cu daltonism; starea e scrisă și în listă. */
  const MS = { warn: '#f59e0b', mid: '#5b6ee8', ok: '#32d6a0', none: '#39435f' };
  let volWeek = null;            // lunea săptămânii afișate la volum
  function renderMuscleCard() {
    const card = $('#muscle-card');
    if (!card) return;
    const view = state.ui.muscleView === 'volume' ? 'volume' : 'recovery';
    const fills = {};
    let head; let rows; let foot;
    if (view === 'recovery') {
      const rec = K.recovery(state.workouts, exInfo, Date.now());
      const st = (r) => (r.pct >= 90 ? ['ok', 'refăcut'] : r.pct >= 60 ? ['mid', 'aproape'] : ['warn', 'obosit']);
      rec.forEach((r) => { const [k, l] = st(r); fills[r.group] = { color: MS[k], label: `${D.GROUPS[r.group].label}: ${l}, ${r.pct}%` }; });
      const busy = rec.filter((r) => r.pct < 90).sort((a, b) => a.pct - b.pct);
      const rest = rec.filter((r) => r.pct >= 90);
      head = busy.length ? `${U.plural(busy.length, 'grupă încă se odihnește', 'grupe încă se odihnesc')}` : 'Toate grupele par refăcute';
      rows = busy.map((r) => { const [k, l] = st(r); return `<div class="ms-row" title="${esc(fills[r.group].label)}"><span class="ms-name"><i style="background:${MS[k]}"></i>${D.GROUPS[r.group].label}</span><span class="ms-bar"><span style="width:${Math.max(3, r.pct)}%;background:${MS[k]}"></span></span><span class="ms-val"><b>${r.pct}%</b> <small>gata în ~${r.hoursLeft} h</small></span></div>`; }).join('')
        + (rest.length ? `<p class="ms-rest"><i style="background:${MS.ok}"></i><span><b>Refăcute:</b> ${rest.map((r) => D.GROUPS[r.group].label.toLowerCase()).join(', ')}</span></p>` : '');
      foot = 'E o estimare: ascultă-ți corpul.';
    } else {
      const today = U.today();
      const cur = K.weekStart(today);
      if (!volWeek) {
        const last = St.sortedWorkouts(state.workouts).pop();
        volWeek = state.workouts.some((w) => w.date >= cur) || !last ? cur : K.weekStart(last.date);
      }
      const to = U.addDays(volWeek, 6);
      const v = K.volumeByGroup(state.workouts, exInfo, volWeek, to);
      const { volMin: lo, volMax: hi } = state.settings;
      const top = Math.max(hi * 1.25, ...v.items.map((x) => x.total));
      const LBL = { none: ['none', 'nelucrat'], low: ['mid', 'puțin'], ok: ['ok', 'potrivit'], high: ['warn', 'mult'] };
      v.items.forEach((x) => { const [k, l] = LBL[K.volumeZone(x.total, lo, hi)]; fills[x.group] = { color: MS[k], label: `${D.GROUPS[x.group].label}: ${num(x.total)} serii (${x.direct} direct, ${x.indirect} în care doar ajută), ${l}` }; });
      head = `${U.plural(v.sets, 'serie', 'serii')} · ținta ta: ${lo}–${hi} pe grupă`;
      rows = `<div class="week-nav"><button type="button" class="icon-btn" data-action="vol-week" data-dir="-1" aria-label="Săptămâna anterioară">${icon('left', 16)}</button><b>${fmtDate(volWeek)} – ${fmtDate(to)}${volWeek === cur ? ' · săptămâna asta' : ''}</b><button type="button" class="icon-btn" data-action="vol-week" data-dir="1" ${volWeek >= cur ? 'disabled' : ''} aria-label="Săptămâna următoare">${icon('right', 16)}</button></div>`
        + v.items.map((x) => { const [k, l] = LBL[K.volumeZone(x.total, lo, hi)]; return `<div class="ms-row ${x.total ? '' : 'is-zero'}" title="${esc(fills[x.group].label)}"><span class="ms-name"><i style="background:${MS[k]}"></i>${D.GROUPS[x.group].label}</span><span class="ms-bar has-band" style="--a:${((lo / top) * 100).toFixed(1)}%;--b:${((hi / top) * 100).toFixed(1)}%"><span style="width:${((x.total / top) * 100).toFixed(1)}%;background:${MS[k]}"></span></span><span class="ms-val"><b>${num(x.total)}</b> <small>${l}</small></span></div>`; }).join('');
      foot = `Zona marcată pe bare e ținta ta de serii pe săptămână. <button type="button" class="link-btn" data-action="go" data-tab="settings" data-focus="coach-card">Schimbă ținta</button>`;
    }
    card.innerHTML = `
      <div class="card-head">
        <div><h2 class="card-title">${icon('body', 18)} Harta mușchilor ${infoBtn(view === 'recovery' ? 'recup' : 'serii')}</h2><p class="card-sub">${head}</p><p class="fold-brief">${head}</p></div>
        ${foldBtn('muscle-card', 'Harta mușchilor')}
        <div class="seg" role="group" aria-label="Ce arată harta">
          ${[['recovery', 'Refacere'], ['volume', 'Serii pe săptămână']].map(([v, l]) => `<button type="button" class="${v === view ? 'is-on' : ''}" aria-pressed="${v === view}" data-action="muscle-view" data-v="${v}">${l}</button>`).join('')}
        </div>
      </div>
      <div class="muscle-grid">${V.bodyMap(fills, view === 'recovery' ? 'Harta mușchilor: cât sunt de odihniți' : 'Harta mușchilor: serii pe săptămână')}<div class="ms-list">${rows}</div></div>
      <p class="field-hint mt-3">${foot}</p>`;
  }

  /* ---------- Obiectivele pe exerciții ---------- */
  function renderGoalsCard() {
    const card = $('#goals-card');
    if (!card) return;
    const ids = Object.keys(state.settings.exPrefs).filter((id) => state.settings.exPrefs[id].goalReps);
    const brief = ids.length ? ids.map((id) => { const p = prefsOf(id); return `${esc(shortName(exInfo(id).name))} ${num(p.goalKg)}×${p.goalReps}`; }).join(' · ') : 'Niciun obiectiv încă';
    card.innerHTML = `
      <div class="card-head"><div><h2 class="card-title">${icon('flag', 18)} Obiective</h2><p class="card-sub">Greutate × repetări la care vrei să ajungi</p><p class="fold-brief">${brief}</p></div>${foldBtn('goals-card', 'Obiective')}</div>
      ${ids.map((id) => { const p = prefsOf(id); return `<button type="button" class="goal-item" data-action="opt-open" data-id="${esc(id)}"><span class="font-bold text-sm">${esc(shortName(exInfo(id).name))}</span>${goalBarHTML(id, p, K.goalProgress(state.workouts, id, p.goalKg, p.goalReps))}</button>`; }).join('')
        || '<p class="muted text-sm">Nu ai încă obiective. Alege un exercițiu în graficul de sus și apasă „Obiectiv”, sau apasă ⋯ lângă exercițiu, în timpul antrenamentului.</p>'}`;
  }

  /* ---------- Evoluție pe exercițiu ----------
   * Ordinea de citire: exercițiul → perioada → ce urmăresc → graficul → pe scurt → restul (detalii și recorduri).
   * Un singur indicator odată, pe o singură axă; indicatorul ales decide și graficul, și rezumatul. */
  function indicatorOf(metric, info, onlyBody) {
    if (metric === 'e1rm') return { name: 'Greutate maximă estimată (1RM)', say: 'cât ai putea ridica o singură dată', explain: 'max', unit: 'kg', tol: 0.01, of: (p) => p.e1rm, reps: false, none: 'Se poate estima doar din serii cu greutate și cel mult 12 repetări. Aici nu ai încă.' };
    if (metric === 'vol') return { name: 'Volum', say: 'tot ce ai ridicat într-un antrenament', explain: 'volum', unit: 'kg', tol: 0.01, whole: true, of: (p) => Math.round(p.volume), reps: false, none: 'Volumul are nevoie de greutate. La exercițiile fără greutate urmărește repetările.' };
    if (onlyBody) return { name: info.timed ? 'Secunde' : 'Repetări', say: info.timed ? 'cât ai ținut cel mai mult într-o serie' : 'cele mai multe repetări într-o serie', unit: info.timed ? 's' : 'rep.', tol: 0, whole: true, of: (p) => p.topReps, reps: false, body: true };
    return { name: 'Greutate', say: 'cea mai grea serie din fiecare antrenament', unit: 'kg', tol: 0, of: (p) => p.maxKg, reps: true };
  }
  const UNIT_WORD = { 'rep.': (n) => U.plural(n, 'repetare', 'repetări'), s: (n) => U.plural(n, 'secundă', 'secunde'), kg: (n) => num(n) + ' kg' };
  /* Propoziția de lângă verdict: doar ce arată cifrele, față de un reper de acum aproximativ o lună. */
  function indicatorSay(m, q) {
    if (!q.base) return 'Ai un singur antrenament aici. După următorul vezi cum evoluezi.';
    const abs = `<b>${UNIT_WORD[m.unit](Math.abs(q.d))}</b>`;
    const more = q.d > 0 ? 'mai mult' : 'mai puțin';
    if (m.unit === 'kg' && m.reps) {
      if (q.d) return `Ridici cu ${abs} ${more} decât ${q.ago}.`;
      if (q.dReps) return `Aceeași greutate ca ${q.ago}, cu <b>${U.plural(Math.abs(q.dReps), 'repetare', 'repetări')}</b> ${q.dReps > 0 ? 'în plus' : 'mai puțin'}.`;
      return `La fel ca ${q.ago}.`;
    }
    if (!q.d) return `Aproape la fel ca ${q.ago}.`;
    if (m.explain === 'max') return `Ai putea ridica cu ${abs} ${more} decât ${q.ago}.`;
    if (m.explain === 'volum') return `Ai ridicat în total cu ${abs} ${more} decât ${q.ago}.`;
    return `Faci cu ${abs} ${more} decât ${q.ago}.`;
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
    if (!sel) { card.innerHTML = `<h2 class="card-title">${icon('chart', 18)} Evoluție pe exercițiu</h2><p class="muted text-sm mt-2">Graficul apare după primul antrenament cu serii completate.</p>`; return; }
    const info = exInfo(sel);
    const gyms = St.gymsFor(ws, sel);
    let gymSel = state.ui.progressGym || 'all';
    if (gymSel !== 'all' && !gyms.includes(gymSel)) gymSel = 'all';
    state.ui.progressGym = gymSel;
    // Filtrul de perioadă se numără de azi; "Tot" = tot istoricul (implicit).
    const metric = ['e1rm', 'vol'].includes(state.ui.progressMetric) ? state.ui.progressMetric : 'kg';
    const allSeries = St.progressSeries(ws, sel, gymSel);
    const onlyBody = allSeries.every((p) => !(p.maxKg > 0));
    const m = indicatorOf(metric, info, onlyBody);
    const since = progressRange === 'all' ? null : U.addDays(U.today(), -progressRange);
    const series = since ? allSeries.filter((p) => p.date >= since) : allSeries;
    const rangeLabel = { 30: 'ultimele 30 de zile', 90: 'ultimele 3 luni' }[progressRange];
    const setText = (p) => (p.maxKg > 0 ? `${num(p.maxKg)} kg × ${p.topReps}` : info.timed ? `${p.topReps} s` : U.plural(p.topReps, 'repetare', 'repetări'));
    const show = (v) => (m.body ? UNIT_WORD[m.unit](v) : num(v) + ' kg');
    const points = series.map((p) => ({ p, date: p.date, value: m.of(p), reps: m.reps ? p.topReps : undefined })).filter((x) => x.value > 0).map((x) => Object.assign(x, {
      pr: metric === 'kg' && x.p.isPR,
      label: m.reps ? setText(x.p) : show(x.value),
      tip: [
        metric === 'e1rm' ? `Maximă estimată: ${num(x.value)} kg` : metric === 'vol' ? `În total: ${num(x.value)} kg` : setText(x.p) + (x.p.maxKg > 0 ? (info.timed ? ' s' : ' repetări') : ''),
        metric === 'kg' ? `Repetări în total: ${x.p.totalReps}` : `Cea mai grea serie: ${setText(x.p)}`,
        ...(x.p.gym !== NO_GYM ? ['Sala: ' + x.p.gym] : []),
        ...(x.p.isPR ? ['★ Record'] : []),
      ],
    }));
    const q = St.indicatorSummary(points, m.tol);
    const sum = series.length ? St.progressSummary(series) : null;
    const prs = St.prHistory(ws, sel, gymSel);
    const prCount = prs.filter((p) => p.type !== 'base').length;
    const p = prefsOf(sel);
    const g = D.GROUPS[info.group];

    const options = D.GROUP_ORDER.concat(['__none']).map((k) => {
      const list = exIds.filter((id) => (k === '__none' ? !D.GROUPS[exInfo(id).group] : exInfo(id).group === k)).sort((a, b) => exInfo(a).name.localeCompare(exInfo(b).name, 'ro'));
      return list.length ? `<optgroup label="${k === '__none' ? 'Fără grupă' : D.GROUPS[k].label}">${list.map((id) => `<option value="${esc(id)}" ${id === sel ? 'selected' : ''}>${esc(exInfo(id).name)}</option>`).join('')}</optgroup>` : '';
    }).join('');
    const seg = (label, action, cur, items) => `<div class="seg full" role="group" aria-label="${label}">${items.map(([v, l]) => `<button type="button" class="${v === cur ? 'is-on' : ''}" aria-pressed="${v === cur}" data-action="${action}" data-v="${v}">${l}</button>`).join('')}</div>`;
    const fact = (label, value, sub, cls = '') => `<div class="pc-fact"><dt>${label}</dt><dd class="${cls}">${value}</dd><small>${sub}</small></div>`;
    const verdict = q ? { up: '▲ În creștere', same: '= La fel', down: '▼ În scădere', new: '★ Început' }[q.verdict] : '';

    card.innerHTML = `
      <h2 class="card-title pc-title">${icon('chart', 18)} Evoluție pe exercițiu</h2>
      <div class="pc-bar">
        <div class="pc-ex">
          <span class="pc-fig" style="--c:${g ? g.color : '#8b7cff'}" aria-hidden="true">${V.focusFigure(g ? [info.group] : [], g ? g.color : '#8b7cff')}</span>
          <select class="select" data-role="progress-ex" aria-label="Alege exercițiul">${options}</select>
        </div>
        <div class="pc-range">${seg('Perioada', 'progress-range', progressRange, [[30, '30 de zile'], [90, '3 luni'], ['all', 'Tot']])}</div>
        <div class="pc-metric">${seg('Ce urmărești', 'progress-metric', metric, [['kg', !onlyBody ? 'Greutate' : info.timed ? 'Secunde' : 'Repetări'], ['e1rm', '<span class="pc-long">Greutate maximă</span><span class="pc-short">Maximă</span> estimată'], ['vol', 'Volum']])}</div>
        ${gyms.length > 1 ? `<label class="gym-pick pc-gym ${gymSel !== 'all' ? 'is-on' : ''}">${icon('place', 16)}<select class="select" data-role="progress-gym" aria-label="Sala"><option value="all">Toate sălile</option>${gyms.map((x) => `<option value="${esc(x)}" ${x === gymSel ? 'selected' : ''}>${esc(x === NO_GYM ? 'Fără sală notată' : x)}</option>`).join('')}</select></label>` : ''}
      </div>
      <div class="pc-main">
        <div class="pc-plot">
          <p class="pc-say"><b>${m.name}</b><span>${m.say}</span>${m.explain ? infoBtn(m.explain) : ''}</p>
          ${points.length ? `<div class="chart-box pc-chart"><canvas id="chart-progress" role="img" aria-label="Grafic: ${esc(m.name)} la ${esc(info.name)}, ${U.plural(points.length, 'antrenament', 'antrenamente')}. Ultima valoare: ${esc(points[points.length - 1].label)}"></canvas></div>
          <p class="pc-legend">${points.some((x) => x.pr) ? '<span><i></i>record</span>' : ''}<span>${isMobile() ? 'Atinge graficul' : 'Treci cu mouse-ul peste grafic'} ca să vezi o zi.</span></p>`
          : `<div class="chart-fallback">${series.length ? m.none : `Niciun antrenament cu acest exercițiu în ${rangeLabel}. Alege „3 luni” sau „Tot”.`}</div>`}
        </div>
        ${q ? `<div class="pc-sum">
          <p class="pc-verdict"><span class="verdict ${q.verdict}">${verdict}</span><span>${indicatorSay(m, q)}</span></p>
          <dl class="pc-facts">
            ${fact('Ultima dată', q.last.label, fmtDate(q.last.date))}
            ${q.count > 1 ? fact('Cel mai bun', q.best.label, fmtDate(q.best.date)) + fact('Schimbare', q.total ? U.signed(q.total) + ' ' + m.unit : 'la fel', `din ${fmtDate(q.first.date)}`, q.total > 0 ? 't-up' : q.total < 0 ? 't-down' : '') : ''}
          </dl>
          ${p.goalReps ? goalBarHTML(sel, p, K.goalProgress(ws, sel, p.goalKg, p.goalReps)) : ''}
          <div class="pc-act">
            <button type="button" class="btn btn-sm" data-action="records-open" data-id="${esc(sel)}">${icon('trophy', 14)} Recorduri</button>
            <button type="button" class="btn btn-sm" data-action="opt-open" data-id="${esc(sel)}">${icon('flag', 14)} ${p.goalReps ? 'Schimbă obiectivul' : 'Obiectiv'}</button>
          </div>
        </div>` : ''}
      </div>
      <div class="pc-more fold ${folds.has('ex-records') ? 'is-open' : ''}" id="ex-records">
        ${foldBtn('ex-records', 'Detalii și recorduri la ' + info.name)}
        <div class="fold-keep pc-more-head"><h3 class="pc-h">Detalii și recorduri</h3><span class="pc-count">${U.plural(prCount, 'record', 'recorduri')} · ${U.plural(allSeries.length, 'antrenament', 'antrenamente')}</span></div>
        <div class="pc-cols">
          ${sum ? `<div><h4 class="eyebrow">Cum ai evoluat${rangeLabel ? `, ${rangeLabel}` : ''}</h4>
            <ul class="pc-lines">${sum.lines.map((l) => '<li>' + l + '</li>').join('')}
              <li>Cea mai bună serie: <b>${num(sum.best.maxKg)} kg × ${sum.best.topReps}</b> (${fmtDate(sum.best.date)}).</li>
              <li>Ultima dată ai ridicat în total <b>${num(Math.round(sum.last.volume))} kg</b>, în ${U.plural(sum.last.totalReps, 'repetare', 'repetări')}.</li>
              ${gyms.length > 1 && gymSel === 'all' ? '<li>Ai lucrat în săli diferite, iar aparatele pot fi diferite. Alege o sală ca să compari corect.</li>' : ''}</ul>
            <details class="pc-all"><summary>Toate antrenamentele (${series.length})</summary>
              <table class="mini-table"><thead><tr><th>Data</th><th>Cea mai grea serie</th><th>Repetări</th><th>Total</th></tr></thead><tbody>${series.slice().reverse().map((x) => `<tr><td>${fmtDate(x.date)}</td><td><b>${setText(x)}</b></td><td>${x.totalReps}</td><td>${num(Math.round(x.volume))} kg</td></tr>`).join('')}</tbody></table></details></div>` : ''}
          <div><h4 class="eyebrow">Recorduri la ${esc(shortName(info.name))}</h4>
            <div class="pr-hist-list">${prs.map((x) => {
              const what = x.type === 'base' ? '<span class="badge">primul rezultat</span>'
                : x.type === 'kg' ? `<span class="badge badge-up">+${num(x.delta)} kg</span>`
                  : `<span class="badge badge-up">+${U.plural(x.delta, 'repetare', 'repetări')}</span>`;
              const gymTag = x.gym !== NO_GYM && gyms.length > 1 ? `<span class="badge badge-gym">${esc(x.gym)}</span>` : '';
              return `<div class="pr-hist-row ${x.type === 'base' ? 'is-base' : ''}"><span class="pr-hist-date">${U.fmtDateYear(x.date)}</span><b class="num-font">${num(x.kg)} kg × ${x.reps}</b>${what}${gymTag}</div>`;
            }).join('')}</div></div>
        </div>
      </div>`;
    if (points.length) drawChart('progress', () => C.renderIndicator($('#chart-progress'), points, { label: m.name, unit: m.unit, whole: m.whole }));
  }

  function cmpBadges(r) {
    if (r.status === 'new') return '<span class="badge badge-new">★ Nou</span>';
    const out = [];
    if (r.dKg > 0) out.push(`<span class="badge badge-up">▲ +${num(r.dKg)} kg</span>`);
    if (r.dKg < 0) out.push(`<span class="badge badge-down">▼ −${num(-r.dKg)} kg</span>`);
    if (r.dReps > 0) out.push(`<span class="badge badge-up">▲ +${r.dReps} rep</span>`);
    if (r.dReps < 0) out.push(`<span class="badge badge-down">▼ −${-r.dReps} rep</span>`);
    if (!out.length) out.push('<span class="badge badge-same">= la fel</span>');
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
          <h2 class="card-title">${icon('target', 18)} Față de data trecută</h2>
          <p class="card-sub">Cea mai grea serie la fiecare exercițiu, comparată cu antrenamentul dinainte</p>
          <p class="fold-brief">${esc(tplName(w))}, ${fmtDate(w.date)}: ${[[cnt.up, 'mai bine'], [cnt.same, 'la fel'], [cnt.down, 'mai slab'], [cnt.new, cnt.new === 1 ? 'nou' : 'noi']].filter((x) => x[0]).map((x) => x.join(' ')).join(', ') || 'nimic de comparat'}</p>
        </div>
        ${foldBtn('cmp-card', 'Față de data trecută')}
      </div>
      <select class="select select-sm mb-2" data-role="compare-workout" aria-label="Alege antrenamentul">
        ${sorted.slice().reverse().map((x) => `<option value="${esc(x.id)}" ${x.id === w.id ? 'selected' : ''}>${U.fmtDateLong(x.date)} · ${esc(tplName(x))}</option>`).join('')}
      </select>
      ${rows.length ? `<table class="cmp-table">
        <thead><tr><th>Exercițiu</th><th>Rezultat</th><th style="text-align:right">Diferență</th></tr></thead>
        <tbody>${rows.map(rowHTML).join('')}</tbody>
      </table>` : '<p class="muted text-sm py-4">Antrenamentul nu are serii de comparat.</p>'}
      <div class="cmp-legend">
        <span><i style="background:var(--up)"></i>${cnt.up} mai bine</span>
        <span><i style="background:var(--same)"></i>${cnt.same} la fel</span>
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
        ? `Nicio serie în această perioadă. Ultimul antrenament salvat: <b>${fmtDate(last.date)}</b>. <button type="button" class="link-btn" data-action="donut-range" data-v="0">Vezi tot istoricul</button>`
        : 'Încă nu ai antrenamente salvate — graficul se completează după primul antrenament.';
    } else {
      insight = `Cel mai mult ai lucrat <b>${esc(most.label)}</b> (${Math.round(most.pct * 100)}% din serii).`;
      const unw = dist.unworked.filter((k) => !dist.planned.includes(k));
      if (dist.planned.length) insight += ` <b>Planificat, dar nefăcut:</b> ${dist.planned.map((k) => esc(labelOf(k))).join(', ')}.`;
      if (unw.length && unw.length < dist.items.length) insight += ` <b>Nelucrat:</b> ${unw.map((k) => esc(labelOf(k))).join(', ')}.`;
    }
    const notes = [];
    if (state.draft && draftHasData(state.draft)) notes.push(`${icon('info', 13)} Antrenamentul în lucru (${esc(state.draft.title)}) se numără după ce îl salvezi.`);
    if (dist.unknownSets) notes.push(`${icon('warn', 13)} ${U.plural(dist.unknownSets, 'serie', 'serii')} de la exerciții fără grupă (exercițiu șters sau încă nesincronizat).`);
    const tag = (i) => (i.key === '__none' ? '' : dist.planned.includes(i.key) ? '<em class="lg-tag is-planned" title="Planificat în antrenament, dar fără serii de lucru">sărit</em>' : i.sets === 0 ? '<em class="lg-tag">nelucrat</em>' : '');
    card.innerHTML = `
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('pie', 18)} Grupe musculare lucrate</h2>
          <p class="card-sub">${rangeTxt} · ${U.plural(dist.workouts || 0, 'antrenament', 'antrenamente')} · fără încălzire</p>
          <p class="fold-brief">${most ? `Cel mai mult: ${esc(most.label.toLowerCase())} ${Math.round(most.pct * 100)}%` : 'Nicio serie'} · ${rangeTxt.charAt(0).toLowerCase() + rangeTxt.slice(1).replace(', până azi', '')}</p>
        </div>
        ${foldBtn('donut-card', 'Grupe musculare lucrate')}
        <div class="donut-ctl">
          <div class="seg" role="group" aria-label="Detaliu">
            ${[['groups', 'Pe mușchi'], ['zones', 'Pe zone']].map(([v, l]) => `<button type="button" class="${v === view ? 'is-on' : ''}" aria-pressed="${v === view}" data-action="donut-view" data-v="${v}">${l}</button>`).join('')}
          </div>
          <div class="seg" role="group" aria-label="Perioadă">
            ${[['last', 'Ultimul'], [7, '7 zile'], [30, '30'], [90, '90'], [0, 'Tot']].map(([v, l]) => `<button type="button" class="${v === range ? 'is-on' : ''}" aria-pressed="${v === range}" data-action="donut-range" data-v="${v}">${l}</button>`).join('')}
          </div>
        </div>
      </div>
      <div class="donut-grid">
        <div class="chart-box">${dist.total ? '<canvas id="chart-donut" role="img" aria-label="Câte serii ai făcut pentru fiecare grupă musculară"></canvas>' : '<div class="donut-empty">0<br><small>serii</small></div>'}</div>
        <div class="legend-list ${view === 'groups' ? 'is-dense' : ''}">${dist.items.map((i) => `<div class="legend-item ${i.sets ? '' : 'is-zero'}" title="${esc(i.label)}: ${U.plural(i.sets, 'serie', 'serii')} în ${U.plural(i.sessions, 'antrenament', 'antrenamente')}">
            <span class="legend-dot" style="background:${i.color}"></span><span class="lg-name">${esc(i.label)} ${tag(i)}</span><b class="num-font">${i.sets ? Math.round(i.pct * 100) + '%' : '0'}</b>
            <div class="legend-bar"><span style="width:${(i.pct * 100).toFixed(1)}%;background:${i.color}"></span></div>
          </div>`).join('')}</div>
      </div>
      <div class="info-box">${insight}</div>
      ${notes.length ? `<div class="donut-notes">${notes.map((n) => `<p>${n}</p>`).join('')}</div>` : ''}`;
    if (dist.total && foldShown('donut-card')) drawChart('progress', () => C.renderDonut($('#chart-donut'), dist));
  }

  function renderWeeklyCard() {
    const card = $('#weekly-card');
    if (!card) return;
    const weeks = St.weeklyCounts(state.workouts, 10);
    const active = weeks.filter((w) => w.count > 0).length;
    const goal = state.settings.weekGoal;
    const wg = K.weekGoal(state.workouts, goal, U.today());
    card.innerHTML = `
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('calendar', 18)} Cât de des mergi la sală</h2>
          <p class="card-sub">Antrenamente pe săptămână, în ultimele 10</p>
          <p class="fold-brief">La sală în ${active} din ultimele 10 săptămâni</p>
        </div>
        ${foldBtn('weekly-card', 'Cât de des mergi la sală')}
      </div>
      <div class="chart-box h-[176px]"><canvas id="chart-weekly" role="img" aria-label="Antrenamente pe săptămână"></canvas></div>
      <div class="info-box">Ai fost la sală în <b>${active} din 10</b> săptămâni. Obiectivul tău e <b>${U.plural(goal, 'antrenament', 'antrenamente')}</b> pe săptămână. Barele verzi = săptămânile în care l-ai atins.${wg.best > 1 ? ` Cea mai lungă serie: <b>${U.plural(wg.best, 'săptămână', 'săptămâni')} la rând</b>.` : ''} <button type="button" class="link-btn" data-action="go" data-tab="settings" data-focus="coach-card">Schimbă obiectivul</button></div>`;
    if (foldShown('weekly-card')) drawChart('progress', () => C.renderWeekly($('#chart-weekly'), weeks, goal));
  }

  function prCardInner(prs) {
    const recent = prs.slice(-6).reverse();
    return `
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('trophy', 18)} Recorduri recente</h2>
          <p class="card-sub">Cele mai noi rezultate pe care ți le-ai depășit</p>
          <p class="fold-brief">${recent.length ? `${esc(shortName(exInfo(recent[0].exId).name))} ${U.pair(recent[0].kg, recent[0].reps)}, ${fmtDate(recent[0].date)}` : 'Niciun record încă'}</p>
        </div>
        ${foldBtn('pr-card', 'Recorduri recente')}
        <span class="badge badge-pr">${prs.length} în total</span>
      </div>
      ${recent.length ? `<div class="pr-list">${recent.map((p) => `<div class="pr-item">
          <span class="pr-ico">${icon('trophy', 16)}</span>
          <div class="pr-main">
            <div class="pr-name" title="${esc(exInfo(p.exId).name)}">${esc(shortName(exInfo(p.exId).name))}</div>
            <div class="pr-sub">${fmtDate(p.date)} · ${p.type === 'kg' ? `greutate nouă: +${num(p.delta)} kg` : `+${U.plural(p.delta, 'repetare', 'repetări')} la aceeași greutate`}</div>
          </div>
          <b class="num-font">${U.pair(p.kg, p.reps)}</b>
        </div>`).join('')}</div>` : '<p class="muted text-sm">Primul record apare când depășești primul tău rezultat la un exercițiu.</p>'}`;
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
          <h1 class="h1">Corp</h1>
          <p class="lead">Greutatea, măsurătorile și câte calorii îți trebuie. Se salvează automat.</p>
        </div>
      </div>
      <div class="grid lg:grid-cols-3 gap-4 items-start">
        <div class="${foldCls('profile-card')}${profileDone() ? '' : ' is-open'}" id="profile-card">${profileFormHTML()}</div>
        <div class="body-main lg:col-span-2 flex flex-col gap-4">
          <div class="grid md:grid-cols-2 gap-4 items-start" id="body-metrics">${metricsHTML()}</div>
          <div class="card" id="weight-card"></div>
          <div class="card" id="measure-card"></div>
        </div>
      </div>`;
    renderWeightCard();
    renderMeasureCard();
  }

  /* Pe telefon, datele completate se restrâng într-un rând: greutatea și graficul ajung primele pe ecran. */
  const profileDone = () => !!(state.profile.age && state.profile.height && currentWeight());
  function profileFormHTML() {
    const p = state.profile;
    const w = currentWeight();
    const last = state.weightLog[state.weightLog.length - 1];
    return `
      <div class="card-head"><div><h2 class="card-title">${icon('user', 18)} Datele tale</h2><p class="card-sub">Din ele se calculează caloriile și cât mai ai până la țintă</p>${profileDone() ? `<p class="fold-brief">${p.age} ani · ${num(p.height)} cm · ${num(w)} kg${p.targetWeight ? ' · țintă ' + num(p.targetWeight) + ' kg' : ''}</p>` : ''}</div>${profileDone() ? foldBtn('profile-card', 'Datele tale') : ''}</div>
      <div class="pf-form">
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
      bmiCard = `<div class="card"><div class="card-head"><h2 class="card-title">${icon('scale', 18)} Greutatea față de înălțime</h2></div><p class="muted">Completează înălțimea și greutatea ca să vezi dacă se potrivesc.</p></div>`;
    } else {
      const explain = {
        under: 'Ești sub greutatea recomandată. Ca să crești, mănâncă mai mult decât consumi și pune accent pe proteine.',
        normal: p.goal === 'hipertrofie'
          ? 'Ești în zona sănătoasă și ai loc să adaugi masă musculară: ajută să mănânci puțin mai mult decât consumi.'
          : 'Ești în zona sănătoasă. Menține-te activ și urmărește progresul la sală.',
        over: 'Calculul <b>nu face diferența între mușchi și grăsime</b>. Dacă ridici greu și ai talia subțire, valoarea vine probabil din mușchi.',
        obese: 'Valoare ridicată. Ajută antrenamentul cu greutăți și să mănânci puțin mai puțin decât consumi. Un medic sau un nutriționist te poate ghida.',
      }[b.cat.key];
      bmiCard = `<div class="card">
        <div class="card-head"><div><h2 class="card-title">${icon('scale', 18)} Greutatea față de înălțime ${infoBtn('imc')}</h2><p class="card-sub">Indicele de masă corporală (IMC)</p></div></div>
        <div class="flex flex-wrap items-end gap-3">
          <span class="bmi-value" style="color:${b.cat.color}">${num(b.value, 1)}</span>
          <span class="badge mb-1" style="color:${b.cat.color};background:color-mix(in srgb, ${b.cat.color} 15%, transparent)">${b.cat.label}</span>
        </div>
        <div class="bmi-bar" aria-hidden="true">
          <span class="bmi-seg" style="flex:17.5;background:#60a5fa"></span>
          <span class="bmi-seg" style="flex:32.5;background:#32d6a0"></span>
          <span class="bmi-seg" style="flex:25;background:#fbbf24"></span>
          <span class="bmi-seg" style="flex:25;background:#f87171"></span>
          <span class="bmi-marker" style="left:${(b.pct * 100).toFixed(1)}%" data-v="${num(b.value, 1)}"></span>
        </div>
        <div class="bmi-scale" style="grid-template-columns:17.5fr 32.5fr 25fr 25fr">
          <span>Mică<br>&lt;18,5</span><span>Normal<br>18,5–25</span><span>Peste normal<br>25–30</span><span>Obezitate<br>30+</span>
        </div>
        <div class="info-box">${explain}</div>
      </div>`;
    }

    let calCard;
    if (!cal) {
      calCard = `<div class="card"><div class="card-head"><h2 class="card-title">${icon('flame', 18)} Câte calorii îți trebuie</h2></div><p class="muted">Completează vârsta, înălțimea și greutatea.</p></div>`;
    } else {
      const g = cal.goal;
      const explain = p.goal === 'definire'
        ? `Corpul tău consumă cam <b>${num(cal.maintenance)} kcal</b> pe zi. Ca să slăbești, mănânci puțin sub (≈ ${num(cal.target)} kcal), cu multe proteine, ca să nu pierzi mușchi.`
        : p.goal === 'forta'
          ? `Corpul tău consumă cam <b>${num(cal.maintenance)} kcal</b> pe zi. Un mic plus (≈ ${num(cal.target)} kcal) te ajută să te refaci și să crești în forță.`
          : `Corpul tău consumă cam <b>${num(cal.maintenance)} kcal</b> pe zi. Ca să pui mușchi îi dai puțin în plus (≈ ${num(cal.target)} kcal), fără să pui multă grăsime.`;
      calCard = `<div class="card">
        <div class="card-head"><div><h2 class="card-title">${icon('flame', 18)} Câte calorii îți trebuie ${infoBtn('kcal')}</h2><p class="card-sub">Pe zi, estimat din datele tale</p></div></div>
        <div class="cal-grid">
          <div class="cal-item"><div class="eyebrow">Menținere</div><div class="cal-num">${num(cal.maintenance)}<small>kcal</small></div><div class="text-xs muted">greutatea rămâne la fel</div></div>
          <div class="cal-item is-goal"><div class="eyebrow">${esc(g.label)}</div><div class="cal-num">${num(cal.target)}<small>kcal</small></div><div class="text-xs muted">${cal.delta > 0 ? '+' : '−'}${Math.abs(cal.delta)} kcal față de menținere</div></div>
        </div>
        <div class="grid grid-cols-2 gap-2 mt-2">
          <div class="stat-box"><div class="v">${cal.protein} g</div><div class="l">proteine pe zi (${num(cal.proteinPerKg)} g pe kg)</div></div>
          <div class="stat-box"><div class="v">${num(cal.bmr)}</div><div class="l">kcal arse în repaus</div></div>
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
        <div><h2 class="card-title">${icon('chart', 18)} Greutatea ta</h2><p class="card-sub">${sub}</p></div>
        <div class="w-add">
          <input type="date" class="input input-sm" id="w-date" value="${U.today()}" aria-label="Data cântăririi">
          <input class="input input-sm" id="w-kg" inputmode="decimal" placeholder="kg" aria-label="Greutate în kg">
          <button type="button" class="btn btn-sm btn-primary" data-action="weight-add">${icon('plus', 14)} Adaugă</button>
        </div>
      </div>
      ${log.length ? `<div class="chart-box h-[230px]"><canvas id="chart-weight" role="img" aria-label="Grafic: evoluția greutății corporale"></canvas></div>` : `<div class="empty">${icon('scale', 26)}<p class="mt-2">Nicio cântărire încă.</p></div>`}
      ${targetHTML(log)}
      ${tr ? `<div class="info-box"><span class="badge ${tr.status === 'ok' ? 'badge-up' : 'badge-same'}">${U.signed(tr.perWeek, 2)} kg pe săptămână</span> ${tr.advice}</div>` : ''}
      ${log.length ? `<details class="mt-3"><summary class="text-sm muted cursor-pointer select-none">Toate cântăririle (${log.length})</summary>
        <div class="weight-list mt-2">${log.slice().reverse().map((e) => `<div class="weight-row"><span>${U.fmtDateLong(e.date)}</span><span class="flex items-center gap-2"><b>${num(e.kg)} kg</b><button type="button" class="icon-btn xs danger" data-action="weight-delete" data-date="${e.date}" aria-label="Șterge cântărirea">${icon('x', 12)}</button></span></div>`).join('')}</div>
      </details>` : ''}`;
    if (log.length) drawChart('body', () => C.renderWeight($('#chart-weight'), log, state.profile.targetWeight));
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
    const pace = e.perWeek !== undefined ? ` (${U.signed(e.perWeek, 2)} kg pe săptămână)` : '';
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
        <div><h2 class="card-title">${icon('ruler', 18)} Măsurători corporale</h2><p class="card-sub">În centimetri. Ajunge o dată pe lună, la aceeași oră.</p></div>
        <button type="button" class="btn btn-sm btn-ghost" data-action="measure-edit">${icon('edit', 14)} Editează lista</button>
      </div>
      ${types.length ? `<div class="measure-form">
        <label class="field"><span class="field-label">Data</span><input type="date" class="input input-sm" id="m-date" value="${U.today()}" aria-label="Data măsurătorii"></label>
        ${types.map((t) => `<label class="field"><span class="field-label">${esc(t.label)}</span><span class="num-wrap"><input class="input input-sm" inputmode="decimal" autocomplete="off" data-measure="${esc(t.id)}" placeholder="${last && last.values[t.id] ? num(last.values[t.id]) : '–'}" aria-label="${esc(t.label)} în centimetri"><span class="unit">cm</span></span></label>`).join('')}
        <button type="button" class="btn btn-sm btn-primary" data-action="measure-save">${icon('plus', 14)} Salvează</button>
      </div>` : '<p class="muted text-sm">Lista de măsurători e goală. Adaugă din „Editează lista”.</p>'}
      ${log.length ? `
        <div class="chip-row mt-4">${types.map((t) => `<button type="button" class="chip ${t.id === measureSel ? 'is-on' : ''}" data-action="measure-sel" data-id="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div>
        ${series.length ? `<div class="chart-box h-[210px] mt-3"><canvas id="chart-measure" role="img" aria-label="Grafic: ${esc(sel.label)}"></canvas></div><div class="info-box">${summary}</div>`
          : `<p class="muted text-sm mt-3">Nicio valoare pentru ${esc(sel ? sel.label : '')} încă.</p>`}
        <details class="mt-3"><summary class="text-sm muted cursor-pointer select-none">Toate măsurătorile (${log.length})</summary>
          <div class="weight-list mt-2">${log.slice().reverse().map((e) => `<div class="weight-row"><span>${U.fmtDateLong(e.date)}</span><span class="flex items-center gap-2 text-right"><span class="text-xs">${valuesTxt(e)}</span><button type="button" class="icon-btn xs danger" data-action="measure-delete" data-date="${e.date}" aria-label="Șterge măsurătorile din această zi">${icon('x', 12)}</button></span></div>`).join('')}</div>
        </details>`
        : `<div class="empty py-6">${icon('ruler', 26)}<p class="mt-2">Nicio măsurătoare încă. Completează câmpurile de mai sus și apasă „Salvează”.</p></div>`}`;
    if (series.length) drawChart('body', () => C.renderMeasure($('#chart-measure'), series, sel.label));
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
  /* ---------- Pagina Cont: cine ești + drumul spre fiecare parte din Setări ---------- */
  function renderAccount() {
    const s = state.settings;
    const row = (ico, title, sub, focus) => `<button type="button" class="menu-row" data-action="go" data-tab="settings" data-focus="${focus}"><span class="menu-ico">${icon(ico, 19)}</span><span class="menu-txt"><b>${title}</b><small>${sub}</small></span>${icon('right', 17)}</button>`;
    $('#view-account').innerHTML = `
      <div class="page-head"><div><h1 class="h1">Cont</h1></div></div>
      <div class="acct-grid">
        ${accountCardHTML()}
        <section aria-label="Setări">
          <div class="sect-head"><h2 class="h2">Setări</h2><button type="button" class="sect-link" data-action="go" data-tab="settings">Vezi toate</button></div>
          <div class="card menu">
            ${row('target', 'Obiectiv și ajutor', `${U.plural(s.weekGoal, 'antrenament', 'antrenamente')} pe săptămână · ținta de azi ${s.target ? 'pornită' : 'oprită'}`, 'coach-card')}
            ${row('timer', 'Pauza dintre serii', `${s.restSeconds} s · ${restOn() ? 'pornește singură' : 'o pornești tu'}`, 'timer-card')}
            ${row('dumbbell', 'Antrenamentele tale', U.plural(state.templates.length, 'antrenament', 'antrenamente') + ' pe prima pagină', 'templates-card')}
            ${row('place', 'Săli', state.gyms.length > 1 ? state.gyms.filter((g) => g !== NO_GYM).map(esc).join(', ') : 'Nicio sală notată', 'gyms-card')}
            ${row('list', 'Exercițiile mele', state.customExercises.length ? U.plural(state.customExercises.length, 'exercițiu creat', 'exerciții create') + ' de tine' : 'Niciun exercițiu creat de tine', 'myex-card')}
            ${row('save', 'Datele tale: copie și import', `${U.plural(state.workouts.length, 'antrenament salvat', 'antrenamente salvate')}`, 'data-card')}
            ${row('phone', 'Aplicație pe telefon', PWA.installed ? 'Instalată' : 'Cum se instalează', 'pwa-card')}
          </div>
        </section>
      </div>
      <p class="text-center text-xs muted mt-8">GymLog Pro v${APP_VERSION}</p>`;
  }

  function renderSettings() {
    const el = $('#view-settings');
    const avail = S.isAvailable();
    el.innerHTML = `
      <button type="button" class="session-back back-link" data-action="settings-back">${icon('left', 18)}<span>${{ log: 'Antrenament', history: 'Istoric', progress: 'Progres', body: 'Corp' }[settingsFrom] || 'Cont'}</span></button>
      ${settingsCard ? '' : '<div class="page-head"><div><h1 class="h1">Setări</h1><p class="lead">Obiectiv, antrenamente, pauză, săli și datele tale.</p></div></div>'}
      <div class="settings-grid ${settingsCard ? 'is-one' : 'grid lg:grid-cols-2 gap-4 items-start'}">
        <div class="set-col">
        ${coachCardHTML()}

        <div class="card" id="templates-card">
          <div class="card-head"><div><h2 class="card-title">${icon('dumbbell', 18)} Antrenamentele tale</h2><p class="card-sub">Cele de pe prima pagină, cu exercițiile lor</p></div>
            <button type="button" class="btn btn-sm btn-primary" data-action="tpl-new">${icon('plus', 14)} Adaugă</button></div>
          <div class="flex flex-col gap-2">${state.templates.map((t) => `<div class="tpl-row">
              <span class="dot" style="background:${esc(t.color)}"></span>
              <div class="min-w-0 flex-1"><div class="font-semibold text-sm">${esc(t.name)}</div><div class="text-xs muted">${esc(t.subtitle)} · ${U.plural(t.items.length, 'exercițiu', 'exerciții')}</div></div>
              <button type="button" class="btn btn-sm btn-ghost" data-action="tpl-edit" data-id="${esc(t.id)}">${icon('edit', 14)}<span class="hidden sm:inline">Editează</span></button>
              <button type="button" class="icon-btn danger" data-action="tpl-delete" data-id="${esc(t.id)}" aria-label="Scoate ${esc(t.name)} din listă">${icon('trash', 15)}</button>
            </div>`).join('') || '<p class="muted text-sm">Niciun antrenament în listă.</p>'}</div>
          <button type="button" class="btn btn-sm btn-ghost mt-3" data-action="tpl-restore">${icon('reset', 14)} Readu cele 4 antrenamente inițiale</button>
        </div>

        ${pwaCardHTML()}
        </div>
        <div class="set-col">
        <div class="card" id="timer-card">
          <div class="card-head"><div><h2 class="card-title">${icon('timer', 18)} Pauza dintre serii</h2><p class="card-sub">Un cronometru opțional. Durata întregului antrenament se măsoară separat, singură.</p></div></div>
          <div class="set-row"><div><div class="set-row-title">Pornește singură</div><div class="set-row-sub">După fiecare serie bifată. Dacă o oprești, o pornești tu când vrei.</div></div>
            <label class="switch"><input type="checkbox" data-setting="restAuto" ${restOn() ? 'checked' : ''} aria-label="Pauza pornește singură după o serie bifată"><span></span></label></div>
          <div class="set-row"><div><div class="set-row-title">Cât ține</div><div class="set-row-sub">La încălzire, 60 s. O poți schimba la fiecare exercițiu, din ⋯.</div></div>
            <div class="seg">${[60, 90, 120, 180].map((v) => `<button type="button" class="${state.settings.restSeconds === v ? 'is-on' : ''}" data-action="rest-default" data-v="${v}">${v} s</button>`).join('')}</div></div>
          <div class="set-row"><div><div class="set-row-title">Sunet la final</div><div class="set-row-sub">Trei bipuri scurte și, pe telefon, vibrație.</div></div>
            <div class="flex items-center gap-2"><button type="button" class="btn btn-sm btn-ghost" data-action="test-sound">Testează</button><label class="switch"><input type="checkbox" data-setting="sound" ${state.settings.sound ? 'checked' : ''} aria-label="Sunet la final"><span></span></label></div></div>
        </div>

        <div class="card" id="gyms-card">
          <div class="card-head"><div><h2 class="card-title">${icon('place', 18)} Săli</h2><p class="card-sub">Alegi una când începi antrenamentul și se notează la toate exercițiile</p></div></div>
          <div class="chip-row mb-3">${state.gyms.filter((g) => g !== NO_GYM).map((g) => `<span class="chip">${esc(g)}<button type="button" class="icon-btn xs" data-action="gym-remove" data-gym="${esc(g)}" aria-label="Scoate ${esc(g)} din listă">${icon('x', 11)}</button></span>`).join('') || '<span class="muted text-sm">Nicio sală în listă. Poți nota antrenamentele și fără.</span>'}</div>
          <div class="flex gap-2"><input class="input input-sm" id="gym-new" placeholder="Ex: World Class" autocomplete="off"><button type="button" class="btn btn-sm" data-action="gym-add">${icon('plus', 14)} Adaugă</button></div>
          <div class="info-box">Recordurile țin cont de sală, pentru că 50 kg pe un aparat pot fi mai ușoare decât 50 kg pe altul. Antrenamentele fără o sală notată se compară cu toate.</div>
        </div>

        ${myExercisesCardHTML()}

        <div class="card" id="data-card">
          <div class="card-head"><div><h2 class="card-title">${icon('save', 18)} Datele tale</h2><p class="card-sub">${isAccount() ? 'Salvate pe acest dispozitiv și sincronizate cu contul tău' : avail ? 'Salvate automat pe acest dispozitiv' : 'Browserul nu permite salvarea aici. Salvează-ți o copie.'}</p></div></div>
          <div class="grid grid-cols-3 gap-2 mb-3">
            <div class="stat-box"><div class="v">${state.workouts.length}</div><div class="l">antrenamente</div></div>
            <div class="stat-box"><div class="v">${state.weightLog.length}</div><div class="l">cântăriri</div></div>
            <div class="stat-box"><div class="v">${num(Math.ceil(S.sizeKB()))} KB</div><div class="l">spațiu ocupat</div></div>
          </div>
          <div class="set-row"><div><div class="set-row-title">Salvează o copie</div><div class="set-row-sub">Un fișier cu tot ce ai notat, de păstrat sau de mutat pe alt dispozitiv.</div></div><button type="button" class="btn btn-sm" data-action="export">${icon('download', 15)} Descarcă</button></div>
          <div class="set-row"><div><div class="set-row-title">Încarcă o copie</div><div class="set-row-sub">Un fișier salvat de aici. <b>Înlocuiește</b> datele de acum.</div></div><button type="button" class="btn btn-sm" data-action="import">${icon('upload', 15)} Alege fișierul</button></div>
          <div class="set-row"><div><div class="set-row-title">Tabel cu antrenamentele</div><div class="set-row-sub">Fișier CSV, un rând pe serie: pentru Excel sau pentru aplicația Strong.</div></div><div class="flex gap-2"><button type="button" class="btn btn-sm" data-action="export-csv" data-v="excel">${icon('download', 15)} Excel</button><button type="button" class="btn btn-sm" data-action="export-csv" data-v="strong">Strong</button></div></div>
          <div class="set-row"><div><div class="set-row-title">Adu antrenamente din altă aplicație</div><div class="set-row-sub">Dintr-un fișier CSV. Se <b>adaugă</b> la cele de aici, iar înainte vezi ce s-a recunoscut.</div></div><div class="flex gap-2">${lastImport ? `<button type="button" class="btn btn-sm btn-danger" data-action="csv-undo">Anulează importul</button>` : ''}<button type="button" class="btn btn-sm" data-action="import-csv">${icon('upload', 15)} Alege fișierul</button></div></div>
          <div class="set-row"><div><div class="set-row-title">Încarcă antrenamentele exemplu</div><div class="set-row-sub">${D.REAL_HISTORY_COUNT} antrenamente reale (22 Sept – 20 Nov) și un profil. <b>Înlocuiesc</b> datele de acum.</div></div><button type="button" class="btn btn-sm btn-success" data-action="reset-demo">${icon('reset', 15)} Încarcă</button></div>
          <div class="set-row"><div><div class="set-row-title">Șterge tot</div><div class="set-row-sub">Pornești de la zero, cu cele 4 antrenamente inițiale.</div></div><button type="button" class="btn btn-sm btn-danger" data-action="clear-all">${icon('trash', 15)} Șterge tot</button></div>
        </div>
        </div>
      </div>
      ${settingsCard ? '<button type="button" class="sect-link settings-all" data-action="settings-all">Toate setările</button>' : ''}
      <p class="text-center text-xs muted mt-8">GymLog Pro v${APP_VERSION} · HTML5 + Tailwind CSS + Chart.js + Vanilla JavaScript · Proiect TPI — „Claude AI and web development”</p>`;
    if (settingsCard) $$('.settings-grid .card', el).forEach((c) => { c.hidden = c.id !== settingsCard; });
  }

  function coachCardHTML() {
    const s = state.settings;
    const sw = (k, title, sub) => `<div class="set-row"><div><div class="set-row-title">${title}</div><div class="set-row-sub">${sub}</div></div><label class="switch"><input type="checkbox" data-setting="${k}" ${s[k] ? 'checked' : ''} aria-label="${title}"><span></span></label></div>`;
    const dl = K.deloadAdvice(state.workouts, s, U.today());
    return `<div class="card" id="coach-card">
      <div class="card-head"><div><h2 class="card-title">${icon('target', 18)} Obiectiv și ajutor</h2><p class="card-sub">Ce îți propune aplicația la antrenament</p></div></div>
      ${sw('target', 'Ținta de azi', 'Propune kg și repetări la fiecare exercițiu: întâi crești repetările, apoi greutatea.')}
      ${sw('rir', 'Repetări în rezervă', RIR_Q + ' O notezi la o serie, dacă vrei, iar ținta de data viitoare ține cont de ea.')}
      ${sw('wakeLock', 'Ecranul rămâne aprins', 'Cât ești pe pagina antrenamentului, după prima serie bifată. Consumă puțin mai multă baterie.')}
      <div class="set-row"><div><div class="set-row-title">Obiectiv săptămânal</div><div class="set-row-sub">Câte antrenamente vrei pe săptămână. Cele în plus se numără și ele.</div></div>
        <select class="select select-sm w-auto" data-role="week-goal" aria-label="Antrenamente pe săptămână">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${n === s.weekGoal ? 'selected' : ''}>${n} pe săptămână</option>`).join('')}</select></div>
      <div class="set-row"><div><div class="set-row-title">Câte serii vrei pe grupă</div><div class="set-row-sub">Pe săptămână. Harta mușchilor îți arată dacă ai făcut puțin, potrivit sau mult.</div></div>
        <div class="flex items-center gap-2"><input class="input input-sm num-center w-16" data-role="vol-min" inputmode="numeric" maxlength="2" value="${s.volMin}" aria-label="Minim serii pe săptămână"><span class="muted">–</span><input class="input input-sm num-center w-16" data-role="vol-max" inputmode="numeric" maxlength="2" value="${s.volMax}" aria-label="Maxim serii pe săptămână"></div></div>
      <div class="set-row"><div><div class="set-row-title">Săptămână mai ușoară</div><div class="set-row-sub">${dl.active ? 'Activă până pe ' + fmtDate(dl.until) + '.' : `7 zile cu 10% mai puțină greutate și jumătate din serii, ca să te refaci. ${dl.weeks ? 'Ai ' + U.plural(dl.weeks, 'săptămână', 'săptămâni') + ' la rând cu cel puțin 2 antrenamente.' : ''}`}</div></div>
        <button type="button" class="btn btn-sm" data-action="${dl.active ? 'deload-stop' : 'deload-start'}">${icon('moon', 15)} ${dl.active ? 'Oprește' : 'Începe'}</button></div>
    </div>`;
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
      <div class="card-head"><div><h2 class="card-title">${icon('list', 18)} Exercițiile mele</h2><p class="card-sub">Create de tine, pe lângă cele ${D.EXERCISES.length} din aplicație</p></div></div>
      <div class="flex flex-col gap-2">${list.map((e) => {
        const u = exerciseUsage(e.id);
        const g = D.GROUPS[e.group] || NO_GROUP;
        return `<div class="tpl-row">
          <span class="dot" style="background:${g.color}"></span>
          <div class="min-w-0 flex-1"><div class="font-semibold text-sm truncate">${esc(e.name)}</div>
            <div class="text-xs muted">${esc(g.label)}${e.bodyweight ? ' · fără greutate' : ''} · ${u.inW ? U.plural(u.inW, 'antrenament', 'antrenamente') : 'nefolosit încă'}${u.inT ? ' · pe prima pagină' : ''}</div></div>
          <button type="button" class="btn btn-sm btn-ghost" data-action="cx-edit" data-id="${esc(e.id)}">${icon('edit', 14)}<span class="hidden sm:inline">Editează</span></button>
          <button type="button" class="icon-btn danger" data-action="cx-delete" data-id="${esc(e.id)}" ${u.used ? 'disabled title="E folosit, așa că nu se poate șterge"' : 'title="Șterge exercițiul"'} aria-label="Șterge exercițiul">${icon('trash', 15)}</button>
        </div>`;
      }).join('') || '<p class="muted text-sm">Nu ai creat exerciții. Le poți adăuga în timpul antrenamentului, din „Adaugă exercițiu”.</p>'}</div>
      ${list.length ? '<div class="info-box">După grupă știe aplicația ce mușchi ai lucrat. Dacă o schimbi, se recalculează și istoricul.</div>' : ''}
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
  const UPDATE_KEY = 'gymlog-pro/update';
  function readUpdateMark() { try { return JSON.parse(sessionStorage.getItem(UPDATE_KEY)); } catch (e) { return null; } }
  const PWA = {
    prompt: null,
    offlineReady: false,
    fromFile: location.protocol === 'file:',
    isIOS: /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    installed: (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true,
    init() {
      if (this.fromFile || !('serviceWorker' in navigator) || !window.isSecureContext) return;
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
        .then((reg) => { this.reg = reg; this.lastCheck = Date.now(); })
        .catch((e) => console.warn('[GymLog] Service worker neînregistrat:', e));
      this.watchUpdates();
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
    /* ---- Actualizare automată ----
     * Verificăm la deschidere, la revenirea în aplicație, când revine internetul și la 15 minute.
     * Când service worker-ul a preluat versiunea nouă, pagina se reîncarcă singură, dar numai
     * într-un moment în care nu se pierde nimic (canReload). Altfel mai încercăm la 2 secunde. */
    reg: null, lastCheck: 0, lastTouch: 0, typed: false, waitTimer: null, waitSince: 0,
    watchUpdates() {
      let controlled = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!controlled) { controlled = true; return; }        // prima instalare, nu o actualizare
        this.updateReady();
      });
      ['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach((t) => window.addEventListener(t, () => { this.lastTouch = Date.now(); }, { passive: true, capture: true }));
      // Tabelul de antrenament se salvează la fiecare tastă; celelalte formulare abia la „Salvează”.
      document.addEventListener('input', (e) => { if (!e.target.closest('#ex-list, [data-draft]')) this.typed = true; });
      window.addEventListener('hashchange', () => { this.typed = false; });
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.tryUpdate(); else this.check(); });
      window.addEventListener('online', () => this.check());
      setInterval(() => { if (!document.hidden) this.check(); }, 15 * 60000);
    },
    check() {
      if (!this.reg || this.waitTimer || navigator.onLine === false || Date.now() - this.lastCheck < 60000) return;
      this.lastCheck = Date.now();
      this.reg.update().catch(() => { /* fără internet: încercăm data viitoare */ });
    },
    updateReady() {
      if (this.waitTimer) return;
      this.waitSince = Date.now();
      this.waitTimer = setInterval(() => this.tryUpdate(), 2000);
      this.tryUpdate();
    },
    canReload() {
      if (!S.isAvailable() || this.typed || lastImport || lastSaved || Splash.active) return false;
      if ($('#modal-backdrop') || Hold.phase === 'run' || (Timer.el && Timer.isOpen())) return false;
      if ($('button[data-label]:disabled')) return false;       // logare în curs (ex: fereastra Google)
      if (document.hidden) return true;
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;
      return Date.now() - this.lastTouch > 5000;
    },
    tryUpdate() {
      if (!this.waitTimer) return;
      const last = readUpdateMark();
      const looping = last && Date.now() - last.at < 30000;      // nu reîncărcăm de două ori la rând
      if (!looping && this.canReload()) { this.applyUpdate(); return; }
      if (!this.toastShown && !document.hidden && Date.now() - this.waitSince > 8000) {
        this.toastShown = true;
        toast('Versiunea nouă e gata și se aplică singură când termini. <button type="button" class="link-btn" data-action="reload-app">Aplic-o acum</button>', 'info', 9000);
      }
    },
    applyUpdate() {
      clearInterval(this.waitTimer); this.waitTimer = null;
      S.flush();
      try { sessionStorage.setItem(UPDATE_KEY, JSON.stringify({ from: APP_VERSION, hash: location.hash, y: Math.round(window.scrollY), at: Date.now() })); } catch (e) { /* fără sessionStorage: doar nu refacem poziția */ }
      location.reload();
    },
    /* După reîncărcare: aceeași poziție în pagină și un mesaj scurt cu versiunea. */
    afterUpdate() {
      const m = readUpdateMark();
      if (!m || m.shown) return;
      try { sessionStorage.setItem(UPDATE_KEY, JSON.stringify({ at: m.at, shown: true })); } catch (e) { return; }
      if (Date.now() - m.at > 60000) return;
      if (m.y > 0 && m.hash === location.hash) requestAnimationFrame(() => window.scrollTo(0, m.y));
      if (m.from !== APP_VERSION) toast('Aplicația s-a actualizat la versiunea ' + APP_VERSION + '.', 'success', 4500);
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
      if (PWA.offlineReady) rows.push(ok(`Se <b>actualizează singură</b> când ai internet (acum: v${APP_VERSION})`));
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
      <p class="field-hint mt-3">Datele stau doar pe dispozitivul pe care le notezi. Ca să le muți pe altul: Cont → Datele tale → Salvează o copie.</p>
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
      title: t ? 'Editează: ' + esc(t.name) : 'Antrenament nou în listă',
      size: 'lg',
      body: '<div id="tpl-editor"></div>',
      footer: `<button type="button" class="btn btn-ghost" data-action="modal-close">Anulează</button><button type="button" class="btn btn-primary" data-action="tpl-save">${icon('save', 15)} Salvează</button>`,
    });
    renderTplEditor();
  }
  function renderTplEditor() {
    const t = tplDraft;
    const box = $('#tpl-editor');
    if (!box) return;
    box.innerHTML = `
      <div class="grid sm:grid-cols-2 gap-3">
        <label class="field"><span class="field-label">Nume</span><input class="input" data-tpl="name" value="${esc(t.name)}" placeholder="Ex: Ziua 1, Push Day" autocomplete="off"></label>
        <label class="field"><span class="field-label">Ce lucrezi (apare sub nume)</span><input class="input" data-tpl="subtitle" value="${esc(t.subtitle)}" placeholder="Ex: Piept + Umeri + Triceps" autocomplete="off"></label>
      </div>
      <div class="field mt-3"><span class="field-label">Culoare</span>
        <div class="swatch-row">${D.TEMPLATE_COLORS.map((c) => `<button type="button" class="swatch ${c === t.color ? 'is-on' : ''}" style="background:${c}" data-action="tpl-color" data-color="${c}" aria-label="Culoarea ${c}"></button>`).join('')}</div>
      </div>
      <div class="field mt-4"><span class="field-label">Exerciții (${t.items.length})</span>
        <div class="flex flex-col gap-2">${t.items.map((it, i) => `<div class="tpl-ex-row" data-i="${i}">
            <span class="muted text-sm font-bold">${i + 1}</span>
            <span class="text-sm font-semibold tpl-ex-name" title="${esc(exInfo(it.exId).name)}">${it.ss ? `<span class="ss-chip">${ssLabel(t.items, i)}</span> ` : ''}${esc(shortName(exInfo(it.exId).name))}</span>
            <span class="flex">
              <button type="button" class="icon-btn ${it.ss ? 'is-linked' : ''}" data-action="tpl-ex-link" ${i === t.items.length - 1 && !it.ss ? 'disabled' : ''} title="${it.ss ? 'Superset ' + ssLabel(t.items, i) + ' — apasă ca să-l desfaci' : 'Leagă în superset cu următorul'}" aria-label="${it.ss ? 'Desfă supersetul' : 'Superset cu următorul'}">${icon('link', 15)}</button>
              <button type="button" class="icon-btn" data-action="tpl-ex-move" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Mută sus">${icon('up', 15)}</button>
              <button type="button" class="icon-btn" data-action="tpl-ex-move" data-dir="1" ${i === t.items.length - 1 ? 'disabled' : ''} aria-label="Mută jos">${icon('down', 15)}</button>
              <button type="button" class="icon-btn danger" data-action="tpl-ex-remove" aria-label="Elimină">${icon('trash', 15)}</button>
            </span>
          </div>`).join('') || '<p class="muted text-sm">Niciun exercițiu încă. Adaugă din lista de mai jos.</p>'}</div>
        <div class="flex gap-2 mt-2">
          <select class="select select-sm" id="tpl-add-select" aria-label="Exercițiu de adăugat">${exerciseOptionsHTML()}</select>
          <button type="button" class="btn btn-sm" data-action="tpl-ex-add">${icon('plus', 14)} Adaugă</button>
        </div>
      </div>
      ${t.items.length ? `<details class="tpl-gyms" ${t.items.some((it) => it.gym) ? 'open' : ''}><summary>Săli diferite pe exerciții (opțional)</summary>
        <p class="field-hint">De obicei alegi sala o singură dată, când începi antrenamentul. Alegerile de aici se folosesc doar dacă atunci lași „Fără sală”.</p>
        ${t.items.map((it, i) => `<label class="tpl-gym-row" data-i="${i}"><span>${esc(shortName(exInfo(it.exId).name))}</span>
          <select class="select select-sm" data-tpl="gym" aria-label="Sala pentru ${esc(exInfo(it.exId).name)}">
            <option value="">Automat</option>
            ${state.gyms.concat(it.gym && !state.gyms.includes(it.gym) ? [it.gym] : []).map((g) => `<option value="${esc(g)}" ${it.gym === g ? 'selected' : ''}>${esc(g === NO_GYM ? 'Fără sală' : g)}</option>`).join('')}
          </select></label>`).join('')}</details>` : ''}`;
  }
  function saveTemplate() {
    const t = tplDraft;
    t.name = t.name.trim();
    if (!t.name) { toast('Dă-i un nume antrenamentului.', 'warn'); return; }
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
    toast('„' + esc(t.name) + '” a fost salvat.', 'success');
  }

  /* =====================================================================
   * BUTONUL PLUTITOR „la seria curentă”
   * ---------------------------------------------------------------------
   * Te duce la următoarea serie nebifată (după ultima bifată), la nevoie la
   * finalul antrenamentului. Se poate minimiza într-o etichetă mică pe margine.
   * Apare doar cât ai un antrenament în lucru pe ecran; dispare când scrii
   * (tastatura deschisă) sau când e deschisă o fereastră.
   * Nu stă peste serii. Telefon: un rând lipit deasupra meniului de jos, iar în pauză
   * intră în rândul cronometrului. Calculator: în bara antrenamentului, sus.
   * ===================================================================== */
  const Fab = {
    el: null, press: false, pressEnd: null,
    mount() {
      const el = document.createElement('div');
      el.id = 'fab-root';
      el.className = 'fab-root';
      el.hidden = true;
      document.body.appendChild(el);
      this.el = el;
      document.addEventListener('focusin', () => this.update());
      // Cât ții apăsat (și imediat după) butonul nu are voie să apară: când câmpul pierdea focusul,
      // răsărea sub deget și „fura” atingerea de pe bifa seriei.
      document.addEventListener('pointerdown', () => { clearTimeout(this.pressEnd); this.press = true; }, true);
      ['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => {
        clearTimeout(this.pressEnd);
        this.pressEnd = setTimeout(() => { this.press = false; this.update(); }, 300);
      }, true));
      let raf = 0;
      window.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; this.update(); }); }, { passive: true });
      document.addEventListener('focusout', () => setTimeout(() => this.update(), 0));
    },
    /* Ținta: { kind: 'set', exIdx, key, label } sau { kind: 'finish' } */
    target() {
      const d = state && state.draft;
      if (!d) return null;
      const flat = [];
      // Într-un superset seriile alternează: A1 seria 1, A2 seria 1, A1 seria 2…
      for (let i = 0; i < d.exercises.length;) {
        const run = ssMembers(d.exercises, i);
        const rows = Math.max(...run.map((k) => d.exercises[k].sets.length));
        if (run.length === 1) d.exercises[i].sets.forEach((st, j) => flat.push({ i, j, st, wex: d.exercises[i] }));
        else for (let j = 0; j < rows; j++) run.forEach((k) => { const st = d.exercises[k].sets[j]; if (st) flat.push({ i: k, j, st, wex: d.exercises[k] }); });
        i = run[run.length - 1] + 1;
      }
      let lastDone = -1;
      flat.forEach((f, k) => { if (f.st.done) lastDone = k; });
      let t = flat.slice(lastDone + 1).find((f) => !f.st.done) || flat.find((f) => !f.st.done);
      if (!t) return { kind: 'finish', label: 'Gata — salvează antrenamentul' };
      const set = 'Seria ' + (t.j + 1); const ex = shortName(exInfo(t.wex.exId).name);
      return { kind: 'set', exIdx: t.i, key: t.j, set, ex, label: set + ' · ' + ex };
    },
    visible() {
      if (!this.el || !unlocked || currentTab !== 'log' || !state || !state.draft) return false;
      if (logRoute !== 'session') return false;
      if (document.body.classList.contains('auth-open') || $('#modal-backdrop')) return false;
      const a = document.activeElement;
      if (isMobile() && a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return false;
      // la finalul paginii (cardul de salvare e pe ecran) butonul nu mai e necesar
      const fc = $('#finish-card');
      if (fc) { const r = fc.getBoundingClientRect(); if (r.top < window.innerHeight - 40 && r.bottom > 0) return false; }
      return !!$('#ex-list');
    },
    /* Seria la care ai ajuns are un contur. Se schimbă doar când se schimbă ținta, nu la atingerea unui câmp. */
    markCurrent() {
      const list = $('#ex-list');
      if (!list) return;
      const t = this.target();
      const cell = t && t.kind === 'set' ? $(`[data-ex="${t.exIdx}"] [data-set="${t.key}"]`, list) : null;
      $$('.set-cell.is-current', list).forEach((c) => { if (c !== cell) c.classList.remove('is-current'); });
      if (cell) cell.classList.add('is-current');
    },
    update() {
      if (!this.el) return;
      this.markCurrent();
      const show = this.visible() && !(this.press && this.el.hidden);
      if (this.el.hidden !== !show) this.el.hidden = !show;
      const rest = !!(Timer.el && Timer.isOpen());
      const inTimer = rest && isMobile();
      const host = inTimer ? $('#rt-go') : (!isMobile() && $('#session-go')) || document.body;
      if (this.el.parentNode !== host) host.appendChild(this.el);
      const min = !inTimer && !!(state && state.settings.fabMin);
      document.body.classList.toggle('rt-open', rest);
      const h = rest ? Timer.el.offsetHeight : 0;
      if (rest) document.body.style.setProperty('--rt-h', h + 'px');
      // cât ocupă rândul de jos pe telefon: mesajele scurte stau deasupra lui
      document.body.style.setProperty('--dock', (rest ? h : isMobile() && show && !min ? 52 : 0) + 'px');
      if (!show) return;
      const t = this.target();
      this.el.classList.toggle('is-min', min);
      // redesenez doar dacă s-a schimbat ceva (altfel butonul apăsat ar dispărea între mousedown și click)
      const html = min
        ? `<button type="button" class="fab-tab" data-action="fab-max" aria-label="Arată butonul către seria curentă" title="Arată butonul către seria curentă">${icon(t.kind === 'finish' ? 'flag' : 'down', 16)}</button>`
        : `<div class="fab">
            <button type="button" class="fab-main" data-action="fab-go" aria-label="Mergi la ${esc(t.label)}">
              <span class="fab-ico">${icon(t.kind === 'finish' ? 'flag' : 'down', 17)}</span>
              <span class="fab-txt"><small>${t.kind === 'finish' ? 'Toate seriile sunt bifate' : 'Seria curentă'}</small><b>${t.kind === 'finish' ? '<span>Salvează</span> <span class="ft-ex">antrenamentul</span>' : `<span>${t.set}</span><i class="ft-sep"> · </i><span class="ft-ex">${esc(t.ex)}</span>`}</b></span>
            </button>
            ${restOn() || rest ? '' : `<button type="button" class="fab-min fab-rest" data-action="rest-start" aria-label="Pornește pauza" title="Pornește pauza">${icon('timer', 18)}</button>`}
            <button type="button" class="fab-min" data-action="fab-min" aria-label="Minimizează" title="Minimizează">${icon('x', 13)}</button>
          </div>`;
      if (html !== this.html) { this.html = html; this.el.innerHTML = html; }
    },
    go() {
      const t = this.target();
      if (!t) return;
      this.goTo(t.kind === 'finish' ? '#finish-card' : `#ex-list [data-ex="${t.exIdx}"] [data-set="${t.key}"]`);
    },
    goTo(sel) {
      const el = $(sel);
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
    $$('#toast-root .toast.info').forEach((x) => { if (!$('button', x)) x.remove(); });      // un sfat rămas pe ecran ar acoperi fereastra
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
    while (root.children.length > (isMobile() ? 1 : 3)) root.firstChild.remove();   // pe telefon mesajele ar acoperi câmpurile
    setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 300); }, ms);
  }

  /* =====================================================================
   * EVENIMENTE (delegate pe document)
   * ===================================================================== */
  const ACTIONS = {
    'go': (el) => go(el.dataset.tab, el.dataset.focus),
    'settings-back': () => { if (settingsFrom) history.back(); else go('account'); },
    'settings-all': () => { settingsCard = null; renderSettings(); window.scrollTo({ top: 0, behavior: 'instant' }); },

    /* --- antrenament --- */
    'start-template': (el) => startTemplate(el.dataset.id),
    'goal-edit': openGoalPicker,
    'goal-set': (el) => { setWeekGoal(+el.dataset.v); closeModal(true); if (currentTab === 'log' && logRoute === 'picker') renderLog(); },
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
      if (!c.set.drops) c.set.drops = [];
      c.set.drops.push({ kg: null, reps: null });
      commit();
      rerenderEx(c.exIdx, '[data-set="' + c.key + '"] [data-drop="' + (c.set.drops.length - 1) + '"] [data-field="drop-kg"]');
      if (c.key !== 'w') hintOnce('drop', '<b>Drop-set:</b> scazi greutatea imediat, fără pauză, și continui aceeași serie.');
    },
    'remove-drop': (el) => {
      const c = ctxFrom(el);
      c.set.drops.splice(c.dropIdx, 1);
      commit();
      rerenderEx(c.exIdx);
    },
    'done': toggleDone,
    'target-fill': (el) => {
      const c = ctxFrom(el);
      const t = c && getTarget(c.wex);
      if (!t) return;
      const ref = getRef(c.wex);
      const n = fillFromRef(c.wex, { warmup: ref ? ref.wex.warmup : null, sets: t.sets });
      commit();
      rerenderEx(c.exIdx);
      toast(n ? 'Am pus ținta în căsuțele goale.' : 'Căsuțele au deja valori. Golește-le dacă vrei ținta.', n ? 'success' : 'info');
    },
    'target-back': (el) => {
      const c = ctxFrom(el);
      const ref = c && getRef(c.wex);
      if (!ref) return;
      const n = fillFromRef(c.wex, { warmup: ref.wex.warmup, sets: K.backOff(ref.wex.sets, prefsOf(c.wex.exId).step) });
      commit();
      rerenderEx(c.exIdx);
      toast(n ? 'Am completat valorile de data trecută, cu 10% mai puțin.' : 'Căsuțele au deja valori.', n ? 'success' : 'info', 4200);
    },
    'ex-options': (el) => openExOptions(ctxFrom(el).wex.uid),
    'opt-back': (el) => openExOptions(el.dataset.uid),
    'opt-open': (el) => openExOptions('', el.dataset.id),
    'opt-save': (el) => saveExOptions(el.dataset.uid, el.dataset.id),
    'opt-reset': (el) => { const id = exIdOf(el.dataset.uid, el.dataset.id); delete state.settings.exPrefs[id]; delete state.exerciseRest[id]; afterPrefs('Exercițiul a revenit la setările inițiale.'); },
    'ss-link': (el) => {
      const list = state.draft.exercises;
      const i = list.findIndex((e) => e.uid === el.dataset.uid);
      const j = i + +el.dataset.dir;
      if (i < 0 || !list[j]) return;
      const id = list[i].ss || list[j].ss || newSs();
      const other = list[j].ss && list[j].ss !== id ? list[j].ss : null;
      list.forEach((e, k) => { if (k === i || k === j || (other && e.ss === other)) e.ss = id; });
      fixSupersets(list);
      commit(); closeModal(); rerenderExList();
      toast('Superset: faci exercițiile pe rând, iar pauza vine după ultimul.', 'success');
    },
    'ss-unlink': (el) => {
      const list = state.draft.exercises;
      const w = draftEx(el.dataset.uid);
      if (!w) return;
      const i = list.indexOf(w);
      const after = ssMembers(list, i).filter((k) => k > i);
      delete w.ss;
      if (after.length > 1) { const n = newSs(); after.forEach((k) => { list[k].ss = n; }); }
      fixSupersets(list);
      commit(); closeModal(); rerenderExList();
    },
    'swap-open': (el) => openSwap(el.dataset.uid),
    'swap-pick': (el) => replaceExercise(el.dataset.uid, el.dataset.id),
    'swap-all': (el) => openExercisePicker(el.dataset.uid),
    'warm-open': (el) => openWarmup(el.dataset.uid),
    'warm-apply': (el) => {
      const w = draftEx(el.dataset.uid);
      if (!w || !warmList.length) return;
      const [first, ...rest] = warmList;
      w.warmup = { kg: first.kg, reps: first.reps, bw: false, done: false, drops: rest.map((x) => ({ kg: x.kg, reps: x.reps })) };
      commit(); closeModal(); rerenderEx(state.draft.exercises.indexOf(w));
      toast('Greutățile de încălzire sunt pe rândul „Încălzire”.', 'success');
    },
    'plates-open': (el) => openPlates(el.dataset.uid),
    'plate-toggle': (el) => {
      const v = +el.dataset.v;
      const set = new Set(state.settings.plates);
      if (set.has(v)) set.delete(v); else set.add(v);
      if (!set.size) { toast('Lasă cel puțin un tip de disc.', 'warn'); return; }
      state.settings.plates = Array.from(set).sort((a, b) => b - a);
      el.classList.toggle('is-on', set.has(v));
      commit(); renderPlates();
    },
    'records-open': (el) => openRecords(el.dataset.id, el.dataset.uid),
    'hold-open': (el) => { const c = ctxFrom(el); Hold.open(c.wex.uid, c.key); },
    'hold-toggle': () => Hold.toggle(),
    'tpl-update': (el) => {
      const w = state.workouts.find((x) => x.id === el.dataset.id);
      if (!w) return;
      updateTemplateFrom(w);
      if (lastSaved) lastSaved.tplDiff = false;
      renderLog();
      toast(`„${esc(tplName(w))}” pornește de acum cu exercițiile de azi.`, 'success');
    },
    'tag': (el) => {
      const c = ctxFrom(el);
      const t = el.dataset.tag;
      c.wex.tags = c.wex.tags.includes(t) ? c.wex.tags.filter((x) => x !== t) : c.wex.tags.concat(t);
      el.classList.toggle('is-on');
      commit();
    },
    'note-toggle': (el) => {
      noteOpen = !noteOpen;
      const head = el.closest('.draft-head');
      head.classList.toggle('is-note', noteOpen);
      el.outerHTML = noteToggleHTML(state.draft);
      $('.note-toggle', head).focus({ preventScroll: true });
    },
    'wtag': (el) => {
      const d = state.draft;
      const t = el.dataset.tag;
      d.tags = d.tags.includes(t) ? d.tags.filter((x) => x !== t) : d.tags.concat(t);
      el.classList.toggle('is-on');
      commit();
    },
    'ex-up': (el) => moveFrom(el, -1),
    'ex-down': (el) => moveFrom(el, 1),
    'ex-remove': async (el) => {
      const i = el.dataset.uid ? state.draft.exercises.indexOf(draftEx(el.dataset.uid)) : ctxFrom(el).exIdx;
      const c = { exIdx: i, wex: state.draft.exercises[i] };
      if (!c.wex) return;
      if (el.dataset.uid) closeModal();
      const hasData = isNum(c.wex.warmup.reps) || c.wex.sets.some((s) => isNum(s.kg) || isNum(s.reps));
      if (hasData) {
        const ok = await confirmModal({ title: 'Ștergi exercițiul?', message: `<b>${esc(exInfo(c.wex.exId).name)}</b> are valori completate care se vor pierde.`, confirmText: 'Șterge', danger: true });
        if (!ok) return;
      }
      state.draft.exercises.splice(c.exIdx, 1);
      fixSupersets(state.draft.exercises);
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
      if (exerciseUsage(e.id).used) { toast('Exercițiul e folosit în Istoric sau pe prima pagină, așa că nu îl șterg.', 'warn'); return; }
      const ok = await confirmModal({ title: 'Ștergi exercițiul?', message: `„${esc(e.name)}” nu apare în niciun antrenament.`, confirmText: 'Șterge', danger: true });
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
        folds.add('cmp-card');
        const first = w.exercises.find((e) => St.hasWork(e));
        if (first) { state.ui.progressEx = first.exId; state.ui.progressGym = 'all'; }
      }
      go('progress');
    },

    'deload-start': async () => {
      const until = U.addDays(U.today(), 6);
      const ok = await confirmModal({
        title: 'Începi o săptămână mai ușoară?',
        message: `Până pe <b>${fmtDate(until)}</b>, ținta fiecărui exercițiu scade: 10% mai puțină greutate și jumătate din serii. De obicei se face la 4–6 săptămâni de antrenament constant (în engleză, „deload”). O poți opri oricând.`,
        confirmText: 'Începe',
      });
      if (!ok) return;
      state.settings.deloadUntil = until;
      clearCaches(); commit(); render();
      toast('Săptămâna mai ușoară a început.', 'success');
    },
    'deload-stop': () => { state.settings.deloadUntil = U.addDays(U.today(), -1); clearCaches(); commit(); render(); toast('Ținta revine la normal.', 'success'); },

    /* --- cronometru --- */
    'timer-preset': (el) => { ensureAudio(); Timer.start(+el.dataset.sec); Timer.more(false); },
    'timer-more': () => Timer.more(!Timer.el.classList.contains('is-more')),
    'timer-toggle': () => { ensureAudio(); Timer.toggle(); },
    'timer-reset': () => Timer.reset(),
    'timer-add': () => Timer.add(15),
    'timer-close': () => Timer.close(),
    'explain': (el) => { const [title, main, more] = EXPLAIN[el.dataset.k]; openModal({ title, size: 'sm', body: `<p class="ex-say">${main}</p><p class="ex-more-say">${more}</p>`, footer: '<button type="button" class="btn btn-primary" data-action="modal-close">Am înțeles</button>' }); },
    'rest-start': () => {
      const t = Fab.target();
      const w = t && t.kind === 'set' ? state.draft.exercises[t.exIdx] : null;
      ensureAudio(); Timer.start(w ? restFor(w.exId) : state.settings.restSeconds, w ? exInfo(w.exId).name : '');
    },
    'rest-auto-off': () => {
      state.settings.restAuto = false; commit(); Timer.close();
      toast('Pauza nu mai pornește singură. O pornești tu din butonul cu cronometru. <button type="button" class="link-btn" data-action="rest-auto-on">Repune</button>', 'info', 7000);
    },
    'rest-auto-on': () => { delete state.settings.restAuto; commit(); Fab.update(); $$('#toast-root .toast').forEach((x) => x.remove()); toast('Pauza pornește din nou după fiecare serie bifată.', 'success'); },
    'total-open': () => openTotal(),
    'total-now': () => setTotalStart(Date.now()),
    'total-save': () => {
      const t = total(state.draft); const m = /^(\d{1,2}):(\d{2})$/.exec(($('#total-start') || {}).value || '');
      if (!t || !m) { toast('Alege ora la care ai început.', 'warn'); return; }
      const x = new Date(t.t0); x.setHours(+m[1], +m[2], 0, 0);
      if (+m[1] === new Date(t.t0).getHours() && +m[2] === new Date(t.t0).getMinutes()) { closeModal(true); return; }
      if (x > Date.now()) { toast('Ora aleasă nu a venit încă.', 'warn'); return; }
      setTotalStart(+x);
    },

    /* --- istoric --- */
    'cal-day': (el) => jumpToWorkout(el.dataset.id),
    'cal-nav': (el) => {
      const [y, m] = calMonth.split('-').map(Number);
      const d = new Date(y, m - 1 + +el.dataset.dir, 1);
      calMonth = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
      $('#cal-wrap').innerHTML = calendarHTML();
    },
    'history-filter': (el) => { state.ui.historyFilter = el.dataset.v; histLimit = HIST_PAGE; commit(); renderHistory(); },
    'history-more': () => { histLimit += HIST_PAGE; renderHistory(); },
    'history-edit': (el) => editWorkout(el.dataset.id),
    'history-dup': (el) => duplicateWorkout(el.dataset.id),
    'history-delete': (el) => deleteWorkout(el.dataset.id),

    /* --- progres --- */
    'progress-range': (el) => { progressRange = el.dataset.v === 'all' ? 'all' : +el.dataset.v; renderProgressChartCard(); },
    'progress-metric': (el) => { state.ui.progressMetric = el.dataset.v; commit(); renderProgressChartCard(); },
    'fold': (el) => toggleFold(el.dataset.id),
    'muscle-view': (el) => { state.ui.muscleView = el.dataset.v; commit(); renderMuscleCard(); },
    'vol-week': (el) => { volWeek = U.addDays(volWeek, 7 * +el.dataset.dir); renderMuscleCard(); },
    'share-workout': (el) => openShare(el.dataset.id),
    'share-send': () => shareNow(),
    'share-save': () => { if (shareFile) downloadBlob(shareFile, shareFile.name); },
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
    'export': () => { const f = S.exportJSON(state); toast('Copia a fost descărcată: ' + esc(f), 'success'); },
    'export-csv': (el) => {
      if (!state.workouts.length) { toast('Nu ai antrenamente de exportat.', 'warn'); return; }
      const strong = el.dataset.v === 'strong';
      const text = strong ? K.exportStrongCSV(state.workouts, exInfo, tplName) : K.exportCSV(state.workouts, exInfo, tplName);
      const name = `gymlog-${strong ? 'strong-' : ''}${U.today()}.csv`;
      downloadBlob(new Blob([text], { type: 'text/csv;charset=utf-8' }), name);
      toast('Fișier descărcat: ' + name, 'success');
    },
    'import-csv': () => { const inp = $('#csv-file'); inp.value = ''; inp.click(); },
    'csv-unit': (el) => { csvDraft.unit = el.dataset.v; renderCsvPreview(); },
    'csv-apply': () => applyCsv(),
    'csv-undo': async () => {
      const ids = lastImport;
      if (!ids) return;
      const ok = await confirmModal({ title: 'Anulezi importul CSV?', message: `Se scot cele ${U.plural(ids.workouts.length, 'antrenament adăugat', 'antrenamente adăugate')} la ultimul import. Restul rămâne neschimbat.`, confirmText: 'Scoate-le', danger: true });
      if (!ok) return;
      state.workouts = state.workouts.filter((w) => !ids.workouts.includes(w.id));
      state.customExercises = state.customExercises.filter((e) => !ids.exercises.includes(e.id) || exerciseUsage(e.id).used);
      lastImport = null; clearCaches(); commit(); render();
      toast('Importul a fost anulat.', 'success');
    },
    'import': () => { const inp = $('#import-file'); inp.value = ''; inp.click(); },
    'reset-demo': async () => {
      const ok = await confirmModal({
        title: 'Încarci antrenamentele exemplu?',
        message: `Istoricul actual ${isAccount() ? '<b>din contul tău (pe toate dispozitivele)</b> ' : ''}va fi înlocuit cu cele <b>${D.REAL_HISTORY_COUNT} antrenamente reale</b> (22 Sept – 20 Nov) și cu un profil de exemplu. Dacă vrei să păstrezi ce ai acum, salvează întâi o copie.`,
        confirmText: 'Da, încarcă exemplul',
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
        message: `Se șterg <b>toate antrenamentele, cântăririle, măsurătorile și profilul</b>${isAccount() ? ' <b>din contul tău, pe toate dispozitivele</b>' : ''}. Rămân doar cele 4 antrenamente inițiale. Nu se poate anula, decât dintr-o copie salvată înainte.`,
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
      toast('Pauza dintre serii: ' + el.dataset.v + ' de secunde.', 'success');
    },
    'test-sound': () => {
      ensureAudio();
      const prev = state.settings.sound;
      state.settings.sound = true;
      beep();
      state.settings.sound = prev;
    },
    'pwa-install': () => PWA.install(),
    'reload-app': () => PWA.applyUpdate(),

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
      const ok = await confirmModal({ title: 'Îl scoți din listă?', message: `<b>${esc(t.name)}</b> dispare de pe prima pagină. Antrenamentele deja făcute rămân în Istoric.`, confirmText: 'Șterge', danger: true });
      if (!ok) return;
      state.templates = state.templates.filter((x) => x.id !== t.id);
      commit();
      renderSettings();
    },
    'tpl-restore': async () => {
      const ok = await confirmModal({ title: 'Readuci antrenamentele inițiale?', message: 'Cele 4 (Chest, Leg, Brațe + Umeri + Abd, Back) revin la exercițiile de la început. Cele create de tine rămân.', confirmText: 'Readu-le' });
      if (!ok) return;
      const defs = D.defaultTemplates();
      const custom = state.templates.filter((t) => !defs.some((d) => d.id === t.id));
      state.templates = defs.concat(custom);
      commit();
      renderSettings();
      toast('Cele 4 antrenamente inițiale sunt la loc.', 'success');
    },
    'tpl-color': (el) => { tplDraft.color = el.dataset.color; renderTplEditor(); },
    'tpl-ex-add': () => { tplDraft.items.push({ exId: $('#tpl-add-select').value, gym: null }); renderTplEditor(); },
    'tpl-ex-remove': (el) => { tplDraft.items.splice(+el.closest('[data-i]').dataset.i, 1); fixSupersets(tplDraft.items); renderTplEditor(); },
    'tpl-ex-link': (el) => {
      const it = tplDraft.items; const i = +el.closest('[data-i]').dataset.i;
      if (it[i].ss) { const id = it[i].ss; it.forEach((x) => { if (x.ss === id) delete x.ss; }); }
      else if (it[i + 1]) { const id = it[i + 1].ss || newSs(); it[i].ss = id; it[i + 1].ss = id; }
      fixSupersets(it); renderTplEditor();
    },
    'tpl-ex-move': (el) => {
      const i = +el.closest('[data-i]').dataset.i;
      const j = i + +el.dataset.dir;
      const it = tplDraft.items;
      [it[i], it[j]] = [it[j], it[i]];
      fixSupersets(it);
      renderTplEditor();
    },
    'tpl-save': () => saveTemplate(),
    'gym-add': () => { const v = createGym($('#gym-new').value); if (v) { renderSettings(); toast('Sala „' + esc(v) + '” a fost adăugată.', 'success'); } },
    'gym-remove': (el) => {
      const g = el.dataset.gym;
      state.gyms = state.gyms.filter((x) => x !== g);
      if (pickedGym === g) pickedGym = undefined;
      commit(); renderSettings();
      toast(`„${esc(g)}” nu mai apare la alegere. Antrenamentele deja salvate își păstrează sala.`, 'info', 4200);
    },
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

  /* Din card (calculator) sau din ⋯ (telefon): fereastra rămâne deschisă, ca să poți muta mai multe locuri. */
  function moveFrom(el, dir) {
    const uid = el.dataset.uid;
    const i = uid ? state.draft.exercises.indexOf(draftEx(uid)) : ctxFrom(el).exIdx;
    moveExercise(i, dir);
    if (!uid) return;
    openExOptions(uid);
    const card = $(`#ex-list [data-ex="${i + dir}"]`);
    if (card) card.scrollIntoView({ block: 'center', behavior: 'instant' });
    const again = $(`.opt-item[data-action="${dir < 0 ? 'ex-up' : 'ex-down'}"]`);
    if (again && !again.disabled) again.focus();
  }
  function moveExercise(i, dir) {
    const arr = state.draft.exercises;
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    fixSupersets(arr);
    commit();
    rerenderExList();
  }

  function afterDataReplace(msg) {
    lastSaved = null;
    lastImport = null;
    volWeek = null;
    pickedGym = undefined;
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
      if (u && u !== session.username) { session.username = u; S.setSession(session); renderAcctTab(); refreshAccountCard(); }
    },
  };
  let authUnwatch = null;

  /* Blochează aplicația: golește ecranele (datele nu rămân în pagină) și o face inertă. */
  function lockApp() {
    unlocked = false;
    pickedGym = undefined;
    Sync.stop();
    Timer.close();
    if (modalResolve || $('#modal-backdrop')) closeModal(false);
    if (slideEnd) slideEnd();
    fresh.clear();
    chartQueue.length = 0;
    $$('.view').forEach((v) => { v.innerHTML = ''; v.classList.remove('is-active'); });
    currentTab = null;
    shownRoute = null;
    lastSaved = null;
    Fab.update();
  }
  function unlockApp() {
    unlocked = true;
    document.body.classList.remove('booting');
    renderAcctTab();
    setSaveStatus(S.isAvailable() ? 'saved' : 'off');
    onRoute();
    PWA.afterUpdate();
    Splash.ready();
  }
  function setInert(on) {
    ['.topbar', '#main', '#rest-timer', '#fab-root'].forEach((sel) => { const el = $(sel); if (el) el.inert = on; });
  }

  /* Încarcă datele spațiului (invitat / cont) și deschide aplicația. */
  function openSpace(newSession) {
    session = newSession;
    state = S.load(isAccount() ? session.uid : 'guest').state;
    lastSaved = null;
    lastImport = null;
    volWeek = null;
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
    if (Splash.active) { Splash.say(`Salut, ${session.username}!`); openSpace(session); return; }   // salutul intră în animația de pornire
    showGreeting(session.username, () => {
      if (location.hash.split('/')[0] !== '#antrenament') history.replaceState(null, '', '#antrenament');
      openSpace(session);
    });
  }

  /* ---------- Animația de pornire (desenul e în index.html, mișcarea în style.css) ----------
   * Rulează doar când aplicația pornește de la zero. Aici se decide când pleacă: după ce s-a terminat
   * ȘI aplicația e gata în spate. La final, logo-ul zboară la locul lui (antet sau ecranul de logare).
   * O atingere o sare. */
  const Splash = {
    el: null, isReady: false, hurry: false, formed: false, going: false, text: '',
    init() {
      this.el = $('#splash');
      if (!this.el) return;
      this.el.addEventListener('pointerdown', () => { this.hurry = true; if (this.isReady) this.leave(); });
      setTimeout(() => this.leave(), 5500);        // cont verificat greu (rețea slabă): nu ținem utilizatorul pe loc
    },
    get active() { return !!this.el && !this.going; },
    say(text) { this.text = text; },
    ready() {
      if (!this.el || this.isReady) return;
      this.isReady = true;
      if (this.hurry) { this.leave(); return; }
      const word = $('.sp-word', this.el);
      const run = word.getAnimations ? word.getAnimations()[0] : null;
      Promise.resolve(run && run.finished).catch(() => {}).then(() => {
        if (!this.active) return;
        this.formed = true;
        const say = $('.sp-say', this.el);
        say.textContent = this.text;
        say.classList.toggle('is-on', !!this.text);
        setTimeout(() => this.leave(), this.text ? 850 : calmMotion.matches ? 450 : 240);
      });
    },
    leave() {
      if (!this.active) return;
      this.going = true;
      const el = this.el;
      el.classList.add('is-leaving');
      const done = () => { if (!this.el) return; this.el = null; el.remove(); document.body.classList.remove('splash-fly'); };
      const brand = $(unlocked ? '.topbar .brand' : '.auth-screen .auth-brand');
      if (!el.animate || calmMotion.matches || !this.formed || !brand) {
        if (!el.animate) { done(); return; }
        el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).onfinish = done;
      } else {
        const o = { duration: 460, easing: 'cubic-bezier(0.6, 0, 0.15, 1)', fill: 'forwards' };
        const tile = $('.sp-tile', el); const word = $('.sp-word', el);
        const mark = $('.brand-mark', brand).getBoundingClientRect(); const name = $('.brand-name', brand);
        const a = tile.getBoundingClientRect(); const w = word.getBoundingClientRect(); const n = name.getBoundingClientRect();
        // o copie a logo-ului, în pixeli de ecran (originalul stă într-o scenă scalată)
        const fly = tile.cloneNode(true);
        fly.className = 'sp-fly';
        Object.assign(fly.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px', borderRadius: a.width * 0.31 + 'px' });
        el.appendChild(fly);
        $('.sp-stage', el).style.visibility = 'hidden';
        const k = parseFloat(getComputedStyle(name).fontSize) / parseFloat(getComputedStyle(word).fontSize);
        document.body.classList.add('splash-fly');
        fly.animate([{ transform: 'none' }, { transform: `translate(${mark.left - a.left}px, ${mark.top - a.top}px) scale(${mark.width / a.width})` }], { duration: 340, easing: o.easing, fill: 'forwards' });
        word.animate([{ transform: 'none' }, { transform: `translate(${n.left - w.left}px, ${n.top + n.height / 2 - w.top - w.height / 2}px) scale(${k})` }], o);
        $('.sp-say', el).animate([{ opacity: 0 }], { duration: 120, fill: 'forwards' });
        $('.sp-bg', el).animate([{ opacity: 1 }, { opacity: 0 }], o).onfinish = done;
      }
      setTimeout(done, 1200);                      // siguranță: pagină ascunsă, animații oprite
    },
  };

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

  /* ---------- Iconița „Cont” din bara de navigare: inițiala contului sau silueta de invitat ---------- */
  const GUEST_SVG = '<svg class="ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="9.8" r="3"/><path d="M6.2 19.3c1-2.7 3.1-4 5.8-4s4.8 1.3 5.8 4"/></svg>';
  const accountInitial = () => (session.username || session.email || session.name || 'C').charAt(0).toUpperCase();
  function renderAcctTab() {
    const tab = $('#acct-tab');
    if (!tab) return;
    const acc = isAccount();
    $('#tab-ava').innerHTML = acc ? `<b>${esc(accountInitial())}</b>` : GUEST_SVG;
    tab.title = acc ? 'Conectat ca ' + (session.username ? '@' + session.username : session.email || session.name || '') : 'Folosești aplicația ca invitat';
  }
  function refreshAccountCard() {
    const card = $('#account-card');
    if (card && currentTab === 'account') card.outerHTML = accountCardHTML();
  }

  /* ---------- Cardul de cont (pagina Cont) ---------- */
  function accountCardHTML() {
    if (!isAccount()) {
      const can = Sync.available();
      return `<div class="card" id="account-card">
        <div class="acct-head"><span class="acct-avatar">${icon('user', 26)}</span><div class="min-w-0"><h2 class="acct-who">Invitat</h2><p class="card-sub" id="save-line">${saveLabel}</p></div></div>
        <p class="acct-note">Datele stau doar pe acest dispozitiv. Cu un cont le ai pe telefon și pe laptop, sincronizate automat, și merg în continuare fără internet.</p>
        ${can ? `<button type="button" class="btn btn-primary w-full mt-4" data-action="auth-open">${icon('login', 16)} Intră în cont / Creează cont</button>`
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
      <div class="acct-head"><span class="acct-avatar">${esc(accountInitial())}</span><div class="min-w-0"><h2 class="acct-who">${esc(session.username ? '@' + session.username : session.name || 'Contul meu')}</h2><p class="card-sub acct-mail">${esc(session.email || '')}</p></div></div>
      <div class="flex items-center gap-2 text-sm mt-4" id="sync-line">${stTxt}</div>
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
        <p class="auth-lead">${authData.mandatory ? 'Contul tău nu are încă un username. ' : ''}E unic, apare în aplicație și îl poți schimba oricând din Cont.</p>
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
        <p class="field-hint text-center mt-2">Ca invitat, datele stau doar pe acest dispozitiv. Îți poți face cont oricând din pagina Cont.</p>` : ''}`;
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
    if (authView !== 'checking') Splash.ready();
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
    renderAcctTab();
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
      if (field === 'bw' || field === 'rest' || field === 'rir') return; // tratate la "change"
      touchDraft();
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

    if (t.id === 'warm-kg') { renderWarmup(); return; }
    if (t.id === 'plates-kg') { renderPlates(); return; }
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
    if (t.id === 'csv-file') { handleCsv(t.files[0]); return; }
    if (t.dataset.csvGroup) { const ex = csvDraft && csvDraft.res.newExercises.find((x) => x.id === t.dataset.csvGroup); if (ex) { csvDraft.groups[ex.id] = t.value; updateCsvButton(); } return; }
    if (t.dataset.role === 'week-goal') { setWeekGoal(+t.value); return; }
    if (t.dataset.role === 'vol-min' || t.dataset.role === 'vol-max') {
      const lo = U.parseNum($('[data-role="vol-min"]').value); const hi = U.parseNum($('[data-role="vol-max"]').value);
      if (!(Number.isInteger(lo) && Number.isInteger(hi) && lo >= 1 && hi <= 60 && lo < hi && lo <= 40)) { toast('Se scrie ca 12–20: întâi numărul mai mic, apoi cel mai mare.', 'warn'); return; }
      state.settings.volMin = lo; state.settings.volMax = hi; commit(); toast(`Ținta: ${lo}–${hi} serii pe grupă, pe săptămână.`, 'success'); return;
    }

    if (t.dataset.role === 'next-gym' || (t.dataset.role === 'session-gym' && state.draft)) {
      const set = t.dataset.role === 'next-gym' ? setNextGym : setSessionGym;
      if (t.value === '__new') { t.value = (set === setNextGym ? nextGym() : state.draft.gym) || ''; addGymPrompt(set); } else set(t.value);
      return;
    }
    if (t.dataset.field === 'rest' && state.draft) {
      const c = ctxFrom(t);
      state.exerciseRest[c.wex.exId] = +t.value;
      commit();
      toast(`Pauza la ${esc(exInfo(c.wex.exId).name)}: ${t.value} s. O țin minte și data viitoare.`, 'success');
      return;
    }
    if (t.dataset.field === 'rir' && state.draft) {
      const c = ctxFrom(t);
      if (t.value === '') delete c.set.rir; else c.set.rir = +t.value;
      const box = t.closest('.rir');
      box.classList.toggle('is-set', t.value !== '');
      box.classList.toggle('is-fail', t.value === '0');
      $('.rir-txt', box).textContent = rirText(c.set.rir);
      t.blur();
      commit();
      return;
    }
    if (t.id === 'op-gym') {
      if (t.value !== '__new') return;
      const uid = t.dataset.uid;
      addGymPrompt((name) => { const w = draftEx(uid); if (!w) return; w.gym = name; clearCaches(); commit(); rerenderExList(); toast(`Doar acest exercițiu e notat la <b>${esc(name)}</b>.`, 'success'); });
      return;
    }
    if (t.id === 'plates-bar') { platesBar = +t.value; if (platesKeep) { state.settings.bar = platesBar; commit(); } renderPlates(); return; }
    if (t.dataset.field === 'bw' && state.draft) {
      const c = ctxFrom(t);
      c.set.bw = t.checked;
      if (t.checked) c.set.kg = 0;
      commit();
      rerenderEx(c.exIdx, '[data-set="w"] [data-field="reps"]');
      return;
    }
    if (t.dataset.draft === 'date' && state.draft) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(t.value)) { state.draft.date = t.value; clearCaches(); commit(); $('[data-draft-day]').textContent = dayText(t.value); refreshBar(); rerenderExList(); }
      return;
    }
    if (t.dataset.role === 'progress-ex') { state.ui.progressEx = t.value; state.ui.progressGym = 'all'; commit(); renderProgressChartCard(); return; }
    if (t.dataset.role === 'progress-gym') { state.ui.progressGym = t.value; commit(); renderProgressChartCard(); return; }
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
    if (t.dataset.setting === 'restAuto') { if (t.checked) delete state.settings.restAuto; else state.settings.restAuto = false; commit(); return; }
    if (['sound', 'target', 'rir', 'wakeLock'].includes(t.dataset.setting)) { state.settings[t.dataset.setting] = t.checked; commit(); return; }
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
        title: 'Încarci copia?',
        message: `Fișierul <b>${esc(file.name)}</b> conține <b>${U.plural(imported.workouts.length, 'antrenament', 'antrenamente')}</b> și ${U.plural(imported.weightLog.length, 'cântărire', 'cântăriri')}. Datele actuale (${U.plural(state.workouts.length, 'antrenament', 'antrenamente')}) vor fi înlocuite.`,
        confirmText: 'Încarcă',
      });
      if (!ok) return;
      state = imported;
      afterDataReplace('Copia a fost încărcată.');
    } catch (err) {
      toast('Fișierul nu a putut fi încărcat: ' + esc(err.message), 'error', 5000);
    }
  }

  /* ---------- Import CSV (Strong și formate asemănătoare): întâi previzualizare, apoi adăugare ---------- */
  function downloadBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  let csvDraft = null;
  let lastImport = null;         // ID-urile adăugate la ultimul import (pentru „Anulează importul”)
  async function handleCsv(file) {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { toast('Fișierul e prea mare (maxim 15 MB).', 'error'); return; }
    let text;
    try { text = await file.text(); } catch (e) { toast('Fișierul nu a putut fi citit.', 'error'); return; }
    csvDraft = { name: file.name, text, unit: 'kg', groups: {}, res: null };
    const r = K.importCSV(text, { all: allExercises(), unit: 'kg' });
    if (!r.ok) { csvDraft = null; toast('Import eșuat: ' + esc(r.error), 'error', 6000); return; }
    openModal({ title: 'Antrenamente din altă aplicație', size: 'lg', body: '<div id="csv-out"></div>', footer: '<button type="button" class="btn btn-ghost" data-action="modal-close">Anulează</button><button type="button" class="btn btn-primary" id="csv-apply" data-action="csv-apply">Adaugă</button>' });
    renderCsvPreview();
  }
  const csvFresh = () => { const have = new Set(state.workouts.map((w) => w.id)); return csvDraft.res.workouts.filter((w) => !have.has(w.id)); };
  function updateCsvButton() {
    const fresh = csvFresh();
    const miss = csvDraft.res.newExercises.filter((e) => !(csvDraft.groups[e.id] || e.group)).length;
    const b = $('#csv-apply');
    if (!b) return;
    b.disabled = !fresh.length || miss > 0;
    b.textContent = !fresh.length ? 'Nimic de adăugat' : miss ? `Alege grupa la ${U.plural(miss, 'exercițiu', 'exerciții')}` : `Adaugă ${U.plural(fresh.length, 'antrenament', 'antrenamente')}`;
  }
  function renderCsvPreview() {
    const c = csvDraft;
    const out = $('#csv-out');
    if (!c || !out) return;
    c.res = K.importCSV(c.text, { all: allExercises(), unit: c.unit });
    const r = c.res; const fresh = csvFresh();
    const dates = r.workouts.map((w) => w.date).sort();
    const known = new Set(); r.workouts.forEach((w) => w.exercises.forEach((e) => { if (!r.newExercises.some((x) => x.id === e.exId)) known.add(e.exId); }));
    const dup = r.workouts.length - fresh.length;
    out.innerHTML = `<p class="mb-3"><b>${esc(c.name)}</b>: ${U.plural(r.workouts.length, 'antrenament', 'antrenamente')}, ${U.plural(r.sets, 'serie', 'serii')}, ${U.fmtDateYear(dates[0])} – ${U.fmtDateYear(dates[dates.length - 1])}.</p>
      ${r.needsUnit ? `<div class="set-row"><div><div class="set-row-title">Unitatea de greutate</div><div class="set-row-sub">Fișierul nu o precizează. Alege-o pe cea din aplicația veche.</div></div><div class="seg">${[['kg', 'kg'], ['lb', 'lire (lb)']].map(([v, l]) => `<button type="button" class="${c.unit === v ? 'is-on' : ''}" data-action="csv-unit" data-v="${v}">${l}</button>`).join('')}</div></div>` : ''}
      ${known.size ? `<div class="info-box"><b>${U.plural(known.size, 'exercițiu recunoscut', 'exerciții recunoscute')}:</b> ${Array.from(known).slice(0, 30).map((id) => esc(shortName(exInfo(id).name))).join(', ')}${known.size > 30 ? '…' : ''}</div>` : ''}
      ${r.newExercises.length ? `<div class="mt-4"><div class="set-row-title mb-2">${U.plural(r.newExercises.length, 'exercițiu nou', 'exerciții noi')} — verifică grupa</div><div class="flex flex-col gap-2">${r.newExercises.map((e) => `<div class="csv-ex"><span class="text-sm font-semibold truncate">${esc(e.name)}</span><select class="select select-sm" data-csv-group="${esc(e.id)}" aria-label="Grupa pentru ${esc(e.name)}">${groupOptionsHTML(c.groups[e.id] || e.group || '')}</select></div>`).join('')}</div></div>` : ''}
      <p class="field-hint mt-3">${dup ? `${U.plural(dup, 'antrenament e deja importat și e sărit', 'antrenamente sunt deja importate și sunt sărite')}. ` : ''}${r.skipped ? `${U.plural(r.skipped, 'rând a fost ignorat', 'rânduri au fost ignorate')} (fără repetări, dată sau exercițiu valid). ` : ''}Antrenamentele existente nu se modifică, iar importul se poate anula din Setări cât timp aplicația rămâne deschisă.</p>`;
    updateCsvButton();
  }
  function applyCsv() {
    const c = csvDraft;
    if (!c) return;
    const fresh = csvFresh();
    const add = c.res.newExercises.map((e) => Object.assign({}, e, { group: c.groups[e.id] || e.group })).filter((e) => fresh.some((w) => w.exercises.some((x) => x.exId === e.id)) && !state.customExercises.some((x) => x.id === e.id));
    if (!fresh.length || add.some((e) => !D.GROUPS[e.group])) return;
    const gyms = new Set(state.gyms);
    fresh.forEach((w) => w.exercises.forEach((e) => { if (gyms.size < 50) gyms.add(e.gym); else if (!gyms.has(e.gym)) e.gym = 'General'; }));
    // trec prin aceeași curățare ca datele salvate (limite, câmpuri permise)
    const clean = S.normalize({ schema: 3, workouts: fresh, customExercises: add, gyms: Array.from(gyms) });
    state.customExercises = state.customExercises.concat(clean.customExercises);
    state.gyms = clean.gyms;
    state.workouts = St.sortedWorkouts(state.workouts.concat(clean.workouts));
    lastImport = { workouts: clean.workouts.map((w) => w.id), exercises: clean.customExercises.map((e) => e.id) };
    csvDraft = null;
    calMonth = null; volWeek = null;
    clearCaches(); commit(); closeModal(); render();
    toast(`Am adăugat ${U.plural(clean.workouts.length, 'antrenament', 'antrenamente')}. Le găsești în Istoric.`, 'success', 5000);
  }

  /* ---------- Imaginea cu rezumatul antrenamentului ---------- */
  let shareFile = null;
  async function openShare(id) {
    const w = state.workouts.find((x) => x.id === id);
    if (!w) return;
    const prs = new Set(St.detectPRs(state.workouts).filter((p) => p.workoutId === w.id).map((p) => p.exId));
    const worked = w.exercises.filter(St.hasWork);
    const MAX = 8;
    const cv = V.workoutCard({
      title: tplName(w), date: U.fmtDateLong(w.date), color: tplColor(w.templateId),
      stats: [{ v: String(St.workoutSetCount(w)), l: 'serii' }, { v: num(Math.round(St.workoutVolume(w))), l: 'kg ridicate' }, ...(w.durationMin ? [{ v: w.durationMin + ' min', l: 'durată' }] : [])],
      rows: worked.slice(0, MAX).map((e) => { const info = exInfo(e.exId); const t = St.topSet(e); return { name: shortName(info.name), value: t.kg > 0 ? `${num(t.kg)} kg × ${t.reps}` : `${t.reps} ${info.timed ? 's' : 'rep.'}`, pr: prs.has(e.exId) }; }),
      more: worked.length > MAX ? '+ ' + U.plural(worked.length - MAX, 'exercițiu', 'exerciții') : '',
    });
    let blob;
    try { blob = await V.toBlob(cv); } catch (e) { toast(esc(e.message), 'error'); return; }
    shareFile = new File([blob], `gymlog-${w.date}.png`, { type: 'image/png' });
    const can = !!(navigator.canShare && navigator.canShare({ files: [shareFile] }));
    openModal({
      title: 'Imagine de distribuit', size: 'sm',
      body: `<img src="${cv.toDataURL('image/png')}" alt="Rezumatul antrenamentului ${esc(tplName(w))}" class="share-img"><p class="field-hint mt-3">Imaginea se creează pe dispozitivul tău și nu pleacă nicăieri până nu o trimiți tu.</p>`,
      footer: `<button type="button" class="btn" data-action="share-save">${icon('download', 15)} Descarcă</button>${can ? `<button type="button" class="btn btn-primary" data-action="share-send">${icon('share', 15)} Distribuie</button>` : ''}`,
    });
  }
  async function shareNow() {
    if (!shareFile) return;
    try { await navigator.share({ files: [shareFile] }); closeModal(); } catch (e) { if (e.name !== 'AbortError') toast('Distribuirea nu a mers — folosește „Descarcă”.', 'warn'); }
  }

  /* ============================== PORNIRE ============================== */
  function init() {
    Splash.init();
    C.init();
    PWA.init();
    state = D.createEmptyState();          // nimic afișat până nu știm cine folosește aplicația
    Timer.mount();
    Fab.mount();

    S.onSaveFailed(() => { saveFailed = true; setSaveStatus('off'); });
    S.onSaved(() => { saveFailed = false; setSaveStatus('saved'); if (isAccount() && unlocked) Sync.notifyChange(); });
    Sync.onStatus(() => { if (!unlocked) return; setSaveStatus('saved'); refreshAccountCard(); });

    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('focusout', onFocusOut);
    window.addEventListener('hashchange', onRoute);
    document.addEventListener('visibilitychange', () => Wake.update());
    mqMobile.addEventListener('change', () => {
      fresh.delete('progress');                     // graficele din părțile închise pe telefon se desenează la trecerea pe lat
      if (unlocked && (currentTab === 'log' || currentTab === 'progress')) render();
    });

    setInterval(tickTotal, 1000);        // doar afișarea: durata se calculează din ora de început
    document.addEventListener('visibilitychange', tickTotal);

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
    if (!S.isAvailable()) toast('Browserul nu permite salvarea automată. Salvează o copie din Cont → Datele tale.', 'warn', 6000);

    // Expus pentru depanare și pentru testele automate.
    window.GymApp = { get state() { return state; }, get session() { return session; }, get unlocked() { return unlocked; }, go, Timer, toast, render, PWA, Sync, version: APP_VERSION };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
