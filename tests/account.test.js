/* =====================================================================
 * GymLog Pro — teste cap-coadă pentru conturi (Firebase Emulator Suite)
 * ---------------------------------------------------------------------
 * Conturile de test se creează DOAR în emulatorul local (proiect "demo-gymlog");
 * cererile către serverele Google reale sunt blocate.
 *
 *   1) pornește emulatoarele (auth 9099, firestore 8085) cu firestore.rules
 *   2) node tests/account.test.js <cale/către/playwright> [folder-capturi]
 * ===================================================================== */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { chromium } = require(process.argv[2] || 'playwright');
const serve = require('./_server.js');
const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.argv[3] || path.join(__dirname, 'capturi');
const PORT = 8796;
const URL = `http://localhost:${PORT}/`;
const PROJECT = 'demo-gymlog';
const PASS = 'Test' + crypto.randomBytes(4).toString('hex') + '7';
const rnd = () => String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
const U1 = 'test.u' + rnd();
const U1b = 'nou_u' + rnd();
const U3 = 'fara' + rnd();
const EMAIL1 = `u1-${Date.now()}@gymlog.test`;
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const consoleErrors = [];
async function test(name, fn) {
  try { const info = await fn(); results.push({ name, ok: true, info: info || '' }); console.log('TRECUT  ' + name + (info ? '  · ' + info : '')); }
  catch (e) {
    results.push({ name, ok: false, info: e.message });
    console.log('EȘUAT   ' + name + '  · ' + e.message.split('\n')[0]);
    if (global.curPage) await global.curPage.screenshot({ path: path.join(SHOTS, 'esec_' + name.split(' ')[0] + '.png') }).catch(() => {});
  }
}
function assert(c, msg) { if (!c) throw new Error(msg); }

async function waitEmulators() {
  for (let i = 0; i < 90; i++) {
    try { const a = await fetch('http://127.0.0.1:9099/'); const f = await fetch('http://127.0.0.1:8085/'); if (a.status < 500 && f.status < 500) return; } catch (e) { /* pornesc */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Emulatoarele nu au pornit.');
}

/* Setările se deschid din Cont. */
const settings = async (p) => { await p.click('.tab[data-tab="account"]'); await p.click('#view-account .sect-link'); await p.waitForSelector('#view-settings.is-active'); };
async function newContext(browser, viewport) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', locale: 'ro-RO' });
  await ctx.route('**/js/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.GYMLOG_FIREBASE_CONFIG = { apiKey: "demo-key", authDomain: "${PROJECT}.firebaseapp.com", projectId: "${PROJECT}", appId: "1:1:web:1" };` }));
  await ctx.route(/https:\/\/www\.gstatic\.com\/firebasejs\/13\.4\.0\/(firebase-[a-z]+-compat\.js)/, (r) => {
    const f = r.request().url().match(/(firebase-[a-z]+-compat\.js)/)[1];
    r.fulfill({ path: path.join(ROOT, 'js/vendor', f), contentType: 'text/javascript' });
  });
  await ctx.route((u) => /(^|\.)(googleapis\.com|firebaseapp\.com|google\.com)$/.test(u.hostname), (r) => r.abort());
  await ctx.addInitScript(() => {
    window.GYMLOG_EMULATOR = { auth: '127.0.0.1:9099', firestore: '127.0.0.1:8085' };
    if (!window.name.includes('pornire')) try { sessionStorage.setItem('gymlog-pro/started', '1'); } catch (e) { /* about:blank */ }      // animația de pornire: doar în A10
    // banda „Running in emulator mode” a Firebase acoperă bara de jos pe telefon (doar în teste)
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '.firebase-emulator-warning{display:none!important}'; document.head.appendChild(st); });
  });
  ctx.on('page', (p) => {
    p.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    p.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  });
  return ctx;
}
const viewsChars = (page) => page.evaluate(() => [...document.querySelectorAll('.view')].reduce((a, v) => a + v.innerHTML.length, 0));

