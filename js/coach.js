/* =====================================================================
 * GymLog Pro — js/coach.js
 * ---------------------------------------------------------------------
 * Tehnicile de antrenament, ca funcții pure (fără DOM, fără stare proprie):
 *   • ținta de azi (progresie dublă: întâi repetările, apoi greutatea)
 *   • stagnare și săptămână de descărcare (deload)
 *   • trepte de încălzire, calculator de discuri, tabel 1RM estimat
 *   • volum săptămânal pe mușchi (seriile indirecte contează 0,5)
 *   • refacerea musculară estimată, obiectiv săptămânal, ziua următoare
 *   • recorduri pe repetări, obiective pe exercițiu
 *   • export / import CSV
 *
 * Tot ce e estimare (refacere, 1RM, volum recomandat) e orientativ și e marcat
 * așa și în interfață. Sursele sunt în README.
 *
 * Expune global: window.GymCoach
 * ===================================================================== */
(function (global) {
  'use strict';

  const St = global.GymStats;
  const D = global.GymData;
  const U = St.util;
  const { isNum, round, addDays, daysBetween } = U;
  const okSet = (s) => s && isNum(s.reps) && s.reps > 0;

  /* =================== Preferințe pe exercițiu =================== */
  const RANGE_BY_GROUP = { abdomen: [10, 20], gambe: [10, 20], antebrat: [10, 20] };
  const STEP_BY_EQUIP = { bara: 2.5, gantere: 2, cablu: 2.5, aparat: 5, corp: 2.5 };
  const STEP_OPTIONS = [0.5, 1, 1.25, 2, 2.5, 5, 10];

  /* info = exercițiul (din catalog sau creat de utilizator). */
  function prefsFor(settings, info) {
    const p = (settings.exPrefs || {})[info.id] || {};
    const def = info.timed ? [30, 60] : RANGE_BY_GROUP[info.group] || [8, 12];
    return {
      min: p.min || def[0], max: p.max || def[1],
      step: p.step || STEP_BY_EQUIP[D.equipOf(info)] || 2.5,
      pin: p.pin || '', goalKg: isNum(p.goalKg) ? p.goalKg : null, goalReps: p.goalReps || null,
      customRange: !!p.min, customStep: !!p.step,
    };
  }

  /* =================== Greutăți =================== */
  /* Greutățile folosite deja la un exercițiu într-o sală (= cele care sigur există acolo). */
  function knownWeights(workouts, exId, gym) {
    const set = new Set();
    const same = St.gymMatcher(workouts, exId);
    workouts.forEach((w) => w.exercises.forEach((e) => {
      if (e.exId !== exId || !same(e.gym, gym)) return;
      e.sets.forEach((s) => { if (s.kg > 0) set.add(s.kg); });
    }));
    return Array.from(set).sort((a, b) => a - b);
  }
  /* Greutatea următoare: una pe care ai mai folosit-o acolo, dacă e la cel mult un pas distanță; altfel +pasul. */
  function nextWeight(kg, step, known) {
    const k = (known || []).find((v) => v > kg + 1e-6);
    return k !== undefined && k - kg <= step + 1e-6 ? k : round(kg + step);
  }
  const roundTo = (kg, step) => round(Math.max(0, Math.round(kg / step) * step));
  const floorTo = (kg, step) => round(Math.max(0, Math.floor(kg / step + 1e-9) * step));

  /* =================== Ținta de azi (progresie dublă) ===================
   * Pornește de la ultima sesiune din ACEEAȘI sală:
   *   – toate seriile la aceeași greutate: când toate ating maximul intervalului → greutatea
   *     crește cu un pas și repetările revin la minim; altfel +1 repetare unde mai e loc;
   *   – serii la greutăți diferite (piramidă): aceeași regulă, dar separat pe fiecare serie;
   *   – RIR 3 sau mai mult data trecută (ți-au rămas multe repetări) → +2 repetări în loc de +1;
   *   – pauză de peste 21 de zile → repeți valorile, nu crești;
   *   – săptămână de descărcare → −10% greutate și jumătate din serii. */
  const BREAK_DAYS = 21;
  function targets(o) {
    const { ref, info, prefs, today, workouts, deload } = o;
    if (!ref || !ref.wex.sets.some(okSet)) return null;
    const sets = ref.wex.sets.map((s) => (okSet(s) ? { kg: s.kg || 0, reps: s.reps, rir: isNum(s.rir) ? s.rir : null } : null));
    const valid = sets.filter(Boolean);
    const { min, max, step } = prefs;
    const unit = info.timed ? 's' : 'rep.';
    const repStep = info.timed ? 5 : 1;
    const known = knownWeights(workouts, info.id, ref.wex.gym || 'General');
    const wrap = (mode, list, reason) => ({ mode, sets: list, reason, min, max, step });

    if (!ref.sameGym) {
      return { mode: 'othergym', sets: [], reason: 'Data trecută ai lucrat în altă sală; greutățile pot diferi, așa că nu propun o țintă.', min, max, step };
    }
    if (deload) {
      const keep = Math.max(1, Math.ceil(valid.length / 2));
      let n = 0;
      return wrap('deload', sets.map((s) => {
        if (!s || n >= keep) return null;
        n += 1;
        return { kg: s.kg > 0 ? roundTo(s.kg * 0.9, step) : 0, reps: Math.min(s.reps, max), change: 'deload' };
      }), `Săptămână mai ușoară: 10% mai puțin și ${U.plural(keep, 'serie', 'serii')} în loc de ${valid.length}.`);
    }
    const gap = daysBetween(ref.workout.date, today);
    if (gap > BREAK_DAYS) {
      return wrap('repeat', sets.map((s) => (s ? { kg: s.kg, reps: s.reps, change: 'same' } : null)),
        `Au trecut ${U.plural(gap, 'zi', 'zile')}: repetă valorile de data trecută înainte să crești.`);
    }
    const bw = valid.every((s) => !(s.kg > 0));
    const straight = valid.every((s) => s.kg === valid[0].kg);
    const allTop = valid.every((s) => s.reps >= max);
    const bump = (s) => Math.min(max, s.reps + (s.rir !== null && s.rir >= 3 ? 2 * repStep : repStep));
    const raise = (s) => ({ kg: nextWeight(s.kg, step, known), reps: min, change: 'kg' });

    if (bw) {
      return wrap('progress', sets.map((s) => (s ? (s.reps >= max ? { kg: 0, reps: s.reps + repStep, change: 'reps' } : { kg: 0, reps: bump(s), change: 'reps' }) : null)),
        allTop ? `Ai ajuns la ${max} ${unit} la toate seriile: adaugă repetări sau greutate.` : `Fără greutate: +${repStep} ${unit} pe serie, până la ${max}.`);
    }
    if (straight) {
      if (allTop) {
        return wrap('progress', sets.map((s) => (s ? raise(s) : null)),
          `Ai ajuns la ${max} ${unit} la toate seriile: crește greutatea și revino la ${min} ${unit}`);
      }
      return wrap('progress', sets.map((s) => (s ? (s.reps >= max ? { kg: s.kg, reps: s.reps, change: 'same' } : { kg: s.kg, reps: bump(s), change: 'reps' }) : null)),
        `Aceeași greutate, mai multe repetări: când ajungi la ${max} la toate seriile, crești greutatea.`);
    }
    return wrap('progress', sets.map((s) => (s ? (s.reps >= max ? raise(s) : { kg: s.kg, reps: bump(s), change: 'reps' }) : null)),
      `La fiecare serie crești întâi repetările până la ${max}, apoi greutatea.`);
  }

  /* =================== Stagnare ===================
   * Câte sesiuni la rând (aceeași sală) au trecut fără să depășești cel mai bun rezultat. */
  const PLATEAU_SESSIONS = 3;
  function plateau(workouts, exId, gym, asSession) {
    const same = St.gymMatcher(workouts, exId, asSession);
    const list = (St.buildIndex(workouts).get(exId) || []).filter((e) => e.hasWork && same(e.gym, gym));
    let best = null; let since = 0;
    list.forEach((e) => {
      const better = !best || e.score > best.score * 1.004 || e.totalReps > best.totalReps && e.top.kg >= best.top.kg;
      if (better) { best = e; since = 0; } else since += 1;
    });
    if (!best || since < PLATEAU_SESSIONS) return null;
    return { sessions: since, best: { kg: best.top.kg, reps: best.top.reps, date: best.date } };
  }
  /* −10%, rotunjit la pasul exercițiului. */
  function backOff(sets, step) {
    return sets.map((s) => (okSet(s) ? { kg: s.kg > 0 ? roundTo(s.kg * 0.9, step) : 0, reps: s.reps, change: 'deload' } : null));
  }

  /* =================== Săptămâni =================== */
  const weekStart = (iso) => addDays(iso, -((U.parseDate(iso).getDay() + 6) % 7));
  function weekCounts(workouts) {
    const m = new Map();
    const days = new Set();
    workouts.forEach((w) => { if (days.has(w.date)) return; days.add(w.date); const k = weekStart(w.date); m.set(k, (m.get(k) || 0) + 1); });
    return m;
  }
  /* Obiectivul săptămânal și seria de săptămâni consecutive în care l-ai atins.
   * Se numără FIECARE antrenament salvat, și cele peste obiectiv, și două în aceeași zi.
   * Săptămâna curentă, neterminată, nu întrerupe seria. */
  function weekGoal(workouts, goal, today) {
    const m = new Map();
    workouts.forEach((w) => { const x = weekStart(w.date); m.set(x, (m.get(x) || 0) + 1); });
    const cur = weekStart(today);
    const count = m.get(cur) || 0;
    let streak = count >= goal ? 1 : 0;
    for (let k = addDays(cur, -7); (m.get(k) || 0) >= goal; k = addDays(k, -7)) streak += 1;
    let best = 0; let run = 0; let prev = null;
    Array.from(m.keys()).sort().forEach((k) => {
      if (m.get(k) < goal) { run = 0; prev = null; return; }
      run = prev && addDays(prev, 7) === k ? run + 1 : 1;
      prev = k; best = Math.max(best, run);
    });
    return { count, goal, left: Math.max(0, goal - count), extra: Math.max(0, count - goal), streak, best: Math.max(best, streak), daysLeft: 7 - ((U.parseDate(today).getDay() + 6) % 7) };
  }

  /* Cele 7 zile ale săptămânii curente (luni–duminică), cu antrenamentele din fiecare. */
  function weekDays(workouts, today) {
    const mon = weekStart(today);
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(mon, i);
      return { date, isToday: date === today, isFuture: date > today, workouts: workouts.filter((w) => w.date === date) };
    });
  }

  /* Durata estimată a unui șablon (minute), doar din datele utilizatorului:
   *   1. media ultimelor 3 durate măsurate la același șablon;
   *   2. dacă nu există: seriile de data trecută (minim 3) + încălzirea × (45 s de lucru + pauza aleasă), rotunjit la 5. */
  function estimateMinutes(tpl, workouts, restFor) {
    if (!tpl.items.length) return null;
    const done = St.sortedWorkouts(workouts).filter((w) => w.templateId === tpl.id);
    const timed = done.filter((w) => w.durationMin > 0).slice(-3);
    if (timed.length) return Math.round(timed.reduce((a, w) => a + w.durationMin, 0) / timed.length);
    const last = done[done.length - 1];
    const sec = tpl.items.reduce((a, it) => {
      const prev = last && last.exercises.find((e) => e.exId === it.exId);
      return a + 45 + 60 + Math.max(3, prev ? prev.sets.length : 0) * (45 + restFor(it.exId));
    }, 0);
    return Math.max(5, Math.round(sec / 300) * 5);
  }

  /* Când merită o săptămână de descărcare: antrenorii o programează de obicei la 4–6 săptămâni
   * (consens de experți, nu dovadă experimentală). Numărăm săptămânile consecutive cu cel puțin
   * 2 antrenamente de la ultima pauză / descărcare. */
  const DELOAD_WEEKS = 6;
  function deloadAdvice(workouts, settings, today) {
    const active = !!(settings.deloadUntil && settings.deloadUntil >= today);
    const m = weekCounts(workouts);
    const cur = weekStart(today);
    let weeks = (m.get(cur) || 0) >= 2 ? 1 : 0;
    for (let k = addDays(cur, -7); (m.get(k) || 0) >= 2; k = addDays(k, -7)) {
      if (settings.deloadUntil && k <= settings.deloadUntil) break;
      weeks += 1;
    }
    return { active, until: active ? settings.deloadUntil : null, weeks, suggest: !active && weeks >= DELOAD_WEEKS, every: DELOAD_WEEKS };
  }

  /* =================== Încălzire ===================
   * 40% × 5, 60% × 5, 80% × 3 din greutatea de lucru, rotunjit în jos la pasul exercițiului.
   * La bară, nicio treaptă nu coboară sub greutatea barei. */
  const WARMUP_SCHEME = [[0.4, 5], [0.6, 5], [0.8, 3]];
  function warmupSteps(workKg, { step = 2.5, bar = 0 } = {}) {
    if (!(workKg > 0)) return [];
    const out = [];
    WARMUP_SCHEME.forEach(([p, reps]) => {
      const kg = Math.max(bar, floorTo(workKg * p, step));
      if (kg <= 0 || kg >= workKg) return;
      if (out.length && out[out.length - 1].kg === kg) return;
      out.push({ kg, reps, pct: Math.round((kg / workKg) * 100) });
    });
    return out;
  }

  /* =================== Discuri pe bară ===================
   * Combinația cu cele mai puține discuri pe o parte. Dacă greutatea nu iese exact din
   * discurile disponibile, întoarce cea mai apropiată variantă de dedesubt. */
  function plates(total, bar, available) {
    if (!isNum(total) || total < bar) return null;
    const Q = 100;                                    // lucrăm în sutimi de kg (întregi)
    const list = Array.from(new Set(available)).filter((p) => p > 0).map((p) => Math.round(p * Q));
    const side = Math.floor(((total - bar) / 2) * Q + 1e-6);
    if (!list.length) return { perSide: [], loaded: bar, exact: total === bar, missing: round(total - bar) };
    const unit = list.concat(side || list[0]).reduce((a, b) => { while (b) [a, b] = [b, a % b]; return a; });
    const n = Math.floor(side / unit);
    const coins = list.map((p) => p / unit);
    const cnt = new Array(n + 1).fill(Infinity); const from = new Array(n + 1).fill(-1);
    cnt[0] = 0;
    for (let i = 1; i <= n; i++) for (const c of coins) if (c <= i && cnt[i - c] + 1 < cnt[i]) { cnt[i] = cnt[i - c] + 1; from[i] = c; }
    let best = n;
    while (best > 0 && cnt[best] === Infinity) best -= 1;
    const perSide = [];
    for (let i = best; i > 0; i -= from[i]) perSide.push((from[i] * unit) / Q);
    perSide.sort((a, b) => b - a);
    const loaded = round(bar + (2 * best * unit) / Q);
    return { perSide, loaded, exact: Math.abs(loaded - total) < 0.005, missing: round(total - loaded) };
  }

  /* =================== 1RM estimat =================== */
  function repMaxTable(oneRm) {
    const out = [];
    for (let r = 1; r <= 12; r++) out.push({ reps: r, kg: r === 1 ? oneRm : oneRm / (1 + r / 30), pct: Math.round((r === 1 ? 1 : 1 / (1 + r / 30)) * 100) });
    return out;
  }

  /* =================== Recorduri =================== */
  /* Cele mai bune valori la un exercițiu (gym = null → toate sălile). */
  function records(workouts, exId, gym, asSession) {
    const same = St.gymMatcher(workouts, exId, asSession);
    const r = { kg: null, e1rm: null, setVol: null, sessionVol: null, byReps: new Map(), sessions: 0 };
    St.sortedWorkouts(workouts).forEach((w) => w.exercises.forEach((e) => {
      if (e.exId !== exId || (gym && !same(e.gym, gym)) || !St.hasWork(e)) return;
      r.sessions += 1;
      const vol = St.volume(e);
      if (vol > 0 && (!r.sessionVol || vol > r.sessionVol.value)) r.sessionVol = { value: vol, date: w.date };
      St.workSets(e).forEach((s) => {
        const at = { kg: s.kg, reps: s.reps, date: w.date };
        if (!r.kg || s.kg > r.kg.kg || (s.kg === r.kg.kg && s.reps > r.kg.reps)) r.kg = at;
        const est = St.e1rm(s.kg, s.reps);
        if (est !== null && (!r.e1rm || est > r.e1rm.value)) r.e1rm = Object.assign({ value: est }, at);
        if (s.kg * s.reps > 0 && (!r.setVol || s.kg * s.reps > r.setVol.value)) r.setVol = Object.assign({ value: s.kg * s.reps }, at);
        const cur = r.byReps.get(s.reps);
        if (!cur || s.kg > cur.kg) r.byReps.set(s.reps, at);
      });
    }));
    // „5 repetări cu 100 kg” valorează și ca record la 3 repetări: păstrăm doar rândurile nedepășite.
    let top = -1;
    r.repRecords = Array.from(r.byReps.entries()).sort((a, b) => b[0] - a[0])
      .filter(([, v]) => { if (v.kg <= top) return false; top = v.kg; return true; })
      .map(([reps, v]) => ({ reps, kg: v.kg, date: v.date })).reverse();
    delete r.byReps;
    return r;
  }
  /* Recorduri noi ale unui antrenament, pe lângă cele de greutate/repetări: 1RM estimat și volumul unei serii. */
  function extraRecords(workouts, workout) {
    const before = workouts.filter((w) => w.id !== workout.id && w.date <= workout.date);
    const out = [];
    workout.exercises.forEach((e) => {
      if (!St.hasWork(e)) return;
      const old = records(before, e.exId, e.gym || 'General', St.sessionGym(workout) === e.gym ? e.gym : null);
      if (!old.sessions) return;
      const est = St.bestE1rm(e);
      if (est !== null && old.e1rm && est > round(old.e1rm.value, 1)) out.push({ exId: e.exId, type: 'e1rm', value: est, prev: round(old.e1rm.value, 1) });
      const sv = Math.max(0, ...St.workSets(e).map((s) => s.kg * s.reps));
      if (old.setVol && sv > old.setVol.value) out.push({ exId: e.exId, type: 'setvol', value: sv, prev: old.setVol.value });
    });
    return out;
  }

  /* =================== Obiectiv pe exercițiu (ex: 100 kg × 5) =================== */
  function goalProgress(workouts, exId, goalKg, goalReps) {
    let done = null; let best = null;
    St.sortedWorkouts(workouts).forEach((w) => w.exercises.forEach((e) => {
      if (e.exId !== exId) return;
      St.workSets(e).forEach((s) => {
        if (!done && s.kg >= goalKg && s.reps >= goalReps) done = { date: w.date, kg: s.kg, reps: s.reps };
        const sc = St.score(s.kg, s.reps);
        if (!best || sc > best.sc) best = { sc, kg: s.kg, reps: s.reps, date: w.date };
      });
    }));
    const target = St.score(goalKg, goalReps);
    const pct = done ? 100 : best && target ? Math.min(99, Math.floor((best.sc / target) * 100)) : 0;
    return { done, best, pct };
  }

  /* =================== Volum pe mușchi ===================
   * O serie de lucru = 1 pentru grupa principală și 0,5 pentru fiecare grupă secundară. */
  function volumeByGroup(workouts, getInfo, from, to) {
    const out = {};
    D.GROUP_ORDER.forEach((g) => { out[g] = { group: g, direct: 0, indirect: 0, total: 0, days: new Set() }; });
    let sets = 0; let unknown = 0;
    workouts.forEach((w) => {
      if (w.date < from || w.date > to) return;
      w.exercises.forEach((e) => {
        const n = St.workSets(e).length;
        if (!n) return;
        sets += n;
        const info = getInfo(e.exId);
        if (!out[info.group]) { unknown += n; return; }
        out[info.group].direct += n; out[info.group].days.add(w.date);
        (D.SECONDARY[e.exId] || []).forEach((g) => { out[g].indirect += n; });
      });
    });
    const items = D.GROUP_ORDER.map((g) => { const x = out[g]; return { group: g, direct: x.direct, indirect: x.indirect, total: x.direct + x.indirect * 0.5, days: x.days.size }; });
    return { items, sets, unknown, from, to };
  }
  const volumeZone = (total, min, max) => (total <= 0 ? 'none' : total < min ? 'low' : total <= max ? 'ok' : 'high');

  /* =================== Refacere musculară (estimare) ===================
   * Studiile găsite arată revenirea performanței la 48–72 h, mai lent după serii duse la eșec.
   * Regula: 24 h + 4 h de fiecare serie (cele indirecte ×0,5), +25% dacă RIR mediu ≤ 1; între 24 și 96 h.
   * Procentul = timpul trecut / timpul necesar, pentru cea mai „întârziată” ședință. */
  function sessionTime(w) {
    const c = w.createdAt;
    if (isNum(c)) { const d = new Date(c); if (U.toISO(d) === w.date) return c; }
    const d = U.parseDate(w.date); d.setHours(18, 0, 0, 0); return d.getTime();
  }
  function recovery(workouts, getInfo, now) {
    const H = 36e5;
    const out = {};
    D.GROUP_ORDER.forEach((g) => { out[g] = { group: g, pct: 100, hoursLeft: 0, last: null, sets: 0 }; });
    workouts.forEach((w) => {
      const t = sessionTime(w);
      const age = (now - t) / H;
      if (age < -24 || age > 96) return;       // cel mai lung timp de refacere e 96 h
      const load = {};
      w.exercises.forEach((e) => {
        const sets = St.workSets(e);
        if (!sets.length) return;
        const info = getInfo(e.exId);
        const rirs = sets.map((s) => s.rir).filter(isNum);
        const hard = rirs.length > 0 && rirs.reduce((a, b) => a + b, 0) / rirs.length <= 1;
        const add = (g, k) => { if (!out[g]) return; load[g] = load[g] || { s: 0, hard: 0 }; load[g].s += sets.length * k; if (hard) load[g].hard += sets.length * k; };
        add(info.group, 1);
        (D.SECONDARY[e.exId] || []).forEach((g) => add(g, 0.5));
      });
      Object.keys(load).forEach((g) => {
        const l = load[g]; const r = out[g];
        const need = U.clamp((24 + 4 * l.s) * (l.hard > l.s / 2 ? 1.25 : 1), 24, 96);
        const pct = U.clamp(Math.round((Math.max(0, age) / need) * 100), 0, 100);
        if (!r.last || w.date >= r.last) { r.last = w.date; r.sets = l.s; }
        if (pct < r.pct) { r.pct = pct; r.hoursLeft = Math.ceil(need - Math.max(0, age)); }
      });
    });
    return D.GROUP_ORDER.map((g) => out[g]);
  }

  /* =================== Ziua următoare ===================
   * Dintre șabloanele folosite în ultimele 60 de zile (față de ultimul antrenament), cel făcut
   * cel mai demult. Spune și cât de refăcute sunt grupele lui. */
  function nextTemplate(templates, workouts, getInfo, now) {
    const sorted = St.sortedWorkouts(workouts);
    if (!sorted.length || templates.length < 2) return null;
    const latest = sorted[sorted.length - 1].date;
    const from = addDays(latest, -60);
    const last = new Map();
    sorted.forEach((w, i) => { if (w.date >= from) last.set(w.templateId, { date: w.date, i }); });
    const used = templates.filter((t) => last.has(t.id));
    let pick;
    if (used.length >= 2) pick = used.reduce((a, b) => (last.get(b.id).i < last.get(a.id).i ? b : a));
    else if (used.length === 1) pick = templates[(templates.indexOf(used[0]) + 1) % templates.length];
    else return null;
    const rec = new Map(recovery(workouts, getInfo, now).map((r) => [r.group, r]));
    const groups = Array.from(new Set(pick.items.map((it) => getInfo(it.exId).group).filter((g) => rec.has(g))));
    const pct = groups.length ? Math.round(groups.reduce((a, g) => a + rec.get(g).pct, 0) / groups.length) : 100;
    const tired = groups.filter((g) => rec.get(g).pct < 60);
    return { id: pick.id, name: pick.name, date: last.has(pick.id) ? last.get(pick.id).date : null, pct, tired };
  }

  /* =================== Alternative la un exercițiu ===================
   * Aceeași grupă; întâi cele cu mușchi secundari comuni, apoi cele pe care le folosești deja. */
  function alternatives(exId, all, workouts, limit = 8) {
    const me = all.find((e) => e.id === exId);
    if (!me || !me.group) return [];
    const mine = new Set(D.SECONDARY[exId] || []);
    const used = new Map();
    workouts.forEach((w) => w.exercises.forEach((e) => used.set(e.exId, (used.get(e.exId) || 0) + 1)));
    const score = (e) => {
      const sec = D.SECONDARY[e.id] || [];
      let s = sec.filter((g) => mine.has(g)).length * 3 - Math.abs(sec.length - mine.size);
      if (me.muscle && e.muscle === me.muscle) s += 3;
      if (!!me.timed !== !!e.timed) s -= 5;
      return s + Math.min(2, (used.get(e.id) || 0) / 3);
    };
    return all.filter((e) => e.group === me.group && e.id !== exId).map((e) => ({ e, s: score(e), used: used.get(e.id) || 0 }))
      .sort((a, b) => b.s - a.s || a.e.name.localeCompare(b.e.name, 'ro')).slice(0, limit);
  }

  /* =================== CSV =================== */
  const csvCell = (v, sep) => {
    let s = v === null || v === undefined ? '' : String(v);
    // Un text care începe cu = + - @ ar fi rulat ca formulă la deschiderea în Excel.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return s.includes(sep) || /["\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const toCSV = (rows, sep) => rows.map((r) => r.map((v) => csvCell(v, sep)).join(sep)).join('\r\n') + '\r\n';
  const roNum = (n) => (isNum(n) ? String(round(n, 2)).replace('.', ',') : '');

  /* Toate seriile, pentru Excel în română (separator „;”, virgulă la zecimale, BOM). */
  function exportCSV(workouts, getInfo, tplName) {
    const rows = [['Data', 'Antrenament', 'Durata (min)', 'Exercițiu', 'Grupa', 'Sala', 'Superset', 'Tip', 'Seria', 'Kg', 'Repetări', 'RIR', '1RM estimat', 'Notă exercițiu', 'Notă antrenament']];
    St.sortedWorkouts(workouts).forEach((w) => w.exercises.forEach((e) => {
      const info = getInfo(e.exId);
      const line = (type, no, s, rir) => rows.push([w.date, tplName(w), w.durationMin || '', info.name, (D.GROUPS[info.group] || {}).label || '', e.gym || 'General', e.ss ? 'da' : '', type, no,
        roNum(s.kg || 0), s.reps, isNum(rir) ? rir : '', type === 'lucru' ? roNum(St.e1rm(s.kg, s.reps)) : '', [...(e.tags || []), e.note].filter(Boolean).join(' · '), [...(w.tags || []), w.note].filter(Boolean).join(' · ')]);
      if (okSet(e.warmup)) { line('încălzire', 1, e.warmup); (e.warmup.drops || []).filter(okSet).forEach((d, i) => line('încălzire', i + 2, d)); }
      e.sets.filter(okSet).forEach((s, i) => { line('lucru', i + 1, s, s.rir); (s.drops || []).filter(okSet).forEach((d) => line('drop', i + 1, d)); });
    }));
    return '﻿' + toCSV(rows, ';');
  }
  /* Coloanele aplicației Strong (acceptate la import de mai multe aplicații). Doar seriile de lucru;
   * un drop-set devine rând separat, fiindcă formatul nu are o notație confirmată pentru el. */
  function exportStrongCSV(workouts, getInfo, tplName) {
    const rows = [['Date', 'Workout Name', 'Duration', 'Exercise Name', 'Set Order', 'Weight', 'Reps', 'Distance', 'Seconds', 'Notes', 'Workout Notes', 'RPE']];
    const en = (name) => { const m = /\(([^)]+)\)\s*$/.exec(name); return m ? m[1] : name; };
    St.sortedWorkouts(workouts).forEach((w) => {
      const mins = w.durationMin || 0;
      const dur = String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0') + ':00';
      w.exercises.forEach((e) => {
        const info = getInfo(e.exId); let n = 0;
        const line = (s, rir) => { n += 1; rows.push([w.date + ' 18:00', tplName(w), dur, en(info.name), n, round(s.kg || 0, 2), info.timed ? '' : s.reps, '', info.timed ? s.reps : '', e.note || '', w.note || '', isNum(rir) ? 10 - rir : '']); };
        e.sets.filter(okSet).forEach((s) => { line(s, s.rir); (s.drops || []).filter(okSet).forEach((d) => line(d)); });
      });
    });
    return toCSV(rows, ',');
  }

  /* Parser CSV (ghilimele, separator detectat din antet). */
  function parseCSV(text) {
    const src = String(text).replace(/^﻿/, '');
    const head = src.slice(0, src.search(/[\r\n]|$/));
    const sep = [',', ';', '\t'].map((c) => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = []; let cell = ''; let q = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (q) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i += 1; } else q = false; } else cell += c; continue; }
      if (c === '"') q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i += 1; row.push(cell); cell = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
      else cell += c;
    }
    row.push(cell);
    if (row.some((x) => x !== '')) rows.push(row);
    return rows;
  }

  /* Coloanele se recunosc după nume, nu după poziție. */
  const COLS = {
    date: ['date', 'data', 'start time', 'start_time', 'workout date'],
    workout: ['workout name', 'antrenament', 'title', 'workout', 'workout title'],
    duration: ['duration', 'durata (min)', 'workout duration'],
    exercise: ['exercise name', 'exercitiu', 'exercise', 'exercise title', 'exercise_title'],
    order: ['set order', 'seria', 'set index', 'set_index', 'set'],
    type: ['tip', 'set type', 'set_type'],
    kg: ['weight', 'kg', 'weight kg', 'weight_kg', 'weight (kg)'],
    lb: ['weight lbs', 'weight_lbs', 'weight (lbs)', 'weight (lb)', 'lbs'],
    unit: ['weight unit', 'unit'],
    reps: ['reps', 'repetari', 'repetitions'],
    seconds: ['seconds', 'duration seconds', 'duration_seconds'],
    rpe: ['rpe'], rir: ['rir'],
    note: ['notes', 'nota exercitiu', 'exercise notes', 'exercise_notes'],
    wnote: ['workout notes', 'nota antrenament', 'description'],
    gym: ['sala', 'gym'],
  };
  const MONTHS_EN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function parseCsvDate(s) {
    const t = String(s || '').trim(); let m;
    let iso = null;
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t))) iso = [m[1], m[2], m[3]];
    else if ((m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})/.exec(t)) && MONTHS_EN[m[2].toLowerCase()]) iso = [m[3], MONTHS_EN[m[2].toLowerCase()], m[1]];
    else if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(t))) iso = [m[3], m[2], m[1]];   // zi.lună.an
    if (!iso) return null;
    const out = iso[0] + '-' + String(iso[1]).padStart(2, '0') + '-' + String(iso[2]).padStart(2, '0');
    const d = U.parseDate(out);
    return U.toISO(d) === out ? out : null;
  }
  function parseDuration(s) {
    const t = String(s || '').trim(); let m;
    if ((m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(t))) return m[3] !== undefined ? +m[1] * 60 + +m[2] : +m[1];
    if (/[hm]/i.test(t) && (m = /^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?/i.exec(t)) && (m[1] || m[2])) return (+m[1] || 0) * 60 + (+m[2] || 0);
    const n = U.parseNum(t); return n !== null && n > 0 && n < 1000 ? Math.round(n) : null;
  }
  const hash = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };

  /* Numele din alte aplicații → exercițiile din catalog. Cuvintele de echipament se compară separat,
   * ca „Bench Press (Dumbbell)” să nu ajungă la varianta cu bara. */
  const STOP = new Set(['cu', 'la', 'pe', 'din', 'the', 'a', 'with', 'on', 'de', 'si', 'in', 'machine', 'aparat']);
  const ALIAS = [
    [/^(flat )?bench press( barbell)?$/, 'bench'], [/^bench press dumbbell$|^dumbbell bench press$/, 'db_bench'], [/^incline bench press( barbell)?$/, 'incline_bench'],
    [/^incline bench press dumbbell$|^incline dumbbell press$/, 'chest_incline_db'], [/^squat( barbell)?$|^back squat$/, 'genuflexiuni'], [/^front squat( barbell)?$/, 'front_squat'],
    [/^deadlift( barbell)?$/, 'deadlift'], [/^romanian deadlift( barbell| dumbbell)?$/, 'rdl'], [/^(overhead|shoulder|military) press( barbell)?$/, 'ohp'],
    [/^(shoulder|overhead) press dumbbell$|^seated (shoulder|overhead) press dumbbell$/, 'umeri_gantere'], [/^leg press( machine)?$/, 'presa'], [/^lat pulldown( cable| machine)?$/, 'pulldown'],
    [/^pull ?up( bodyweight)?$/, 'tractiuni'], [/^chin ?up( bodyweight)?$/, 'chinups'], [/^(triceps |chest )?dips?( bodyweight)?$/, 'dips'], [/^push ?up( bodyweight)?$/, 'pushups'],
    [/^(seated )?(cable )?row( cable)?$|^seated cable row( v grip cable)?$/, 'pulley'], [/^bent over row( barbell)?$/, 'barbell_row'], [/^bicep(s)? curl barbell$|^barbell curl$/, 'barbell_curl'],
    [/^hammer curl( dumbbell)?$/, 'hammer_curl'], [/^face pull( cable)?$/, 'face_pull'], [/^hip thrust( barbell)?$/, 'hip_thrust'], [/^bulgarian split squat( dumbbell)?$/, 'bulgarian'],
    [/^plank$/, 'plank'], [/^goblet squat( kettlebell| dumbbell)?$/, 'goblet_squat'],
  ];
  const words = (s) => D.fold(s).replace(/[^a-z0-9]+/g, ' ').trim();
  function matchExercise(name, all) {
    const w = words(name);
    if (!w) return null;
    const exact = all.find((e) => words(e.name) === w);
    if (exact) return exact.id;
    // numele englezesc din paranteză, întreg („Machine lateral raise” ≠ „Lateral raise”)
    const english = all.find((e) => words((/\(([^)]+)\)\s*$/.exec(e.name) || [])[1] || '') === w);
    if (english) return english.id;
    for (const [re, id] of ALIAS) if (re.test(w) && all.some((e) => e.id === id)) return id;
    const key = (s) => words(s).split(' ').filter((x) => x && !STOP.has(x)).sort().join(' ');
    const k = key(name);
    if (!k) return null;
    for (const e of all) {
      const ro = e.name.replace(/\s*\(.*\)\s*$/, '');
      const en = (/\(([^)]+)\)\s*$/.exec(e.name) || [])[1] || '';
      if (key(ro) === k || (en && key(en) === k)) return e.id;
    }
    return null;
  }

  /* Text CSV → antrenamente gata de adăugat (nu schimbă nimic în aplicație).
   * o: { all, unit: 'kg' | 'lb' } → { ok, workouts, newExercises, skipped, needsUnit, sets } */
  function importCSV(text, o) {
    const rows = parseCSV(text);
    if (rows.length < 2) return { ok: false, error: 'Fișierul nu are rânduri de date.' };
    const head = rows[0].map((h) => D.fold(h).trim());
    const col = {};
    Object.keys(COLS).forEach((k) => { const i = head.findIndex((h) => COLS[k].includes(h)); if (i >= 0) col[k] = i; });
    const missing = [['date', 'data'], ['exercise', 'exercițiul'], ['reps', 'repetările']].filter(([k]) => col[k] === undefined && !(k === 'reps' && col.seconds !== undefined)).map((x) => x[1]);
    if (missing.length) return { ok: false, error: 'Nu recunosc coloanele pentru: ' + missing.join(', ') + '.' };
    const hasUnit = col.unit !== undefined || col.lb !== undefined || head[col.kg] !== 'weight';
    const get = (r, k) => (col[k] === undefined ? '' : String(r[col[k]] === undefined ? '' : r[col[k]]).trim());
    const byKey = new Map(); const created = new Map(); let skipped = 0; let sets = 0;
    rows.slice(1).forEach((r) => {
      const date = parseCsvDate(get(r, 'date'));
      const full = get(r, 'exercise');          // potrivirea se face pe numele întreg; doar cel nou se scurtează
      const name = full.slice(0, 60).trim();
      let reps = U.parseNum(get(r, 'reps'));
      if (!(reps > 0)) reps = U.parseNum(get(r, 'seconds'));
      if (!date || name.length < 2 || !(reps >= 1) || reps > 999) { skipped += 1; return; }
      let kg = U.parseNum(get(r, 'kg'));
      let lb = /lb/i.test(get(r, 'unit')) || (!hasUnit && o.unit === 'lb');
      if (kg === null && get(r, 'lb') !== '') { kg = U.parseNum(get(r, 'lb')); lb = true; }
      kg = round((kg || 0) * (lb ? 0.45359237 : 1), 2);
      if (kg < 0 || kg > 1000) { skipped += 1; return; }
      const title = get(r, 'workout').slice(0, 80) || 'Importat';
      const key = get(r, 'date') + '|' + title;
      if (!byKey.has(key)) {
        const day = U.parseDate(date); day.setHours(18, 0, 0, 0);
        byKey.set(key, { id: 'csv-' + hash(key) + '-' + date.replace(/-/g, ''), date, templateId: 'csv', title, tags: [], note: get(r, 'wnote').slice(0, 2000), exercises: [], durationMin: parseDuration(get(r, 'duration')), createdAt: day.getTime(), updatedAt: Date.now() });
      }
      const w = byKey.get(key);
      let exId = matchExercise(full, o.all);
      if (!exId) {
        const nk = words(full);
        if (!created.has(nk)) created.set(nk, { id: 'c-csv' + hash(nk), name, muscle: '', group: D.inferGroup(full) || null, custom: true });
        exId = created.get(nk).id;
      }
      let ex = w.exercises.find((e) => e.exId === exId);
      if (!ex) { ex = { uid: 'i' + hash(w.id + exId), exId, gym: get(r, 'gym') || 'General', tags: [], note: get(r, 'note').slice(0, 2000), warmup: null, sets: [] }; w.exercises.push(ex); }
      const type = D.fold(get(r, 'type')); const order = get(r, 'order');
      const s = { kg, reps: Math.round(reps) };
      sets += 1;
      if (/^(incalzire|warm)/.test(type) || /^w/i.test(order)) {
        if (!ex.warmup) ex.warmup = { kg, reps: s.reps, bw: kg === 0, done: true }; else (ex.warmup.drops = ex.warmup.drops || []).push(s);
        return;
      }
      if (/^drop/.test(type) || /^d/i.test(order)) {
        const last = ex.sets[ex.sets.length - 1];
        if (last) { last.drops.push(s); return; }
      }
      const set = Object.assign(s, { done: true, drops: [] });
      const rir = U.parseNum(get(r, 'rir')); const rpe = U.parseNum(get(r, 'rpe'));
      if (rir !== null && rir >= 0 && rir <= 10) set.rir = Math.min(4, Math.round(rir));
      else if (rpe !== null && rpe >= 5 && rpe <= 10) set.rir = Math.min(4, Math.round(10 - rpe));
      ex.sets.push(set);
    });
    const workouts = Array.from(byKey.values()).filter((w) => w.exercises.some((e) => e.sets.length || e.warmup));
    if (!workouts.length) return { ok: false, error: 'Nu am găsit nicio serie validă (dată, exercițiu, repetări).' };
    return { ok: true, workouts, newExercises: Array.from(created.values()), skipped, sets, needsUnit: !hasUnit && col.kg !== undefined };
  }

  global.GymCoach = {
    prefsFor, knownWeights, nextWeight, targets, plateau, backOff, weekStart, weekGoal, weekDays, estimateMinutes, deloadAdvice, warmupSteps, plates, repMaxTable,
    records, extraRecords, goalProgress, volumeByGroup, volumeZone, recovery, nextTemplate, alternatives,
    toCSV, exportCSV, exportStrongCSV, parseCSV, importCSV, matchExercise,
    STEP_OPTIONS, DELOAD_WEEKS, PLATEAU_SESSIONS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
