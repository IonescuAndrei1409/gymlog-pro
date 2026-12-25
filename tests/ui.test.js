/* =====================================================================
 * GymLog Pro — teste automate de interfață (Playwright, Edge headless)
 * ---------------------------------------------------------------------
 * Rulează aplicația pe un server local, în modul invitat, cu date de test
 * create în browserul de test (nu atinge datele tale și nici Firebase:
 * cererile către Google sunt blocate, SDK-ul se servește din js/vendor).
 *
 *   node tests/ui.test.js <cale/către/playwright> [folder-capturi]
 * ===================================================================== */
const path = require('path');
const fs = require('fs');
const { chromium } = require(process.argv[2] || 'playwright');
const serve = require('./_server.js');
const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.argv[3] || path.join(__dirname, 'capturi');
const PORT = 8795;
const URL = `http://localhost:${PORT}/`;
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

/* Setările se deschid din Cont. */
const settings = async (p) => { await p.click('.tab[data-tab="account"]'); await p.click('#view-account .sect-link'); await p.waitForSelector('#view-settings.is-active'); };
/* Progres pe telefon: părțile secundare sunt restrânse; le deschide pe cele cerute, ca utilizatorul. */
const unfold = async (p, ...ids) => { for (const id of ids) if (await p.$(`#${id}:not(.is-open) .fold-btn`)) await p.click(`#${id} .fold-btn`); };
async function newPage(browser, viewport, init, { splash, touch } = {}) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', locale: 'ro-RO', hasTouch: !!touch, isMobile: !!touch });
  // SDK-ul Firebase din copia locală; nicio cerere spre serverele Google.
  await ctx.route(/https:\/\/www\.gstatic\.com\/firebasejs\/13\.4\.0\/(firebase-[a-z]+-compat\.js)/, (r) => {
    const f = r.request().url().match(/(firebase-[a-z]+-compat\.js)/)[1];
    r.fulfill({ path: path.join(ROOT, 'js/vendor', f), contentType: 'text/javascript' });
  });
  await ctx.route((u) => /(^|\.)(googleapis\.com|firebaseapp\.com|google\.com)$/.test(u.hostname), (r) => r.abort());
  if (!splash) await ctx.addInitScript(() => { try { sessionStorage.setItem('gymlog-pro/started', '1'); } catch (e) { /* about:blank */ } });   // animația de pornire are testele ei (8.x)
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  return page;
}
const S = (ex, set, field) => `#ex-list [data-ex="${ex}"] [data-set="${set}"] [data-field="${field}"]`;

/* Lățimea textului dintr-un câmp vs spațiul disponibil (fără padding / unitate). */
async function fitReport(page) {
  return page.evaluate(() => {
    const cv = document.createElement('canvas').getContext('2d');
    return [...document.querySelectorAll('#ex-list .num')].filter((i) => i.value).map((i) => {
      const cs = getComputedStyle(i);
      cv.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const need = cv.measureText(i.value).width;
      // offsetWidth = lățimea reală; în Chromium clientWidth la <input> exclude deja padding-ul
      const avail = i.offsetWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      return { v: i.value, field: i.dataset.field, need: Math.round(need), avail: Math.round(avail), ok: need <= avail + 0.5 };
    });
  });
}

