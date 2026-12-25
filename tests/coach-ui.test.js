/* =====================================================================
 * GymLog Pro — teste de interfață pentru tehnicile de antrenament (2.1)
 * ---------------------------------------------------------------------
 * Fiecare flux are propriul browser izolat (mod invitat) și rulează în paralel
 * cu celelalte. Datele de probă = istoricul demo, mutat ca ultimul antrenament
 * să fie ieri. Nicio cerere nu ajunge la Google / Firebase.
 *
 *   node tests/coach-ui.test.js <cale/către/playwright> [folder-capturi]
 * ===================================================================== */
const path = require('path');
const fs = require('fs');
const { chromium } = require(process.argv[2] || 'playwright');
const serve = require('./_server.js');
const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.argv[3] || path.join(__dirname, 'capturi');
const PORT = 8798;
fs.mkdirSync(SHOTS, { recursive: true });
const results = []; const consoleErrors = [];
function assert(c, msg) { if (!c) throw new Error(msg); }
const J = (v) => JSON.stringify(v);
/* Setările se deschid din Cont. */
const settings = async (p) => { await p.click('.tab[data-tab="account"]'); await p.click('#view-account .sect-link'); await p.waitForSelector('#view-settings.is-active'); };

(async () => {
  const server = await serve(ROOT, PORT);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  async function open(w, h, o = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', locale: 'ro-RO', acceptDownloads: true });
    await ctx.route((u) => /(^|\.)(googleapis\.com|gstatic\.com|firebaseapp\.com|google\.com)$/.test(u.hostname), (r) => r.abort());
    await ctx.addInitScript(() => {
      sessionStorage.setItem('gymlog-pro/started', '1');      // fără animația de pornire
      localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'guest' }));
      window.__wake = { on: 0, off: 0 };
      const mk = () => { window.__wake.on += 1; const t = new EventTarget(); t.release = async () => { window.__wake.off += 1; t.dispatchEvent(new Event('release')); }; return t; };
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => mk() } });
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(6000);
    p.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) consoleErrors.push(m.text()); });
    await p.goto(`http://localhost:${PORT}/`);
    await p.waitForSelector('.tpl-card');
    if (!o.empty) {
      await p.evaluate((patch) => {
        const U = GymStats.util; const d = GymData.createDemoState();
        const last = d.workouts.map((w) => w.date).sort().pop(); const sh = U.daysBetween(last, U.today()) - 1;
        d.workouts.forEach((w) => { w.date = U.addDays(w.date, sh); w.createdAt = U.parseDate(w.date).getTime() + 18 * 36e5; });
        Object.assign(d.settings, patch || {});
        Object.assign(GymApp.state, d); GymStorage.saveNow(GymApp.state);
      }, o.settings);
      await p.reload();
      await p.waitForSelector('.tpl-card');
    }
    p.test = async (name, fn) => {
      try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log('TRECUT  ' + name + (i ? '  · ' + i : '')); }
      catch (e) { results.push({ name, ok: false, info: e.message }); console.log('EȘUAT   ' + name + '  · ' + e.message.split('\n').slice(0, 3).join(' ')); await p.screenshot({ path: path.join(SHOTS, 'esec_' + name.split(' ')[0] + '.png') }).catch(() => {}); }
    };
    return p;
  }
  const start = async (p, id) => { await p.click(`.tpl-card[data-id="${id}"]`); await p.waitForSelector('#ex-list [data-ex="0"]'); };
  const ex = (p, i) => p.evaluate((k) => GymApp.state.draft.exercises[k], i);
  const T = (i, a) => `#ex-list [data-ex="${i}"] [data-action="${a}"]`;
  const F = (i, s, f) => `#ex-list [data-ex="${i}"] [data-set="${s}"] [data-field="${f}"]`;
  const tick = (i, s) => `#ex-list [data-ex="${i}"] [data-set="${s}"] [data-action="done"]`;

  const flows = [
    /* ---------- A. Țintă, RIR, încălzire, opțiuni (telefon) ---------- */
    async () => {
      const p = await open(360, 780);
      await p.test('A1 Pagina Antrenament: săptămâna, obiectivul și ziua următoare', async () => {
        const t = (s) => p.$eval(s, (e) => e.textContent.replace(/\s+/g, ' ').trim());
        const tag = await p.$$eval('.tpl-card .tpl-active-tag', (a) => a.map((x) => x.closest('.tpl-card').dataset.id));
        const hero = await p.$eval('.hero', (e) => ({ name: e.querySelector('.hero-title').textContent, id: e.querySelector('[data-action="start-template"]').dataset.id, stats: e.querySelector('.hero-stats').textContent.replace(/\s+/g, ' ').trim(), fig: e.querySelectorAll('.bm-m').length }));
        const week = await p.evaluate(() => { const K = GymCoach; const U = GymStats.util; const s = GymApp.state; return { g: K.weekGoal(s.workouts, s.settings.weekGoal, U.today()), days: K.weekDays(s.workouts, U.today()).filter((d) => d.workouts.length).length }; });
        const done = await p.$$eval('.day.is-done', (a) => a.length);
        assert(await t('.week-title') === `${week.g.count} din 3 antrenamente` && done === week.days && tag.length === 1 && tag[0] === hero.id && /^[67] exerciții ≈ \d+ minute/.test(hero.stats) && hero.fig > 8, J({ hero, week, done, tag, title: await t('.week-title') }));
        return `„${await t('.week-title')}”; urmează ${hero.name}: ${hero.stats}`;
      });
      await p.test('A1b Obiectivul se schimbă din pagină; antrenamentele în plus se numără', async () => {
        await p.click('[data-action="goal-edit"]'); await p.click('[data-action="goal-set"][data-v="4"]');
        const a = await p.$eval('.week-title', (e) => e.textContent);
        const st = await p.evaluate(() => ({ goal: GymApp.state.settings.weekGoal, modal: !!document.querySelector('#modal-backdrop') }));
        // 5 antrenamente săptămâna asta, dintre care două azi
        const b = await p.evaluate(() => {
          const U = GymStats.util; const s = GymApp.state; const keep = JSON.stringify(s.workouts); const mon = GymCoach.weekStart(U.today());
          s.workouts = s.workouts.filter((w) => w.date < mon); const src = JSON.parse(keep)[0];
          for (let i = 0; i < 5; i++) s.workouts.push(Object.assign(JSON.parse(JSON.stringify(src)), { id: 'plus' + i, date: i < 2 ? U.today() : mon }));
          document.querySelector('[data-action="goal-edit"]').click(); document.querySelector('[data-action="goal-set"][data-v="4"]').click();
          const out = { t: document.querySelector('.week-title').textContent, sub: document.querySelector('.week-sub').textContent, pct: document.querySelector('.ring-num').textContent, full: !!document.querySelector('.week-ring.is-full') };
          s.workouts = JSON.parse(keep); s.settings.weekGoal = 3; return out;
        });
        await p.evaluate(() => GymStorage.saveNow(GymApp.state)); await p.reload(); await p.waitForSelector('.tpl-card');
        assert(/ din 4 antrenamente/.test(a) && st.goal === 4 && !st.modal && b.t === '5 din 4 antrenamente' && /depășit cu 1/.test(b.sub) && b.pct === '125%' && b.full, J([a, st, b]));
        return `${b.t}, ${b.pct}: „${b.sub}”`;
      });
      await start(p, 'legs');
      await p.test('A2 Ținta: „Folosește” completează doar căsuțele goale', async () => {
        await p.fill(F(0, 0, 'reps'), '9');
        const line = (await p.textContent('#ex-list [data-ex="0"] .target-line')).replace(/\s+/g, ' ');
        await p.click(T(0, 'target-fill'));
        const w = await ex(p, 0);
        assert(w.sets[0].reps === 9 && w.sets.every((s) => s.kg > 0 && s.reps > 0) && w.sets.every((s) => !s.done), J(w.sets));
        return `${line.trim().slice(0, 70)} → ${w.sets.map((s) => s.kg + '×' + s.reps).join(', ')} (9 scris de mână a rămas)`;
      });
      await p.test('A3 Repetări în rezervă: se notează la seria bifată, se salvează, „Nu notez” le șterge', async () => {
        const foot = (s) => p.isVisible(`#ex-list [data-ex="0"] [data-set="${s}"] .cell-foot`);
        const before = [await foot(0), await foot(1), await foot(2)];                       // telefon: doar seria la care ai ajuns arată rândul de jos
        for (const [s, ...vals] of [[0, '2'], [1, '0'], [2, '1', '']]) { await p.click(tick(0, s)); for (const v of vals) await p.selectOption(F(0, s, 'rir'), v); }
        const r = (await ex(p, 0)).sets.map((s) => (s.rir === undefined ? null : s.rir));
        const txt = await p.$$eval('#ex-list [data-ex="0"] .rir-txt', (a) => a.map((x) => x.textContent));
        assert(J(r) === '[2,0,null]' && J(before) === '[true,false,false]' && txt.join('|') === 'În rezervă: 2|În rezervă: 0|În rezervă?', J({ r, before, txt })); return txt.join(', ');
      });
      await p.test('A4 Trepte de încălzire: calculate, puse în tabel, restul seriei neatins', async () => {
        await p.click(T(0, 'ex-options')); await p.click('[data-action="warm-open"]'); await p.fill('#warm-kg', '100');
        const steps = await p.$$eval('.warm-step b', (a) => a.map((x) => x.textContent));
        await p.click('#warm-apply');
        const w = (await ex(p, 0)).warmup;
        assert(w.kg === 40 && w.reps === 5 && J(w.drops) === J([{ kg: 60, reps: 5 }, { kg: 80, reps: 3 }]), J(w));
        return steps.join(' → ');
      });
      await p.test('A5 Opțiuni: interval, pas, obiectiv, notă fixă; valorile greșite sunt refuzate', async () => {
        await p.click(T(0, 'ex-options'));
        await p.fill('#op-min', '12'); await p.fill('#op-max', '8'); await p.click('[data-action="opt-save"]');
        const bad = await p.textContent('#toast-root .toast:last-child');
        await p.fill('#op-min', '6'); await p.fill('#op-max', '10'); await p.selectOption('#op-step', '10'); await p.fill('#op-gkg', '200'); await p.fill('#op-greps', '8'); await p.fill('#op-pin', '<b>Scaun 3</b>');
        await p.click('[data-action="opt-save"]');
        const r = await p.evaluate(() => ({ prefs: GymApp.state.settings.exPrefs.presa, pin: document.querySelector('[data-ex="0"] .ex-pin').textContent.trim(), b: document.querySelectorAll('[data-ex="0"] .ex-pin b').length }));
        assert(/8–12/.test(bad) && J(r.prefs) === J({ min: 6, max: 10, step: 10, pin: '<b>Scaun 3</b>', goalKg: 200, goalReps: 8 }) && r.pin === '<b>Scaun 3</b>' && r.b === 0, J(r) + bad);
        return 'interval 12–8 refuzat; nota cu HTML apare ca text';
      });
      await p.test('A6 Salvare, reîncărcare și „Editează”: RIR și treptele rămân', async () => {
        await p.$eval('#finish-card [data-action="save-workout"]', (b) => b.click());
        await p.waitForSelector('.saved-banner');
        await p.reload(); await p.waitForSelector('.tpl-card');
        const w = await p.evaluate(() => GymApp.state.workouts.slice(-1)[0]);
        const e = w.exercises.find((x) => x.exId === 'presa');
        assert(J(e.sets.map((s) => (s.rir === undefined ? null : s.rir))) === '[2,0,null]' && e.warmup.drops.length === 2, J(e));
        await p.click('.tab[data-tab="history"]'); await p.click(`#hist-${w.id} [data-action="history-edit"]`); await p.waitForSelector('.session-bar');
        const v = await p.inputValue(F(0, 0, 'rir'));
        assert(v === '2' && !(await p.$('.target-line')), 'RIR la editare: ' + v);
        return 'RIR 2 / 0 / – și 3 trepte după reîncărcare; la editare nu se propune țintă';
      });
      await p.context().close();
    },
    /* ---------- B. Superset ---------- */
    async () => {
      const p = await open(390, 844);
      await start(p, 'legs');
      await p.test('B1 Superset: două exerciții legate, etichete A1 / A2', async () => {
        await p.click(T(0, 'ex-options')); await p.click('[data-action="ss-link"][data-dir="1"]');
        const chips = await p.$$eval('.ex-card .ss-chip', (a) => a.map((x) => x.textContent.trim()));
        const [a, b] = [await ex(p, 0), await ex(p, 1)];
        assert(chips.length === 2 && a.ss && a.ss === b.ss, J(chips)); return chips.join(', ');
      });
      await p.test('B2 Pauza pornește doar după ultimul exercițiu; butonul plutitor alternează', async () => {
        const open1 = () => p.evaluate(() => GymApp.Timer.isOpen());
        const lbl = async () => (await p.textContent('#fab-root .fab-txt b')).trim();
        await p.click(tick(0, 0)); const afterA = await open1(); await p.waitForTimeout(120);
        const l1 = await p.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 0); return new Promise((r) => setTimeout(() => r((document.querySelector('#fab-root .fab-txt b') || {}).textContent), 120)); });
        await p.click(tick(1, 0)); const afterB = await open1(); await p.waitForTimeout(150); const l2 = await lbl();
        assert(!afterA && afterB && /Seria 1 · Ridicări/.test(l1) && /Seria 2 · Presă/.test(l2), J({ afterA, afterB, l1, l2 }));
        return `A1 bifat → fără pauză, „${l1}”; A2 bifat → pauză, „${l2}”`;
      });
      await p.test('B3 Mutarea unui exercițiu străin între ele desface supersetul; ștergerea nu lasă perechi orfane', async () => {
        const viaMenu = async (i, a) => { await p.click(T(i, 'ex-options')); await p.click(`.modal [data-action="${a}"]`); };   // telefon: ordinea și ștergerea sunt în ⋯
        await viaMenu(1, 'ex-down'); await p.click('[data-action="modal-close"]');
        const r = await p.evaluate(() => GymApp.state.draft.exercises.map((e) => e.ss || null));
        assert(r.every((x) => x === null), J(r));
        await p.click(T(0, 'ex-options')); await p.click('[data-action="ss-link"][data-dir="1"]');
        await p.click(T(1, 'ex-options')); await p.click('[data-action="ss-link"][data-dir="1"]');
        const three = await p.$$eval('.ex-card .ss-chip', (a) => a.map((x) => x.textContent.trim().slice(-2)));
        await viaMenu(1, 'ex-remove'); if (await p.$('[data-action="modal-confirm"]')) await p.click('[data-action="modal-confirm"]');
        const left = await p.$$eval('.ex-card .ss-chip', (a) => a.map((x) => x.textContent.trim().slice(-2)));
        assert(three.join() === 'A1,A2,A3' && left.join() === 'A1,A2', three + ' / ' + left);
        return '3 exerciții → A1, A2, A3; după ștergerea celui din mijloc → A1, A2';
      });
      await p.test('B4 Supersetul se păstrează în istoric, la „Repetă” și în editorul de șabloane', async () => {
        const n = await p.evaluate(() => GymApp.state.draft.exercises.length);
        for (const i of [0, 1]) { await p.fill(F(i, 1, 'kg'), '50'); await p.fill(F(i, 1, 'reps'), '10'); await p.$eval(tick(i, 1), (b) => b.click()); }
        await p.$eval('#finish-card [data-action="save-workout"]', (b) => b.click());
        await p.waitForTimeout(200); if (await p.$('[data-action="modal-choice"]')) await p.click('[data-action="modal-choice"][data-value="all"]');
        await p.waitForSelector('.saved-banner');
        const w = await p.evaluate(() => GymApp.state.workouts.slice(-1)[0]);
        assert(w.exercises.filter((e) => e.ss).length === 2, J(w.exercises.map((e) => e.ss)));
        await p.click('.tab[data-tab="history"]');
        const h = await p.textContent(`#hist-${w.id}`);
        await p.click(`#hist-${w.id} [data-action="history-dup"]`); await p.waitForSelector('.session-bar');
        const dup = await p.$$eval('.ex-card .ss-chip', (a) => a.length);
        await settings(p); await p.click('[data-action="tpl-edit"][data-id="legs"]');
        await p.click('.tpl-ex-row[data-i="0"] [data-action="tpl-ex-link"]'); await p.click('[data-action="tpl-save"]');
        const tpl = await p.evaluate(() => GymStorage.normalize(JSON.parse(JSON.stringify(GymApp.state))).templates.find((t) => t.id === 'legs').items.map((i) => !!i.ss));
        assert(/Superset A1/.test(h) && dup === 2 && tpl[0] && tpl[1] && !tpl[2], J({ dup, tpl, n }));
        return 'istoric: „Superset A1/A2”; repetat: 2 etichete; șablon salvat cu perechea 1–2';
      });
      await p.context().close();
    },
    /* ---------- C. Înlocuire, discuri, șablon, plank, ecran aprins ---------- */
    async () => {
      const p = await open(390, 844);
      await start(p, 'chest');
      await p.test('C1 Înlocuire: alternative din aceeași grupă; șablonul nu se schimbă', async () => {
        const before = (await ex(p, 0)).exId;
        await p.click(T(0, 'ex-options')); await p.click('[data-action="swap-open"]');
        const alts = await p.$$eval('[data-action="swap-pick"]', (a) => a.map((x) => x.dataset.id));
        const groups = await p.evaluate((ids) => ids.map((id) => GymData.EXERCISES.find((e) => e.id === id).group), alts);
        await p.click('[data-action="swap-pick"]'); await p.waitForTimeout(150);
        const after = (await ex(p, 0)).exId;
        const tpl = await p.evaluate(() => GymApp.state.templates.find((t) => t.id === 'chest').items[0].exId);
        assert(after === alts[0] && after !== before && tpl === before && groups.every((g) => g === 'piept'), J({ before, after, tpl, groups }));
        return `${before} → ${after} (${alts.length} variante, toate la piept)`;
      });
      await p.test('C2 Discuri: 102,5 kg pe bara de 20; fără discul de 1,25 spune ce lipsește', async () => {
        await p.evaluate(() => { GymApp.state.draft.exercises[1].exId = 'bench'; GymApp.render('log'); });
        await p.click(T(1, 'ex-options')); await p.click('[data-action="plates-open"]'); await p.fill('#plates-kg', '102,5');
        const a = (await p.textContent('#plates-out')).replace(/\s+/g, ' ');
        await p.click('[data-action="plate-toggle"][data-v="1.25"]');
        const b = (await p.textContent('#plates-out')).replace(/\s+/g, ' ');
        await p.click('[data-action="modal-close"]');
        assert(/25 \+ 15 \+ 1,25 kg/.test(a) && /lipsesc 2,5 kg/.test(b), a + ' | ' + b);
        return a.match(/Pe fiecare parte:.*?kg/)[0];
      });
      await p.test('C3 Ecranul rămâne aprins doar în timpul antrenamentului început', async () => {
        const w0 = await p.evaluate(() => window.__wake.on);
        await p.fill(F(2, 0, 'kg'), '20'); await p.fill(F(2, 0, 'reps'), '10'); await p.click(tick(2, 0)); await p.waitForTimeout(150);
        const w1 = await p.evaluate(() => ({ ...window.__wake }));
        await p.click('.tab[data-tab="history"]'); await p.waitForTimeout(150);
        const w2 = await p.evaluate(() => ({ ...window.__wake }));
        await p.click('.tab[data-tab="log"]'); await p.waitForTimeout(150);
        const w3 = await p.evaluate(() => ({ ...window.__wake }));
        assert(w0 === 0 && w1.on === 1 && w2.off === 1 && w3.on === 2, J({ w0, w1, w2, w3 }));
        return 'pornit la prima bifă, oprit în Istoric, repornit la revenire';
      });
      await p.test('C4 Plank: unitate în secunde și cronometru care completează seria', async () => {
        await p.waitForSelector('#ex-list [data-ex="0"]');
        await p.click('[data-action="add-exercise"]'); await p.fill('#picker-search', 'plank'); await p.click('#picker-list [data-id="plank"]');
        const n = await p.evaluate(() => GymApp.state.draft.exercises.length - 1);
        const unit = await p.$eval(F(n, 0, 'reps') + ' + .unit', (u) => u.textContent);
        await p.click(`#ex-list [data-ex="${n}"] [data-set="0"] [data-action="hold-open"]`);
        await p.click('#hold-btn'); await p.waitForTimeout(5300); await p.click('#hold-btn');
        const s = (await ex(p, n)).sets[0];
        assert(unit === 's' && s.reps === 2 && s.kg === 0 && s.done, unit + J(s));
        return `3 s pregătire + ${s.reps} s ținute, seria bifată`;
      });
      await p.test('C5 După salvare: „Actualizează șablonul” preia exercițiile de azi, păstrează ce ai sărit', async () => {
        await p.$eval('#finish-card [data-action="save-workout"]', (b) => b.click()); await p.waitForSelector('.saved-banner');
        const old = await p.evaluate(() => GymApp.state.templates.find((t) => t.id === 'chest').items.map((i) => i.exId));
        await p.click('[data-action="tpl-update"]');
        const r = await p.evaluate(() => ({ now: GymApp.state.templates.find((t) => t.id === 'chest').items.map((i) => i.exId), w: GymApp.state.workouts.slice(-1)[0] }));
        const must = r.w.exercises.map((e) => e.exId).concat(r.w.skipped);
        assert(must.every((id) => r.now.includes(id)) && r.now[0] === r.w.exercises[0].exId && !(await p.$('[data-action="tpl-update"]')), J({ old, now: r.now, must }));
        return `${old.length} → ${r.now.length} exerciții`;
      });
      await p.context().close();
    },
    /* ---------- D. Progres: hartă, volum, 1RM, obiective, imagine (telefon îngust) ---------- */
    async () => {
      const p = await open(320, 700, { settings: { exPrefs: { presa: { goalKg: 200, goalReps: 8 } } } });
      await p.click('.tab[data-tab="progress"]'); await p.click('#muscle-card .fold-btn'); await p.waitForSelector('#muscle-card .body-map');   // pe telefon harta se deschide la atingere
      await p.test('D1 Harta: refacere și volum pe săptămână, cu navigare', async () => {
        const groups = await p.$$eval('.body-map .bm-m', (a) => new Set(a.map((x) => x.dataset.group)).size);
        const rec = (await p.textContent('#muscle-card .ms-list')).replace(/\s+/g, ' ').trim();
        await p.click('[data-action="muscle-view"][data-v="volume"]');
        const rows = await p.$$eval('#muscle-card .ms-row', (a) => a.length);
        const w1 = await p.textContent('.week-nav b'); await p.click('[data-action="vol-week"][data-dir="-1"]'); const w2 = await p.textContent('.week-nav b');
        assert(groups === 13 && rows === 13 && /%/.test(rec) && w1 !== w2, J({ groups, rows, rec, w1, w2 }));
        return `13 grupe pe hartă; „${rec.slice(0, 60)}…”; ${w1} → ${w2}`;
      });
      await p.test('D2 Graficul: greutate / maximă estimată / volum, câte unul pe rând, pe o singură axă', async () => {
        const ax = async (v) => { await p.click(`[data-action="progress-metric"][data-v="${v}"]`); return p.evaluate(() => { const c = Chart.getChart('chart-progress'); return { n: c.data.datasets.length, axes: Object.keys(c.scales).filter((k) => k !== 'x').length, last: c.data.datasets[0].data.slice(-1)[0] }; }); };
        await p.selectOption('[data-role="progress-ex"]', 'presa');
        const e = await ax('e1rm'); const v = await ax('vol'); const k = await ax('kg');
        const exp = await p.evaluate(() => { const s = GymStats.progressSeries(GymApp.state.workouts, 'presa', 'all').slice(-1)[0]; return [s.e1rm, Math.round(s.volume)]; });
        assert(e.axes === 1 && v.axes === 1 && k.axes === 1 && [e, v, k].every((x) => x.n === 1) && k.last === 170 && e.last === exp[0] && v.last === exp[1], J({ e, v, k, exp }));
        return `greutate ${k.last} kg, maximă estimată ${e.last} kg, volum ${v.last} kg`;
      });
      await p.test('D3 Obiectiv și recorduri: se deschid și din Progres, fără antrenament în lucru', async () => {
        const g = (await p.textContent('#goals-card .goal-item')).replace(/\s+/g, ' ').trim();
        await p.click('#pc-card [data-action="opt-open"]');
        const hidden = await p.$eval('.opt-grid', (e) => getComputedStyle(e).display === 'none');
        await p.fill('#op-gkg', '150'); await p.fill('#op-greps', '5'); await p.click('[data-action="opt-save"]'); await p.waitForTimeout(150);
        const g2 = (await p.textContent('#goals-card .goal-item')).replace(/\s+/g, ' ').trim();
        await p.click('#pc-card [data-action="records-open"]'); const t = await p.textContent('.modal-body'); await p.click('[data-action="modal-close"]');
        assert(hidden && /200 kg × 8/.test(g) && /atins pe/.test(g2) && /[Mm]aximă estimată/.test(t), g + ' | ' + g2);
        return `„${g.slice(0, 60)}” → „${g2.slice(0, 60)}”`;
      });
      await p.test('D4 Nimic nu depășește lățimea la 320 px (toate paginile + ferestrele noi)', async () => {
        const bad = [];
        for (const t of ['log', 'history', 'progress', 'body', 'account', 'settings']) { if (t === 'settings') await settings(p); else await p.click(`.tab[data-tab="${t}"]`); if (t === 'progress') await p.$$eval('#view-progress .fold:not(.is-open) > .fold-btn, #view-progress .fold:not(.is-open) > .card-head > .fold-btn', (a) => a.forEach((b) => b.click())); await p.waitForTimeout(120); const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (o > 0) bad.push(t + ':' + o); }
        await p.click('.tab[data-tab="log"]'); await start(p, 'legs');
        const chk = async (n) => { const o = await p.evaluate(() => { const b = document.querySelector('.modal-body'); return b ? b.scrollWidth - b.clientWidth : document.documentElement.scrollWidth - innerWidth; }); if (o > 1) bad.push(n + ':' + o); };
        await chk('sesiune');
        await p.click(T(0, 'ex-options')); await chk('opțiuni');
        for (const a of ['swap-open', 'warm-open', 'plates-open', 'records-open']) { await p.click(`.modal [data-action="${a}"]`); await chk(a); await p.click('.modal [data-action="opt-back"]'); }
        await p.click('[data-action="modal-close"]');
        const cut = await p.evaluate(() => { const cv = document.createElement('canvas').getContext('2d'); return [...document.querySelectorAll('.gym-pick .select, .rir-txt, .session-title, .dh-day')].filter((e) => e.offsetWidth).filter((s) => { if (s.tagName !== 'SELECT') return s.scrollWidth > s.clientWidth + 1 && s.clientWidth > 0; const c = getComputedStyle(s); cv.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; return cv.measureText(s.selectedOptions[0].textContent.trim()).width > s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) + 0.5; }).length; });
        assert(!bad.length && !cut, bad.join(', ') + ' texte tăiate: ' + cut);
        return '5 pagini + 5 ferestre; sala, data și „În rezervă” încap';
      });
      await p.test('D5 Imaginea de distribuit: PNG 1080×1350, creată local', async () => {
        await p.click('.tab[data-tab="history"]'); await p.click('[data-action="share-workout"]'); await p.waitForSelector('.share-img');
        const s = await p.$eval('.share-img', (i) => i.decode().then(() => [i.naturalWidth, i.naturalHeight]));
        const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-action="share-save"]')]);
        assert(s.join() === '1080,1350' && /^gymlog-\d{4}-\d\d-\d\d\.png$/.test(d.suggestedFilename()), s + d.suggestedFilename());
        return d.suggestedFilename();
      });
      await p.context().close();
    },
    /* ---------- E. CSV și setări (desktop) ---------- */
    async () => {
      const p = await open(1280, 900);
      await settings(p);
      const csv = path.join(SHOTS, '_strong_test.csv');
      fs.writeFileSync(csv, 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n2026-05-11 18:30,Push,01:02:00,Bench Press (Barbell),1,100,8,,,,,8\n2026-05-11 18:30,Push,01:02:00,"<img src=x onerror=""window.__xss=1"">",1,50,10,,,,,\n2026-05-13 18:30,Pull,00:45:00,Lat Pulldown (Cable),1,60,10,,,,,\n');
      const n0 = await p.evaluate(() => GymApp.state.workouts.length);
      await p.test('E1 Import CSV: previzualizare, grupă obligatorie la necunoscute, lire → kg, nimic executat', async () => {
        await p.setInputFiles('#csv-file', csv); await p.waitForSelector('#csv-out .csv-ex');
        const dis = await p.$eval('#csv-apply', (b) => b.disabled + '|' + b.textContent);
        await p.click('[data-action="csv-unit"][data-v="lb"]'); await p.selectOption('[data-csv-group]', 'piept'); await p.click('#csv-apply');
        const r = await p.evaluate(() => ({ n: GymApp.state.workouts.length, w: GymApp.state.workouts.find((x) => x.id.startsWith('csv-')), xss: window.__xss || 0, dur: GymApp.state.workouts.find((x) => x.id.startsWith('csv-')).durationMin }));
        for (const t of ['history', 'progress', 'account']) { await p.click(`.tab[data-tab="${t}"]`); await p.waitForTimeout(80); }
        await settings(p);
        const xss = await p.evaluate(() => window.__xss || 0);
        assert(/^true\|Alege grupa/.test(dis) && r.n === n0 + 2 && r.w.exercises[0].sets[0].kg === 45.36 && r.w.exercises[0].sets[0].rir === 2 && !xss && r.dur === 62, J(r) + dis);
        return `${n0} → ${r.n} antrenamente; 100 lb → 45,36 kg; RPE 8 → RIR 2`;
      });
      await p.test('E2 Același fișier importat din nou nu dublează; importul se poate anula', async () => {
        // prin buton, ca utilizatorul: el golește câmpul, altfel browserul nu semnalează același fișier
        const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-action="import-csv"]')]);
        await fc.setFiles(csv); await p.waitForSelector('#csv-apply'); await p.waitForFunction(() => document.querySelector('#csv-apply').textContent !== 'Adaugă');
        const b = await p.$eval('#csv-apply', (x) => x.disabled + '|' + x.textContent); await p.click('[data-action="modal-close"]');
        await p.click('[data-action="csv-undo"]'); await p.click('[data-action="modal-confirm"]'); await p.waitForTimeout(120);
        const r = await p.evaluate(() => ({ n: GymApp.state.workouts.length, cx: GymApp.state.customExercises.filter((e) => e.id.startsWith('c-csv')).length }));
        fs.unlinkSync(csv);
        assert(b === 'true|Nimic de adăugat' && r.n === n0 && r.cx === 0, b + J(r)); return `după anulare: ${r.n} antrenamente, 0 exerciții rămase`;
      });
      await p.test('E3 Export CSV (Excel și Strong): fișierele se descarcă și se pot reimporta', async () => {
        const out = [];
        for (const v of ['excel', 'strong']) {
          const [d] = await Promise.all([p.waitForEvent('download'), p.click(`[data-action="export-csv"][data-v="${v}"]`)]);
          const f = path.join(SHOTS, '_' + d.suggestedFilename()); await d.saveAs(f); const txt = fs.readFileSync(f, 'utf8'); fs.unlinkSync(f);
          const r = await p.evaluate((t) => { const a = GymCoach.importCSV(t, { all: GymData.EXERCISES, unit: 'kg' }); return { ok: a.ok, n: a.workouts.length, fresh: a.newExercises.map((e) => e.name) }; }, txt);
          out.push(v + ': ' + r.n + ' antrenamente' + (r.fresh.length ? ', necunoscute: ' + r.fresh.join('; ') : ''));
          assert(r.ok && r.n === n0 && !r.fresh.length, J(r));
        }
        return out.join(' · ');
      });
      await p.test('E4 Setări: ținta și RIR se pot opri; reperul de volum e validat', async () => {
        await p.click('.switch:has([data-setting="target"])'); await p.click('.switch:has([data-setting="rir"])');
        await p.fill('[data-role="vol-min"]', '30'); await p.locator('[data-role="vol-min"]').blur();
        const s = await p.evaluate(() => ({ ...GymApp.state.settings }));
        await p.click('.tab[data-tab="log"]'); await start(p, 'legs');
        const r = await p.evaluate(() => [document.querySelectorAll('.target-line').length, document.querySelectorAll('.rir-select').length]);
        assert(!s.target && !s.rir && s.volMin === 12 && r.join() === '0,0', J(s) + r); return 'fără țintă și RIR în tabel; 30–20 refuzat';
      });
      await p.test('E5 Săptămâna mai ușoară: ținta scade 10% și jumătate din serii; se poate opri', async () => {
        await settings(p); await p.click('.switch:has([data-setting="target"])');
        await p.click('#coach-card [data-action="deload-start"]'); await p.click('[data-action="modal-confirm"]');
        await p.click('.tab[data-tab="log"]'); await p.waitForSelector('#view-log.is-active .target-line');
        const t = (await p.textContent('#ex-list [data-ex="0"] .target-line')).replace(/\s+/g, ' ').trim();
        await settings(p); await p.click('#coach-card [data-action="deload-stop"]');
        await p.click('.tab[data-tab="log"]'); await p.waitForSelector('#view-log.is-active .target-line');
        const t2 = (await p.textContent('#ex-list [data-ex="0"] .target-line')).replace(/\s+/g, ' ').trim();
        assert(/^Azi, mai ușor: 110×12\s*\|\s*120×11 Folosește/.test(t) && /^Ținta de azi/.test(t2), t + ' | ' + t2); return t.slice(0, 60);
      });
      await p.context().close();
    },
    /* ---------- G. Istoric mare ---------- */
    async () => {
      const p = await open(390, 844);
      await p.test('G1 Istoric cu 300 de antrenamente: 40 pe rând, „Arată mai vechi”, calendarul ajunge la orice zi', async () => {
        await p.evaluate(() => { const U = GymStats.util; const b = GymApp.state.workouts; const out = []; for (let i = 0; i < 300; i++) { const w = JSON.parse(JSON.stringify(b[i % b.length])); w.id = 'v' + i; w.date = U.addDays(U.today(), -2 * i - 1); w.createdAt = U.parseDate(w.date).getTime(); out.push(w); } GymApp.state.workouts = GymStats.sortedWorkouts(out); GymStorage.saveNow(GymApp.state); });
        await p.reload(); await p.waitForSelector('.tpl-card'); await p.click('.tab[data-tab="history"]'); await p.waitForSelector('.hist-card');
        const n = () => p.$$eval('.hist-card', (a) => a.length);
        const a = await n(); await p.click('[data-action="history-more"]'); const b = await n();
        for (let i = 0; i < 6; i++) await p.click('.mc-head [data-dir="-1"]');
        await p.click('.mc-day.has-w'); await p.waitForSelector('.hist-card.is-flash'); const c = await n();
        await p.waitForTimeout(1500); const seen = await p.$eval('.hist-card.is-flash', (e) => { const q = e.getBoundingClientRect(); return q.top < innerHeight - 80 && q.bottom > 80; }); assert(seen, 'cardul nu e pe ecran');
        assert(a === 40 && b === 80 && c > 80 && c % 40 === 0, [a, b, c].join()); return `${a} → ${b}; salt din calendar cu 6 luni înapoi → ${c} afișate`;
      });
      await p.context().close();
    },
    /* ---------- F. Cont gol ---------- */
    async () => {
      const p = await open(390, 844, { empty: true });
      await p.test('F1 Fără istoric: nicio bandă, nicio țintă, nicio eroare', async () => {
        const strip = await p.$('.coach-strip, .month, .repeat-row'); const h = await p.textContent('.hero-badge'); const w = await p.textContent('.week-title'); assert(h === 'Primul antrenament' && w === '0 din 3 antrenamente', h + w); await start(p, 'chest'); const t = await p.$('.target-line');
        await p.click(T(0, 'ex-options')); await p.click('[data-action="records-open"]'); const r = await p.textContent('.modal-body'); await p.click('[data-action="modal-close"]');
        assert(!strip && !t && /Încă nu ai serii/.test(r), r); return 'mesaj: „' + r.trim() + '”';
      });
      await p.context().close();
    },
  ];
  const done = await Promise.allSettled(flows.map((f) => f()));
  done.forEach((d, i) => { if (d.status === 'rejected') { results.push({ name: 'flux ' + 'ABCDEGF'[i], ok: false, info: d.reason.message }); console.log('EȘUAT   fluxul ' + 'ABCDEGF'[i] + '  · ' + d.reason.message.split('\n').slice(0, 3).join(' ')); } });
  if (consoleErrors.length) { results.push({ name: 'consolă', ok: false, info: consoleErrors.join(' | ') }); console.log('EȘUAT   erori în consolă  · ' + consoleErrors.join(' | ')); } else { results.push({ name: 'consolă', ok: true }); console.log('TRECUT  Fără erori în consolă'); }
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} teste pentru tehnici trecute.`);
  await browser.close(); server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
