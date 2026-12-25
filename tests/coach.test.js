/* =====================================================================
 * GymLog Pro — teste pentru calcule (js/coach.js + js/stats.js), fără browser
 *   node tests/coach.test.js
 * ===================================================================== */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..');
const win = { console, addEventListener() {}, document: { addEventListener() {} }, setTimeout, clearTimeout };
win.window = win;
vm.createContext(win);
['data', 'storage', 'stats', 'coach'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f + '.js'), 'utf8'), win, { filename: f + '.js' }));
const { GymData: D, GymStorage: S, GymStats: St, GymCoach: C } = win;
const plain = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));
const eq = (a, b) => assert.deepStrictEqual(plain(a), plain(b));

let ok = 0; let bad = 0;
function test(name, fn) {
  try { const i = fn(); ok += 1; console.log('TRECUT  ' + name + (i ? '  · ' + i : '')); }
  catch (e) { bad += 1; console.log('EȘUAT   ' + name + '  · ' + String(e.message).split('\n').slice(0, 12).join(' ')); }
}
const info = (id) => D.EXERCISES.find((e) => e.id === id) || { id, name: '?', group: null };
let n = 0;
const W = (date, list, o) => Object.assign({ id: 'w' + (++n), date, templateId: 't', title: 'T', tags: [], note: '', durationMin: 60, exercises: list.map(([exId, sets, gym]) => ({ uid: 'u' + (++n), exId, gym: gym || 'General', tags: [], note: '', warmup: null, sets: sets.map(([kg, reps, rir]) => Object.assign({ kg, reps, done: true, drops: [] }, rir === undefined ? {} : { rir })) })) }, o);
const settings = (x) => Object.assign(D.defaultSettings(), x);
const target = (ws, exId, today, o = {}) => {
  const i = info(exId);
  return C.targets(Object.assign({ ref: St.lastReference(ws, exId, o.gym || 'General'), info: i, prefs: C.prefsFor(settings(o.settings), i), today, workouts: ws }, o));
};
const T = (r) => plain(r.sets).map((s) => (s ? s.kg + 'x' + s.reps : '-')).join(' ');

/* ---------- Ținta (progresie dublă) ---------- */
test('Țintă: aceeași greutate, sub maxim → +1 repetare', () => { const r = target([W('2026-12-20', [['bench', [[80, 10], [80, 9], [80, 8]]]])], 'bench', '2026-12-23'); assert.equal(T(r), '80x11 80x10 80x9'); });
test('Țintă: toate seriile la maxim → +2,5 kg și înapoi la minim', () => { const r = target([W('2026-12-20', [['bench', [[80, 12], [80, 12], [80, 13]]]])], 'bench', '2026-12-23'); assert.equal(T(r), '82.5x8 82.5x8 82.5x8'); });
test('Țintă: o serie la maxim, restul nu → greutatea nu crește încă', () => { const r = target([W('2026-12-20', [['bench', [[80, 12], [80, 10]]]])], 'bench', '2026-12-23'); assert.equal(T(r), '80x12 80x11'); });
test('Țintă: piramidă → fiecare serie urcă separat', () => { const r = target([W('2026-12-20', [['presa', [[100, 14], [140, 12], [165, 6]]]])], 'presa', '2026-12-23'); assert.equal(T(r), '105x8 145x8 165x7'); });
test('Țintă: folosește o greutate existentă în sală dacă e la cel mult un pas', () => { const ws = [W('2026-12-10', [['umeri_gantere', [[19, 8]]]]), W('2026-12-20', [['umeri_gantere', [[18, 12]]]])]; assert.equal(T(target(ws, 'umeri_gantere', '2026-12-23')), '19x8'); });
test('Țintă: RIR 3 data trecută → +2 repetări', () => { const r = target([W('2026-12-20', [['bench', [[80, 8, 3], [80, 8, 1]]]])], 'bench', '2026-12-23'); assert.equal(T(r), '80x10 80x9'); });
test('Țintă: după 22 de zile pauză repeți valorile', () => { const r = target([W('2026-12-01', [['bench', [[80, 12], [80, 12]]]])], 'bench', '2026-12-23'); assert.equal(r.mode, 'repeat'); assert.equal(T(r), '80x12 80x12'); });
test('Țintă: altă sală → nicio propunere', () => { const r = target([W('2026-12-20', [['bench', [[80, 12]], 'World Class']])], 'bench', '2026-12-23'); assert.equal(r.mode, 'othergym'); assert.equal(r.sets.length, 0); });
test('Țintă: săptămână de descărcare → −10% și jumătate din serii', () => { const r = target([W('2026-12-20', [['bench', [[100, 8], [100, 8], [100, 8], [100, 8]]]])], 'bench', '2026-12-23', { deload: true }); assert.equal(T(r), '90x8 90x8 - -'); });
test('Țintă: la liber → repetări, fără kg', () => { const r = target([W('2026-12-20', [['tractiuni', [[0, 8], [0, 12]]]])], 'tractiuni', '2026-12-23'); assert.equal(T(r), '0x9 0x13'); });
test('Țintă: exercițiu pe timp → +5 secunde', () => { const r = target([W('2026-12-20', [['plank', [[0, 40]]]])], 'plank', '2026-12-23'); assert.equal(T(r), '0x45'); });
test('Țintă: intervalul și pasul alese de utilizator au prioritate', () => { const r = target([W('2026-12-20', [['bench', [[80, 5], [80, 5]]]])], 'bench', '2026-12-23', { settings: { exPrefs: { bench: { min: 3, max: 5, step: 1.25 } } } }); assert.equal(T(r), '81.25x3 81.25x3'); });
test('Țintă: fără istoric → null', () => assert.equal(target([], 'bench', '2026-12-23'), null));

