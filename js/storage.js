/* =====================================================================
 * GymLog Pro — js/storage.js
 * ---------------------------------------------------------------------
 * Persistența locală a datelor:
 *   • salvare automată în localStorage (debounce 250 ms + flush la ieșire)
 *   • un "spațiu" separat pentru fiecare mod de folosire:
 *       - invitat  → cheia "gymlog-pro/v1" (aceeași ca înainte, deci datele
 *                    deja salvate pe un dispozitiv rămân ale invitatului)
 *       - cont     → cheia "gymlog-pro/v1/u/<uid>" (copia locală a contului,
 *                    sincronizată cu Firebase de js/auth-sync.js)
 *   • sesiunea curentă (invitat / cont) ținută minte între deschideri
 *   • normalizarea / validarea stării (date vechi sau importate)
 *   • Export JSON (descărcare fișier) și Import JSON (FileReader)
 *
 * Expune global: window.GymStorage
 * ===================================================================== */
(function (global) {
  'use strict';

  const KEY = 'gymlog-pro/v1';
  const SESSION_KEY = 'gymlog-pro/session';
  const SCHEMA = 3;
  const BACKUP_KEY = 'gymlog-pro/backup/';

  let available = null;     // localStorage funcționează? (poate fi blocat în modul privat)
  let scope = 'guest';      // 'guest' sau uid-ul contului
  let timer = null;
  let pending = null;
  let lastSavedAt = null;
  const failListeners = [];
  const listeners = [];

  function isAvailable() {
    if (available !== null) return available;
    try {
      const k = '__gymlog_test__';
      global.localStorage.setItem(k, '1');
      global.localStorage.removeItem(k);
      available = true;
    } catch (e) {
      available = false;
    }
    return available;
  }

  const keyFor = (sc) => (sc === 'guest' ? KEY : KEY + '/u/' + sc);

  /* JSON generic în localStorage (sesiune, metadate de sincronizare). */
  function readJSON(key, fallback) {
    if (!isAvailable()) return fallback;
    try {
      const raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function writeJSON(key, value) {
    if (!isAvailable()) return false;
    try {
      if (value === null || value === undefined) global.localStorage.removeItem(key);
      else global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.error('[GymLog] Scrierea a eșuat', e);
      return false;
    }
  }

  /* Sesiunea: { mode: 'guest' } sau { mode: 'account', uid, email, name } */
  const getSession = () => readJSON(SESSION_KEY, null);
  const setSession = (s) => writeJSON(SESSION_KEY, s);

  /* ---------- Normalizare + validare ----------
   * Tot ce intră în aplicație (localStorage, import JSON, date din cloud) trece pe aici:
   * tipuri, lungimi maxime, intervale numerice, ID-uri sigure (folosite ca nume de
   * documente în Firestore) și culori valide. Ce nu e valid se repară sau se elimină. */
  const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  const LIMITS = { kgMax: 1000, repsMax: 999, title: 120, note: 2000, name: 60, subtitle: 80, tag: 40, gym: 40, label: 40, exercises: 60, sets: 30, drops: 10, pin: 160 };
  const validId = (v) => typeof v === 'string' && ID_RE.test(v);
  const rid = (prefix) => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const num = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const inRange = (v, a, b) => { const n = num(v); return n !== null && n >= a && n <= b ? n : null; };
  const kgVal = (v) => { const n = inRange(v, 0, LIMITS.kgMax); return n === null ? null : Math.round(n * 100) / 100; };
  const repsVal = (v) => { const n = inRange(v, 1, LIMITS.repsMax); return n === null ? null : Math.round(n); };
  const isISODate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const strList = (a, max, itemMax) => (Array.isArray(a) ? a.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.slice(0, itemMax)).slice(0, max) : []);

  const normDrops = (a) => (Array.isArray(a) ? a.slice(0, LIMITS.drops).map((d) => ({ kg: kgVal(d && d.kg), reps: repsVal(d && d.reps) })) : []);
  const rirVal = (v) => { const n = inRange(v, 0, 10); return n === null ? null : Math.min(4, Math.round(n)); };   // 4 = 4 sau mai multe
  /* Câmpurile noi (rir, ss, trepte de încălzire) se adaugă doar dacă au valoare: antrenamentele
   * vechi rămân identice, deci nu se retrimit în cloud la actualizarea aplicației. */
  function normSet(s) {
    s = s || {};
    const out = { kg: kgVal(s.kg), reps: repsVal(s.reps), done: !!s.done, drops: normDrops(s.drops) };
    const rir = rirVal(s.rir);
    if (rir !== null) out.rir = rir;
    return out;
  }
  function normWarmup(w) {
    if (!w) return null;
    const out = { kg: kgVal(w.kg), reps: repsVal(w.reps), bw: !!w.bw, done: !!w.done };
    const steps = normDrops(w.drops);
    if (steps.length) out.drops = steps;
    return out;
  }

  function normExercise(e, i) {
    if (!e || typeof e.exId !== 'string' || !e.exId || e.exId.length > 80) return null;
    const out = {
      uid: typeof e.uid === 'string' && e.uid.length <= 80 ? e.uid : 'x' + Date.now().toString(36) + i,
      exId: e.exId,
      gym: typeof e.gym === 'string' && e.gym.trim() ? e.gym.slice(0, LIMITS.gym) : 'General',
      tags: strList(e.tags, 10, LIMITS.tag),
      note: str(e.note, LIMITS.note),
      warmup: normWarmup(e.warmup),
      sets: Array.isArray(e.sets) ? e.sets.slice(0, LIMITS.sets).map(normSet) : [],
    };
    if (typeof e.ss === 'string' && /^[A-Za-z0-9]{1,16}$/.test(e.ss)) out.ss = e.ss;   // superset
    return out;
  }

  /* Preferințe pe exercițiu: interval de repetări, pas, notă fixă, obiectiv. */
  function normExPrefs(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).filter((k) => validId(k) && k !== '__proto__').slice(0, 400).forEach((k) => {
      const r = raw[k];
      if (!r || typeof r !== 'object') return;
      const p = {};
      const min = inRange(r.min, 1, 100); const max = inRange(r.max, 1, 100);
      if (min !== null && max !== null && min <= max) { p.min = Math.round(min); p.max = Math.round(max); }
      const step = inRange(r.step, 0.25, 50); if (step !== null) p.step = Math.round(step * 100) / 100;
      const pin = str(r.pin, LIMITS.pin).trim(); if (pin) p.pin = pin;
      const gk = kgVal(r.goalKg); const gr = repsVal(r.goalReps);
      if (gk !== null && gr !== null) { p.goalKg = gk; p.goalReps = gr; }
      if (Object.keys(p).length) out[k] = p;
    });
    return out;
  }

  function normWorkout(w) {
    if (!w || !isISODate(w.date) || !Array.isArray(w.exercises)) return null;
    const skipped = Array.isArray(w.skipped) ? Array.from(new Set(w.skipped.filter((x) => typeof x === 'string' && x && x.length <= 80))).slice(0, LIMITS.exercises) : [];
    return {
      id: validId(w.id) ? w.id : rid('w-'),
      date: w.date,
      templateId: typeof w.templateId === 'string' && w.templateId.length <= 80 ? w.templateId : null,
      title: typeof w.title === 'string' && w.title.trim() ? w.title.slice(0, LIMITS.title) : 'Antrenament',
      tags: strList(w.tags, 20, LIMITS.tag),
      note: str(w.note, LIMITS.note),
      exercises: w.exercises.slice(0, LIMITS.exercises).map(normExercise).filter(Boolean),
      skipped,                                   // exerciții planificate, dar nelucrate (fără nicio serie)
      durationMin: inRange(w.durationMin, 1, 600), // durata antrenamentului (minute) sau null
      createdAt: num(w.createdAt) || Date.now(),
      updatedAt: num(w.updatedAt) || Date.now(),
      editingId: validId(w.editingId) ? w.editingId : null,   // folosit doar de draft
      firstDoneAt: num(w.firstDoneAt),           // doar draft: momentul primei serii bifate
    };
  }

  function normalize(raw) {
    const base = global.GymData.createEmptyState();
    const s = raw && typeof raw === 'object' ? raw : {};
    const out = base;

    const seenW = new Set();
    out.workouts = (Array.isArray(s.workouts) ? s.workouts : [])
      .map(normWorkout).filter(Boolean)
      .map((w) => { delete w.editingId; delete w.firstDoneAt; if (seenW.has(w.id)) w.id = rid('w-'); seenW.add(w.id); return w; })
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

    if (Array.isArray(s.templates) && s.templates.length) {
      out.templates = s.templates
        .filter((t) => t && t.id && typeof t.name === 'string' && t.name.trim() && Array.isArray(t.items))
        .slice(0, 30)
        .map((t) => ({
          id: validId(String(t.id)) ? String(t.id) : rid('t-'),
          name: t.name.slice(0, LIMITS.name), subtitle: str(t.subtitle, LIMITS.subtitle),
          color: HEX_RE.test(t.color) ? t.color : '#7b8cff',
          items: t.items.filter((it) => it && typeof it.exId === 'string' && it.exId.length <= 80).slice(0, LIMITS.exercises)
            .map((it) => Object.assign({ exId: it.exId, gym: typeof it.gym === 'string' && it.gym ? it.gym.slice(0, LIMITS.gym) : null },
              typeof it.ss === 'string' && /^[A-Za-z0-9]{1,16}$/.test(it.ss) ? { ss: it.ss } : {})),
        }));
      if (!out.templates.length) out.templates = global.GymData.defaultTemplates();
    }

    // Exerciții create de utilizator: grupa veche (5 grupe) → grupa nouă (13), dedusă și din nume.
    const seenEx = new Set();
    out.customExercises = (Array.isArray(s.customExercises) ? s.customExercises : [])
      .filter((e) => e && validId(e.id) && typeof e.name === 'string' && e.name.trim() && !seenEx.has(e.id) && seenEx.add(e.id))
      .slice(0, 300)
      .map((e) => ({ id: e.id, name: e.name.trim().slice(0, LIMITS.name), muscle: str(e.muscle, LIMITS.label), group: global.GymData.resolveGroup(e.group, e.name), bodyweight: !!e.bodyweight, custom: true }));

    // Datele vechi fără listă primesc sălile de atunci; dacă lista există, o respectăm (o sală ștearsă rămâne ștearsă).
    const gyms = Array.isArray(s.gyms) ? s.gyms : [];
    out.gyms = Array.from(new Set([...(Array.isArray(s.gyms) ? ['General'] : global.GymData.GYMS), ...gyms.filter((g) => typeof g === 'string' && g.trim()).map((g) => g.trim().slice(0, LIMITS.gym))])).slice(0, 50);

    const p = s.profile && typeof s.profile === 'object' ? s.profile : {};
    out.profile.sex = p.sex === 'F' ? 'F' : 'M';
    out.profile.goal = ['hipertrofie', 'forta', 'definire'].includes(p.goal) ? p.goal : 'hipertrofie';
    out.profile.age = inRange(p.age, 10, 100);
    out.profile.height = inRange(p.height, 100, 250);
    out.profile.activity = inRange(p.activity, 1, 2.5) || 1.55;
    out.profile.targetWeight = inRange(p.targetWeight, 30, 300);

    out.weightLog = (Array.isArray(s.weightLog) ? s.weightLog : [])
      .filter((e) => e && isISODate(e.date) && inRange(e.kg, 20, 400))
      .map((e) => ({ date: e.date, kg: num(e.kg) }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Măsurători: lista lipsește la datele vechi → lista implicită; o listă goale e păstrată.
    if (Array.isArray(s.measureTypes)) {
      out.measureTypes = s.measureTypes
        .filter((m) => m && validId(String(m.id)) && typeof m.label === 'string' && m.label.trim())
        .slice(0, 40)
        .map((m) => Object.assign({ id: String(m.id), label: m.label.slice(0, LIMITS.label) }, m.hidden ? { hidden: true } : {}));
    }
    out.measureLog = (Array.isArray(s.measureLog) ? s.measureLog : [])
      .filter((e) => e && isISODate(e.date) && e.values && typeof e.values === 'object')
      .map((e) => {
        const values = {};
        Object.keys(e.values).forEach((k) => { const n = inRange(e.values[k], 1, 400); if (n && validId(k)) values[k] = n; });
        return { date: e.date, values };
      })
      .filter((e) => Object.keys(e.values).length)
      .sort((a, b) => a.date.localeCompare(b.date));

    if (s.exerciseRest && typeof s.exerciseRest === 'object') {
      Object.keys(s.exerciseRest).forEach((k) => {
        const n = num(s.exerciseRest[k]);
        if (k.length <= 80 && n >= 15 && n <= 600) out.exerciseRest[k] = n;
      });
    }

    const st = s.settings && typeof s.settings === 'object' ? s.settings : {};
    const rest = num(st.restSeconds);
    if (rest >= 15 && rest <= 600) out.settings.restSeconds = rest;
    if (typeof st.sound === 'boolean') out.settings.sound = st.sound;
    ['fabMin', 'rir', 'target', 'wakeLock'].forEach((k) => { if (typeof st[k] === 'boolean') out.settings[k] = st[k]; });
    if (st.restAuto === false) out.settings.restAuto = false;
    const wg = inRange(st.weekGoal, 1, 7); if (wg !== null) out.settings.weekGoal = Math.round(wg);
    const vMin = inRange(st.volMin, 1, 40); const vMax = inRange(st.volMax, 2, 60);
    if (vMin !== null && vMax !== null && vMin < vMax) { out.settings.volMin = Math.round(vMin); out.settings.volMax = Math.round(vMax); }
    const bar = inRange(st.bar, 0, 50); if (bar !== null) out.settings.bar = bar;
    if (Array.isArray(st.plates)) {
      const pl = Array.from(new Set(st.plates.map((v) => inRange(v, 0.25, 50)).filter((v) => v !== null))).sort((a, b) => b - a).slice(0, 12);
      if (pl.length) out.settings.plates = pl;
    }
    if (isISODate(st.deloadUntil)) out.settings.deloadUntil = st.deloadUntil;
    out.settings.exPrefs = normExPrefs(st.exPrefs);

    const ui = s.ui && typeof s.ui === 'object' ? s.ui : {};
    if (['log', 'history', 'progress', 'body', 'account', 'settings'].includes(ui.tab)) out.ui.tab = ui.tab;
    if (typeof ui.progressEx === 'string') out.ui.progressEx = ui.progressEx.slice(0, 80);
    if (typeof ui.progressGym === 'string') out.ui.progressGym = ui.progressGym.slice(0, LIMITS.gym);
    if (['last', 7, 30, 90, 0].includes(ui.donutRange)) out.ui.donutRange = ui.donutRange;
    if (['groups', 'zones'].includes(ui.donutView)) out.ui.donutView = ui.donutView;
    if (['kg', 'e1rm', 'vol'].includes(ui.progressMetric)) out.ui.progressMetric = ui.progressMetric;
    if (['recovery', 'volume'].includes(ui.muscleView)) out.ui.muscleView = ui.muscleView;
    if (typeof ui.compareId === 'string') out.ui.compareId = ui.compareId.slice(0, 80);
    if (typeof ui.historyFilter === 'string') out.ui.historyFilter = ui.historyFilter.slice(0, 80);

    out.draft = s.draft ? normWorkout(s.draft) : null;
    if (out.draft) {
      out.draft.exercises.forEach((e) => { if (!e.warmup) e.warmup = { kg: null, reps: null, bw: false, done: false }; });
      if (!s.draft.id) out.draft.id = null;
      // Doar cât antrenamentul e în lucru: sala aleasă, ora de început, ultima serie, întreruperile lungi (ms).
      if (typeof s.draft.gym === 'string' && s.draft.gym.trim() && s.draft.gym !== 'General') out.draft.gym = s.draft.gym.slice(0, LIMITS.gym);
      ['startedAt', 'lastAt', 'idle'].forEach((k) => { const n = num(s.draft[k]); if (n > 0) out.draft[k] = n; });
    }
    out.schema = SCHEMA;
    return out;
  }

  /* ---------- Citire / scriere ---------- */
  /* Încarcă starea unui spațiu ('guest' sau uid). Un spațiu nou pornește gol
   * (doar cu cele 4 șabloane de zi) — fără date demo. */
  function load(sc) {
    flush();
    scope = sc || 'guest';
    if (!isAvailable()) return { state: global.GymData.createEmptyState(), source: 'memory' };
    try {
      const raw = global.localStorage.getItem(keyFor(scope));
      if (!raw) {
        const s = global.GymData.createEmptyState();
        saveNow(s);
        return { state: s, source: 'new' };
      }
      const parsed = JSON.parse(raw);
      // Înainte de migrarea la o schemă nouă păstrăm o copie a datelor vechi (o singură dată).
      const oldSchema = parsed && typeof parsed.schema === 'number' ? parsed.schema : 1;
      if (oldSchema < SCHEMA) {
        const bk = BACKUP_KEY + scope + '/schema' + oldSchema;
        if (!global.localStorage.getItem(bk)) writeJSON(bk, { savedAt: new Date().toISOString(), schema: oldSchema, data: parsed });
      }
      return { state: normalize(parsed), source: 'storage' };
    } catch (e) {
      console.warn('[GymLog] Date corupte în localStorage — pornesc de la zero.', e);
      return { state: global.GymData.createEmptyState(), source: 'corrupt' };
    }
  }

  function saveNow(state) {
    clearTimeout(timer);
    timer = null;
    pending = null;
    if (!isAvailable()) return false;
    try {
      global.localStorage.setItem(keyFor(scope), JSON.stringify(state));
      lastSavedAt = new Date();
      listeners.forEach((fn) => fn(lastSavedAt, scope));
      return true;
    } catch (e) {
      console.warn('[GymLog] Salvarea a eșuat', e);
      failListeners.forEach((fn) => fn(e));
      return false;
    }
  }

  /* Salvare "leneșă": așteaptă 250 ms după ultima modificare. */
  function scheduleSave(state) {
    pending = state;
    clearTimeout(timer);
    timer = setTimeout(() => saveNow(state), 250);
  }

  function flush() { if (pending) saveNow(pending); }
  global.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  function onSaved(fn) { listeners.push(fn); }
  function onSaveFailed(fn) { failListeners.push(fn); }     // ex: memoria browserului e plină

  function sizeKB() {
    try { return ((global.localStorage.getItem(keyFor(scope)) || '').length / 1024); } catch (e) { return 0; }
  }

  /* ---------- Export / Import ---------- */
  function exportJSON(state) {
    const data = Object.assign({}, state, { draft: null });
    const payload = { app: 'GymLog Pro', schema: SCHEMA, exportedAt: new Date().toISOString(), data };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const d = new Date();
    const stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gymlog-backup-' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return a.download;
  }

  function readImportFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('Niciun fișier selectat.'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Fișierul nu a putut fi citit.'));
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          const data = parsed && parsed.data ? parsed.data : parsed;
          if (!data || !Array.isArray(data.workouts)) throw new Error('Fișierul nu pare un backup GymLog (lipsește lista "workouts").');
          resolve(normalize(data));
        } catch (e) {
          reject(e instanceof SyntaxError ? new Error('Fișierul nu este un JSON valid.') : e);
        }
      };
      reader.readAsText(file);
    });
  }

  global.GymStorage = {
    KEY,
    isAvailable,
    load,
    saveNow,
    scheduleSave,
    flush,
    onSaved,
    onSaveFailed,
    sizeKB,
    normalize,
    readJSON,
    writeJSON,
    getSession,
    setSession,
    get scope() { return scope; },
    exportJSON,
    readImportFile,
    validId,
    normWorkout,
    LIMITS,
    kgVal,
    repsVal,
    get lastSavedAt() { return lastSavedAt; },
  };
})(window);
