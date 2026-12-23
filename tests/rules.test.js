/* =====================================================================
 * GymLog Pro — teste pentru regulile Firestore (firestore.rules)
 * ---------------------------------------------------------------------
 * Rulează DOAR pe Firebase Emulator Suite (proiect local "demo-gymlog"):
 * conturile A, B și C sunt create în emulator, nimic nu atinge proiectul real.
 *
 *   1) pornește emulatoarele (auth 9099, firestore 8085) cu regulile din firestore.rules
 *   2) node tests/rules.test.js <cale/către/playwright>
 *
 * Fiecare test are rezultatul AȘTEPTAT (PERMIS / REFUZAT); scriptul iese cu cod 1
 * dacă un rezultat diferă.
 * ===================================================================== */
const path = require('path');
const crypto = require('crypto');
const { chromium } = require(process.argv[2] || 'playwright');
const serve = require('./_server.js');
const ROOT = path.resolve(__dirname, '..');
const PROJECT = 'demo-gymlog';
const PASS = 'T' + crypto.randomBytes(6).toString('hex') + '9';

async function waitEmulators() {
  for (let i = 0; i < 90; i++) {
    try { const a = await fetch('http://127.0.0.1:9099/'); const f = await fetch('http://127.0.0.1:8085/'); if (a.status < 500 && f.status < 500) return; } catch (e) { /* pornesc */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Emulatoarele nu au pornit.');
}

(async () => {
  await waitEmulators();
  const server = await serve(ROOT, 8794);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.route('**/js/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.GYMLOG_FIREBASE_CONFIG = { apiKey: "demo-key", authDomain: "${PROJECT}.firebaseapp.com", projectId: "${PROJECT}", appId: "1:1:web:1" };` }));
  await ctx.route((u) => /(^|\.)(googleapis\.com|firebaseapp\.com)$/.test(u.hostname), (r) => r.abort());   // siguranță: fără trafic spre proiecte reale
  await ctx.addInitScript(() => { window.GYMLOG_EMULATOR = { auth: '127.0.0.1:9099', firestore: '127.0.0.1:8085' }; });
  const page = await ctx.newPage();
  await page.goto('http://localhost:8794/', { waitUntil: 'networkidle' });

  const results = await page.evaluate(async ({ PASS }) => {
    const out = [];
    const t = async (name, expect, fn) => {
      let got; let info = '';
      try { const v = await fn(); got = 'PERMIS'; info = v === undefined ? '' : String(v); } catch (e) { got = 'REFUZAT'; info = (e.code || '') + ' ' + String(e.message).slice(0, 80); }
      out.push({ name, expect, got, ok: got === expect, info });
    };
    const fb = await GymSync.ensureLoaded();
    const cfg = window.GYMLOG_FIREBASE_CONFIG;
    const mk = (n, auth) => { const a = fb.initializeApp(cfg, n); if (auth) a.auth().useEmulator('http://127.0.0.1:9099'); a.firestore().useEmulator('127.0.0.1', 8085); return a; };
    const appB = mk('B', true); const appC = mk('C', true); const appN = mk('N', false);
    const ts = Date.now();
    const A = (await fb.auth().createUserWithEmailAndPassword(`a-${ts}@gymlog.test`, PASS)).user;
    const B = (await appB.auth().createUserWithEmailAndPassword(`b-${ts}@gymlog.test`, PASS)).user;
    const C = (await appC.auth().createUserWithEmailAndPassword(`c-${ts}@gymlog.test`, PASS)).user;
    const dbA = fb.firestore(); const dbB = appB.firestore(); const dbC = appC.firestore(); const dbN = appN.firestore();
    const FV = fb.firestore.FieldValue;
    const uA = dbA.collection('users').doc(A.uid);
    const okWorkout = (id) => ({ id, date: '2026-12-01', templateId: 'chest', title: 'Chest Day', tags: [], note: '', exercises: [{ exId: 'bench', sets: [{ kg: 41.5, reps: 10, done: true, drops: [] }] }], skipped: ['dips'], durationMin: 50, createdAt: ts, updatedAt: ts });
    const nameA = 'ta' + (ts % 100000);
    const nameA2 = 'tb' + (ts % 100000);

    // ---------- Date proprii: forma corectă trece ----------
    await t('A scrie propriul profil (meta corect, ca aplicația)', 'PERMIS', () => uA.set({ meta: { profile: { age: 22 }, settings: { restSeconds: 90 } }, schema: 3, updatedAt: ts }));
    await t('A scrie un antrenament valid', 'PERMIS', () => uA.collection('workouts').doc('w-1').set(okWorkout('w-1')));
    await t('A citește propriile antrenamente', 'PERMIS', () => uA.collection('workouts').get().then((s) => s.size));
    // ---------- Izolarea între conturi ----------
    await t('Neautentificat citește users/A', 'REFUZAT', () => dbN.collection('users').doc(A.uid).get());
    await t('Neautentificat listează users', 'REFUZAT', () => dbN.collection('users').get());
    await t('B citește profilul lui A', 'REFUZAT', () => dbB.collection('users').doc(A.uid).get());
    await t('B citește antrenamentele lui A', 'REFUZAT', () => dbB.collection('users').doc(A.uid).collection('workouts').get());
    await t('B scrie un antrenament la A', 'REFUZAT', () => dbB.collection('users').doc(A.uid).collection('workouts').doc('w-x').set(okWorkout('w-x')));
    await t('B șterge un antrenament al lui A', 'REFUZAT', () => dbB.collection('users').doc(A.uid).collection('workouts').doc('w-1').delete());
    await t('B listează toți utilizatorii', 'REFUZAT', () => dbB.collection('users').get());
    // ---------- Validare pe server ----------
    await t('A scrie meta de tip text (nu obiect)', 'REFUZAT', () => uA.set({ meta: 'orice text', schema: 3 }));
    await t('A adaugă câmpuri străine în documentul contului', 'REFUZAT', () => uA.set({ meta: {}, schema: 3, isAdmin: true }));
    await t('A pune o cheie necunoscută în meta', 'REFUZAT', () => uA.set({ meta: { role: 'admin' }, schema: 3 }));
    await t('A scrie antrenament cu dată invalidă', 'REFUZAT', () => uA.collection('workouts').doc('w-2').set(Object.assign(okWorkout('w-2'), { date: 'nu-e-data' })));
    await t('A scrie antrenament cu câmpuri străine', 'REFUZAT', () => uA.collection('workouts').doc('w-3').set(Object.assign(okWorkout('w-3'), { hack: true })));
    await t('A scrie antrenament cu id diferit de document', 'REFUZAT', () => uA.collection('workouts').doc('w-4').set(okWorkout('alt-id')));
    await t('A scrie antrenament cu ID nesigur ("..")', 'REFUZAT', () => uA.collection('workouts').doc('..').set(okWorkout('..')));
    await t('A scrie antrenament cu titlu de 5000 caractere', 'REFUZAT', () => uA.collection('workouts').doc('w-5').set(Object.assign(okWorkout('w-5'), { title: 'x'.repeat(5000) })));
    await t('A scrie un document de ~900 KB', 'REFUZAT', () => uA.collection('workouts').doc('w-big').set({ blob: 'x'.repeat(900000) }));
    await t('A creează subcolecții arbitrare', 'REFUZAT', () => uA.collection('orice').doc('d').set({ a: 1 }));
    await t('A scrie într-o colecție din afara users/', 'REFUZAT', () => dbA.collection('altceva').doc('x').set({ a: 1 }));
    // ---------- Username unic ----------
    const claim = (db, uid, name, old) => {
      const b = db.batch();
      b.set(db.collection('usernames').doc(name), { uid, createdAt: FV.serverTimestamp() });
      b.set(db.collection('users').doc(uid).collection('account').doc('profile'), { username: name, updatedAt: FV.serverTimestamp() });
      if (old) b.delete(db.collection('usernames').doc(old));
      return b.commit();
    };
    await t('A rezervă username-ul ' + nameA, 'PERMIS', () => claim(dbA, A.uid, nameA));
    await t('Oricine verifică dacă un username e liber (get)', 'PERMIS', () => dbN.collection('usernames').doc(nameA).get().then((d) => d.exists));
    await t('Nimeni nu poate lista toate username-urile', 'REFUZAT', () => dbB.collection('usernames').get());
    await t('B încearcă același username (duplicat)', 'REFUZAT', () => claim(dbB, B.uid, nameA));
    await t('B rescrie rezervarea lui A pe numele lui', 'REFUZAT', () => dbB.collection('usernames').doc(nameA).set({ uid: B.uid, createdAt: FV.serverTimestamp() }));
    await t('B șterge username-ul lui A', 'REFUZAT', () => dbB.collection('usernames').doc(nameA).delete());
    await t('B rezervă un username fără profil (doar documentul de rezervare)', 'REFUZAT', () => dbB.collection('usernames').doc('orfan' + (ts % 1000)).set({ uid: B.uid, createdAt: FV.serverTimestamp() }));
    await t('B își pune în profil username-ul lui A', 'REFUZAT', () => dbB.collection('users').doc(B.uid).collection('account').doc('profile').set({ username: nameA, updatedAt: FV.serverTimestamp() }));
    await t('B rezervă un username pentru A (uid străin)', 'REFUZAT', () => dbB.collection('usernames').doc('pt' + (ts % 1000)).set({ uid: A.uid, createdAt: FV.serverTimestamp() }));
    await t('Username invalid (majuscule / spații)', 'REFUZAT', () => claim(dbC, C.uid, 'Nume Rau'));
    await t('Username invalid (prea scurt)', 'REFUZAT', () => claim(dbC, C.uid, 'ab'));
    await t('Username invalid (".." în nume)', 'REFUZAT', () => claim(dbC, C.uid, 'ab..cd'));
    await t('A își schimbă username-ul (cel vechi se eliberează)', 'PERMIS', () => claim(dbA, A.uid, nameA2, nameA));
    await t('Username-ul vechi al lui A e acum liber', 'PERMIS', () => dbN.collection('usernames').doc(nameA).get().then((d) => { if (d.exists) throw new Error('încă ocupat'); return 'liber'; }));
    await t('A schimbă username-ul fără să-l elibereze pe cel vechi', 'REFUZAT', () => claim(dbA, A.uid, 'tc' + (ts % 100000)));
    await t('B ia username-ul eliberat de A', 'PERMIS', () => claim(dbB, B.uid, nameA));
    await t('A șterge profilul (ar lăsa rezervarea orfană)', 'REFUZAT', () => dbA.collection('users').doc(A.uid).collection('account').doc('profile').delete());
    await t('B citește profilul de cont al lui A', 'REFUZAT', () => dbB.collection('users').doc(A.uid).collection('account').doc('profile').get());
    return out;
  }, { PASS });

  let fail = 0;
  for (const r of results) {
    if (!r.ok) fail++;
    console.log(`${r.ok ? 'TRECUT ' : 'EȘUAT  '} ${r.name.padEnd(64)} așteptat ${r.expect.padEnd(7)} obținut ${r.got}${r.ok ? '' : '  · ' + r.info}`);
  }
  console.log(`\n${results.length - fail}/${results.length} teste de reguli trecute.`);
  await browser.close();
  server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