/* ---------- Stagnare / descărcare ---------- */
test('Stagnare: 3 sesiuni fără progres → semnalată; 2 → nu', () => {
  const ws = ['2026-12-01', '2026-12-05', '2026-12-09'].map((d) => W(d, [['bench', [[80, 8], [80, 8]]]]));
  assert.equal(C.plateau(ws, 'bench', 'General'), null);
  ws.push(W('2026-12-13', [['bench', [[80, 8], [80, 7]]]]));
  assert.equal(C.plateau(ws, 'bench', 'General').sessions, 3);
  ws.push(W('2026-12-17', [['bench', [[82.5, 8]]]]));
  assert.equal(C.plateau(ws, 'bench', 'General'), null);
});
test('Descărcare: propusă după 6 săptămâni la rând cu cel puțin 2 antrenamente', () => {
  const ws = [];
  for (let k = 0; k < 6; k++) { const mon = St.util.addDays('2026-11-16', 7 * k); ws.push(W(mon, [['bench', [[80, 8]]]]), W(St.util.addDays(mon, 2), [['bench', [[80, 8]]]])); }
  const a = C.deloadAdvice(ws, settings(), '2026-12-23');
  assert.equal(a.weeks, 6); assert.equal(a.suggest, true);
  const b = C.deloadAdvice(ws, settings({ deloadUntil: '2026-12-27' }), '2026-12-23');
  assert.equal(b.active, true); assert.equal(b.suggest, false);
  const c = C.deloadAdvice(ws, settings({ deloadUntil: '2026-12-06' }), '2026-12-23');
  assert.equal(c.weeks, 3, 'numără doar săptămânile de după descărcare: ' + c.weeks);
});