(async () => {
  await waitEmulators();
  const server = await serve(ROOT, PORT);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await newContext(browser, { width: 390, height: 844 });
  const page = await ctx.newPage();
  global.curPage = page;
  page.setDefaultTimeout(12000);
  await page.goto(URL);
  await page.waitForSelector('[data-action="auth-view"][data-v="signup"]');

  await test('A1 Cont nou cu username → salut „Salut, …! Gata pentru antrenamentul de azi?” → antrenament', async () => {
    await page.click('[data-action="auth-view"][data-v="signup"]');
    await page.fill('#auth-username', U1);
    await page.waitForFunction(() => document.querySelector('#auth-user-hint').dataset.st === 'ok', null, { timeout: 8000 });
    const hint = await page.textContent('#auth-user-hint');
    await page.fill('#auth-email', EMAIL1);
    await page.fill('#auth-pass', PASS);
    await page.fill('#auth-pass2', PASS);
    await page.click('[data-action="auth-submit"]');
    await page.waitForSelector('.greet-title', { timeout: 15000 });
    const greet = (await page.textContent('.greet')).replace(/\s+/g, ' ').trim();
    const viewsDuring = await viewsChars(page);
    await page.screenshot({ path: path.join(SHOTS, 'salut.png') });
    await page.waitForFunction(() => window.GymApp && GymApp.unlocked && !document.querySelector('.auth-screen'), null, { timeout: 5000 });
    const r = await page.evaluate(() => ({ hash: location.hash, chip: document.querySelector('#acct-tab').title.replace('Conectat ca ', ''), sess: GymApp.session.username }));
    assert(greet.includes('Salut, ' + U1 + '!') && /Gata pentru antrenamentul de azi/.test(greet), greet);
    assert(r.hash.startsWith('#antrenament') && r.chip === '@' + U1, JSON.stringify(r));
    return `verificare live: „${hint.trim()}”; salut: „${greet.slice(0, 70)}”; apoi ${r.hash}, Cont: ${r.chip}`;
  });

  await test('A2 Antrenamentul salvat ajunge în cont (Firestore) cu regulile noi', async () => {
    await page.click('.tpl-card[data-id="chest"]');
    await page.waitForSelector('.session-bar');
    await page.fill('#ex-list [data-ex="1"] [data-set="0"] [data-field="kg"]', '22,5');
    await page.fill('#ex-list [data-ex="1"] [data-set="0"] [data-field="reps"]', '10');
    await page.click('#ex-list [data-ex="1"] [data-set="0"] [data-action="done"]');
    await page.click('#finish-card [data-action="save-workout"]');
    await page.waitForFunction(() => GymApp.Sync.status === 'synced' && GymApp.state.workouts.length === 1, null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const r = await page.evaluate(async () => {
      const uid = GymApp.session.uid;
      const db = firebase.firestore();
      const ws = await db.collection('users').doc(uid).collection('workouts').get();
      const prof = await db.collection('users').doc(uid).collection('account').doc('profile').get();
      const u = await db.collection('usernames').doc(prof.data().username).get();
      return { n: ws.size, kg: ws.docs[0] && ws.docs[0].data().exercises[0].sets[0].kg, skipped: ws.docs[0] && ws.docs[0].data().skipped.length, username: prof.data().username, owner: u.data().uid === uid };
    });
    assert(r.n === 1 && r.kg === 22.5 && r.owner, JSON.stringify(r));
    return `1 antrenament în cloud (22.5 kg, ${r.skipped} exerciții marcate nelucrate); usernames/${r.username} aparține contului`;
  });

  await test('A3 Ieșire din cont: ecranul de logare, nimic randat dedesubt, copia locală ștearsă', async () => {
    const uid = await page.evaluate(() => GymApp.session.uid);
    await page.click('.tab[data-tab="account"]');
    await page.click('[data-action="auth-logout"]');
    await page.click('[data-action="modal-confirm"]');
    await page.waitForSelector('#auth-email');
    await page.waitForTimeout(300);
    const r = await page.evaluate((uid) => ({ local: !!localStorage.getItem('gymlog-pro/v1/u/' + uid), session: localStorage.getItem('gymlog-pro/session'), inert: document.querySelector('#main').inert }), uid);
    const v = await viewsChars(page);
    assert(v === 0 && !r.local && !r.session && r.inert, JSON.stringify({ v, ...r }));
    return 'ecrane goale (0 caractere), copie locală și sesiune șterse, aplicația inertă';
  });

  await test('A4 Logare din nou → salut → datele revin din cloud', async () => {
    await page.fill('#auth-email', EMAIL1);
    await page.fill('#auth-pass', PASS);
    await page.click('[data-action="auth-submit"]');
    await page.waitForSelector('.greet-title', { timeout: 15000 });
    const greet = (await page.textContent('.greet-title')).trim();
    await page.waitForFunction(() => GymApp.unlocked && GymApp.state.workouts.length === 1, null, { timeout: 15000 });
    return `„${greet}”, 1 antrenament sincronizat`;
  });

  await test('A5 Parolă greșită → mesaj clar, fără date afișate', async () => {
    const c2 = await newContext(browser, { width: 390, height: 844 });
    const p2 = await c2.newPage();
    await p2.goto(URL);
    await p2.waitForSelector('#auth-email');
    await p2.fill('#auth-email', EMAIL1);
    await p2.fill('#auth-pass', 'Gresita123');
    await p2.click('[data-action="auth-submit"]');
    await p2.waitForFunction(() => document.querySelector('#auth-error').classList.contains('is-on'), null, { timeout: 10000 });
    const err = (await p2.textContent('#auth-error')).trim();
    const v = await viewsChars(p2);
    await c2.close();
    assert(v === 0, 'date randate: ' + v);
    return `„${err}”`;
  });

  await test('A6 Username deja folosit → refuzat la creare cont', async () => {
    const c2 = await newContext(browser, { width: 390, height: 844 });
    const p2 = await c2.newPage();
    await p2.goto(URL);
    await p2.waitForSelector('[data-action="auth-view"][data-v="signup"]');
    await p2.click('[data-action="auth-view"][data-v="signup"]');
    await p2.fill('#auth-username', U1);
    await p2.waitForFunction(() => document.querySelector('#auth-user-hint').dataset.st === 'bad', null, { timeout: 8000 });
    const hint = (await p2.textContent('#auth-user-hint')).trim();
    await p2.fill('#auth-email', `dup-${Date.now()}@gymlog.test`);
    await p2.fill('#auth-pass', PASS);
    await p2.fill('#auth-pass2', PASS);
    await p2.click('[data-action="auth-submit"]');
    await p2.waitForFunction(() => document.querySelector('#auth-error').classList.contains('is-on'), null, { timeout: 10000 });
    const err = (await p2.textContent('#auth-error')).trim();
    await c2.close();
    assert(/deja folosit/.test(err), err);
    return `indiciu live: „${hint}”; la trimitere: „${err}”`;
  });

  await test('A7 Cont vechi fără username → ecranul „Alege-ți username-ul” (obligatoriu)', async () => {
    const email = `vechi-${Date.now()}@gymlog.test`;
    const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASS, returnSecureToken: true }) });
    assert(res.ok, 'nu am putut crea contul de test');
    const c3 = await newContext(browser, { width: 390, height: 844 });
    const p3 = await c3.newPage();
    await p3.goto(URL);
    await p3.waitForSelector('#auth-email');
    await p3.fill('#auth-email', email);
    await p3.fill('#auth-pass', PASS);
    await p3.click('[data-action="auth-submit"]');
    await p3.waitForSelector('[data-action="username-save"]', { timeout: 15000 });
    const title = (await p3.textContent('#auth-title')).trim();
    const v = await viewsChars(p3);
    await p3.fill('#auth-username', U1);       // ocupat
    await p3.click('[data-action="username-save"]');
    await p3.waitForFunction(() => document.querySelector('#auth-error').classList.contains('is-on'), null, { timeout: 10000 });
    const err = (await p3.textContent('#auth-error')).trim();
    await p3.fill('#auth-username', U3);
    await p3.click('[data-action="username-save"]');
    await p3.waitForSelector('.greet-title', { timeout: 15000 });
    const greet = (await p3.textContent('.greet-title')).trim();
    await c3.close();
    assert(v === 0 && /deja folosit/.test(err) && greet === `Salut, ${U3}!`, JSON.stringify({ v, err, greet }));
    return `„${title}”; nume ocupat → „${err}”; apoi „${greet}”`;
  });

  await test('A8 Schimbarea username-ului din Cont eliberează numele vechi', async () => {
    await page.click('.tab[data-tab="account"]');
    await page.click('[data-action="username-change"]');
    await page.fill('#auth-username', U1b);
    await page.click('[data-action="username-save"]');
    await page.waitForFunction((n) => document.querySelector('#acct-tab').title === 'Conectat ca @' + n, U1b, { timeout: 10000 });
    const r = await page.evaluate(async (old) => (await firebase.firestore().collection('usernames').doc(old).get()).exists, U1);
    assert(!r, 'numele vechi e încă rezervat');
    return `Cont: @${U1b}; @${U1} e din nou liber`;
  });

  await test('A9 Redeschidere cu sesiune validă: verificare, apoi aplicația (salutul doar o dată pe zi)', async () => {
    await page.reload();
    const sawCheck = await page.waitForSelector('.auth-wait', { timeout: 3000 }).then(() => true).catch(() => false);
    await page.waitForFunction(() => window.GymApp && GymApp.unlocked, null, { timeout: 15000 });
    const greeted = await page.$('.greet-title');
    return `${sawCheck ? 'ecran „Se verifică sesiunea…”' : 'verificare instantanee'}, apoi aplicația; salut repetat: ${greeted ? 'da' : 'nu'}`;
  });

  await test('A9c Pornire cu cont: salutul zilei apare în animația de pornire, apoi Antrenament', async () => {
    await page.evaluate(() => { sessionStorage.clear(); window.name = 'pornire'; Object.keys(localStorage).filter((k) => k.startsWith('gymlog-pro/greeted/')).forEach((k) => localStorage.removeItem(k)); });
    await page.reload(); await page.waitForSelector('#splash');
    await page.waitForSelector('.sp-say.is-on', { timeout: 9000 });
    const r = await page.evaluate(() => ({ say: document.querySelector('.sp-say').textContent, old: !!document.querySelector('.greet-title') })); await page.screenshot({ path: path.join(SHOTS, 'pornire_cont.png') });
    await page.waitForFunction(() => !document.querySelector('#splash') && GymApp.unlocked); await page.click('.tab[data-tab="account"]'); await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'cont.png') });
    const who = await page.textContent('.acct-who'); const ini = await page.textContent('#tab-ava'); await page.evaluate(() => { window.name = ''; });
    assert(r.say === `Salut, ${U1b}!` && !r.old && who === '@' + U1b && ini === U1b.charAt(0).toUpperCase(), JSON.stringify({ r, who, ini }));
    return `„${r.say}”; în Cont: ${who}`;
  });

  await test('A9b Datele tehnicilor noi (RIR, superset, trepte, obiective, CSV, sala antrenamentului, pauza oprită) trec de reguli și ajung pe alt dispozitiv', async () => {
    const csv = path.join(SHOTS, '_cont.csv');
    fs.writeFileSync(csv, 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n2026-05-11 18:30,Push,01:02:00,Bench Press (Barbell),1,100,8,,,,,8\n2026-05-11 18:30,Push,01:02:00,Exercitiul meu secret,1,50,10,,,,,\n');
    await settings(page);
    await page.setInputFiles('#csv-file', csv);
    await page.selectOption('[data-csv-group]', 'piept');
    await page.click('#csv-apply');
    fs.unlinkSync(csv);
    await page.selectOption('[data-role="week-goal"]', '4');
    await page.click('.switch:has([data-setting="restAuto"])');
    await page.click('.tab[data-tab="log"]');
    if (!(await page.$('.session-bar'))) await page.click('.tpl-card[data-id="legs"]');
    await page.waitForSelector('.session-bar');
    await page.selectOption('[data-role="session-gym"]', '__new'); await page.fill('#modal-backdrop input', 'Sala Test'); await page.click('#modal-backdrop .btn-primary');
    const X = (i, a) => `#ex-list [data-ex="${i}"] [data-action="${a}"]`;
    await page.click(X(0, 'ex-options')); await page.click('.modal [data-action="ss-link"][data-dir="1"]');
    await page.click(X(0, 'ex-options')); await page.click('.modal [data-action="warm-open"]'); await page.fill('#warm-kg', '100'); await page.click('#warm-apply');
    await page.click(X(0, 'ex-options')); await page.fill('#op-gkg', '200'); await page.fill('#op-greps', '8'); await page.fill('#op-pin', 'Scaunul pe 3'); await page.click('.modal [data-action="opt-save"]');
    for (const i of [0, 1]) {
      const c = `#ex-list [data-ex="${i}"] [data-set="0"]`;
      await page.fill(`${c} [data-field="kg"]`, '100'); await page.fill(`${c} [data-field="reps"]`, '10'); await page.selectOption(`${c} [data-field="rir"]`, '1'); await page.$eval(`${c} [data-action="done"]`, (b) => b.click());
    }
    await page.$eval('#finish-card [data-action="save-workout"]', (b) => b.click());
    await page.waitForFunction(() => GymApp.state.workouts.length === 3, null, { timeout: 8000 });
    await page.waitForFunction(() => GymApp.Sync.status === 'synced', null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const pick = () => ({
      status: GymApp.Sync.status,
      ws: GymApp.state.workouts.map((w) => ({ id: w.id, min: w.durationMin, ex: w.exercises.map((e) => ({ id: e.exId, gym: e.gym, ss: e.ss || null, warm: e.warmup, sets: e.sets })) })).sort((a, b) => (a.id < b.id ? -1 : 1)),
      prefs: GymApp.state.settings.exPrefs, goal: GymApp.state.settings.weekGoal, restAuto: GymApp.state.settings.restAuto, gyms: GymApp.state.gyms, custom: GymApp.state.customExercises.map((e) => [e.name, e.group]),
    });
    const here = await page.evaluate(pick);
    const c4 = await newContext(browser, { width: 390, height: 844 });
    const p4 = await c4.newPage();
    await p4.goto(URL); await p4.waitForSelector('#auth-email');
    await p4.fill('#auth-email', EMAIL1); await p4.fill('#auth-pass', PASS); await p4.click('[data-action="auth-submit"]');
    await p4.waitForFunction(() => window.GymApp && GymApp.unlocked && GymApp.state.workouts.length === 3, null, { timeout: 20000 });
    const there = await p4.evaluate(pick);
    await c4.close();
    const sorted = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, q) => { o[q] = x[q]; return o; }, {}) : x));
    const last = here.ws.find((w) => w.ex[0].id === 'presa');
    assert(last.ex[0].ss && last.ex[0].sets[0].rir === 1 && last.ex[0].warm.drops.length === 2 && here.prefs.presa.goalKg === 200 && last.min >= 1 && last.ex.every((e) => e.gym === 'Sala Test') && here.restAuto === false && here.gyms.includes('Sala Test'), JSON.stringify(last));
    assert(sorted({ ...here, status: 0 }) === sorted({ ...there, status: 0 }), 'diferă:\n' + sorted(here) + '\n' + sorted(there));
    return `3 antrenamente (1 din CSV), superset, RIR, 3 trepte de încălzire, obiectiv, ${here.custom.length} exercițiu nou, sala, durata și pauza oprită: identice pe al doilea dispozitiv`;
  });

  await test('A10 Ieșire din cont în alt tab / sesiune revocată → aplicația se blochează imediat', async () => {
    await page.click('.tab[data-tab="history"]');
    const before = await viewsChars(page);
    await page.evaluate(() => firebase.auth().signOut());
    await page.waitForSelector('#auth-email', { timeout: 8000 });
    const notice = (await page.textContent('.auth-card .info-box')).trim();
    const after = await viewsChars(page);
    assert(before > 0 && after === 0, `${before} → ${after}`);
    return `ecrane: ${before} → ${after} caractere; mesaj: „${notice}”`;
  });

  await test('A11 Fără erori în consolă', async () => {
    const real = consoleErrors.filter((e) => !/Failed to load resource|net::ERR_FAILED|ERR_BLOCKED/.test(e));
    assert(!real.length, real.join(' | '));
    return '0 erori ale aplicației';
  });

  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} teste de cont trecute.`);
  fs.writeFileSync(path.join(SHOTS, 'rezultate_cont.json'), JSON.stringify(results, null, 2));
  await browser.close();
  server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
