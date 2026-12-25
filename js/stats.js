/* =====================================================================
 * GymLog Pro — js/stats.js
 * ---------------------------------------------------------------------
 * Toate calculele, fără nicio legătură cu DOM-ul:
 *   • utilitare (date în română, formatare numere, escape HTML)
 *   • seria "de top", repetări totale, kg ridicate
 *   • detecția recordurilor personale (PR) — per exercițiu ȘI per sală
 *   • referința "Ultima dată" și comparația "Azi vs. Tura trecută"
 *   • rezumatul progresului în cuvinte simple
 *   • KPI-uri, distribuția pe grupe musculare, frecvența săptămânală
 *   • IMC și necesar caloric (Mifflin-St Jeor)
 *
 * Expune global: window.GymStats
 * ===================================================================== */
(function (global) {
  'use strict';

  const MONTHS = ['Ian', 'Feb', 'Mar', 'Apr', 'Mai', 'Iun', 'Iul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
  const DAYS = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'];
  const DAY_MS = 864e5;
  const pad = (n) => String(n).padStart(2, '0');

  /* =================== Utilitare =================== */
  const NUM_FMT = {};
  const util = {
    isNum: (v) => typeof v === 'number' && Number.isFinite(v),
    parseNum(str) {
      if (str === null || str === undefined) return null;
      const s = String(str).trim().replace(',', '.');
      if (s === '') return null;
      const n = parseFloat(s);
      return Number.isFinite(n) ? n : null;
    },
    parseDate(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); },
    toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); },
    today() { return util.toISO(new Date()); },
    addDays(iso, n) { const d = util.parseDate(iso); d.setDate(d.getDate() + n); return util.toISO(d); },
    daysBetween(a, b) { return Math.round((util.parseDate(b) - util.parseDate(a)) / DAY_MS); },
    fmtDate(iso) { const d = util.parseDate(iso); return d.getDate() + ' ' + MONTHS[d.getMonth()]; },
    fmtDateYear(iso) { const d = util.parseDate(iso); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); },
    fmtDateLong(iso) { const d = util.parseDate(iso); return DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); },
    monthName(iso) { return MONTHS_LONG[util.parseDate(iso).getMonth()]; },
    monthLabel(iso) { const d = util.parseDate(iso); return MONTHS_LONG[d.getMonth()] + ' ' + d.getFullYear(); },
    num(n, frac = 1) {
      if (!util.isNum(n)) return '–';
      if (!NUM_FMT[frac]) NUM_FMT[frac] = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: frac });   // refolosit: crearea lui e lentă
      return NUM_FMT[frac].format(n);
    },
    signed(n, frac = 1) { return (n > 0 ? '+' : n < 0 ? '−' : '') + util.num(Math.abs(n), frac); },
    pair(kg, reps) { return util.num(kg) + '×' + reps; },
    round(n, d = 2) { const f = Math.pow(10, d); return Math.round(n * f) / f; },
    clamp(n, a, b) { return Math.min(b, Math.max(a, n)); },
    uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); },
    esc(s) {
      return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    /* Plural românesc: 1 repetare · 5 repetări · 20 de repetări */
    plural(n, one, many) {
      const a = Math.abs(n);
      if (a === 1) return n + ' ' + one;
      const r = a % 100;
      return n + (a !== 0 && (r === 0 || r >= 20) ? ' de ' : ' ') + many;
    },
  };
  const { isNum, num, round, fmtDate, daysBetween } = util;

  /* =================== Seturi & exerciții =================== */
  /* Serie validă = are kg (0 = greutatea corpului) și cel puțin o repetare. */
  const validPair = (p) => p && isNum(p.kg) && isNum(p.reps) && p.reps > 0;
  const workSets = (wex) => (wex.sets || []).filter(validPair);
  const hasWork = (wex) => workSets(wex).length > 0;
  const hasAnyData = (wex) => hasWork(wex) || validPair(wex.warmup);

  /* "Scor de forță" intern (formula Epley) — folosit DOAR pentru a ordona/compara,
   * nu e afișat utilizatorului. La exercițiile la liber (0 kg) comparăm repetările. */
  const score = (kg, reps) => (kg > 0 ? kg * (1 + reps / 30) : reps);

  /* 1RM estimat (Epley): greutatea pe care ai putea-o ridica o singură dată.
   * Peste 12 repetări estimarea nu mai e de încredere → null. Nu se corectează cu RIR
   * (nu există o metodă validată pentru asta). */
  const E1RM_MAX_REPS = 12;
  function e1rm(kg, reps) {
    if (!(kg > 0) || !(reps >= 1) || reps > E1RM_MAX_REPS) return null;
    return reps === 1 ? kg : kg * (1 + reps / 30);
  }
  function bestE1rm(wex) {
    let b = null;
    for (const s of workSets(wex)) { const e = e1rm(s.kg, s.reps); if (e !== null && (b === null || e > b)) b = e; }
    return b === null ? null : round(b, 1);
  }

  /* Seria "de top" = cea mai grea; la egalitate, cea cu mai multe repetări. */
  function topSet(wex) {
    let best = null;
    for (const s of workSets(wex)) {
      if (!best || s.kg > best.kg || (s.kg === best.kg && s.reps > best.reps)) best = s;
    }
    return best ? { kg: best.kg, reps: best.reps } : null;
  }

  function totalReps(wex) {
    let t = 0;
    for (const s of workSets(wex)) {
      t += s.reps;
      for (const d of s.drops || []) if (validPair(d)) t += d.reps;
    }
    return t;
  }

  /* Total kg ridicați (kg × repetări), fără încălzire. */
  function volume(wex) {
    let v = 0;
    for (const s of workSets(wex)) {
      v += s.kg * s.reps;
      for (const d of s.drops || []) if (validPair(d)) v += d.kg * d.reps;
    }
    return v;
  }

  function bestScore(wex) {
    let b = 0;
    for (const s of workSets(wex)) b = Math.max(b, score(s.kg, s.reps));
    return b;
  }

  const workoutVolume = (w) => w.exercises.reduce((a, e) => a + volume(e), 0);
  const workoutSetCount = (w) => w.exercises.reduce((a, e) => a + workSets(e).length, 0);

  function sortedWorkouts(ws) {
    return ws.slice().sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
  }

  /* Index cronologic: exId → [{ date, workoutId, gym, top, totalReps, volume, score, ... }] */
  function buildIndex(workouts) {
    const idx = new Map();
    for (const w of sortedWorkouts(workouts)) {
      for (const wex of w.exercises) {
        const entry = {
          date: w.date, workoutId: w.id, gym: wex.gym || 'General', wex,
          top: topSet(wex), totalReps: totalReps(wex), volume: volume(wex),
          score: bestScore(wex), hasWork: hasWork(wex), e1rm: bestE1rm(wex),
        };
        if (!idx.has(wex.exId)) idx.set(wex.exId, []);
        idx.get(wex.exId).push(entry);
      }
    }
    return idx;
  }

  /* =================== Săli ===================
   * Sala se notează la fiecare exercițiu (`gym`), dar se alege o singură dată, pe antrenament.
   * Sala unui antrenament = cea pe care o au mai mult de jumătate dintre exerciții, cel puțin două (sau null). */
  function sessionGym(w) {
    const n = new Map();
    (w.exercises || []).forEach((e) => { const g = e.gym || 'General'; if (g !== 'General') n.set(g, (n.get(g) || 0) + 1); });
    for (const [g, c] of n) if (c > 1 && c * 2 > w.exercises.length) return g;
    return null;
  }
  /* Pentru un exercițiu: sală → a apărut prima dată ca sală a întregului antrenament (true) sau
   * ca etichetă pusă doar la acest exercițiu, adică un aparat anume (false).
   * Un antrenament cu un singur exercițiu nu spune care din două e, așa că decide restul istoricului. */
  const sessionGyms = (workouts) => new Set(workouts.map(sessionGym).filter(Boolean));
  function gymKinds(workouts, exId, places) {
    const kinds = new Map();
    const all = places || sessionGyms(workouts);
    for (const w of sortedWorkouts(workouts)) {
      for (const wex of w.exercises) {
        const g = wex.gym || 'General';
        if (wex.exId === exId && g !== 'General' && !kinds.has(g)) kinds.set(g, w.exercises.length === 1 ? all.has(g) : sessionGym(w) === g);
      }
    }
    return kinds;
  }
  /* Ce sesiuni se compară între ele la un exercițiu (țintă, record, „ultima dată”):
   *   – cele din aceeași sală;
   *   – cele fără sală notată („General”) cu cele din orice sală aleasă pentru tot antrenamentul:
   *     istoricul de dinainte să alegi o sală continuă, nu o ia de la zero.
   * Un aparat etichetat separat se compară doar cu el însuși, ca până acum.
   * asSession = sala antrenamentului în lucru, care încă nu apare în istoric. */
  function gymMatcher(workouts, exId, asSession, places) {
    const kinds = gymKinds(workouts, exId, places);
    if (asSession && asSession !== 'General' && !kinds.has(asSession)) kinds.set(asSession, true);
    return (a, b) => {
      const x = a || 'General'; const y = b || 'General';
      return x === y || (x === 'General' && kinds.get(y) === true) || (y === 'General' && kinds.get(x) === true);
    };
  }

  /* =================== Recorduri personale (PR) ===================
   * Pentru fiecare exercițiu + sală, în ordine cronologică:
   *   – prima sesiune = reperul (nu e PR)
   *   – PR de greutate: seria de top e mai grea decât orice dinainte
   *   – PR de repetări: aceeași greutate maximă, dar mai multe repetări */
  function detectPRs(workouts) {
    const list = [];
    const places = sessionGyms(workouts);
    for (const [exId, entries] of buildIndex(workouts)) {
      const best = new Map(); // sală → { kg, reps }
      const same = entries.some((e) => e.gym !== 'General') ? gymMatcher(workouts, exId, null, places) : () => true;
      for (const e of entries) {
        if (!e.hasWork) continue;
        const t = e.top;
        let prev = null;
        for (const [g, b] of best) if (same(g, e.gym) && (!prev || b.kg > prev.kg || (b.kg === prev.kg && b.reps > prev.reps))) prev = b;
        if (!prev) { best.set(e.gym, { kg: t.kg, reps: t.reps }); continue; }
        let pr = null;
        if (t.kg > prev.kg) pr = { type: 'kg', delta: round(t.kg - prev.kg) };
        else if (t.kg === prev.kg && t.reps > prev.reps) pr = { type: 'reps', delta: t.reps - prev.reps };
        if (pr) {
          list.push(Object.assign({ exId, date: e.date, workoutId: e.workoutId, gym: e.gym, kg: t.kg, reps: t.reps, prev: { kg: prev.kg, reps: prev.reps } }, pr));
          best.set(e.gym, { kg: t.kg, reps: t.reps });
        }
      }
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }

  /* Cel mai bun rezultat de până acum (pentru badge-ul "Record!" în timpul antrenamentului). */
  function recordFor(workouts, exId, gym, excludeId, asSession) {
    let rec = null;
    const same = gymMatcher(workouts, exId, asSession);
    for (const w of workouts) {
      if (w.id === excludeId) continue;
      for (const wex of w.exercises) {
        if (wex.exId !== exId || !same(wex.gym, gym)) continue;
        const t = topSet(wex);
        if (t && (!rec || t.kg > rec.kg || (t.kg === rec.kg && t.reps > rec.reps))) rec = { kg: t.kg, reps: t.reps, date: w.date };
      }
    }
    return rec;
  }

  /* =================== "Ultima dată" ===================
   * Caută cea mai recentă sesiune a exercițiului care trece filtrul `pred`.
   * Preferă aceeași sală; dacă nu există, întoarce ultima sesiune din orice sală
   * (marcată cu sameGym:false, ca UI-ul să avertizeze). */
  function lastReference(workouts, exId, gym, pred, requireWork, asSession) {
    const desc = sortedWorkouts(workouts).reverse();
    const same = gymMatcher(workouts, exId, asSession);
    let anyGym = null;
    for (const w of desc) {
      if (pred && !pred(w)) continue;
      for (const wex of w.exercises) {
        if (wex.exId !== exId) continue;
        if (requireWork ? !hasWork(wex) : !hasAnyData(wex)) continue;
        if (same(wex.gym, gym)) return { workout: w, wex, sameGym: true };
        if (!anyGym) anyGym = { workout: w, wex, sameGym: false };
      }
    }
    return anyGym;
  }

  /* Ultima sală folosită pentru un exercițiu (șabloanele o preiau automat). */
  function lastGymFor(workouts, exId) {
    const desc = sortedWorkouts(workouts).reverse();
    for (const w of desc) for (const wex of w.exercises) if (wex.exId === exId) return wex.gym || 'General';
    return 'General';
  }

  /* Sala unui exercițiu când antrenamentul nu are una: rămâne doar eticheta pusă separat unui aparat. */
  function ownGymFor(workouts, exId) {
    const g = lastGymFor(workouts, exId);
    return g !== 'General' && gymKinds(workouts, exId).get(g) === false ? g : 'General';
  }

  /* Compară două serii { kg, reps } → diferențe + verdict up / same / down. */
  function compareSets(cur, prev) {
    if (!cur || !prev) return null;
    const dKg = round(cur.kg - prev.kg);
    const dReps = cur.reps - prev.reps;
    let status = 'same';
    if (dKg !== 0 || dReps !== 0) {
      const a = score(cur.kg, cur.reps);
      const b = score(prev.kg, prev.reps);
      const rel = b ? (a - b) / b : a - b;
      status = rel > 0.004 ? 'up' : rel < -0.004 ? 'down' : 'same';
      // dacă greutatea a crescut și repetările nu au scăzut, e clar progres
      if (dKg > 0 && dReps >= 0) status = 'up';
      if (dKg < 0 && dReps <= 0) status = 'down';
    }
    return { dKg, dReps, status };
  }

  /* "Azi vs. Tura trecută": fiecare exercițiu al antrenamentului vs. sesiunea lui anterioară. */
  function compareWorkout(workouts, workout) {
    const sorted = sortedWorkouts(workouts);
    const pos = sorted.findIndex((w) => w.id === workout.id);
    const before = new Set(sorted.slice(0, pos < 0 ? sorted.length : pos).map((w) => w.id));
    return workout.exercises.filter(hasWork).map((wex) => {
      const cur = topSet(wex);
      const ref = lastReference(workouts, wex.exId, wex.gym, (w) => before.has(w.id), true);
      if (!ref) return { wex, cur, prev: null, status: 'new' };
      const prev = topSet(ref.wex);
      return Object.assign(
        { wex, cur, prev, prevDate: ref.workout.date, sameGym: ref.sameGym, prevGym: ref.wex.gym, dTotal: totalReps(wex) - totalReps(ref.wex) },
        compareSets(cur, prev),
      );
    });
  }

  /* =================== Serii pentru graficul de progres =================== */
  function gymsFor(workouts, exId) {
    const set = new Set();
    for (const e of buildIndex(workouts).get(exId) || []) if (e.hasWork) set.add(e.gym);
    return Array.from(set);
  }

  function progressSeries(workouts, exId, gymFilter) {
    const prIds = new Set(detectPRs(workouts).filter((p) => p.exId === exId).map((p) => p.workoutId + '|' + p.gym));
    return (buildIndex(workouts).get(exId) || [])
      .filter((e) => e.hasWork && (!gymFilter || gymFilter === 'all' || e.gym === gymFilter))
      .map((e) => ({
        date: e.date, workoutId: e.workoutId, gym: e.gym,
        maxKg: e.top.kg, topReps: e.top.reps, totalReps: e.totalReps, volume: e.volume, score: e.score, e1rm: e.e1rm,
        isPR: prIds.has(e.workoutId + '|' + e.gym),
      }));
  }

  /* Reperul „acum o lună”: valoarea anterioară cea mai apropiată de 30 de zile înaintea ultimei. */
  function monthBase(list) {
    const last = list[list.length - 1];
    return list.slice(0, -1).reduce((b, s) => {
      const d = Math.abs(daysBetween(s.date, last.date) - 30);
      return !b || d < b.d ? { s, d } : b;
    }, null).s;
  }
  const agoText = (span) => (span >= 25 && span <= 38 ? 'acum o lună' : span < 25 ? 'acum ' + util.plural(span, 'zi', 'zile') : 'acum ' + util.plural(Math.round(span / 7), 'săptămână', 'săptămâni'));

  /* Rezumatul unui singur indicator (greutate, maximă estimată, volum).
   * points: [{ date, value, reps? }] în ordinea datei; tol = diferența relativă sub care spunem „la fel”.
   * La aceeași valoare decid repetările, dacă există. */
  function indicatorSummary(points, tol = 0) {
    if (!points.length) return null;
    const last = points[points.length - 1];
    const best = points.reduce((b, p) => (!b || p.value > b.value || (p.value === b.value && (p.reps || 0) > (b.reps || 0)) ? p : b), null);
    const out = { count: points.length, first: points[0], last, best, verdict: 'new' };
    if (points.length < 2) return out;
    const base = monthBase(points);
    const d = round(last.value - base.value);
    const dReps = isNum(last.reps) && isNum(base.reps) ? last.reps - base.reps : 0;
    const same = Math.abs(d) <= Math.abs(base.value) * tol;
    Object.assign(out, { base, d: same ? 0 : d, dReps, ago: agoText(daysBetween(base.date, last.date)), total: round(last.value - points[0].value) });
    out.verdict = !same ? (d > 0 ? 'up' : 'down') : dReps > 0 ? 'up' : dReps < 0 ? 'down' : 'same';
    return out;
  }

  /* Rezumat în cuvinte simple (HTML cu <b> și clase de culoare). */
  function progressSummary(series) {
    if (!series.length) return null;
    const up = (t) => '<b class="t-up">' + t + '</b>';
    const down = (t) => '<b class="t-down">' + t + '</b>';
    const last = series[series.length - 1];
    const best = series.reduce((b, s) => (!b || s.maxKg > b.maxKg || (s.maxKg === b.maxKg && s.topReps > b.topReps) ? s : b), null);
    const out = { sessions: series.length, best, last, lines: [] };

    if (series.length < 2) {
      out.verdict = 'new';
      out.lines.push('Ai un singur antrenament (' + fmtDate(last.date) + ': <b>' + util.pair(last.maxKg, last.topReps) + '</b>). După următorul vezi cum progresezi.');
      return out;
    }

    const base = monthBase(series);
    const ago = agoText(daysBetween(base.date, last.date));

    const dKg = round(last.maxKg - base.maxKg);
    const dTot = last.totalReps - base.totalReps;
    const dTop = last.topReps - base.topReps;

    let s1;
    if (dKg > 0) s1 = 'Ai crescut cu ' + up('+' + num(dKg) + ' kg') + ' la greutatea maximă (' + num(base.maxKg) + ' → ' + num(last.maxKg) + ' kg)';
    else if (dKg < 0) s1 = 'Greutatea maximă a scăzut cu ' + down(num(-dKg) + ' kg') + ' (' + num(base.maxKg) + ' → ' + num(last.maxKg) + ' kg)';
    else s1 = 'Ai păstrat greutatea maximă de <b>' + num(last.maxKg) + ' kg</b>';
    const s2 = dTot > 0 ? 'și ai făcut ' + up('+' + util.plural(dTot, 'repetare', 'repetări')) + ' în total'
      : dTot < 0 ? 'cu ' + down(util.plural(-dTot, 'repetare', 'repetări')) + ' mai puțin în total'
        : 'cu același număr total de repetări';
    out.lines.push(s1 + ' ' + s2 + ', față de <b>' + fmtDate(base.date) + '</b> (' + ago + ').');

    if (dKg === 0 && dTop > 0) out.lines.push('La ' + num(last.maxKg) + ' kg ai reușit <b>' + last.topReps + ' repetări</b> (înainte: ' + base.topReps + '): ești mai puternic, chiar dacă greutatea e aceeași.');
    if (dKg === 0 && dTop < 0) out.lines.push('La ' + num(last.maxKg) + ' kg ai făcut ' + last.topReps + ' repetări (înainte: ' + base.topReps + '). Poate fi doar oboseală: încearcă din nou, cu pauze puțin mai lungi.');
    if (dKg > 0 && dTop < 0) out.lines.push('E normal să faci mai puține repetări când crești greutatea. Următorul pas: mai multe repetări la ' + num(last.maxKg) + ' kg.');

    const first = series[0];
    if (first !== base) {
      const fk = round(last.maxKg - first.maxKg);
      out.lines.push('De la primul antrenament (' + fmtDate(first.date) + '): ' + (fk > 0 ? up('+' + num(fk) + ' kg') : fk < 0 ? down('−' + num(-fk) + ' kg') : '<b>aceeași greutate</b>') + ' la greutatea maximă.');
    }

    const rel = base.score ? (last.score - base.score) / base.score : 0;
    out.verdict = rel > 0.01 ? 'up' : rel < -0.01 ? 'down' : 'same';
    out.base = base;
    return out;
  }

  /* =================== KPI-uri =================== */
  function biggestProgress(workouts) {
    let best = null;
    const places = sessionGyms(workouts);
    for (const [exId, entries] of buildIndex(workouts)) {
      const byGym = new Map();
      const same = entries.some((e) => e.gym !== 'General') ? gymMatcher(workouts, exId, null, places) : () => true;
      for (const e of entries) if (e.hasWork && !byGym.has(e.gym)) byGym.set(e.gym, entries.filter((x) => x.hasWork && same(x.gym, e.gym)));
      for (const [gym, list] of byGym) {
        if (list.length < 2) continue;
        const a = list[0];
        const b = list[list.length - 1];
        if (!(a.score > 0)) continue;
        const pct = (b.score - a.score) / a.score;
        if (!best || pct > best.pct) {
          best = { exId, gym, first: a, last: b, pct, dKg: round(b.top.kg - a.top.kg), dReps: b.top.reps - a.top.reps };
        }
      }
    }
    return best;
  }

  function kpis(workouts) {
    const ws = sortedWorkouts(workouts);
    if (!ws.length) return null;
    const first = ws[0].date;
    const last = ws[ws.length - 1].date;
    const weeks = Math.max(1, (daysBetween(first, last) + 1) / 7);
    const prs = detectPRs(ws);
    const monthKey = last.slice(0, 7);
    return {
      total: ws.length,
      first, last,
      perWeek: ws.length / weeks,
      last4w: ws.filter((w) => daysBetween(w.date, last) < 28).length,
      prs,
      prMonth: prs.filter((p) => p.date.startsWith(monthKey)),
      monthName: util.monthName(last),
      best: biggestProgress(ws),
      totalVolume: ws.reduce((a, w) => a + workoutVolume(w), 0),
    };
  }

  /* Rezumatul unei luni ('YYYY-MM'). avgMin = null dacă niciun antrenament nu are durata măsurată. */
  function monthSummary(workouts, month) {
    const ws = workouts.filter((w) => w.date.startsWith(month));
    const timed = ws.filter((w) => w.durationMin > 0);
    return {
      count: ws.length,
      days: new Set(ws.map((w) => w.date)).size,
      sets: ws.reduce((a, w) => a + workoutSetCount(w), 0),
      volume: ws.reduce((a, w) => a + workoutVolume(w), 0),
      prs: detectPRs(workouts).filter((p) => p.date.startsWith(month)).length,
      avgMin: timed.length ? Math.round(timed.reduce((a, w) => a + w.durationMin, 0) / timed.length) : null,
    };
  }

  /* Distribuția seriilor de lucru pe grupe musculare.
   * opts:
   *   range   – 'last' (ultimul antrenament) | număr de zile (7 / 30 / 90) | 0 (tot istoricul)
   *   today   – data de referință (ISO); fereastra de N zile se termină AZI, nu la ultimul antrenament
   *   resolve – exId → { group } (exercițiul din catalog sau creat de utilizator)
   *   groups, order – definițiile grupelor (cheie → { label, color, zone }) și ordinea lor
   *   zones, zoneOrder – opțional: agregare pe zone mari (Picioare, Brațe, …)
   * Se numără DOAR seriile de lucru reale (repetări > 0); încălzirea nu intră.
   * Exercițiile cu grupă necunoscută intră într-o categorie separată („Fără grupă”),
   * nu sunt atribuite pe ascuns altei grupe.
   * Rezultat: items (cu sets, sessions, pct), total, unworked (grupe cu 0 serii),
   * planned (grupe planificate dar nelucrate, din workout.skipped), start/end, workouts. */
  function groupDistribution(workouts, opts) {
    const { range = 30, today = util.today(), resolve, groups, order, zones, zoneOrder } = opts;
    const ws = sortedWorkouts(workouts);
    const useZones = !!(zones && zoneOrder);
    const keyOf = (g) => (groups[g] ? (useZones ? groups[g].zone : g) : '__none');
    const keys = useZones ? zoneOrder : order;
    const defs = useZones ? zones : groups;
    const items = keys.map((k) => ({ key: k, label: defs[k].label, color: defs[k].color, sets: 0, sessions: 0 }));
    const none = { key: '__none', label: 'Fără grupă', color: '#64748b', sets: 0, sessions: 0 };
    const out = { items, total: 0, unworked: [], planned: [], start: null, end: null, workouts: 0, unknownSets: 0 };
    if (!ws.length) { out.unworked = items.map((i) => i.key); return out; }
    let inRange;
    if (range === 'last') inRange = [ws[ws.length - 1]];
    else if (range) inRange = ws.filter((w) => daysBetween(w.date, today) < range);
    else inRange = ws.slice();
    const plannedOnly = new Set();
    for (const w of inRange) {
      const seen = new Set();
      for (const wex of w.exercises) {
        const n = workSets(wex).length;
        if (!n) continue;                                  // doar încălzire / gol → nu e lucrat
        const k = keyOf((resolve(wex.exId) || {}).group);
        const it = k === '__none' ? none : items.find((i) => i.key === k);
        it.sets += n;
        seen.add(it);
      }
      seen.forEach((it) => { it.sessions += 1; });
      for (const exId of w.skipped || []) plannedOnly.add(keyOf((resolve(exId) || {}).group));
    }
    if (none.sets) items.push(none);
    out.unknownSets = none.sets;
    out.total = items.reduce((a, i) => a + i.sets, 0);
    items.forEach((i) => { i.pct = out.total ? i.sets / out.total : 0; });
    out.unworked = items.filter((i) => i.key !== '__none' && i.sets === 0).map((i) => i.key);
    out.planned = out.unworked.filter((k) => plannedOnly.has(k));
    out.workouts = inRange.length;
    out.start = inRange.length ? inRange[0].date : null;
    out.end = inRange.length ? inRange[inRange.length - 1].date : null;
    return out;
  }

  /* Antrenamente pe săptămână (luni–duminică), ultimele N săptămâni până la ultimul antrenament. */
  function weeklyCounts(workouts, n) {
    const ws = sortedWorkouts(workouts);
    const endIso = ws.length ? ws[ws.length - 1].date : util.today();
    const monday = (iso) => { const d = util.parseDate(iso); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return util.toISO(d); };
    const endWeek = monday(endIso);
    const weeks = [];
    for (let i = n - 1; i >= 0; i--) weeks.push({ start: util.addDays(endWeek, -7 * i), count: 0 });
    for (const w of ws) {
      const wk = weeks.find((x) => x.start === monday(w.date));
      if (wk) wk.count += 1;
    }
    return weeks.map((w) => Object.assign(w, { label: fmtDate(w.start) }));
  }

  /* =================== Corp: IMC & calorii =================== */
  const GOALS = {
    hipertrofie: { label: 'Masă musculară', delta: 300, protein: 1.8, short: 'masă musculară' },
    forta:       { label: 'Forță',       delta: 200, protein: 1.8, short: 'forță' },
    definire:    { label: 'Slăbire',     delta: -400, protein: 2.2, short: 'slăbire' },
  };
  const ACTIVITY = [
    { v: 1.2,   label: 'Puțin activ: birou, fără sport' },
    { v: 1.375, label: 'Ușor activ: 1–2 antrenamente pe săptămână' },
    { v: 1.55,  label: 'Activ: 3–4 antrenamente pe săptămână' },
    { v: 1.725, label: 'Foarte activ: 5–6 antrenamente pe săptămână' },
  ];

  function bmi(heightCm, kg) {
    if (!(heightCm > 0) || !(kg > 0)) return null;
    const v = kg / Math.pow(heightCm / 100, 2);
    let cat;
    if (v < 18.5) cat = { key: 'under', label: 'Subponderal', color: '#60a5fa' };
    else if (v < 25) cat = { key: 'normal', label: 'Normal', color: '#32d6a0' };
    else if (v < 30) cat = { key: 'over', label: 'Supraponderal / masă musculară', color: '#fbbf24' };
    else cat = { key: 'obese', label: 'Obezitate', color: '#f87171' };
    return { value: round(v, 1), cat, pct: util.clamp((v - 15) / 20, 0, 1) };
  }

  function calories(profile, kg) {
    const { sex, age, height, goal, activity } = profile;
    if (!(kg > 0) || !(height > 0) || !(age > 0)) return null;
    const bmr = 10 * kg + 6.25 * height - 5 * age + (sex === 'F' ? -161 : 5);
    const maintenance = Math.round((bmr * (activity || 1.55)) / 10) * 10;
    const g = GOALS[goal] || GOALS.hipertrofie;
    return {
      bmr: Math.round(bmr), maintenance, target: maintenance + g.delta, delta: g.delta,
      protein: Math.round(kg * g.protein), proteinPerKg: g.protein, goal: g,
    };
  }

  function weightTrend(log, goal) {
    if (!log || log.length < 2) return null;
    const a = log[0];
    const b = log[log.length - 1];
    const diff = round(b.kg - a.kg, 1);
    const weeks = Math.max(1, daysBetween(a.date, b.date) / 7);
    const perWeek = round(diff / weeks, 2);
    let status = 'ok';
    let advice;
    if (goal === 'definire') {
      if (perWeek <= -0.2 && perWeek >= -0.8) advice = 'Slăbești într-un ritm sănătos.';
      else if (perWeek < -0.8) { status = 'warn'; advice = 'Scazi destul de repede — atenție să nu pierzi și masă musculară.'; }
      else { status = 'warn'; advice = 'Greutatea nu scade — redu puțin caloriile sau crește activitatea.'; }
    } else if (goal === 'forta') {
      advice = Math.abs(perWeek) <= 0.4 ? 'Greutate stabilă — perfect pentru antrenamentul de forță.' : 'Greutatea se schimbă vizibil; la forță contează mai ales progresul la sală.';
    } else {
      if (perWeek >= 0.1 && perWeek <= 0.5) advice = 'Crești într-un ritm bun pentru masă musculară (ideal: 0,1–0,5 kg pe săptămână).';
      else if (perWeek > 0.5) { status = 'warn'; advice = 'Crești destul de repede, iar o parte poate fi grăsime. Mănâncă puțin mai puțin.'; }
      else { status = 'warn'; advice = 'Greutatea nu crește — pentru masă musculară mănâncă puțin mai mult.'; }
    }
    return { first: a, last: b, diff, perWeek, status, advice };
  }

  /* =================== Istoric de recorduri pe exercițiu ===================
   * Pentru fiecare sală: reperul inițial (prima sesiune) + fiecare record nou.
   * Întoarce lista de la cel mai nou la cel mai vechi. */
  function prHistory(workouts, exId, gymFilter) {
    const entries = (buildIndex(workouts).get(exId) || []).filter((e) => e.hasWork);
    const out = [];
    const same = gymMatcher(workouts, exId);
    const seenGym = new Set();
    for (const e of entries) {
      const known = [...seenGym].some((g) => same(g, e.gym));
      seenGym.add(e.gym);
      if (known) continue;                     // continuă un istoric existent, nu e un reper nou
      out.push({ type: 'base', date: e.date, gym: e.gym, kg: e.top.kg, reps: e.top.reps, workoutId: e.workoutId });
    }
    detectPRs(workouts).filter((p) => p.exId === exId).forEach((p) => {
      out.push({ type: p.type, date: p.date, gym: p.gym, kg: p.kg, reps: p.reps, delta: p.delta, prev: p.prev, workoutId: p.workoutId });
    });
    return out
      .filter((r) => !gymFilter || gymFilter === 'all' || r.gym === gymFilter)
      .sort((a, b) => b.date.localeCompare(a.date) || (a.type === 'base' ? 1 : -1));
  }

  /* =================== Greutate țintă ===================
   * Ritmul se calculează din cântăririle ultimelor 8 săptămâni (până la ultima). */
  function targetEta(log, target) {
    if (!(target > 0) || !log || !log.length) return null;
    const last = log[log.length - 1];
    const remaining = round(target - last.kg, 1);
    const out = { target, current: last.kg, remaining, reached: Math.abs(remaining) <= 0.2 };
    if (out.reached) return out;
    const recent = log.filter((e) => daysBetween(e.date, last.date) <= 56);
    if (recent.length < 2) return Object.assign(out, { status: 'noTrend' });
    const first = recent[0];
    const weeks = daysBetween(first.date, last.date) / 7;
    if (weeks < 1) return Object.assign(out, { status: 'noTrend' });
    const perWeek = round((last.kg - first.kg) / weeks, 2);
    out.perWeek = perWeek;
    if (Math.abs(perWeek) < 0.05) return Object.assign(out, { status: 'flat' });
    if (Math.sign(perWeek) !== Math.sign(remaining)) return Object.assign(out, { status: 'away' });
    const weeksLeft = Math.ceil(remaining / perWeek);
    return Object.assign(out, { status: 'eta', weeksLeft, date: util.addDays(last.date, weeksLeft * 7) });
  }

  /* Valorile unei măsurători în timp: [{ date, value }] */
  function measureSeries(log, id) {
    return (log || []).filter((e) => e.values && e.values[id] > 0).map((e) => ({ date: e.date, value: e.values[id] }));
  }

  global.GymStats = {
    util,
    GOALS, ACTIVITY,
    workSets, hasWork, hasAnyData, topSet, totalReps, volume, score, e1rm, bestE1rm,
    workoutVolume, workoutSetCount, sortedWorkouts, buildIndex,
    sessionGym, gymMatcher, ownGymFor,
    detectPRs, recordFor, lastReference, lastGymFor, compareSets, compareWorkout,
    gymsFor, progressSeries, progressSummary, indicatorSummary, biggestProgress, kpis,
    monthSummary, groupDistribution, weeklyCounts,
    bmi, calories, weightTrend,
    prHistory, targetEta, measureSeries,
  };
})(window);