/* ---------- Încălzire, discuri, 1RM ---------- */
test('Încălzire: 100 kg la bară → 40×5, 60×5, 80×3', () => eq(C.warmupSteps(100, { step: 2.5, bar: 20 }).map((s) => [s.kg, s.reps]), [[40, 5], [60, 5], [80, 3]]));
test('Încălzire: la greutate mică nu coboară sub bară și nu se repetă', () => eq(C.warmupSteps(30, { step: 2.5, bar: 20 }).map((s) => s.kg), [20, 22.5]));
test('Discuri: 100 kg / bară 20 → 25 + 15 pe o parte', () => { const r = C.plates(100, 20, D.PLATES); eq(r.perSide.reduce((a, b) => a + b, 0), 40); assert.equal(r.exact, true); assert.equal(r.perSide.length, 2); });
test('Discuri: 82,5 → 31,25 pe parte, exact', () => { const r = C.plates(82.5, 20, D.PLATES); eq(r.perSide, [25, 5, 1.25]); });
test('Discuri: alege combinația exactă și când varianta „lacomă” ar rata-o', () => { const r = C.plates(80, 20, [20, 15]); eq(r.perSide, [15, 15]); assert.equal(r.exact, true); });
test('Discuri: greutate imposibilă → cea mai apropiată de dedesubt', () => { const r = C.plates(83, 20, D.PLATES); assert.equal(r.loaded, 82.5); assert.equal(r.exact, false); assert.equal(r.missing, 0.5); });
test('Discuri: sub greutatea barei → null; exact bara → niciun disc', () => { assert.equal(C.plates(15, 20, D.PLATES), null); eq(C.plates(20, 20, D.PLATES).perSide, []); });
test('1RM: 100×1 = 100; 100×10 ≈ 133,3; peste 12 repetări nu se estimează', () => { assert.equal(St.e1rm(100, 1), 100); assert.ok(Math.abs(St.e1rm(100, 10) - 133.333) < 0.01); assert.equal(St.e1rm(100, 13), null); assert.equal(St.e1rm(0, 10), null); });

/* ---------- Volum și refacere ---------- */
test('Volum: împinsul numără 1 la piept și 0,5 la triceps și umeri', () => {
  const v = C.volumeByGroup([W('2026-12-22', [['bench', [[80, 8], [80, 8], [80, 8], [80, 8]]]])], info, '2026-12-21', '2026-12-27');
  const g = (k) => v.items.find((x) => x.group === k);
  assert.equal(g('piept').total, 4); assert.equal(g('triceps').total, 2); assert.equal(g('umeri').total, 2); assert.equal(g('spate').total, 0); assert.equal(v.sets, 4);
});
test('Volum: praguri', () => { eq([0, 5, 12, 20, 21].map((x) => C.volumeZone(x, 12, 20)), ['none', 'low', 'ok', 'ok', 'high']); });
test('Refacere: 6 serii → 48 h; la 24 h e 50%; după 48 h e 100%', () => {
  const at = new Date(2026, 11, 20, 18).getTime();
  const ws = [W('2026-12-20', [['bench', Array(6).fill([80, 8])]], { createdAt: at })];
  const p = (h) => C.recovery(ws, info, at + h * 36e5).find((x) => x.group === 'piept');
  assert.equal(p(24).pct, 50); assert.equal(p(24).hoursLeft, 24); assert.equal(p(48).pct, 100);
  const tri = C.recovery(ws, info, at + 24 * 36e5).find((x) => x.group === 'triceps');
  assert.equal(tri.pct, 67, 'triceps (3 serii indirecte → 36 h): ' + tri.pct);
});
test('Refacere: seriile duse la eșec cer cu 25% mai mult', () => {
  const at = new Date(2026, 11, 20, 18).getTime();
  const ws = [W('2026-12-20', [['bench', Array(6).fill([80, 8, 0])]], { createdAt: at })];
  assert.equal(C.recovery(ws, info, at + 48 * 36e5).find((x) => x.group === 'piept').pct, 80);
});
test('Toate grupele secundare există în catalog', () => { Object.keys(D.SECONDARY).forEach((id) => { const e = D.EXERCISES.find((x) => x.id === id); assert.ok(e, 'lipsește ' + id); D.SECONDARY[id].forEach((g) => { assert.ok(D.GROUPS[g], id + ' → ' + g); assert.notEqual(g, e.group, id); }); }); return Object.keys(D.SECONDARY).length + ' exerciții compuse'; });

