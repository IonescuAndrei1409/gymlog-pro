/* =====================================================================
 * GymLog Pro — sala, cronometrele, limbajul și „Evoluție pe exercițiu”
 * (Playwright, Edge headless)
 * ---------------------------------------------------------------------
 * Ceasul paginii e controlat de test (page.clock), ca o oră de antrenament
 * să se verifice în câteva secunde. Server local, mod invitat, date demo
 * create în browserul de test.
 *
 *   node tests/session.test.js <cale/către/playwright> [folder-capturi] [folderul aplicației]
 * ===================================================================== */
const path = require('path');
const fs = require('fs');
const { chromium } = require(process.argv[2] || 'playwright');
const serve = require('./_server.js');
const SHOTS = process.argv[3] || path.join(__dirname, 'capturi');
const ROOT = path.resolve(process.argv[4] || path.join(__dirname, '..'));
const PORT = Number(process.env.PORT) || 8798;
const URL = `http://localhost:${PORT}/`;
const J = JSON.stringify;
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const errors = [];
function assert(c, msg) { if (!c) throw new Error(msg); }

(async () => {
  const server = await serve(ROOT, PORT);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  /* Fiecare grup are pagina lui; ora de pornire e 18:00 azi. */
  async function open(width, { data } = {}) {
    const phone = width < 768;
    const ctx = await browser.newContext({ viewport: { width, height: phone ? 800 : 850 }, serviceWorkers: 'block', locale: 'ro-RO', hasTouch: phone, isMobile: phone });
    await ctx.route((u) => /(^|\.)(googleapis\.com|firebaseapp\.com|google\.com)$/.test(u.hostname), (r) => r.abort());
    await ctx.route(/https:\/\/www\.gstatic\.com\/firebasejs\//, (r) => r.fulfill({ path: path.join(ROOT, 'js/vendor', path.basename(r.request().url())), contentType: 'text/javascript' }));
    await ctx.addInitScript(() => { try { sessionStorage.setItem('gymlog-pro/started', '1'); localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'guest' })); } catch (e) { /* about:blank */ } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
    const t0 = new Date(); t0.setHours(18, 0, 0, 0);
    await page.clock.install({ time: t0 });
    await page.goto(URL); await page.waitForSelector('.tpl-card');
    await page.evaluate((patch) => {
      const d = GymData.createDemoState(); const U = GymStats.util;
      const by = U.daysBetween(d.workouts.map((x) => x.date).sort().pop(), U.today()) - 1;
      [...d.workouts, ...d.weightLog].forEach((x) => { x.date = U.addDays(x.date, by); });
      if (patch) Object.assign(d.settings, patch.settings || {});
      Object.assign(GymApp.state, d); GymStorage.saveNow(GymApp.state);
    }, data || null);
    await page.reload(); await page.waitForSelector('.tpl-card');
    page.test = async (name, fn) => {
      try { const info = await fn(); results.push(true); console.log('TRECUT  ' + name + (info ? '  · ' + info : '')); }
      catch (e) { results.push(false); console.log('EȘUAT   ' + name + '  · ' + e.message.split('\n').slice(0, 2).join(' ').slice(0, 500)); await page.screenshot({ path: path.join(SHOTS, `esec_${name.split(' ')[0]}.png`) }).catch(() => {}); }
    };
    return page;
  }
  const start = async (p, id) => { await p.click(`.tpl-card[data-id="${id}"]`); await p.waitForSelector('#ex-list [data-ex="0"]'); };
  const draft = (p) => p.evaluate(() => GymApp.state.draft);
  const F = (i, s, f) => `#ex-list [data-ex="${i}"] [data-set="${s}"] [data-field="${f}"]`;
  const tick = (p, i, s) => p.$eval(`#ex-list [data-ex="${i}"] [data-set="${s}"] [data-action="done"]`, (b) => b.click());
  const save = async (p) => { await p.$eval('#finish-card [data-action="save-workout"]', (b) => b.click()); await p.clock.runFor(300); if (await p.$('[data-action="modal-choice"]')) await p.click('[data-action="modal-choice"][data-value="all"]'); await p.waitForSelector('.saved-banner'); };
  const last = (p) => p.evaluate(() => GymApp.state.workouts.slice().sort((a, b) => a.createdAt - b.createdAt).pop());
  const total = (p) => p.$eval('.session-total [data-total]', (e) => e.textContent);
  const restOpen = (p) => p.evaluate(() => GymApp.Timer.isOpen());
  const settings = async (p) => { await p.click('.tab[data-tab="account"]'); await p.click('#view-account .sect-link'); await p.waitForSelector('#view-settings.is-active'); };

  const flows = [
    /* ---------- S. Sala, o singură dată ---------- */
    async () => {
      const p = await open(390);
      await p.test('S1 Sala se alege o dată, la început, și se notează la toate exercițiile', async () => {
        await p.selectOption('[data-role="next-gym"]', 'Salsa'); await start(p, 'legs');
        const d = await draft(p); const sel = await p.$$eval('#ex-list .gym-pick, #ex-list [data-field="gym"], #ex-list .gym-select', (a) => a.length);
        assert(d.gym === 'Salsa' && d.exercises.every((e) => e.gym === 'Salsa') && sel === 0, J([d.gym, d.exercises.map((e) => e.gym), sel]));
        return `${d.exercises.length} exerciții, toate la Salsa; niciun selector de sală în tabel`;
      });
      await p.test('S2 Un exercițiu adăugat pe parcurs ia aceeași sală', async () => {
        await p.click('[data-action="add-exercise"]'); await p.fill('#picker-search', 'plank'); await p.click('#picker-list [data-id="plank"]'); await p.clock.runFor(300);
        const e = (await draft(p)).exercises.pop(); assert(e.exId === 'plank' && e.gym === 'Salsa', J(e)); return 'Plank → Salsa';
      });
      await p.test('S3 Sala unui singur exercițiu se poate schimba din ⋯; alegerea de sus le pune pe toate la fel', async () => {
        await p.click('#ex-list [data-ex="1"] [data-action="ex-options"]'); await p.selectOption('#op-gym', 'Columbia'); await p.click('[data-action="opt-save"]'); await p.clock.runFor(300);
        const chip = await p.$$eval('#ex-list .ss-chip.is-gym', (a) => a.map((x) => x.textContent.trim()));
        await p.selectOption('[data-role="session-gym"]', ''); await p.clock.runFor(200);
        const none = (await draft(p)).exercises.map((e) => e.gym);
        await p.selectOption('[data-role="session-gym"]', 'Salsa'); await p.clock.runFor(200);
        const back = (await draft(p)).exercises.map((e) => e.gym);
        assert(J(chip) === '["Columbia"]' && none[1] === 'Columbia' && !none.includes('Salsa') && back.every((g) => g === 'Salsa'), J({ chip, none, back }));
        return 'doar exercițiul 2 e la Columbia; apoi „Salsa” ales din nou sus → toate la Salsa';
      });
      await p.test('S4 După salvare: sala apare în Istoric o singură dată și e propusă data viitoare', async () => {
        for (const i of [0, 2]) { await p.fill(F(i, 0, 'kg'), '60'); await p.fill(F(i, 0, 'reps'), '10'); await tick(p, i, 0); }
        await save(p); const w = await last(p);
        const next = await p.$eval('[data-role="next-gym"]', (e) => e.value);
        await p.click('.tab[data-tab="history"]'); await p.waitForSelector(`#hist-${w.id}`);
        const h = await p.$eval(`#hist-${w.id}`, (e) => ({ n: e.textContent.split('Salsa').length - 1, badges: e.querySelectorAll('.badge-gym').length }));
        assert(w.exercises.every((e) => e.gym === 'Salsa') && next === 'Salsa' && h.n === 1 && h.badges === 0, J({ g: w.exercises.map((e) => e.gym), next, h }));
        return '„Salsa” o dată în card; următorul antrenament pornește cu Salsa';
      });
      await p.test('S5 Datele salvate au aceeași structură ca înainte (cheile acceptate de baza de date)', async () => {
        const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8'); const ok = rules.match(/return d\.keys\(\)\.hasOnly\(\[([^\]]+)\]/)[1].match(/\w+/g);
        const bad = await p.evaluate((k) => [...new Set(JSON.parse(localStorage.getItem(Object.keys(localStorage).find((x) => { try { return JSON.parse(localStorage.getItem(x)).workouts; } catch (e) { return false; } }))).workouts.flatMap((w) => Object.keys(w)))].filter((x) => !k.includes(x)), ok);
        assert(!bad.length, 'chei noi: ' + bad); return `${ok.length} chei acceptate, niciuna nouă`;
      });
      await p.test('S6 Fără sală merge la fel; o sală nouă se adaugă din aceeași listă', async () => {
        await p.click('.tab[data-tab="log"]'); await p.selectOption('[data-role="next-gym"]', ''); await start(p, 'back');
        const nd = await draft(p); const none = !nd.gym && (await p.evaluate((l) => l.every((e) => { const g = GymStats.ownGymFor(GymApp.state.workouts, e.exId); return e.gym === g; }), nd.exercises));
        await p.selectOption('[data-role="session-gym"]', '__new'); await p.waitForSelector('#modal-backdrop input'); await p.fill('#modal-backdrop input', 'Sala Test'); await p.click('#modal-backdrop .btn-primary'); await p.clock.runFor(300);
        const d = await draft(p); const g = await p.evaluate(() => GymApp.state.gyms);
        assert(none && d.gym === 'Sala Test' && d.exercises.every((e) => e.gym === 'Sala Test') && g.includes('Sala Test'), J([none, d.gym, g])); return g.join(', ');
      });
      await p.context().close();
    },
    /* ---------- T. Durata totală ---------- */
    async () => {
      const p = await open(390);
      await p.test('T1 Durata pornește singură la începerea antrenamentului și include pauzele', async () => {
        await start(p, 'chest'); await p.clock.runFor(1500); const a = await total(p);
        await p.fill(F(0, 0, 'kg'), '40'); await p.fill(F(0, 0, 'reps'), '10'); await tick(p, 0, 0); const rest = await restOpen(p);
        await p.clock.runFor(95000); const b = await total(p); const after = await p.evaluate(() => GymApp.Timer.el.classList.contains('is-finished') || !GymApp.Timer.isOpen());
        assert(/^0:0[0-2]$/.test(a) && rest && /^1:3[5-7]$/.test(b) && after, J([a, rest, b, after])); return `${a} → ${b}, cu o pauză de 90 s inclusă`;
      });
      await p.test('T2 Continuă când schimbi pagina; meniul arată că antrenamentul e pornit', async () => {
        await p.click('.tab[data-tab="progress"]'); await p.clock.runFor(10 * 60000); const pill = await p.$eval('#tab-live', (e) => (e.hidden ? '' : e.textContent));
        await p.click('.tab[data-tab="log"]'); await p.clock.runFor(1000); const t = await total(p); const hid = await p.$eval('#tab-live', (e) => e.hidden);
        assert(pill === '11 min' && /^11:3\d$/.test(t) && hid, J([pill, t, hid])); return `în Progres: „${pill}”; la întoarcere: ${t}`;
      });
      await p.test('T3 Aplicația închisă și redeschisă: durata e tot cea reală', async () => {
        await p.clock.fastForward(20 * 60000); await p.reload(); await p.waitForSelector('.session-total'); await p.click('.session-back'); await p.waitForSelector('.hero-total');
        const home = await p.$eval('.hero-total [data-total]', (e) => e.textContent); await p.click('.hero .btn-lg'); await p.waitForSelector('.session-total'); const t = await total(p);
        assert(/^31:/.test(home) && /^31:/.test(t), J([home, t])); return `${t} după 20 de minute cu aplicația închisă`;
      });
      await p.test('T4 Se oprește la salvare și minutele se păstrează în Istoric', async () => {
        await save(p); const w = await last(p); await p.clock.fastForward(30 * 60000); await p.click('.tab[data-tab="history"]'); await p.waitForSelector(`#hist-${w.id}`);
        const h = await p.$eval(`#hist-${w.id} .hist-stats`, (e) => e.textContent.replace(/\s+/g, ' ')); const d = await draft(p);
        assert(w.durationMin === 32 && /32 min/.test(h) && !d, J([w.durationMin, h, !!d])); return h.trim();
      });
      await p.test('T5 Renunțarea oprește cronometrele și nu salvează nimic', async () => {
        const n = await p.evaluate(() => GymApp.state.workouts.length); await p.click('.tab[data-tab="log"]'); await start(p, 'back'); await tick(p, 0, 0); await p.clock.runFor(3000); const open1 = await restOpen(p);
        await p.$eval('#finish-card [data-action="discard"]', (b) => b.click()); await p.clock.runFor(200); if (await p.$('[data-action="modal-confirm"]')) await p.click('[data-action="modal-confirm"]'); await p.clock.runFor(300);
        const r = await p.evaluate(() => ({ n: GymApp.state.workouts.length, d: GymApp.state.draft, rest: GymApp.Timer.isOpen(), bar: !!document.querySelector('.session-total, .hero-total') }));
        assert(open1 && r.n === n && !r.d && !r.rest && !r.bar, J([open1, r])); return 'niciun cronometru rămas';
      });
      await p.test('T6 Uitat deschis: orele fără activitate nu se adună; ora de început se poate corecta', async () => {
        await start(p, 'legs'); await tick(p, 0, 0); await p.clock.runFor(20 * 60000); await tick(p, 0, 1); await p.clock.fastForward(3 * 3600000); await p.clock.runFor(1500);
        const idle = await total(p); await p.click('.session-total'); await p.fill('#total-start', '18:50'); const t0 = await p.evaluate(() => { const d = new Date(); d.setHours(18, 50, 0, 0); return d.getTime(); });
        await p.click('[data-action="total-save"]'); await p.clock.runFor(300); const s = (await draft(p)).startedAt;
        assert(/^20:/.test(idle) && Math.abs(s - t0) < 60000, J([idle, s, t0])); return `după 3 ore uitat: ${idle}; începutul mutat la 18:50`;
      });
      await p.context().close();
    },
    /* ---------- P. Pauza dintre serii, opțională ---------- */
    async () => {
      const p = await open(390);
      await p.test('P1 „Nu mai porni singură pauza”: bifezi mai departe fără cronometru, durata totală merge', async () => {
        await start(p, 'legs'); await tick(p, 0, 0); await p.click('[data-action="timer-more"]'); await p.click('[data-action="rest-auto-off"]'); await p.clock.runFor(300);
        const closed = !(await restOpen(p)); await tick(p, 0, 1); await p.clock.runFor(2000); const still = !(await restOpen(p)); const t = await total(p); const s = await p.evaluate(() => GymApp.state.settings.restAuto);
        assert(closed && still && s === false && /^0:0\d$/.test(t), J([closed, still, s, t])); return `fără pauză după a doua bifă; durata ${t}`;
      });
      await p.test('P7 Mai multe kilograme cu mai puține repetări (și invers): eticheta le arată pe amândouă', async () => {
        const out = []; for (const [i, kg, reps] of [[0, '122,5', '10'], [1, '130', '15'], [2, '140', '9']]) { await p.fill(F(0, i, 'kg'), kg); await p.fill(F(0, i, 'reps'), reps); await p.clock.runFor(200); out.push(await p.$eval(`#ex-list [data-ex="0"] [data-set="${i}"] .delta`, (e) => e.innerText.replace(/\s+/g, ' ').trim())); }
        await p.evaluate(() => document.activeElement.blur()); await p.clock.runFor(300);      // cât scrii, butoanele de jos sunt ascunse
        assert(J(out) === J(['+2,5 kg −2 rep', '−5 kg +4 rep', '▼ −30 kg']), J(out)); return out.join(' | ');
      });
      await p.test('P2 Pauza se poate porni și de mână: timp, +15 s, oprire, de la capăt, închidere', async () => {
        await p.click('.fab-rest'); const a = await restOpen(p); await p.clock.runFor(5000);
        const left = () => p.$eval('#rt-time', (e) => e.textContent); const t1 = await left(); await p.click('[data-action="timer-add"]'); await p.clock.runFor(250); const t2 = await left();
        await p.click('#rt-toggle'); await p.clock.runFor(4000); const t3 = await left(); await p.click('[data-action="timer-more"]'); await p.click('[data-action="timer-reset"]'); await p.clock.runFor(200); const t4 = await left();
        await p.click('[data-action="timer-close"]'); await p.clock.runFor(300); const b = await restOpen(p);
        assert(a && t1 === '1:25' && t2 === '1:40' && t3 === t2 && t4 === '1:30' && !b, J([a, t1, t2, t3, t4, b])); return `${t1} → +15 s ${t2} → oprit ${t3} → de la capăt ${t4}`;
      });
      await p.test('P3 Alegerea se păstrează după reîncărcare și se schimbă din Setări', async () => {
        await p.reload(); await p.waitForSelector('.session-bar'); await settings(p); const off = await p.isChecked('[data-setting="restAuto"]'); await p.click('.switch:has([data-setting="restAuto"])'); await p.clock.runFor(600);
        await p.click('.tab[data-tab="log"]'); await p.waitForSelector('.session-bar'); await tick(p, 0, 2); await p.clock.runFor(300); const on = await restOpen(p);
        assert(!off && on, J([off, on])); return 'oprită → pornită din Setări → pornește iar la bifă';
      });
      await p.context().close();
    },
    async () => {
      const p = await open(1280);
      await p.test('P4 Calculator: pauza stă jos, pe toată lățimea, și nu acoperă nicio serie la derulare', async () => {
        await start(p, 'legs'); await tick(p, 0, 0); await p.clock.runFor(1000);
        for (let i = 0; i < 60 && !(await p.evaluate(() => Math.abs(innerHeight - document.getElementById('rest-timer').getBoundingClientRect().bottom) < 1)); i++) await new Promise((r) => setTimeout(r, 100));      // bara urcă pe timpul real
        const r = await p.evaluate(async () => {
          document.documentElement.style.scrollBehavior = 'auto'; let bad = 0; let n = 0; const bar = document.getElementById('rest-timer').getBoundingClientRect();
          for (const e of document.querySelectorAll('#ex-list .set-cell')) { window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 300); const b = e.getBoundingClientRect(); n++; if (b.bottom > bar.top) bad++; }
          window.scrollTo(0, document.body.scrollHeight); const f = document.querySelector('#finish-card [data-action="save-workout"]').getBoundingClientRect();
          return { bad, n, left: bar.left, right: innerWidth - bar.right, bottom: innerHeight - bar.bottom, h: Math.round(bar.height), save: f.bottom < bar.top };
        });
        assert(!r.bad && r.left <= 0 && r.right <= 20 && Math.abs(r.bottom) < 2 && r.h < 90 && r.save, J(r)); return `${r.n} serii verificate; bara are ${r.h} px`;
      });
      await p.test('P5 Durata totală (sus) și pauza (jos) nu se confundă: locuri, mărimi și etichete diferite', async () => {
        const r = await p.evaluate(() => { const a = document.querySelector('.session-total').getBoundingClientRect(); const b = document.getElementById('rt-time').getBoundingClientRect(); return { top: a.top < 130, low: b.top > innerHeight - 110, la: document.querySelector('.session-total').textContent, lb: document.getElementById('rt-label').textContent }; });
        assert(r.top && r.low && /durată/.test(r.la) && /Pauză între serii/.test(r.lb), J(r)); return `„${r.la.trim()}” / „${r.lb.trim()}”`;
      });
      await p.test('P6 Marcajul din meniu stă pe secțiunea deschisă, oricât de lat e textul cu minutele', async () => {
        const off = []; const check = async (n) => {
          while (await p.$('#main.is-switching')) await new Promise((r) => setTimeout(r, 50));
          await p.clock.runFor(1100); await new Promise((r) => setTimeout(r, 400));
          const d = await p.evaluate(() => { const a = document.querySelector('.tab.is-active').getBoundingClientRect(); const b = document.querySelector('.tab-pill').getBoundingClientRect(); return [Math.round(b.left - a.left), Math.round(b.width - a.width)]; });
          if (Math.abs(d[0]) > 1 || Math.abs(d[1]) > 1) off.push(n + ': ' + d);
        };
        for (const t of ['progress', 'account', 'log', 'history', 'body']) { await p.click(`.tab[data-tab="${t}"]`); await check(t); }
        await p.clock.runFor(10 * 60000); await check('peste 10 minute');
        await p.click('.tab[data-tab="log"]'); await p.waitForSelector('#finish-card'); await save(p); await check('după salvare');
        assert(!off.length, off.join(' | ')); return '5 secțiuni, trecerea la două cifre și după salvare';
      });
      await p.context().close();
    },
    /* ---------- E. Evoluție pe exercițiu ---------- */
    async () => {
      const p = await open(390);
      const card = () => p.evaluate(() => { const c = Chart.getChart('chart-progress'); const t = (s) => { const e = document.querySelector('#pc-card ' + s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }; return { n: c ? c.data.datasets.length : 0, axes: c ? Object.keys(c.scales).filter((k) => k !== 'x').length : 0, vals: c ? c.data.datasets[0].data : [], say: t('.pc-say'), verdict: t('.pc-verdict'), facts: [...document.querySelectorAll('#pc-card .pc-fact')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()) }; });
      await p.click('.tab[data-tab="progress"]'); await p.waitForSelector('#pc-card .pc-facts');
      /* alunecarea paginii merge pe timpul real, nu pe ceasul testului; graficele se desenează după ea */
      while (await p.$('#main.is-switching')) await new Promise((r) => setTimeout(r, 50));
      await p.clock.runFor(1200); await p.selectOption('[data-role="progress-ex"]', 'presa'); await p.clock.runFor(1200);
      await p.test('E1 Telefon: exercițiul, perioada, indicatorul, graficul, rezumatul, apoi detaliile (în ordinea asta)', async () => {
        const y = await p.evaluate(() => ['[data-role="progress-ex"]', '[data-action="progress-range"]', '[data-action="progress-metric"]', '#chart-progress', '.pc-sum', '#ex-records'].map((s) => Math.round(document.querySelector('#pc-card ' + s).getBoundingClientRect().top + scrollY)));
        const lines = await p.isVisible('#pc-card .pc-lines'); assert(y.every((v, i) => !i || v > y[i - 1]) && !lines, J([y, lines])); return y.join(' < ') + '; detaliile sunt restrânse';
      });
      await p.test('E2 Fiecare indicator are graficul, unitatea și rezumatul lui, din aceleași calcule ca înainte', async () => {
        const out = {}; for (const m of ['kg', 'e1rm', 'vol']) { await p.click(`[data-action="progress-metric"][data-v="${m}"]`); await p.clock.runFor(1200); out[m] = await card(); }
        const s = await p.evaluate(() => GymStats.progressSeries(GymApp.state.workouts, 'presa', 'all').map((x) => [x.maxKg, x.e1rm, Math.round(x.volume)]));
        const same = (m, i) => J(out[m].vals) === J(s.map((x) => x[i]));
        assert(same('kg', 0) && same('e1rm', 1) && same('vol', 2) && Object.values(out).every((o) => o.n === 1 && o.axes === 1 && o.facts.length === 3), J({ out, s }));
        assert(/1RM/.test(out.e1rm.say) && /o singură dată/.test(out.e1rm.say) && /tot ce ai ridicat/.test(out.vol.say), J([out.e1rm.say, out.vol.say]));
        return ['kg', 'e1rm', 'vol'].map((m) => out[m].facts[0]).join(' | ');
      });
      await p.test('E3 Atingerea graficului arată data și rezultatul, nu doar pe punct', async () => {
        await p.click('[data-action="progress-metric"][data-v="kg"]'); await p.clock.runFor(1200); await p.$eval('#chart-progress', (e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
        const b = await p.locator('#chart-progress').boundingBox(); await p.touchscreen.tap(b.x + b.width - 40, b.y + b.height - 70); await p.clock.runFor(800);
        const t = await p.evaluate(() => { const c = Chart.getChart('chart-progress').tooltip; return { on: c.opacity > 0, title: c.title[0], body: c.body.flatMap((x) => x.lines) }; });
        assert(t.on && /\d{4}/.test(t.title) && /170 kg × 9 repetări/.test(t.body.join()) && /Record/.test(t.body.join()), J(t)); return `${t.title}: ${t.body.join(' · ')}`;
      });
      await p.test('E4 Nimic pierdut: istoricul seriilor, recordurile, obiectivul și rezumatul lung', async () => {
        await p.click('#ex-records .fold-btn'); await p.clock.runFor(200);
        const r = await p.evaluate(() => { const q = (s) => document.querySelectorAll('#ex-records ' + s).length; return { lines: q('.pc-lines li'), rows: q('.pc-all tbody tr'), recs: q('.pr-hist-row'), n: GymStats.progressSeries(GymApp.state.workouts, 'presa', 'all').length, h: GymStats.prHistory(GymApp.state.workouts, 'presa', 'all').length }; });
        const btn = (await p.isVisible('#pc-card [data-action="records-open"]')) && (await p.isVisible('#pc-card [data-action="opt-open"]'));
        assert(r.lines >= 4 && r.rows === r.n && r.recs === r.h && btn, J([r, btn])); return `${r.lines} rânduri de rezumat, ${r.rows} antrenamente, ${r.recs} recorduri`;
      });
      await p.test('E5 Cazuri limită: perioadă goală, exercițiu fără greutate, un singur antrenament', async () => {
        const bad = await p.evaluate(async () => {
          const s = GymApp.state; const U = GymStats.util; const out = []; const go = async (id, m, r) => { s.ui.progressEx = id; s.ui.progressMetric = m; document.querySelector(`[data-action="progress-range"][data-v="${r}"]`).click(); return document.querySelector('#pc-card').textContent.replace(/\s+/g, ' '); };
          const mk = (id, exId, days, kg, reps) => ({ id, date: U.addDays(U.today(), -days), templateId: 'chest', title: 'T', tags: [], note: '', skipped: [], durationMin: null, createdAt: 1, updatedAt: 1, exercises: [{ uid: id, exId, gym: 'General', tags: [], note: '', warmup: { kg: null, reps: null, bw: false, done: false, drops: [] }, sets: [{ kg, reps, done: true, drops: [] }] }] });
          s.workouts.push(mk('z1', 'pushups', 60, 0, 12), mk('z2', 'pushups', 5, 0, 15), mk('z3', 'plank', 3, 0, 40), mk('z4', 'deadlift', 70, 100, 5)); s.workouts.sort((a, b) => (a.date < b.date ? -1 : 1));
          const has = (id) => GymData.EXERCISES.some((e) => e.id === id); const t1 = await go('pushups', 'kg', 'all'); if (has('pushups') && !/3 repetări mai mult/.test(t1)) out.push('flotări: ' + t1.slice(0, 200));
          const t2 = await go('pushups', 'e1rm', 'all'); if (has('pushups') && !/doar din serii cu greutate/.test(t2)) out.push('flotări maximă: ' + t2.slice(0, 200));
          const t3 = await go('plank', 'kg', 'all'); if (!/40 (de )?secunde/.test(t3) || !/singur antrenament/.test(t3)) out.push('plank: ' + t3.slice(0, 260));
          if (has('deadlift')) { const t4 = await go('deadlift', 'kg', 30); if (!/Niciun antrenament cu acest exercițiu în ultimele 30 de zile/.test(t4)) out.push('perioadă goală: ' + t4.slice(0, 200)); }
          out.ids = [has('pushups'), has('plank'), has('deadlift')]; return { out, ids: out.ids };
        });
        assert(!bad.out.length && bad.ids.every(Boolean), J(bad)); return 'mesaje clare în fiecare caz';
      });
      await p.context().close();
    },
    /* ---------- L. Limbaj ---------- */
    async () => {
      const p = await open(390, { data: { settings: { restAuto: true } } });
      await p.test('L1 Niciun termen de specialitate neexplicat pe ecran', async () => {
        const bad = []; const words = /\bRIR\b|\bPR-uri\b|\be1RM\b|\bS[1-9]:|\bÎnc\.|\bBackup\b|\bJSON\b|localStorage|[Hh]ipertrofi|[Dd]eload|surplus caloric|deficit caloric|\bȘablon|\bșablon|Mifflin|sesiun/;
        const scan = async (n) => { const t = await p.evaluate(() => document.querySelector('#modal-backdrop') ? document.querySelector('#modal-backdrop').innerText : document.querySelector('.view.is-active').innerText); const m = t.match(new RegExp('.{0,30}(' + words.source + ').{0,30}')); if (m) bad.push(n + ': ' + m[0].replace(/\s+/g, ' ')); const one = t.match(/.{0,40}1RM.{0,10}/g) || []; one.filter((x) => !/estimată|zice/.test(x)).forEach((x) => bad.push(n + ': ' + x)); };
        for (const t of ['log', 'history', 'progress', 'body', 'account']) { await p.click(`.tab[data-tab="${t}"]`); await p.clock.runFor(700); await p.$$eval('.view.is-active .fold:not(.is-open) .fold-btn', (a) => a.forEach((b) => b.click())); await p.$$eval('.view.is-active details', (a) => a.forEach((b) => { b.open = true; })); await scan(t); }
        for (const m of ['e1rm', 'vol']) { await p.click('.tab[data-tab="progress"]'); await p.click(`[data-action="progress-metric"][data-v="${m}"]`); await p.clock.runFor(500); await scan(m); }
        await settings(p); await scan('setări'); await p.click('[data-action="tpl-edit"]'); await scan('editor'); await p.click('[data-action="modal-close"]');
        await p.click('.tab[data-tab="log"]'); await start(p, 'legs'); await scan('antrenament');
        await p.click('#ex-list [data-ex="0"] [data-action="ex-options"]'); await scan('opțiuni'); for (const a of ['swap-open', 'warm-open', 'plates-open', 'records-open']) { await p.click(`.modal [data-action="${a}"]`); await scan(a); await p.click('.modal [data-action="opt-back"]'); } await p.click('[data-action="modal-close"]');
        assert(!bad.length, bad.slice(0, 6).join(' | ')); return '7 pagini și 7 ferestre';
      });
      await p.test('L2 Butoanele ⓘ explică pe scurt: maxima, volumul, refacerea, seriile, IMC, caloriile', async () => {
        const seen = {}; const read = async () => { const t = await p.$eval('#modal-title', (e) => e.textContent); seen[t] = (await p.$eval('.ex-say', (e) => e.textContent)).length; await p.click('.modal-foot .btn-primary'); };
        await p.click('.tab[data-tab="progress"]'); await p.clock.runFor(500); for (const m of ['e1rm', 'vol']) { await p.click(`[data-action="progress-metric"][data-v="${m}"]`); await p.click('.pc-say .info-btn'); await read(); }
        if (!(await p.isVisible('#muscle-card .info-btn'))) await p.click('#muscle-card .fold-btn'); for (const v of ['recovery', 'volume']) { await p.click(`[data-action="muscle-view"][data-v="${v}"]`); await p.click('#muscle-card .info-btn'); await read(); }
        await p.click('.tab[data-tab="body"]'); await p.clock.runFor(400); for (const b of await p.$$('#view-body .info-btn')) { await b.click(); await read(); }
        assert(Object.keys(seen).length === 6 && Object.values(seen).every((n) => n > 30 && n < 240), J(seen)); return Object.keys(seen).join(', ');
      });
      await p.context().close();
    },
  ];
  await Promise.all(flows.map((f, i) => f().catch((e) => { results.push(false); console.log(`EȘUAT   grupul ${i + 1}  · ${e.message.split('\n')[0]}`); })));
  results.push(!errors.length); console.log((errors.length ? 'EȘUAT   ' : 'TRECUT  ') + 'Fără erori în consolă' + (errors.length ? '  · ' + errors.slice(0, 3).join(' | ') : ''));
  const ok = results.filter(Boolean).length;
  console.log(`\n${ok}/${results.length} teste pentru sală, cronometre, evoluție și limbaj trecute.`);
  await browser.close(); server.close(); process.exit(ok === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