(async () => {
  const server = await serve(ROOT, PORT);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  /* ---------------- 1. Ecranul de logare: fără „flash” și fără date dedesubt ---------------- */
  {
    const page = await newPage(browser, { width: 390, height: 844 });
    await page.goto(URL);
    await page.waitForSelector('.auth-screen');
    await test('1.1 La prima deschidere, sub ecranul de logare nu e randat nimic', async () => {
      const r = await page.evaluate(() => ({ views: [...document.querySelectorAll('.view')].reduce((a, v) => a + v.innerHTML.length, 0), inert: document.querySelector('#main').inert && document.querySelector('.topbar').inert }));
      assert(r.views === 0, 'ecranele conțin ' + r.views + ' caractere');
      assert(r.inert, 'aplicația din spate nu e inertă');
      return 'ecrane goale, #main și antetul inerte';
    });
    await test('1.2 Comutarea Intră în cont ↔ Cont nou nu arată nimic din spate (eșantion la fiecare cadru)', async () => {
      const samples = await page.evaluate(async () => {
        const out = [];
        const scr = () => document.querySelector('.auth-screen');
        for (let k = 0; k < 6; k++) {
          document.querySelector(`[data-action="auth-view"][data-v="${k % 2 ? 'login' : 'signup'}"]`).click();
          const t0 = performance.now();
          while (performance.now() - t0 < 120) {
            await new Promise((r) => requestAnimationFrame(r));
            const s = scr();
            out.push({ n: document.querySelectorAll('.auth-screen').length, op: +getComputedStyle(s).opacity, bg: getComputedStyle(s).backgroundColor, views: [...document.querySelectorAll('.view')].reduce((a, v) => a + v.innerHTML.length, 0) });
          }
        }
        return out;
      });
      const bad = samples.filter((x) => x.n !== 1 || x.op < 1 || x.views > 0 || !/rgb\(11, 14, 25\)/.test(x.bg));
      assert(!bad.length, bad.length + ' cadre problematice: ' + JSON.stringify(bad[0]));
      return samples.length + ' cadre verificate: un singur ecran, opac (opacitate 1, fundal rgb(10,14,23)), 0 caractere dedesubt';
    });
    await test('1.3 Formularul „Cont nou” cere username, email, parolă și confirmare', async () => {
      await page.click('[data-action="auth-view"][data-v="signup"]');
      const ids = await page.$$eval('.auth-form input', (a) => a.map((i) => i.id));
      assert(['auth-username', 'auth-email', 'auth-pass', 'auth-pass2'].every((x) => ids.includes(x)), 'câmpuri: ' + ids);
      // validare locală: username invalid, parolă slabă
      await page.fill('#auth-username', 'Ab');
      const hint = await page.textContent('#auth-user-hint');
      await page.fill('#auth-username', 'andrei.test');
      await page.fill('#auth-email', 'test@gymlog.test');
      await page.fill('#auth-pass', 'abcdefgh');
      await page.fill('#auth-pass2', 'abcdefgh');
      await page.click('[data-action="auth-submit"]');
      const err = await page.textContent('#auth-error');
      assert(/cifr/.test(err), 'parola fără cifră a fost acceptată: ' + err);
      return `username „Ab” → „${hint.trim()}”; parola „abcdefgh” → „${err.trim()}”`;
    });
    await page.context().close();
  }

  /* ---------------- 2. Sesiune de cont falsă în localStorage ---------------- */
  {
    const page = await newPage(browser, { width: 390, height: 844 }, () => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'account', uid: 'uid-fals-123', email: 'victima@exemplu.ro' }));
      localStorage.setItem('gymlog-pro/v1/u/uid-fals-123', JSON.stringify({ schema: 3, workouts: [{ id: 'w-1', date: '2026-12-20', title: 'DATE-SECRETE', exercises: [{ exId: 'bench', sets: [{ kg: 80, reps: 5, done: true }] }] }] }));
    });
    await test('2.1 Sesiune falsă (fără autentificare Firebase): datele contului nu apar niciodată', async () => {
      await page.goto(URL);
      const seen = await page.evaluate(async () => {
        const t0 = performance.now(); let leaked = false; let samples = 0;
        while (performance.now() - t0 < 3000) {
          if (document.body.innerText.includes('DATE-SECRETE') || document.body.innerHTML.includes('DATE-SECRETE')) leaked = true;
          samples++;
          await new Promise((r) => setTimeout(r, 25));
        }
        return { leaked, samples, welcome: !!document.querySelector('#auth-email'), notice: (document.querySelector('.auth-card .info-box') || {}).textContent || '', session: localStorage.getItem('gymlog-pro/session') };
      });
      assert(!seen.leaked, 'datele au apărut în pagină');
      assert(seen.welcome, 'ecranul de logare nu a apărut');
      assert(!seen.session, 'sesiunea falsă a rămas salvată');
      return `${seen.samples} verificări în 3 s, nicio scurgere; apare logarea cu mesajul „${seen.notice.trim()}”`;
    });
    await page.context().close();
  }

  /* ---------------- 3. Flux invitat pe telefon ---------------- */
  const page = await newPage(browser, { width: 360, height: 780 });
  global.curPage = page;
  page.setDefaultTimeout(10000);
  await page.goto(URL);
  await page.waitForSelector('[data-action="auth-guest"]');
  await page.click('[data-action="auth-guest"]');
  await page.waitForSelector('.tpl-card');

  await test('3.1 Telefon: alegerea zilei deschide o pagină separată, cu buton înapoi', async () => {
    await page.click('.tpl-card[data-id="legs"]');
    await page.waitForSelector('.session-bar');
    const r = await page.evaluate(() => ({ hash: location.hash, grid: !!document.querySelector('#view-log .tpl-grid'), back: document.querySelector('.session-back').textContent.trim(), cards: document.querySelectorAll('.ex-card').length }));
    assert(r.hash === '#antrenament/sesiune' && !r.grid, JSON.stringify(r));
    return `${r.hash}, „${r.back}”, ${r.cards} exerciții, lista de șabloane ascunsă`;
  });

  await test('3.2 Zecimale: 41,5 / 12.5 / 100 / 102,5 + drop 32,5 se salvează și se afișează corect', async () => {
    await page.fill(S(0, 0, 'kg'), '41,5'); await page.fill(S(0, 0, 'reps'), '12');
    await page.fill(S(0, 1, 'kg'), '12.5'); await page.fill(S(0, 1, 'reps'), '10');
    await page.fill(S(0, 2, 'kg'), '100'); await page.fill(S(0, 2, 'reps'), '8');
    await page.click('#ex-list [data-ex="0"] [data-action="add-set"]');
    await page.fill(S(0, 3, 'kg'), '102,5'); await page.fill(S(0, 3, 'reps'), '6');
    await page.click('#ex-list [data-ex="0"] [data-set="0"] [data-action="add-drop"]');
    await page.fill(`#ex-list [data-ex="0"] [data-set="0"] [data-drop="0"] [data-field="drop-kg"]`, '32,5');
    await page.fill(`#ex-list [data-ex="0"] [data-set="0"] [data-drop="0"] [data-field="drop-reps"]`, '8');
    await page.locator('#ex-list [data-ex="0"] [data-set="0"] [data-drop="0"] [data-field="drop-reps"]').blur();
    await page.locator(S(0, 1, 'kg')).focus(); await page.locator(S(0, 1, 'kg')).blur();
    const shown = await page.evaluate(() => [...document.querySelectorAll('#ex-list [data-ex="0"] .num')].map((i) => i.value).filter(Boolean));
    const stored = await page.evaluate(() => GymApp.state.draft.exercises[0].sets.map((s) => [s.kg, s.reps, (s.drops || []).map((d) => [d.kg, d.reps])]));
    assert(JSON.stringify(stored.map((s) => s[0])) === '[41.5,12.5,100,102.5]', 'kg salvate: ' + JSON.stringify(stored));
    assert(JSON.stringify(stored[0][2]) === '[[32.5,8]]', 'drop salvat: ' + JSON.stringify(stored[0][2]));
    assert(shown.includes('41,5') && shown.includes('12,5') && shown.includes('102,5') && shown.includes('32,5'), 'afișat: ' + shown);
    return 'afișat: ' + shown.join(' | ') + ' · salvat: ' + stored.map((s) => s[0]).join(', ') + ' + drop 32.5×8';
  });

  for (const w of [320, 360, 390]) {
    await test(`3.3 Câmpurile încap complet la ${w}px (kg, repetări, drop)`, async () => {
      await page.setViewportSize({ width: w, height: 780 });
      await page.waitForTimeout(150);
      const rep = await fitReport(page);
      const bad = rep.filter((r) => !r.ok);
      await page.locator('#ex-list [data-ex="0"] .sets-grid').screenshot({ path: path.join(SHOTS, `serii_${w}px.png`) });
      assert(!bad.length, 'tăiate: ' + JSON.stringify(bad));
      const kg = rep.find((r) => r.v === '102,5'); const dr = rep.find((r) => r.field === 'drop-kg');
      return `„102,5”: ${kg.need}px din ${kg.avail}px; drop „32,5”: ${dr.need}px din ${dr.avail}px`;
    });
  }
  await page.setViewportSize({ width: 360, height: 780 });

  await test('3.4 Valori în afara limitelor (5000 kg, 0 repetări) sunt respinse', async () => {
    await page.fill(S(1, 0, 'kg'), '5000');
    const inv = await page.$eval(S(1, 0, 'kg'), (i) => i.classList.contains('is-invalid'));
    await page.locator(S(1, 0, 'kg')).blur();
    await page.fill(S(1, 0, 'reps'), '0');
    await page.locator(S(1, 0, 'reps')).blur();
    const st = await page.evaluate(() => GymApp.state.draft.exercises[1].sets[0]);
    assert(inv && st.kg === null && st.reps === null, JSON.stringify(st));
    return 'marcat roșu în timpul scrierii, golit la ieșirea din câmp, cu mesaj';
  });

  await test('3.5 Starea exercițiilor: Neînceput / Început / În lucru / Finalizat', async () => {
    const chip = (i) => page.textContent(`#ex-list [data-ex="${i}"] [data-ex-status]`);
    const a = await chip(0); const b = await chip(2);
    await page.fill(S(2, 'w', 'kg'), '20'); await page.fill(S(2, 'w', 'reps'), '12');
    const c = await chip(2);
    for (let j = 0; j < 4; j++) { await page.click(`#ex-list [data-ex="0"] [data-set="${j}"] [data-action="done"]`); await page.click('[data-action="timer-close"]', { timeout: 1500 }).catch(() => {}); }
    const d = await chip(0);
    assert(/În lucru/.test(a) && /Neînceput/.test(b) && /încălzire|Început/.test(c) && /Finalizat/.test(d), [a, b, c, d].join(' / '));
    return [a, b, c, d].map((x) => '„' + x.trim() + '”').join(' → ');
  });

  await test('3.6 Butonul plutitor arată seria următoare și duce la ea; se minimizează și se reactivează', async () => {
    const lbl = (await page.textContent('#fab-root .fab-txt b')).trim();
    assert(/^Seria 1 · /.test(lbl), 'eticheta: ' + lbl);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('#fab-root [data-action="fab-go"]');
    await page.waitForTimeout(700);
    const vis = await page.evaluate(() => { const el = document.querySelector('.set-cell.is-target'); if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight, ex: el.closest('[data-ex]').dataset.ex }; });
    assert(vis && vis.top >= 0 && vis.bottom <= vis.h, 'ținta nu e pe ecran: ' + JSON.stringify(vis));
    await page.click('#fab-root [data-action="fab-min"]');
    const min = await page.evaluate(() => ({ tab: !!document.querySelector('#fab-root .fab-tab'), saved: GymApp.state.settings.fabMin, rect: document.querySelector('#fab-root .fab-tab').getBoundingClientRect().width }));
    await page.click('#fab-root [data-action="fab-max"]');
    const back = await page.$('#fab-root .fab-main');
    assert(min.tab && min.saved && back, JSON.stringify(min));
    // ascuns cât scrii (tastatura deschisă)
    await page.focus(S(1, 1, 'kg'));
    const hiddenTyping = await page.$eval('#fab-root', (e) => e.hidden);
    await page.locator(S(1, 1, 'kg')).blur();
    assert(hiddenTyping, 'butonul rămâne peste tastatură');
    return `„${lbl}” → a derulat la exercițiul ${+vis.ex + 1}; minimizat la o etichetă de ${Math.round(min.rect)}px; ascuns cât scrii`;
  });

  await test('3.7 Navigare telefon: tab Istoric → Antrenament revine direct la antrenamentul în lucru', async () => {
    await page.click('.tab[data-tab="history"]');
    await page.waitForTimeout(150);
    await page.click('.tab[data-tab="log"]');
    await page.waitForSelector('.session-bar');
    const h1 = await page.evaluate(() => location.hash);
    await page.click('[data-action="session-back"]');
    await page.waitForSelector('.continue-card');
    const h2 = await page.evaluate(() => location.hash);
    await page.click('.continue-card');
    await page.waitForSelector('.session-bar');
    await page.goBack();
    await page.waitForSelector('.continue-card');
    const h3 = await page.evaluate(() => location.hash);
    await page.click('.continue-card');
    await page.waitForSelector('.session-bar');
    assert(h1 === '#antrenament/sesiune' && h2 === '#antrenament' && h3 === '#antrenament', [h1, h2, h3].join(' '));
    return `Istoric→Antrenament: ${h1}; „← Antrenamente”: ${h2} (card „Continuă”); butonul Înapoi al telefonului: ${h3}`;
  });

  await test('3.8 Antrenamentul neterminat se recuperează după reîncărcare / închidere', async () => {
    await page.waitForTimeout(400);
    await page.reload();
    await page.waitForSelector('.continue-card, .session-bar');
    if (await page.$('.continue-card')) await page.click('.continue-card');
    await page.waitForSelector('.session-bar');
    const v = await page.inputValue(S(0, 3, 'kg'));
    const done = await page.evaluate(() => GymApp.state.draft.exercises[0].sets.filter((s) => s.done).length);
    assert(v === '102,5' && done === 4, v + ' / ' + done);
    return 'valorile (102,5) și cele 4 bife au rămas';
  });

  await test('3.9 Butonul de salvare apare la final, nu lipit pe ecran', async () => {
    const r = await page.evaluate(() => {
      const fc = document.querySelector('#finish-card');
      const last = document.querySelector('.add-ex-btn');
      return { exists: !!fc, sticky: getComputedStyle(fc).position, afterList: !!(last.compareDocumentPosition(fc) & Node.DOCUMENT_POSITION_FOLLOWING), oldBar: !!document.querySelector('#save-bar') };
    });
    assert(r.exists && r.sticky === 'static' && r.afterList && !r.oldBar, JSON.stringify(r));
    await page.locator('#finish-card').screenshot({ path: path.join(SHOTS, 'final_antrenament.png') });
    return 'cardul „Ai terminat antrenamentul?” e după ultimul exercițiu (position: static)';
  });

  await test('3.10 Salvare: alegi ce faci cu seriile completate dar nebifate; exercițiile nelucrate sunt marcate', async () => {
    await page.fill(S(1, 1, 'kg'), '60'); await page.fill(S(1, 1, 'reps'), '10');   // completată, nebifată
    await page.click('#finish-card [data-action="save-workout"]');
    await page.waitForSelector('[data-action="modal-choice"]');
    const opts = await page.$$eval('[data-action="modal-choice"]', (a) => a.map((b) => b.textContent.trim()));
    await page.click('[data-action="modal-choice"][data-value="ticked"]');
    await page.waitForTimeout(300);
    const w = await page.evaluate(() => GymApp.state.workouts.slice(-1)[0]);
    const exIds = w.exercises.map((e) => e.exId);
    assert(!exIds.includes(w.skipped[0]) && w.skipped.length >= 4, JSON.stringify({ exIds, skipped: w.skipped }));
    assert(!w.exercises.some((e) => e.exId === 'gambe' && e.sets.length), 'seria nebifată a fost salvată deși am ales „doar bifate”');
    await page.click('.tab[data-tab="history"]');
    await page.waitForSelector('.hist-card');
    const note = await page.textContent('.hist-card .hist-skipped');
    return `opțiuni: ${opts.join(' / ')}; salvate: ${exIds.join(', ')}; în istoric: „${note.trim().slice(0, 90)}…”`;
  });

  await test('3.11 Exercițiu nou: grupa e obligatorie, duplicatele sunt blocate, Abdomen apare în progres', async () => {
    await page.click('.tab[data-tab="log"]');
    await page.click('.tpl-card[data-id="arms"]');
    await page.waitForSelector('.session-bar');
    await page.click('[data-action="add-exercise"]');
    await page.fill('#new-ex-name', 'Crunch pe saltea cu greutate');
    await page.click('[data-action="create-exercise"]');
    const t1 = await page.textContent('#toast-root .toast:last-child');
    await page.fill('#new-ex-name', 'Presă picioare (Leg press)');
    await page.selectOption('#new-ex-group', 'cvadriceps');
    await page.click('[data-action="create-exercise"]');
    const t2 = await page.textContent('#toast-root .toast:last-child');
    await page.fill('#new-ex-name', 'Crunch pe saltea cu greutate');
    await page.selectOption('#new-ex-group', 'abdomen');
    await page.click('[data-action="create-exercise"]');
    await page.waitForTimeout(200);
    const n = await page.evaluate(() => GymApp.state.draft.exercises.length - 1);
    await page.fill(S(n, 0, 'kg'), '10'); await page.fill(S(n, 0, 'reps'), '15');
    await page.click(`#ex-list [data-ex="${n}"] [data-set="0"] [data-action="done"]`);
    // cronometrul de pauză e deschis: butonul trebuie să se poată aduce deasupra lui
    await page.waitForFunction(() => !document.querySelector('#toast-root .toast'), null, { timeout: 9000 });
    await page.$eval('#finish-card [data-action="save-workout"]', (b) => b.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const covered = await page.$eval('#finish-card [data-action="save-workout"]', (b) => { const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return top && !b.contains(top) ? (top.closest('[id]') || top).id || top.className : ''; });
    if (covered) throw new Error('butonul Salvează rămâne acoperit de: ' + covered);
    await page.click('#finish-card [data-action="save-workout"]');
    await page.waitForTimeout(300);
    await page.click('.tab[data-tab="progress"]');
    await unfold(page, 'donut-card');
    await page.waitForSelector('#donut-card .legend-item');
    await page.click('#donut-card [data-action="donut-range"][data-v="last"]');
    const abd = await page.evaluate(() => [...document.querySelectorAll('#donut-card .legend-item')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).find((t) => t.startsWith('Abdomen')));
    assert(/neleas|Alege grupa/.test(t1) && /Există deja/.test(t2), t1 + ' | ' + t2);
    assert(abd && !/^Abdomen\s*(nelucrat\s*)?0$/.test(abd), 'abdomen: ' + abd);
    await page.locator('#donut-card').screenshot({ path: path.join(SHOTS, 'grupe_musculare.png') });
    return `fără grupă → „${t1.trim()}”; duplicat → „${t2.trim().slice(0, 60)}…”; în grafic: „${abd}”`;
  });

  await test('3.12 Graficul: perioade (Ultimul / 7 / 30 / 90 / Tot), vedere pe zone, grupele nelucrate listate', async () => {
    await page.click('#donut-card [data-action="donut-view"][data-v="zones"]');
    const zones = await page.$$eval('#donut-card .legend-item', (a) => a.length);
    await page.click('#donut-card [data-action="donut-view"][data-v="groups"]');
    const groups = await page.$$eval('#donut-card .legend-item', (a) => a.length);
    const info = await page.textContent('#donut-card .info-box');
    assert(zones === 6 && groups >= 13 && /Nelucrat/.test(info), `${zones} zone, ${groups} grupe, „${info}”`);
    return `${groups} grupe / ${zones} zone; „${info.trim().slice(0, 110)}…”`;
  });

  await test('3.13 „Exercițiile mele”: schimbarea grupei recalculează graficul; ștergerea e blocată dacă e folosit', async () => {
    await settings(page);
    await page.waitForSelector('#myex-card');
    const row = await page.$eval('#myex-card .tpl-row', (r) => ({ txt: r.textContent.replace(/\s+/g, ' ').trim(), del: r.querySelector('[data-action="cx-delete"]').disabled }));
    await page.click('#myex-card [data-action="cx-edit"]');
    await page.selectOption('#cx-group', 'cvadriceps');
    await page.click('[data-action="cx-save"]');
    await page.click('.tab[data-tab="progress"]');
    await unfold(page, 'donut-card');
    await page.waitForSelector('#donut-card .legend-item');
    const cv = await page.evaluate(() => [...document.querySelectorAll('#donut-card .legend-item')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).find((t) => t.startsWith('Cvadriceps')));
    // revin la grupa corectă
    await settings(page);
    await page.click('#myex-card [data-action="cx-edit"]');
    await page.selectOption('#cx-group', 'abdomen');
    await page.click('[data-action="cx-save"]');
    assert(row.del && /100%/.test(cv), JSON.stringify({ row, cv }));
    return `„${row.txt.slice(0, 60)}…”, ștergere blocată; după mutare la Cvadriceps: „${cv}”`;
  });

  await test('3.14 Editarea unui antrenament salvat readuce exercițiile sărite (goale) în tabel', async () => {
    await page.click('.tab[data-tab="history"]');
    await page.waitForSelector('.hist-card');
    const idx = await page.evaluate(() => { const ws = GymApp.state.workouts; return ws.findIndex((w) => w.templateId === 'legs'); });
    const w = await page.evaluate((i) => GymApp.state.workouts[i], idx);
    await page.click(`#hist-${w.id} [data-action="history-edit"]`);
    await page.waitForSelector('.session-bar');
    const d = await page.evaluate(() => ({ ids: GymApp.state.draft.exercises.map((e) => e.exId), editing: GymApp.state.draft.editingId }));
    const back = w.skipped.every((id) => d.ids.includes(id));
    await page.click('#finish-card [data-action="discard"]').catch(() => {});
    assert(back && d.editing === w.id, JSON.stringify({ d, skipped: w.skipped }));
    return `editare ${w.id}: ${d.ids.length} exerciții în tabel (inclusiv cele ${w.skipped.length} sărite)`;
  });

  await page.context().close();

  /* ---------------- 4. Migrarea datelor vechi (schema 2, 5 grupe) ---------------- */
  {
    const today = new Date().toISOString().slice(0, 10);
    const p2 = await newPage(browser, { width: 1280, height: 900 }, `(${((d) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'guest' }));
      localStorage.setItem('gymlog-pro/v1', JSON.stringify({ schema: 2,
        customExercises: [{ id: 'c-old1', name: 'Crunch pe saltea', muscle: '', group: 'legs' }, { id: 'c-old2', name: 'Hip thrust', group: 'legs' }, { id: 'c-old3', name: 'Ceva fără nume clar', group: 'arms' }],
        workouts: [{ id: 'w-old', date: d, title: 'Arms', templateId: 'arms', exercises: [
          { uid: 'a', exId: 'c-old1', sets: [{ kg: 0, reps: 20, done: true }, { kg: 0, reps: 20, done: true }] },
          { uid: 'b', exId: 'abd_sup', sets: [{ kg: 41.5, reps: 12, done: true }] },
          { uid: 'c', exId: 'presa', warmup: { kg: 60, reps: 12 }, sets: [] },
          { uid: 'd', exId: 'sters-demult', sets: [{ kg: 10, reps: 10, done: true }] }] }] }));
    }).toString()})(${JSON.stringify(today)})`);
    await p2.goto(URL);
    await p2.waitForSelector('.tpl-card');
    await test('4.1 Migrare: grupele vechi se deduc din nume; o copie a datelor vechi e păstrată', async () => {
      const r = await p2.evaluate(() => ({ groups: GymApp.state.customExercises.map((e) => e.name + '→' + e.group), schema: GymApp.state.schema, backup: !!localStorage.getItem('gymlog-pro/backup/guest/schema2'), workouts: GymApp.state.workouts.length }));
      assert(r.groups.join() === 'Crunch pe saltea→abdomen,Hip thrust→fesieri,Ceva fără nume clar→biceps' && r.backup && r.workouts === 1, JSON.stringify(r));
      return r.groups.join(', ') + '; copie: gymlog-pro/backup/guest/schema2';
    });
    await test('4.2 Abdomen nu mai apare 0%; încălzirea nu se numără; exercițiul necunoscut e separat', async () => {
      await p2.click('.tab[data-tab="progress"]');
      await p2.waitForSelector('#donut-card .legend-item');
      await p2.click('#donut-card [data-action="donut-range"][data-v="last"]');
      const items = await p2.$$eval('#donut-card .legend-item', (a) => a.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
      const abd = items.find((t) => t.startsWith('Abdomen')); const cv = items.find((t) => t.startsWith('Cvadriceps')); const none = items.find((t) => t.startsWith('Fără grupă'));
      assert(/75%/.test(abd) && /nelucrat/.test(cv) && /25%/.test(none), items.join(' | '));
      return `${abd} · ${cv} (doar încălzire) · ${none}`;
    });
    await test('4.6 Antetul încape la orice lățime de calculator / tabletă (768–1920 px)', async () => {
      const out = [];
      for (const w of [768, 820, 849, 899, 900, 960, 1024, 1100, 1151, 1152, 1280, 1920]) {
        await p2.setViewportSize({ width: w, height: 900 });
        await p2.waitForTimeout(400);          // graficele se redimensionează puțin după fereastră
        const r = await p2.evaluate(() => { const c = document.querySelector('#acct-tab').getBoundingClientRect(); const b = document.querySelector('.brand').getBoundingClientRect(); const t = document.querySelector('.tabs').getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, chip: c.width > 0 && c.right <= innerWidth && b.right <= t.left }; });
        if (r.over > 0 || !r.chip) out.push(`${w}px: +${r.over}, buton de cont ${r.chip ? 'vizibil' : 'ascuns'}`);
      }
      await p2.setViewportSize({ width: 1280, height: 900 });
      assert(!out.length, out.join('; '));
      return '12 lățimi, fără depășire, butonul de cont mereu vizibil';
    });
    const deskState = () => p2.evaluate(() => ({ grid: !!document.querySelector('#view-log .tpl-grid'), bar: !!document.querySelector('.session-bar'), list: !!document.querySelector('#ex-list'), cont: !!document.querySelector('.continue-card'), hash: location.hash, fab: !document.querySelector('#fab-root').hidden, title: (document.querySelector('.session-title') || {}).textContent || '' }));
    await test('4.3 Desktop: apăsarea pe o zi deschide pagina ei separată, fără lista de zile', async () => {
      await p2.click('.tab[data-tab="log"]');
      await p2.click('.tpl-card[data-id="legs"]');
      await p2.waitForSelector('#ex-list');
      await p2.waitForTimeout(400);            // animația de intrare a paginii (0,28 s)
      const r = await deskState();
      const g = await p2.evaluate(() => { const b = document.querySelector('.session-bar').getBoundingClientRect(); const t = document.querySelector('.topbar').getBoundingClientRect(); return { top: Math.round(b.top), topbar: Math.round(t.bottom), over: document.documentElement.scrollWidth - innerWidth, cols: getComputedStyle(document.querySelector('.sets-grid')).gridTemplateColumns.split(' ').length }; });
      await p2.screenshot({ path: path.join(SHOTS, 'desktop_antrenament.png') });
      assert(!r.grid && r.bar && r.fab && r.hash === '#antrenament/sesiune' && r.title === 'Leg Day' && Math.abs(g.top - g.topbar) <= 1 && g.over <= 0, JSON.stringify([r, g]));
      return `${r.title} pe pagina ei (${r.hash}), ${g.cols} serii pe rând, bara lipită sub antet, buton plutitor activ`;
    });
    await test('4.4 Desktop: „← Antrenamente”, Înapoi din browser, alt tab și reîncărcarea păstrează antrenamentul', async () => {
      await p2.fill('#ex-list [data-ex="0"] [data-set="0"] [data-field="kg"]', '102,5');
      await p2.click('[data-action="session-back"]');
      await p2.waitForSelector('.continue-card');
      const a = await deskState();
      await p2.screenshot({ path: path.join(SHOTS, 'desktop_lista.png') });
      await p2.click('.tpl-card[data-id="legs"]');            // aceeași zi → aceeași pagină, fără întrebare
      await p2.waitForSelector('.session-bar');
      await p2.goBack();
      await p2.waitForSelector('.continue-card');
      const b = await deskState();
      await p2.click('.continue-card');
      await p2.waitForSelector('.session-bar');
      await p2.click('.tab[data-tab="history"]');
      await p2.waitForTimeout(150);
      await p2.click('.tab[data-tab="log"]');
      await p2.waitForSelector('.session-bar');
      const c = await deskState();
      await p2.waitForTimeout(400);
      await p2.reload();
      await p2.waitForSelector('.session-bar');
      const v = await p2.inputValue('#ex-list [data-ex="0"] [data-set="0"] [data-field="kg"]');
      assert(a.grid && a.cont && !a.list && b.grid && b.cont && c.bar && c.hash === '#antrenament/sesiune' && v === '102,5', JSON.stringify([a, b, c, v]));
      return `lista are cardul „Continuă”; după alt tab și reîncărcare rămâi în antrenament, cu ${v} kg păstrat`;
    });
    await test('4.5 Desktop: redimensionarea ferestrei nu te scoate din antrenament; salvarea te duce la listă', async () => {
      await p2.setViewportSize({ width: 700, height: 900 });
      await p2.waitForTimeout(200);
      const n = await deskState();
      await p2.setViewportSize({ width: 1280, height: 900 });
      await p2.waitForTimeout(200);
      const w = await deskState();
      await p2.fill('#ex-list [data-ex="0"] [data-set="0"] [data-field="reps"]', '8');
      await p2.click('#ex-list [data-ex="0"] [data-set="0"] [data-action="done"]');
      const before = await p2.evaluate(() => GymApp.state.workouts.length);
      await p2.click('#finish-card [data-action="save-workout"]');
      await p2.waitForSelector('.saved-banner');
      const s = await deskState();
      const after = await p2.evaluate(() => GymApp.state.workouts.length);
      assert(n.bar && w.bar && s.grid && !s.bar && s.hash === '#antrenament' && after === before + 1, JSON.stringify([n, w, s, before, after]));
      return `700 px și 1280 px: aceeași pagină; după salvare: ${s.hash}, ${before} → ${after} antrenamente`;
    });
    await p2.context().close();
  }

  /* ---------------- 5. Import JSON cu conținut malițios ---------------- */
  {
    const p3 = await newPage(browser, { width: 1280, height: 900 }, () => { localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'guest' })); });
    await p3.goto(URL);
    await p3.waitForSelector('.tpl-card');
    await test('5.1 Import cu XSS / CSS injectat: nimic nu se execută, culorile invalide sunt înlocuite', async () => {
      const x = '<img src=x onerror="window.__xss=1">';
      const evil = { schema: 3, templates: [{ id: 'evil', name: x, subtitle: x, color: 'red;background:url(//exemplu.invalid/x)', items: [{ exId: 'bench' }] }],
        customExercises: [{ id: 'c-x', name: x, group: 'piept' }], gyms: [x],
        workouts: [{ id: 'a/b/../c', date: '2026-12-01', title: x, note: x, tags: [x], templateId: 'evil', exercises: [{ exId: 'c-x', note: x, gym: x, tags: [x], sets: [{ kg: '1e9', reps: 10, done: true }] }] }] };
      const file = path.join(SHOTS, '_import_test.json');
      fs.writeFileSync(file, JSON.stringify(evil));
      await settings(p3);
      await p3.setInputFiles('#import-file', file);
      await p3.click('[data-action="modal-confirm"]');
      await p3.waitForTimeout(300);
      for (const t of ['log', 'history', 'progress', 'account']) { await p3.click(`.tab[data-tab="${t}"]`); await p3.waitForTimeout(150); }
      await settings(p3);
      await p3.click('.tab[data-tab="history"]');
      const r = await p3.evaluate(() => ({ xss: window.__xss || 0, css: [...document.querySelectorAll('[style]')].filter((e) => e.getAttribute('style').includes('exemplu.invalid')).length, id: GymApp.state.workouts[0].id, kg: GymApp.state.workouts[0].exercises[0].sets.length, color: GymApp.state.templates.find((t) => t.name.includes('img')).color }));
      fs.unlinkSync(file);
      assert(!r.xss && !r.css && /^[A-Za-z0-9_-]+$/.test(r.id), JSON.stringify(r));
      return `script executat: nu; stiluri injectate: ${r.css}; ID „a/b/../c” → ${r.id}; culoare → ${r.color}; 1e9 kg → respins`;
    });
    await p3.context().close();
  }

  /* ---------------- 7. Pagina Antrenament (2.2) și trecerea între secțiuni ---------------- */
  {
    const p4 = await newPage(browser, { width: 390, height: 844 }, () => {
      localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'guest' }));
      const wait = setInterval(() => {               // datele demo, mutate în ultimele săptămâni
        if (!window.GymData || !window.GymStats) return;
        clearInterval(wait);
        if (localStorage.getItem('gymlog-pro/v1')) return;
        const U = GymStats.util; const d = GymData.createDemoState(); const last = d.workouts.map((w) => w.date).sort().pop(); const sh = U.daysBetween(last, U.today()) - 1;
        d.workouts.forEach((w) => { w.date = U.addDays(w.date, sh); }); localStorage.setItem('gymlog-pro/v1', JSON.stringify(d));
      }, 1);
    });
    await p4.goto(URL); await p4.waitForSelector('.tpl-card'); await p4.reload(); await p4.waitForSelector('.tpl-card');
    await test('7.1 Pagina Antrenament încape la 320–1920 px: nimic ieșit din ecran, butoane destul de mari', async () => {
      const out = [];
      for (const w of [320, 360, 390, 412, 600, 768, 1024, 1920]) {
        await p4.setViewportSize({ width: w, height: 844 }); await p4.waitForTimeout(120);
        const r = await p4.evaluate(() => {
          const cut = [...document.querySelectorAll('#view-log .hero-title, #view-log .week-title, #view-log .tpl-name, #view-log .stat-v, .tab span')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent);
          const h = (s) => Math.round(document.querySelector(s).getBoundingClientRect().height);
          return { over: document.documentElement.scrollWidth - innerWidth, cut, start: h('.hero .btn-lg'), card: h('.tpl-card'), cards: document.querySelectorAll('.tpl-card').length };
        });
        if (r.over > 0 || r.cut.length || r.start < 48 || r.card < 100 || r.cards !== 4) out.push(w + 'px ' + JSON.stringify(r));
      }
      await p4.setViewportSize({ width: 390, height: 844 });
      assert(!out.length, out.join('; ')); return '8 lățimi';
    });
    await test('7.2 Trecerea între secțiuni: vechea iese cât intră noua, fără ecran gol și fără derulare', async () => {
      await p4.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
      const f = await p4.evaluate(() => new Promise((done) => {
        const out = []; const t0 = performance.now();
        document.querySelector('.tab[data-tab="history"]').click();
        const tick = () => {
          const op = (id) => { const e = document.getElementById(id); return e.offsetParent === null && getComputedStyle(e).display === 'none' ? 0 : +getComputedStyle(e).opacity; };
          out.push({ t: Math.round(performance.now() - t0), a: op('view-log'), b: op('view-history'), y: Math.round(scrollY), over: document.documentElement.scrollWidth - innerWidth, on: document.querySelector('.tab.is-active').dataset.tab });
          if (performance.now() - t0 < 600) requestAnimationFrame(tick); else done(out);
        };
        requestAnimationFrame(tick);
      }));
      const moving = f.filter((x) => x.on === 'history');
      const both = moving.filter((x) => x.a > 0 && x.b > 0).length;
      const empty = moving.filter((x) => x.a + x.b < 0.15).length;
      const end = moving.find((x) => x.a === 0 && x.b === 1);
      const left = await p4.evaluate(() => ({ leaving: document.querySelectorAll('.is-leaving, .is-switching').length, top: document.querySelector('#view-log').style.top, vis: [...document.querySelectorAll('.view')].filter((v) => getComputedStyle(v).display !== 'none').length }));
      assert(both >= 2 && empty <= 1 && end && moving.every((x) => x.y === 0 && x.over <= 0) && !left.leaving && !left.top && left.vis === 1, JSON.stringify({ both, empty, end, left, first: moving.slice(0, 4) }));
      return `${both} cadre cu ambele pagini, gata în ${end.t - moving[0].t} ms de la prima mișcare`;
    });
    await test('7.3 Apăsări rapide pe toate secțiunile: rămâne doar ultima, cu graficele desenate', async () => {
      await p4.click('.tab[data-tab="progress"]'); await unfold(p4, 'donut-card', 'weekly-card');
      await p4.evaluate(async () => { for (const t of ['progress', 'body', 'account', 'log', 'body', 'progress']) { document.querySelector(`.tab[data-tab="${t}"]`).click(); await new Promise((k) => setTimeout(k, 45)); } });
      await p4.waitForTimeout(900);
      const r = await p4.evaluate(() => {
        const px = (id) => { const c = document.getElementById(id); if (!c || !c.width) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n += 1; return n; };
        const on = document.querySelector('.tab.is-active'); const pill = document.querySelector('.tab-pill').getBoundingClientRect(); const a = on.getBoundingClientRect();
        return { vis: [...document.querySelectorAll('.view')].filter((v) => getComputedStyle(v).display !== 'none').map((v) => v.id), tab: on.dataset.tab, pill: Math.abs(pill.left - a.left) < 1.5, ch: ['chart-progress', 'chart-donut', 'chart-weekly'].map(px), left: document.querySelectorAll('.is-leaving, .is-switching').length };
      });
      assert(r.vis.join() === 'view-progress' && r.tab === 'progress' && r.pill && r.ch.every((x) => x > 200) && !r.left, JSON.stringify(r));
      return `grafice: ${r.ch.join(' / ')} pixeli desenați`;
    });
    await test('7.4 O secțiune neschimbată se arată direct; după un antrenament nou se redesenează', async () => {
      const go = async (t) => { await p4.click(`.tab[data-tab="${t}"]`); await p4.waitForTimeout(350); };
      await go('history'); await p4.evaluate(() => { document.querySelector('#view-history').firstElementChild.dataset.semn = '1'; });
      await go('body'); await go('history');
      const kept = await p4.evaluate(() => !!document.querySelector('#view-history [data-semn]'));
      const n0 = await p4.$$eval('.hist-card', (a) => a.length);
      await go('log'); await p4.click('.hero [data-action="start-template"]'); await p4.waitForSelector('#ex-list');
      await p4.fill(S(0, 0, 'kg'), '50'); await p4.fill(S(0, 0, 'reps'), '10'); await p4.click('#ex-list [data-ex="0"] [data-set="0"] [data-action="done"]');
      await p4.click('[data-action="save-workout"]');
      await p4.waitForSelector('.saved-banner'); const w = await p4.textContent('.week-title');
      await go('history');
      const r = await p4.evaluate(() => ({ n: document.querySelectorAll('.hist-card').length, semn: !!document.querySelector('#view-history [data-semn]') }));
      assert(kept && !r.semn && r.n === n0 + 1, JSON.stringify([kept, n0, r])); return `${n0} → ${r.n} antrenamente în Istoric; săptămâna: ${w}`;
    });
    await p4.context().close();
  }

  /* ---------------- 8. Pornirea, antetul și pagina Cont (2.3) ---------------- */
  {
    const guest = () => { localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'guest' })); };
    const gone = (p) => p.waitForFunction(() => window.GymApp && GymApp.unlocked && !document.querySelector('#splash'), null, { timeout: 8000 });
    const p5 = await newPage(browser, { width: 390, height: 844 }, guest, { splash: true });
    await test('8.1 Pornire: animația apare, logo-ul ajunge în antet, se deschide Antrenament; la reîncărcare nu mai apare', async () => {
      await p5.goto(URL); await p5.waitForSelector('#splash .sp-bell', { state: 'attached' });
      const parts = await p5.evaluate(() => ({ anim: document.getAnimations().filter((a) => /^sp(Lift|Pump|Bell|Tile|Word)$/.test(a.animationName)).length, cover: document.elementFromPoint(195, 400).closest('#splash') !== null }));
      const t0 = Date.now(); await gone(p5); const ms = Date.now() - t0;
      const r = await p5.evaluate(() => ({ hash: location.hash || '#antrenament', log: document.querySelector('#view-log').classList.contains('is-active'), fly: document.body.classList.contains('splash-fly'), op: getComputedStyle(document.querySelector('.topbar .brand')).opacity }));
      await p5.reload(); await p5.waitForSelector('.tpl-card'); const again = await p5.$('#splash');
      assert(parts.anim >= 6 && parts.cover && r.log && r.hash.startsWith('#antrenament') && !r.fly && r.op === '1' && !again && ms < 4500, JSON.stringify({ parts, r, ms, again: !!again }));
      return `${parts.anim} mișcări, gata după ${(ms / 1000).toFixed(1)} s`;
    });
    await test('8.2 Aplicația închisă de tot și redeschisă: animația apare iar; o atingere o sare', async () => {
      await p5.evaluate(() => sessionStorage.clear()); await p5.reload();
      await p5.waitForFunction(() => window.GymApp && GymApp.unlocked); const t0 = Date.now();
      await p5.dispatchEvent('#splash', 'pointerdown'); await gone(p5); const ms = Date.now() - t0;
      await p5.click('.tpl-card'); await p5.waitForSelector('.session-bar');
      assert(ms < 700, ms + ' ms'); return `sărită în ${ms} ms, aplicația răspunde imediat`;
    });
    await test('8.2b Ultima dată erai în Istoric: după închidere completă, iconița deschide tot Antrenament', async () => {
      await p5.click('.tab[data-tab="history"]'); await p5.waitForSelector('#view-history.is-active'); await p5.waitForTimeout(400);
      const start = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8')).start_url;
      await p5.evaluate(() => sessionStorage.clear()); await p5.goto(new (require('url').URL)(start, URL).href); const sp = !!(await p5.$('#splash')); await gone(p5);
      const r = await p5.evaluate(() => ({ view: document.querySelector('.view.is-active').id, hash: location.hash }));
      assert(sp && r.view === 'view-log' && (!r.hash || r.hash === '#antrenament'), JSON.stringify({ sp, ...r })); return `${start} → Antrenament`;
    });
    await test('8.3 Dacă scriptul aplicației nu pornește, animația nu blochează ecranul', async () => {
      await p5.route('**/js/app.js', (x) => x.abort()); await p5.evaluate(() => sessionStorage.clear()); await p5.reload();
      const v = await p5.evaluate(() => { const a = document.getAnimations().find((x) => x.animationName === 'spSafety'); a.finish(); const s = getComputedStyle(document.querySelector('#splash')); return [s.visibility, s.opacity].join(); });
      await p5.unroute('**/js/app.js'); assert(v === 'hidden,0', v); return 'se ascunde singură';
    });
    await p5.emulateMedia({ reducedMotion: 'reduce' });
    await test('8.4 „Mișcare redusă”: doar logo-ul, scurt', async () => {
      await p5.evaluate(() => sessionStorage.clear()); await p5.reload(); await p5.waitForFunction(() => window.GymApp && GymApp.unlocked);
      const arm = await p5.evaluate(() => { const e = document.querySelector('.sp-body'); return e ? getComputedStyle(e).opacity : '0'; }); const t0 = Date.now(); await gone(p5); const ms = Date.now() - t0;
      assert(arm === '0' && ms < 1500, arm + ' ' + ms); return `fără braț, dispare în ${ms} ms`;
    });
    await p5.emulateMedia({ reducedMotion: 'no-preference' });
    await test('8.5 Antetul pe telefon: titlul centrat, fără punct de stare și fără buton de cont', async () => {
      const out = [];
      for (const w of [320, 360, 390, 412, 600]) {
        await p5.setViewportSize({ width: w, height: 844 });
        const r = await p5.evaluate(() => { const b = document.querySelector('.topbar .brand').getBoundingClientRect(); const vis = [...document.querySelector('.topbar-inner').children].filter((e) => !e.matches('.tabs') && e.offsetWidth).map((e) => e.className); return { off: Math.abs((b.left + b.right) / 2 - innerWidth / 2), vis }; });
        if (r.off > 1 || r.vis.join() !== 'brand') out.push(w + ': ' + JSON.stringify(r));
      }
      const tabs = await p5.$$eval('.tab', (a) => a.map((x) => x.textContent.trim()));
      await p5.setViewportSize({ width: 390, height: 844 });
      assert(!out.length && tabs.join() === 'Antrenament,Istoric,Progres,Corp,Cont', out.join('; ') + tabs); return `5 lățimi; jos: ${tabs.join(' · ')}`;
    });
    await test('8.6 Cont: fiecare rând deschide doar partea lui din Setări, iar înapoi duce unde erai', async () => {
      const bad = []; const shown = () => p5.$$eval('.settings-grid > .card', (a) => a.filter((x) => x.offsetHeight).map((x) => x.id));
      await p5.click('.tab[data-tab="account"]'); const rows = await p5.$$eval('.menu-row', (a) => a.map((x) => x.dataset.focus));
      for (const f of rows) {
        await p5.click(`.menu-row[data-focus="${f}"]`); await p5.waitForSelector(`#view-settings.is-active #${f}`);
        const s = await shown(); const on = await p5.$eval('.tab.is-active', (e) => e.dataset.tab);
        if (s.join() !== f || on !== 'account') bad.push(f + ' → ' + s + ' / ' + on);
        await p5.click('[data-action="settings-back"]'); await p5.waitForSelector('#view-account.is-active');
      }
      await p5.click('.menu-row[data-focus="timer-card"]'); await p5.click('[data-action="rest-default"][data-v="120"]'); const kept = await shown();
      await p5.click('[data-action="settings-all"]'); const all = await shown();
      await p5.click('.tab[data-tab="account"]'); const sub = await p5.textContent('.menu-row[data-focus="timer-card"] small');
      await p5.click('.tab[data-tab="log"]'); if (await p5.$('.session-bar')) await p5.click('[data-action="session-back"]');
      await p5.click('#view-log .sect-link'); await p5.waitForSelector('#view-settings.is-active'); const tpl = await shown(); const label = (await p5.textContent('[data-action="settings-back"]')).trim();
      await p5.click('[data-action="settings-back"]'); await p5.waitForSelector('#view-log.is-active');
      assert(!bad.length && rows.length === 7 && kept.join() === 'timer-card' && all.length === 7 && /^120 s/.test(sub) && tpl.join() === 'templates-card' && label === 'Antrenament', JSON.stringify({ bad, rows, kept, all, sub, tpl, label }));
      return `${rows.length} rânduri; „Editează” din Antrenament → șabloane → înapoi`;
    });
    await p5.context().close();
    const p6 = await newPage(browser, { width: 390, height: 844 }, guest);
    await test('8.7 Când salvarea nu mai merge (memorie plină), avertizarea apare în antet; dispare când merge iar', async () => {
      await p6.goto(URL); await p6.waitForSelector('.tpl-card'); const before = await p6.isVisible('#save-status');
      const goal = async (v) => { await p6.click('.tab[data-tab="log"]'); await p6.click('[data-action="goal-edit"]'); await p6.click(`[data-action="goal-set"][data-v="${v}"]`); };
      await p6.evaluate(() => { window.__set = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('plin', 'QuotaExceededError'); }; });
      await goal(5); await p6.waitForSelector('#save-status:not([hidden])');
      const r = await p6.evaluate(() => { const e = document.querySelector('#save-status'); const b = e.getBoundingClientRect(); const c = document.querySelector('.topbar .brand').getBoundingClientRect(); return { t: e.title, right: innerWidth - b.right, over: b.left < c.right }; });
      await p6.click('#save-status'); await p6.waitForSelector('#view-account.is-active'); const line = await p6.textContent('#save-line');
      await p6.evaluate(() => { Storage.prototype.setItem = window.__set; }); await goal(4); await p6.waitForSelector('#save-status', { state: 'hidden' });
      assert(!before && r.t === 'Fără salvare automată' && line === r.t && r.right > 0 && r.right < 20 && !r.over, JSON.stringify({ before, r, line })); return `„${r.t}”, apoi dispare`;
    });
    await p6.context().close();
  }

  /* ---------------- 9. Cronometrul ține de sesiune; bifa nu se pierde (2.3.1) ---------------- */
  {
    const p7 = await newPage(browser, { width: 360, height: 740 }, () => { try { localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'guest' })); } catch (e) { /* about:blank */ } }, { touch: true });
    await p7.goto(URL); await p7.waitForSelector('.tpl-card');
    const SET = '#ex-list [data-ex="0"] [data-set="0"]';
    const on = () => p7.evaluate(() => document.querySelector('#rest-timer').classList.contains('is-open') || /⏱|✓/.test(document.title));
    const fill = async () => { await p7.waitForSelector('.session-bar'); await p7.fill(`${SET} [data-field="kg"]`, '50'); await p7.fill(`${SET} [data-field="reps"]`, '10'); };
    const tick = async () => { await fill(); await p7.$eval(`${SET} [data-action="done"]`, (b) => b.click()); if (!(await on())) throw new Error('cronometrul nu a pornit la bifare'); };
    const start = async (id) => { await p7.click('.tab[data-tab="log"]'); await p7.waitForSelector('#view-log.is-active .tpl-card'); await p7.click(`.tpl-card[data-id="${id}"]`); };
    await test('9.1 Cronometrul de pauză se oprește când antrenamentul e salvat, abandonat, înlocuit sau șters', async () => {
      const r = {};
      await start('chest'); await tick(); await p7.click('[data-action="session-back"]'); await p7.waitForSelector('#view-log .tpl-card'); const list = await on();
      await p7.click('.tab[data-tab="history"]'); await p7.waitForSelector('#view-history.is-active'); const hist = await on();
      await p7.click('.tab[data-tab="log"]'); await p7.waitForSelector('#view-log.is-active .session-bar'); await p7.$eval('#finish-card [data-action="save-workout"]', (b) => b.click()); await p7.waitForFunction(() => !GymApp.state.draft); r.salvat = await on();
      await start('legs'); await tick(); await p7.$eval('[data-action="discard"]', (b) => b.click()); await p7.click('[data-action="modal-confirm"]'); await p7.waitForFunction(() => !GymApp.state.draft); r.abandonat = await on();
      await start('legs'); await tick(); await p7.click('[data-action="session-back"]'); await p7.click('#view-log .tpl-card[data-id="back"]'); await p7.click('[data-action="modal-confirm"]'); await p7.waitForFunction(() => GymApp.state.draft && GymApp.state.draft.templateId === 'back'); r.inlocuit = await on();
      await p7.$eval('[data-action="discard"]', (b) => b.click()); await p7.waitForFunction(() => !GymApp.state.draft);
      const id = await p7.evaluate(() => GymApp.state.workouts[0].id);
      await p7.click('.tab[data-tab="history"]'); await p7.click(`#hist-${id} [data-action="history-edit"]`); await p7.waitForSelector('.session-bar');
      await p7.evaluate(() => GymApp.Timer.start(90)); await p7.click('.tab[data-tab="history"]'); await p7.click(`#hist-${id} [data-action="history-delete"]`); await p7.click('[data-action="modal-confirm"]'); await p7.waitForFunction(() => !GymApp.state.draft); r.sters = await on();
      assert(list && hist && !Object.values(r).some(Boolean), JSON.stringify({ list, hist, ...r }));
      return 'oprit în toate cele 4 cazuri; merge mai departe cât sesiunea e doar părăsită (listă, Istoric)';
    });
    await test('9.2 Telefon: bifa prinde din prima după ce scrii, și când seria e jos, unde apare butonul plutitor', async () => {
      const lost = [];
      for (const from of [90, 100, 110, 140, 300]) {      // distanța bifei față de marginea de jos
        await start('chest'); await fill();
        await p7.evaluate(([s, f]) => { const b = document.querySelector(`${s} [data-action="done"]`).getBoundingClientRect(); window.scrollTo({ top: window.scrollY + b.top + b.height / 2 - (innerHeight - f), behavior: 'instant' }); }, [SET, from]);
        await p7.focus(`${SET} [data-field="reps"]`); await p7.waitForTimeout(400);
        const at = await p7.$eval(`${SET} [data-action="done"]`, (b) => { const q = b.getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2]; });
        await p7.touchscreen.tap(at[0], at[1]); await p7.waitForTimeout(450);
        const s = await p7.evaluate(() => ({ done: GymApp.state.draft.exercises[0].sets[0].done, fab: !document.querySelector('#fab-root').hidden }));
        if (!s.done || !s.fab) lost.push(`${from}px: ${JSON.stringify(s)}`);
        await p7.$eval('[data-action="discard"]', (b) => b.click()); await p7.click('[data-action="modal-confirm"]'); await p7.waitForFunction(() => !GymApp.state.draft);
      }
      assert(!lost.length, 'pierdute: ' + lost.join('; ')); return '5 poziții, nicio atingere pierdută; butonul reapare după';
    });
    await test('9.3 Pornire de pe iconiță: „← Antrenamente” și butonul Înapoi al telefonului ies din antrenament din prima', async () => {
      const start = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8')).start_url; const r = {};
      for (const how of ['buton', 'telefon']) {
        await p7.goto('about:blank'); await p7.goto(new (require('url').URL)(start, URL).href); await p7.waitForSelector('#view-log.is-active .tpl-card'); const fresh = await p7.evaluate(() => location.hash);
        await p7.click('#view-log .tpl-card[data-id="chest"]'); await p7.waitForSelector('.session-bar');
        if (how === 'buton') await p7.click('[data-action="session-back"]'); else await p7.goBack();
        await p7.waitForTimeout(400); r[how] = await p7.evaluate(() => (document.querySelector('.session-bar') ? 'sesiune' : 'lista')) + (fresh ? ' ' + fresh : '');
      }
      const draft = await p7.evaluate(() => !!GymApp.state.draft);
      assert(r.buton === 'lista' && r.telefon === 'lista' && draft, JSON.stringify({ ...r, draft })); return 'ambele duc la listă; antrenamentul început rămâne';
    });
    await p7.context().close();
  }

  await test('6.1 Fără erori în consolă pe parcursul testelor', async () => {
    const real = consoleErrors.filter((e) => !/Failed to load resource|net::ERR_FAILED|ERR_BLOCKED/.test(e));
    assert(!real.length, real.join(' | '));
    return consoleErrors.length ? `${consoleErrors.length} mesaje de rețea blocate intenționat (Google), 0 erori ale aplicației` : '0 erori';
  });

  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} teste de interfață trecute.`);
  fs.writeFileSync(path.join(SHOTS, 'rezultate_ui.json'), JSON.stringify(results, null, 2));
  await browser.close();
  server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