/* ---------- Obiectiv săptămânal, ziua următoare, recorduri ---------- */
test('Obiectiv săptămânal: seria de săptămâni; săptămâna curentă nu o întrerupe', () => {
  const ws = ['2026-12-07', '2026-12-09', '2026-12-14', '2026-12-16', '2026-12-21'].map((d) => W(d, [['bench', [[80, 8]]]]));
  const r = C.weekGoal(ws, 2, '2026-12-23');
  assert.equal(r.count, 1); assert.equal(r.streak, 2); assert.equal(r.left, 1); assert.equal(r.daysLeft, 5);
});
test('Obiectivul: se numără fiecare antrenament, și peste obiectiv, și două în aceeași zi', () => {
  const ws = ['2026-12-21', '2026-12-22', '2026-12-22', '2026-12-24', '2026-12-25'].map((d) => W(d, [['bench', [[80, 8]]]]));
  const r = C.weekGoal(ws, 4, '2026-12-25');
  eq([r.count, r.left, r.extra], [5, 0, 1]);
  const days = C.weekDays(ws, '2026-12-25');
  eq(days.map((d) => d.workouts.length), [1, 2, 0, 1, 1, 0, 0]);
  eq([days[0].date, days[6].date, days[4].isToday, days[5].isFuture], ['2026-12-21', '2026-12-27', true, true]);
});
test('Durata estimată: media ultimelor 3 măsurate, altfel din serii și pauze', () => {
  const tpl = { id: 'a', items: [{ exId: 'bench' }, { exId: 'presa' }] };
  const ws = [50, 60, 70, 80].map((m, i) => W('2026-12-0' + (i + 1), [['bench', [[80, 8]]]], { templateId: 'a', durationMin: m }));
  assert.equal(C.estimateMinutes(tpl, ws, () => 90), 70);
  // fără durate: 2 exerciții × (45 + 60 + 3 × (45 + 90)) = 1020 s → 15 min
  assert.equal(C.estimateMinutes(tpl, [], () => 90), 15);
  assert.equal(C.estimateMinutes({ id: 'b', items: [] }, ws, () => 90), null);
});
test('Rezumatul lunii: doar luna cerută; durata medie doar dacă a fost măsurată', () => {
  const ws = [W('2026-11-30', [['bench', [[80, 8]]]], { durationMin: null }), W('2026-12-02', [['bench', [[80, 10]]]], { durationMin: 60 }), W('2026-12-02', [['presa', [[100, 10]]]], { durationMin: null }), W('2026-12-05', [['bench', [[90, 5]]]], { durationMin: 40 })];
  const r = St.monthSummary(ws, '2026-12');
  eq([r.count, r.days, r.sets, r.volume, r.avgMin], [3, 2, 3, 2250, 50]);
  eq([St.monthSummary(ws, '2026-11').avgMin, St.monthSummary(ws, '2026-10').count], [null, 0]);
});
test('Ziua următoare: șablonul făcut cel mai demult', () => {
  const tpl = [['a', 'bench'], ['b', 'presa'], ['c', 'tractiuni']].map(([id, e]) => ({ id, name: id, items: [{ exId: e }] }));
  const ws = [W('2026-12-14', [['presa', [[100, 8]]]], { templateId: 'b' }), W('2026-12-16', [['tractiuni', [[0, 8]]]], { templateId: 'c' }), W('2026-12-18', [['bench', [[80, 8]]]], { templateId: 'a' })];
  assert.equal(C.nextTemplate(tpl, ws, info, new Date(2026, 11, 23, 12).getTime()).id, 'b');
});
test('Recorduri pe repetări: rândurile depășite nu apar', () => {
  const r = C.records([W('2026-12-14', [['bench', [[100, 5], [90, 3], [80, 10]]]])], 'bench', null);
  eq(r.repRecords.map((x) => [x.reps, x.kg]), [[5, 100], [10, 80]]);
  assert.equal(r.setVol.value, 800); assert.equal(r.sessionVol.value, 1570);
});
test('Recorduri noi: 1RM estimat și volumul seriei', () => {
  const a = W('2026-12-14', [['bench', [[80, 8]]]]); const b = W('2026-12-16', [['bench', [[80, 11]]]]);
  eq(C.extraRecords([a, b], b).map((x) => x.type), ['e1rm', 'setvol']);
  eq(C.extraRecords([a, b], a), []);
});
test('Obiectiv: atins doar când ai și greutatea, și repetările', () => {
  const ws = [W('2026-12-14', [['bench', [[100, 3], [90, 8]]]])];
  const r = C.goalProgress(ws, 'bench', 100, 5); assert.equal(r.done, null); assert.ok(r.pct < 100 && r.pct > 90, r.pct);
  assert.equal(C.goalProgress(ws, 'bench', 90, 8).pct, 100);
});
test('Alternative: aceeași grupă, fără exercițiul însuși', () => { const a = C.alternatives('bench', D.EXERCISES, []); assert.ok(a.length && a.every((x) => x.e.group === 'piept' && x.e.id !== 'bench')); return a.slice(0, 3).map((x) => x.e.name).join(', '); });

