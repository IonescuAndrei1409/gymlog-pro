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
  const SCHEMA = 2;

  let available = null;     // localStorage funcționează? (poate fi blocat în modul privat)
  let scope = 'guest';      // 'guest' sau uid-ul contului
  let timer = null;
  let pending = null;
  let lastSavedAt = null;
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

  /* ---------- Normalizare ---------- */
  const num = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const isISODate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

  function normSet(s) {
    s = s || {};
    return {
      kg: num(s.kg),
      reps: num(s.reps),
      done: !!s.done,
      drops: Array.isArray(s.drops) ? s.drops.map((d) => ({ kg: num(d && d.kg), reps: num(d && d.reps) })) : [],
    };
  }

  function normExercise(e, i) {
    if (!e || typeof e.exId !== 'string') return null;
    return {
      uid: e.uid || 'x' + Date.now().toString(36) + i,
      exId: e.exId,
      gym: typeof e.gym === 'string' && e.gym.trim() ? e.gym : 'General',
      tags: Array.isArray(e.tags) ? e.tags.filter((t) => typeof t === 'string') : [],
      note: typeof e.note === 'string' ? e.note : '',
      warmup: e.warmup ? { kg: num(e.warmup.kg), reps: num(e.warmup.reps), bw: !!e.warmup.bw, done: !!e.warmup.done } : null,
      sets: Array.isArray(e.sets) ? e.sets.map(normSet) : [],
    };
  }

  function normWorkout(w) {
    if (!w || !isISODate(w.date) || !Array.isArray(w.exercises)) return null;
    return {
      id: w.id || 'w-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: w.date,
      templateId: w.templateId || null,
      title: typeof w.title === 'string' ? w.title : 'Antrenament',
      tags: Array.isArray(w.tags) ? w.tags : [],
      note: typeof w.note === 'string' ? w.note : '',
      exercises: w.exercises.map(normExercise).filter(Boolean),
      durationMin: num(w.durationMin),           // durata antrenamentului (minute) sau null
      createdAt: num(w.createdAt) || Date.now(),
      updatedAt: num(w.updatedAt) || Date.now(),
      editingId: w.editingId || null,            // folosit doar de draft
      firstDoneAt: num(w.firstDoneAt),           // doar draft: momentul primei serii bifate
    };
  }

  function normalize(raw) {
    const base = global.GymData.createEmptyState();
    const s = raw && typeof raw === 'object' ? raw : {};
    const out = base;

    out.workouts = (Array.isArray(s.workouts) ? s.workouts : [])
      .map(normWorkout).filter(Boolean)
      .map((w) => { delete w.editingId; delete w.firstDoneAt; return w; })
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

    if (Array.isArray(s.templates) && s.templates.length) {
      out.templates = s.templates
        .filter((t) => t && t.id && t.name && Array.isArray(t.items))
        .map((t) => ({
          id: String(t.id), name: String(t.name), subtitle: String(t.subtitle || ''),
          color: t.color || '#7b8cff',
          items: t.items.filter((it) => it && it.exId).map((it) => ({ exId: it.exId, gym: it.gym || null })),
        }));
      if (!out.templates.length) out.templates = global.GymData.defaultTemplates();
    }

    out.customExercises = (Array.isArray(s.customExercises) ? s.customExercises : [])
      .filter((e) => e && e.id && e.name)
      .map((e) => ({ id: e.id, name: e.name, muscle: e.muscle || '', group: e.group || 'arms', bodyweight: !!e.bodyweight, custom: true }));

    const gyms = Array.isArray(s.gyms) ? s.gyms : [];
    out.gyms = Array.from(new Set([...global.GymData.GYMS, ...gyms.filter((g) => typeof g === 'string' && g.trim())]));

    Object.assign(out.profile, s.profile || {});
    out.profile.age = num(out.profile.age);
    out.profile.height = num(out.profile.height);
    out.profile.activity = num(out.profile.activity) || 1.55;
    out.profile.targetWeight = num(out.profile.targetWeight);

    out.weightLog = (Array.isArray(s.weightLog) ? s.weightLog : [])
      .filter((e) => e && isISODate(e.date) && num(e.kg))
      .map((e) => ({ date: e.date, kg: num(e.kg) }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Măsurători: lista lipsește la datele vechi → lista implicită; o listă goale e păstrată.
    if (Array.isArray(s.measureTypes)) {
      out.measureTypes = s.measureTypes
        .filter((m) => m && m.id && m.label)
        .map((m) => Object.assign({ id: String(m.id), label: String(m.label) }, m.hidden ? { hidden: true } : {}));
    }
    out.measureLog = (Array.isArray(s.measureLog) ? s.measureLog : [])
      .filter((e) => e && isISODate(e.date) && e.values && typeof e.values === 'object')
      .map((e) => {
        const values = {};
        Object.keys(e.values).forEach((k) => { const n = num(e.values[k]); if (n > 0) values[k] = n; });
        return { date: e.date, values };
      })
      .filter((e) => Object.keys(e.values).length)
      .sort((a, b) => a.date.localeCompare(b.date));

    if (s.exerciseRest && typeof s.exerciseRest === 'object') {
      Object.keys(s.exerciseRest).forEach((k) => {
        const n = num(s.exerciseRest[k]);
        if (n >= 15 && n <= 600) out.exerciseRest[k] = n;
      });
    }

    Object.assign(out.settings, s.settings || {});
    Object.assign(out.ui, s.ui || {});
    out.draft = s.draft ? normWorkout(s.draft) : null;
    if (out.draft) out.draft.exercises.forEach((e) => { if (!e.warmup) e.warmup = { kg: null, reps: null, bw: false, done: false }; });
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
      return { state: normalize(JSON.parse(raw)), source: 'storage' };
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
      console.error('[GymLog] Salvarea a eșuat', e);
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
    sizeKB,
    normalize,
    readJSON,
    writeJSON,
    getSession,
    setSession,
    get scope() { return scope; },
    exportJSON,
    readImportFile,
    get lastSavedAt() { return lastSavedAt; },
  };
})(window);