/* ---------- Salvare: câmpurile noi ---------- */
test('Salvare: RIR, superset și treptele de încălzire supraviețuiesc; valorile greșite sunt eliminate', () => {
  const st = S.normalize({ schema: 3, workouts: [{ id: 'x', date: '2026-12-20', exercises: [{ exId: 'bench', ss: 'a1', warmup: { kg: 40, reps: 5, drops: [{ kg: 60, reps: 5 }] }, sets: [{ kg: 80, reps: 8, rir: 2 }, { kg: 80, reps: 8, rir: 99 }] }, { exId: 'presa', ss: '<x>', sets: [{ kg: 1, reps: 1 }] }] }],
    settings: { exPrefs: { bench: { min: 5, max: 8, step: 2.5, pin: ' Banca pe 3 ', goalKg: 100, goalReps: 5 }, presa: { min: 9, max: 2 }, 'a b/': { min: 1, max: 2 } }, weekGoal: 9, plates: [20, 20, 'x', 5], deloadUntil: 'ieri' } });
  const [a, b] = st.workouts[0].exercises;
  eq([a.ss, a.sets[0].rir, 'rir' in a.sets[1], a.warmup.drops, 'ss' in b], ['a1', 2, false, [{ kg: 60, reps: 5 }], false]);
  eq(st.settings.exPrefs, { bench: { min: 5, max: 8, step: 2.5, pin: 'Banca pe 3', goalKg: 100, goalReps: 5 } });
  eq([st.settings.weekGoal, st.settings.plates, st.settings.deloadUntil], [3, [20, 5], null]);
});
test('Salvare: un antrenament vechi rămâne identic (nu se retrimite în cloud)', () => {
  const old = { uid: 'u', exId: 'bench', gym: 'General', tags: [], note: '', warmup: { kg: 40, reps: 5, bw: false, done: true }, sets: [{ kg: 80, reps: 8, done: true, drops: [] }] };
  eq(S.normalize({ schema: 3, workouts: [{ id: 'x', date: '2026-12-20', exercises: [old] }] }).workouts[0].exercises[0], old);
});

/* ---------- CSV ---------- */
const all = D.EXERCISES;
const strong = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n' +
  '2026-05-11 18:30,"Push, A",01:02:00,Bench Press (Barbell),1,80,8,,,"a zis ""ok""",Bun,8\n' +
  '2026-05-11 18:30,"Push, A",01:02:00,Bench Press (Barbell),2,82.5,6,,,,Bun,\n' +
  '2026-05-11 18:30,"Push, A",01:02:00,Aparatul Meu Special,1,50,10,,,,Bun,\n' +
  '2026-05-11 18:30,"Push, A",01:02:00,Plank,1,0,,,60,,Bun,\n' +
  '2026-05-13 18:30,Pull,00:45:00,Lat Pulldown (Cable),1,60,0,,,,,\n';
test('Import Strong: ghilimele, RPE→RIR, secunde, exercițiu necunoscut, serie invalidă', () => {
  const r = C.importCSV(strong, { all, unit: 'kg' });
  assert.ok(r.ok, r.error); assert.equal(r.workouts.length, 1); assert.equal(r.skipped, 1); assert.equal(r.needsUnit, true);
  const w = r.workouts[0];
  eq([w.date, w.title, w.durationMin, w.exercises.length], ['2026-05-11', 'Push, A', 62, 3]);
  eq([w.exercises[0].exId, w.exercises[0].sets.map((s) => [s.kg, s.reps, s.rir === undefined ? null : s.rir]), w.exercises[0].note], ['bench', [[80, 8, 2], [82.5, 6, null]], 'a zis "ok"']);
  eq([w.exercises[2].exId, w.exercises[2].sets[0].reps], ['plank', 60]);
  eq(r.newExercises.map((e) => e.name), ['Aparatul Meu Special']);
});
test('Import: lire → kg; același fișier dă aceleași ID-uri (fără dubluri)', () => {
  const a = C.importCSV(strong, { all, unit: 'lb' }); const b = C.importCSV(strong, { all, unit: 'kg' });
  assert.equal(a.workouts[0].exercises[0].sets[0].kg, 36.29); assert.equal(a.workouts[0].id, b.workouts[0].id);
});
test('Import: coloane în altă ordine, separator TAB, tipuri de serie', () => {
  const r = C.importCSV('title\tstart_time\texercise_title\tset_index\tset_type\tweight_kg\treps\nLegs\t28 Mar 2026, 17:29\tLeg Press\t0\twarmup\t60\t10\nLegs\t28 Mar 2026, 17:29\tLeg Press\t1\tnormal\t100\t10\nLegs\t28 Mar 2026, 17:29\tLeg Press\t2\tdropset\t80\t8\n', { all, unit: 'kg' });
  assert.ok(r.ok, r.error); const e = r.workouts[0].exercises[0];
  eq([r.workouts[0].date, e.exId, e.warmup.kg, e.sets.length, e.sets[0].drops, r.needsUnit], ['2026-03-28', 'presa', 60, 1, [{ kg: 80, reps: 8 }], false]);
});
test('Import: fișier fără coloanele necesare → mesaj clar', () => { const r = C.importCSV('a,b\n1,2\n', { all }); assert.equal(r.ok, false); return r.error; });
test('Export → import: aceleași serii, kg, repetări, RIR și drop-uri', () => {
  const w = W('2026-12-20', [['bench', [[82.5, 8, 1], [80, 9]]], ['presa', [[140, 12]], 'World Class']]);
  w.exercises[0].warmup = { kg: 40, reps: 5, bw: false, done: true, drops: [{ kg: 60, reps: 5 }] }; w.exercises[0].sets[1].drops = [{ kg: 60, reps: 7 }];
  const r = C.importCSV(C.exportCSV([w], info, () => 'Piept'), { all, unit: 'kg' });
  assert.ok(r.ok, r.error); const strip = (x) => x.exercises.map((e) => [e.exId, e.gym, e.warmup && [e.warmup.kg, e.warmup.reps, e.warmup.drops || []], e.sets.map((s) => [s.kg, s.reps, s.rir === undefined ? null : s.rir, s.drops])]);
  eq(strip(r.workouts[0]), strip(w)); eq([r.workouts[0].durationMin, r.needsUnit, r.newExercises.length], [60, false, 0]);
});
test('Export: textul care începe cu „=” nu devine formulă în Excel', () => { const w = W('2026-12-20', [['bench', [[80, 8]]]]); w.note = '=1+1'; assert.ok(C.exportCSV([w], info, () => 'x').includes(";'=1+1")); });
test('Recunoașterea numelor din alte aplicații', () => {
  const pairs = { 'Squat (Barbell)': 'genuflexiuni', 'Bench Press (Dumbbell)': 'db_bench', 'Pull Up': 'tractiuni', 'Leg Press (Machine)': 'presa', 'Deadlift (Barbell)': 'deadlift', 'Triceps Dip': 'dips', 'Hip Thrust (Barbell)': 'hip_thrust' };
  Object.keys(pairs).forEach((k) => assert.equal(C.matchExercise(k, all), pairs[k], k + ' → ' + C.matchExercise(k, all)));
  assert.equal(C.matchExercise('Zercher Yoke Walk', all), null);
});

test('Toate exercițiile din catalog se recunosc după export (inclusiv numele de peste 60 de caractere)', () => {
  const w = W('2026-12-20', all.map((e) => [e.id, [[20, 10]]]));
  for (const csv of [C.exportCSV([w], info, () => 'x'), C.exportStrongCSV([w], info, () => 'x')]) {
    const r = C.importCSV(csv, { all, unit: 'kg' });
    eq(r.newExercises.map((e) => e.name), []); eq(r.workouts[0].exercises.map((e) => e.exId), all.map((e) => e.id));
  }
  return all.length + ' exerciții, ' + all.filter((e) => e.name.length > 60).length + ' cu nume lungi';
});

console.log(`\n${ok}/${ok + bad} teste de calcul trecute.`);
process.exit(bad ? 1 : 0);
