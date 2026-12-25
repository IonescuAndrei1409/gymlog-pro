/* =====================================================================
 * GymLog Pro — teste de așezare în pagină (Playwright, Edge headless)
 * ---------------------------------------------------------------------
 * Sesiunea de antrenament, starea exercițiilor, bara din rezumat, pagina
 * Progres și iconițele, pe telefon (320 / 360 / 390 px) și pe calculator.
 * Server local, mod invitat, date demo create în browserul de test.
 *
 *   node tests/layout.test.js <cale/către/playwright> [folder-capturi] [folderul aplicației]
 * ===================================================================== */
const path = require('path');
const fs = require('fs');
const { chromium } = require(process.argv[2] || 'playwright');
const serve = require('./_server.js');
const SHOTS = process.argv[3] || path.join(__dirname, 'capturi');
const ROOT = path.resolve(process.argv[4] || path.join(__dirname, '..'));
const PORT = Number(process.env.PORT) || 8797;
const URL = `http://localhost:${PORT}/`;
const PHONES = [[320, 640], [360, 740], [390, 844]];
const PCS = [[1280, 800], [1366, 768]];
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const consoleErrors = [];
async function test(name, fn) {
  try { const info = await fn(); results.push({ name, ok: true }); console.log('TRECUT  ' + name + (info ? '  · ' + info : '')); }
  catch (e) { results.push({ name, ok: false }); console.log('EȘUAT   ' + name + '  · ' + e.message.split('\n')[0].slice(0, 400)); }
}
function assert(c, msg) { if (!c) throw new Error(msg); }

(async () => {
  const server = await serve(ROOT, PORT);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  async function open([width, height], tab) {
    const phone = width < 768;
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', locale: 'ro-RO', hasTouch: phone, isMobile: phone });
    await ctx.route((u) => /(^|\.)(googleapis\.com|firebaseapp\.com|google\.com)$/.test(u.hostname), (r) => r.abort());
    await ctx.route(/https:\/\/www\.gstatic\.com\/firebasejs\//, (r) => r.fulfill({ path: path.join(ROOT, 'js/vendor', path.basename(r.request().url())), contentType: 'text/javascript' }));
    await ctx.addInitScript(() => { try { sessionStorage.setItem('gymlog-pro/started', '1'); localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'guest' })); } catch (e) { /* about:blank */ } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text())) consoleErrors.push(m.text()); });
    await page.goto(URL); await page.waitForSelector('.tpl-card');
    // date demo, mutate astfel încât ultimul antrenament să fie ieri
    await page.evaluate(() => {
      const d = GymData.createDemoState(), U = GymStats.util;
      const by = U.daysBetween(d.workouts.map((x) => x.date).sort().pop(), U.today()) - 1;
      [...d.workouts, ...d.weightLog].forEach((x) => { x.date = U.addDays(x.date, by); });
      Object.assign(GymApp.state, d); GymStorage.saveNow(GymApp.state);
    });
    await page.reload(); await page.waitForSelector('.tpl-card');
    if (tab === 'progress') { await page.click('.tab[data-tab="progress"]'); await page.waitForSelector('#pr-card'); await page.waitForFunction(() => Chart.getChart('chart-progress')); await page.waitForTimeout(500); }
    else { await page.click('.tpl-card[data-id="legs"]'); await page.waitForSelector('.session-bar'); await page.waitForTimeout(500); }
    return page;
  }
  /* Cel mult 8 pagini deodată: cu toate pornite odată, încărcarea depășea timpul pe un calculator ocupat. */
  let free = 8; const queue = [];
  const enter = () => (free > 0 ? (free--, Promise.resolve()) : new Promise((r) => queue.push(r)));
  const leave = () => { const next = queue.shift(); if (next) next(); else free++; };
  /* Aceeași verificare pe mai multe ecrane deodată; mesajul de eroare spune pe care a picat. */
  const each = (sizes, tab, fn) => Promise.all(sizes.map(async (s) => {
    await enter(); let page;
    try { page = await open(s, tab); return await fn(page, s[0]); }
    catch (e) { if (page) await page.screenshot({ path: path.join(SHOTS, `esec_layout_${s[0]}.png`) }).catch(() => {}); throw new Error(`${s[0]} px: ${e.message}`); }
    finally { if (page) await page.context().close(); leave(); }
  }));
  const status = (p, ex = 0) => p.$eval(`#ex-list [data-ex="${ex}"] .ex-status`, (e) => e.textContent.trim());
  const card = '#ex-list [data-ex="0"]';
  const field = (set, f) => `${card} [data-set="${set}"] [data-field="${f}"]`;
  const tick = (p, set) => p.$eval(`${card} [data-set="${set}"] [data-action="done"]`, (e) => e.click());
  const fill = async (p, set) => { await p.fill(field(set, 'kg'), '100'); await p.fill(field(set, 'reps'), '10'); };
  const noTimer = (p) => p.evaluate(() => GymApp.Timer.close());

  /* Câte poziții de derulare au un câmp sau un buton de serie acoperit de ceva plutitor.
   * Barele opace, lipite de margine și pe toată lățimea, sunt marginea zonei vizibile, nu acoperă. */
  const covered = (p, what) => p.evaluate(async (sel) => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const R = (e) => e.getBoundingClientRect();
    const ctl = [...document.querySelectorAll('#ex-list input, #ex-list select, #ex-list button')].filter((e) => R(e).width);
    const max = document.documentElement.scrollHeight - innerHeight; let bad = 0, all = 0; const seen = new Set();
    for (let y = 0; ; y += 131) {
      window.scrollTo({ top: Math.min(y, max), behavior: 'instant' }); await frame(); all++;
      const top = R(document.querySelector('.session-bar')).bottom;
      let bottom = innerWidth < 768 ? R(document.querySelector('.tabs')).top : innerHeight;
      for (const f of document.querySelectorAll('#rest-timer, #fab-root')) {
        const r = R(f);
        if (r.height && r.width >= innerWidth - 1 && Math.abs(r.bottom - bottom) < 2 && getComputedStyle(f).backgroundColor.startsWith('rgb(')) bottom = r.top;
      }
      let hit = false;
      for (const e of ctl) {
        const r = R(e), x = r.left + r.width / 2, cy = r.top + r.height / 2;
        if (cy < top || cy > bottom - 4) continue;
        const at = document.elementFromPoint(x, cy);
        if (at && at.closest(sel)) hit = true; else seen.add(e);
      }
      if (hit) bad++;
      if (y >= max) break;
    }
    return { bad, all, never: ctl.filter((e) => !seen.has(e)).length };
  }, what);

  await Promise.all([
    /* ---------------- Starea exercițiului ---------------- */
    test('L1 Starea exercițiului ține cont de toate seriile de lucru, la fel pe telefon și pe calculator', async () => {
      const out = await each([[390, 844], [1280, 800]], 'log', async (p) => {
        const seen = [await status(p)];
        const step = async (name, want) => { await noTimer(p); const s = await status(p); seen.push(`${name}: ${s}`); assert(want.test(s), `${name} → „${s}”`); };
        await fill(p, 0); await tick(p, 0); await fill(p, 1); await tick(p, 1); await step('2 din 3', /^În lucru · 2\/3/);
        await fill(p, 2); await tick(p, 2); await step('3 din 3', /^Finalizat · 3 serii/);
        await p.$eval(`${card} [data-action="add-set"]`, (e) => e.click()); await step('serie adăugată', /^În lucru · 3\/4/);
        await p.$eval(`${card} [data-set="3"] [data-action="remove-set"]`, (e) => e.click()); await step('serie ștearsă', /^Finalizat · 3 serii/);
        await tick(p, 1); await step('o bifă scoasă', /^În lucru · 2\/3/);
        const n = await p.evaluate(() => GymApp.state.workouts.length);
        await p.$eval('[data-action="save-workout"]', (e) => e.click()); await p.waitForTimeout(300);
        const ask = await p.$('.modal [data-action], dialog[open] [data-action]');
        const after = await p.evaluate(() => GymApp.state.workouts.length);
        assert(ask || after === n + 1, 'salvarea cu serii nebifate nu mai merge');
        return seen.join(' | ');
      });
      assert(out[0] === out[1], `diferă: ${out.join(' ≠ ')}`); return out[0];
    }),

    /* ---------------- Sesiunea, pe telefon ---------------- */
    test('L2 Telefon: la deschidere, prima serie se poate completa fără derulare (360 și 390 px)', async () => {
      const out = await each(PHONES, 'log', async (p, w) => {
        const r = await p.evaluate((sel) => {
          const box = (e) => e.getBoundingClientRect(); const set = document.querySelector(sel);
          const all = [...set.querySelectorAll('[data-field="kg"], [data-field="reps"], [data-action="done"]')];
          const free = all.filter((e) => { const q = box(e); const at = document.elementFromPoint(q.left + q.width / 2, q.bottom - 3); return at && (e.contains(at) || at.contains(e) || at.closest('label, .num-wrap') === e.closest('label, .num-wrap')) && !at.closest('#fab-root, .tabs, #rest-timer'); });
          const dock = box(document.querySelector('#fab-root'));
          return { free: free.length, all: all.length, dock: Math.round(dock.height), wide: Math.round(dock.width), gap: Math.round(box(document.querySelector('.tabs')).top - dock.bottom), bottom: Math.round(Math.max(...all.map((e) => box(e).bottom))), edge: Math.round(dock.top) };
        }, `${card} [data-set="0"]`);
        assert(r.dock <= 60 && r.wide === w && Math.abs(r.gap) <= 1, `banda: ${JSON.stringify(r)}`);
        assert(w === 320 || r.free === r.all, `prima serie e acoperită: ${JSON.stringify(r)}`);
        return `${w}: seria 1 până la ${r.bottom}, banda de la ${r.edge}`;
      });
      return out.join(' | ');
    }),
    test('L3 Telefon: „Seria curentă” și cronometrul nu acoperă niciun câmp, la nicio poziție', async () => {
      const out = await each(PHONES, 'log', async (p, w) => {
        const a = await covered(p, '#fab-root'); await p.evaluate(() => GymApp.Timer.start(600, 'test')); await p.waitForTimeout(400);
        const b = await covered(p, '#fab-root, #rest-timer');
        assert(!a.bad && !b.bad && !a.never && !b.never, `fără pauză ${JSON.stringify(a)}, cu pauză ${JSON.stringify(b)}`);
        return `${w}: 0/${a.all} și 0/${b.all}`;
      });
      return out.join(' | ');
    }),
    test('L4 Telefon: cronometrul e pe un singur rând și păstrează toate comenzile', async () => {
      const out = await each(PHONES, 'log', async (p, w) => {
        const T = (sel) => `#rest-timer ${sel}`; const time = () => p.$eval('#rt-time', (e) => { const [m, s] = e.textContent.split(':').map(Number); return m * 60 + s; });
        await fill(p, 0); await tick(p, 0); await p.waitForSelector('#rest-timer.is-open'); await p.waitForTimeout(400);
        const h = await p.$eval('#rest-timer', (e) => e.getBoundingClientRect().height); assert(h <= 62, `înălțime ${h}`);
        const end = () => p.evaluate(() => GymApp.Timer.endAt); const e0 = await end(); await p.click(T('.rt-add')); const e1 = await end(); assert(e1 - e0 === 15000, `+15s: ${e1 - e0} ms`);
        await p.click(T('#rt-toggle')); const s0 = await time(); await p.waitForTimeout(1300); assert(await time() === s0, 'Pauza nu oprește numărătoarea');
        await p.click(T('#rt-toggle')); await p.waitForTimeout(1300); assert(await time() < s0, 'nu pornește la loc');
        await p.click(T('[data-action="timer-more"]')); await p.waitForTimeout(250);
        const small = await p.$$eval('#rest-timer button', (l) => l.filter((b) => b.offsetWidth && (b.getBoundingClientRect().height < 34 || b.getBoundingClientRect().right > innerWidth)).map((b) => `${b.getAttribute('aria-label') || b.textContent.trim()} ${Math.round(b.getBoundingClientRect().height)} px`));
        assert(!small.length, `butoane prea mici sau ieșite: ${small}`);
        await p.click(T('.rt-reset')); await p.waitForTimeout(100);
        if (!(await p.$('#rest-timer.is-more'))) await p.click(T('[data-action="timer-more"]'));
        await p.click(T('[data-action="timer-preset"][data-sec="120"]')); const t2 = await time(); assert(t2 >= 118 && t2 <= 120, `120s → ${t2}`);
        // cu pauza pornită, seria următoare se completează prin atingere obișnuită
        await p.click(field(1, 'kg')); await p.keyboard.type('90'); await p.click(field(1, 'reps')); await p.keyboard.type('8'); await p.click(`${card} [data-set="1"] [data-action="done"]`);
        const done = await p.evaluate(() => GymApp.state.draft.exercises[0].sets.map((s) => !!s.done)); assert(done[1], 'seria 2 nu s-a bifat cu pauza pornită');
        await p.click(T('[data-action="timer-close"]')); assert(!(await p.$('#rest-timer.is-open')), 'nu se închide');
        return `${w}: ${Math.round(h)} px`;
      });
      return out.join(' | ');
    }),
    test('L5 „Seria curentă” duce la seria corectă, vizibilă între bare (telefon și calculator)', async () => {
      const out = await each([...PHONES, PCS[0]], 'log', async (p, w) => {
        const check = async (ex, set) => {
          await p.click('[data-action="fab-go"]');
          const r = await p.waitForFunction(([e, s]) => {      // derularea e animată: așteaptă să se oprească
            const y = scrollY; if (window.__y !== y) { window.__y = y; window.__t = performance.now(); return false; } if (performance.now() - window.__t < 250) return false;
            const q = document.querySelector(`#ex-list [data-ex="${e}"] [data-set="${s}"] [data-field="kg"]`).getBoundingClientRect(); const at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!at && !!at.closest(`[data-ex="${e}"] [data-set="${s}"]`);
          }, [ex, set], { timeout: 5000 }).catch(() => null);
          assert(r, `exercițiul ${ex + 1}, seria ${set + 1} nu e în zona vizibilă`);
        };
        await check(0, 0);
        await fill(p, 0); await tick(p, 0); await p.waitForTimeout(300); await check(0, 1);                        // cu pauza pornită
        await fill(p, 1); await tick(p, 1); await fill(p, 2); await tick(p, 2); await p.waitForTimeout(300); await check(1, 0);   // trece la exercițiul următor
        return w;
      });
      return `${out.join(', ')} px: S1 → S2 → exercițiul 2`;
    }),

    /* ---------------- Sesiunea, pe calculator ---------------- */
    test('L6 Calculator: butonul stă în bara sesiunii și nu acoperă cardurile; seriile rămân pe orizontală', async () => {
      const out = await each(PCS, 'log', async (p, w) => {
        const r = await p.evaluate(() => { const b = document.querySelector('#fab-root .fab').getBoundingClientRect(), s = document.querySelector('.session-bar').getBoundingClientRect(); const sets = [...document.querySelectorAll('#ex-list [data-ex="0"] [data-set]')].map((e) => Math.round(e.getBoundingClientRect().top)); return { inBar: b.top >= s.top && b.bottom <= s.bottom && b.right <= innerWidth, rows: new Set(sets).size }; });
        const c = await covered(p, '#fab-root'); assert(r.inBar && r.rows === 1 && !c.bad, JSON.stringify({ ...r, ...c })); return `${w}: 0/${c.all} poziții`;
      });
      return out.join(' | ');
    }),

    /* ---------------- Bara din rezumat ---------------- */
    test('L7 Bara „serii bifate” rămâne în căsuța ei la 0%, 2/18, 50% și 100% (telefon și calculator)', async () => {
      const out = await each([...PHONES, PCS[0]], 'log', async (p, w) => {
        const widths = [];
        for (const n of [0, 2, 9, 18]) {
          const r = await p.evaluate(async (count) => {
            GymApp.state.draft.exercises.flatMap((e) => e.sets).forEach((s, i) => { const on = i < count; s.kg = on ? 100 : null; s.reps = on ? 12 : null; s.done = on; });
            GymApp.render('log'); await new Promise((k) => setTimeout(k, 450));
            const R = (e) => e.getBoundingClientRect(); const out = [];
            document.querySelectorAll('#finish-card .stat-box').forEach((box) => { const edge = R(box).right - parseFloat(getComputedStyle(box).paddingRight) + 1; box.querySelectorAll('*').forEach((e) => { const g = document.createRange(); g.selectNodeContents(e); if (Math.max(e.matches('.progress-mini, .progress-mini *') ? R(e).right : 0, g.getBoundingClientRect().right) > edge) out.push(e.className || e.tagName); }); });
            const bar = document.querySelector('#finish-card .progress-mini');
            return { out, pct: Math.round(R(bar.firstElementChild).width / R(bar).width * 100), bar: Math.round(R(bar).width), text: document.querySelector('#finish-card .stat-box .v').textContent };
          }, n);
          assert(!r.out.length, `${r.text}: iese din căsuță ${r.out}`);
          assert(r.text === `${n}/18` && Math.abs(r.pct - n / 18 * 100) <= 2, `${r.text} umplut ${r.pct}%`);
          widths.push(r.bar);
        }
        return `${w}: ${widths[0]} px`;
      });
      return out.join(' | ');
    }),

    /* ---------------- Progres ---------------- */
    test('L8 Telefon, Progres: cifrele și graficul exercițiului deschise, restul la o atingere; nimic pierdut', async () => {
      const out = await each(PHONES, 'progress', async (p, w) => {
        const pageH = () => p.evaluate(() => document.documentElement.scrollHeight / innerHeight);
        const shut = await pageH();
        const main = await p.evaluate(() => ['.kpi-value', '#chart-progress', '#pc-card select', '#pc-card .seg'].filter((s) => { const e = document.querySelector('#view-progress ' + s); return !e || !e.getBoundingClientRect().height; }));
        assert(!main.length, `lipsesc din partea deschisă: ${main}`);
        const ids = await p.$$eval('.fold-btn', (l) => l.map((b) => b.dataset.id));
        assert(ids.length === 7, `butoane: ${ids}`);
        const noBrief = await p.$$eval('.card.fold', (l) => l.filter((c) => !c.querySelector('.fold-brief') || !c.querySelector('.fold-brief').textContent.trim() || !c.querySelector('.fold-brief').offsetHeight).map((c) => c.id));
        assert(!noBrief.length, `fără rezumat: ${noBrief}`);
        for (const id of ids) { await p.click(`.fold-btn[data-id="${id}"]`); assert(await p.$eval(`.fold-btn[data-id="${id}"]`, (b) => b.getAttribute('aria-expanded') === 'true' && document.activeElement === b), `${id} nu s-a deschis`); }
        await p.waitForTimeout(900);
        const r = await p.evaluate(() => {
          const drawn = (id) => { const c = document.getElementById(id); return !!c && c.width > 0 && c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v); };
          return { charts: ['chart-progress', 'chart-donut', 'chart-weekly'].filter((id) => !drawn(id)), wide: document.documentElement.scrollWidth - innerWidth, hidden: [...document.querySelectorAll('.fold > *:not(.fold-btn):not(.fold-brief)')].filter((e) => getComputedStyle(e).display === 'none').length };
        });
        assert(!r.charts.length && r.wide <= 0 && !r.hidden, JSON.stringify(r));
        // comenzile din părțile deschise merg, butonul de restrângere nu stă peste ele
        await p.click('#donut-card .seg button >> nth=1'); assert(await p.$eval('#donut-card', (e) => e.classList.contains('is-open')), 'comanda a închis cardul');
        const open = await pageH(); assert(shut < 5 && shut < open * 0.6, `${shut.toFixed(1)} ecrane închis, ${open.toFixed(1)} deschis`);
        return `${w}: ${shut.toFixed(1)} ecrane (deschis tot: ${open.toFixed(1)})`;
      });
      return out.join(' | ');
    }),
    test('L9 Telefon, Progres: ce ai deschis rămâne deschis după reîncărcare și nu intră în datele antrenamentelor', async () => {
      const [r] = await each([[390, 844]], 'progress', async (p) => {
        await p.click('.fold-btn[data-id="weekly-card"]'); await p.reload(); await p.waitForSelector('#view-progress.is-active #weekly-card'); await p.waitForTimeout(700);
        return p.evaluate(() => ({ open: [...document.querySelectorAll('.card.fold.is-open')].map((e) => e.id).join(), drawn: !!Chart.getChart('chart-weekly'), inData: JSON.stringify(GymApp.state).includes('weekly-card') }));
      });
      assert(r.open === 'weekly-card' && r.drawn && !r.inData, JSON.stringify(r)); return 'doar pe dispozitiv';
    }),
    test('L10 Calculator, Progres: totul deschis, pe coloane, fără butoane de restrângere; revine corect din fereastră îngustă', async () => {
      const out = await each(PCS, 'progress', async (p, w) => {
        const look = () => p.evaluate(() => ({ btn: [...document.querySelectorAll('.fold-btn, .fold-brief')].filter((e) => e.offsetWidth).length, hidden: [...document.querySelectorAll('.fold > *:not(.fold-btn)')].filter((e) => !e.offsetWidth).length, cols: new Set(['muscle-card', 'cmp-card'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top))).size, charts: ['chart-progress', 'chart-donut', 'chart-weekly'].filter((id) => !Chart.getChart(id)) }));
        const good = (r) => !r.btn && !r.hidden && r.cols === 1 && !r.charts.length;
        const a = await look(); assert(good(a), JSON.stringify(a));
        await p.setViewportSize({ width: 600, height: 800 }); await p.waitForTimeout(400); await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(900);
        const b = await look(); assert(good(b), 'după redimensionare: ' + JSON.stringify(b)); return w;
      });
      return out.join(', ') + ' px';
    }),

    /* ---------------- Iconițe ---------------- */
    test('L11 Iconițele au violetul aplicației, mărimile din manifest și sunt salvate pentru offline', async () => {
      const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
      const man = JSON.parse(read('manifest.webmanifest')); const html = read('index.html'); const sw = read('sw.js');
      const list = [...man.icons, ...man.shortcuts.flatMap((s) => s.icons)].map((i) => [i.src, parseInt(i.sizes, 10)]);
      list.push([html.match(/rel="apple-touch-icon" href="([^"]+)"/)[1], 180]);
      const ctx = await browser.newContext(); const p = await ctx.newPage(); await p.goto(URL + 'manifest.webmanifest'); const bad = [];
      for (const [src, size] of list) {
        const r = await p.evaluate(async (u) => {
          const im = await createImageBitmap(await (await fetch(u)).blob()); const c = new OffscreenCanvas(im.width, im.height).getContext('2d'); c.drawImage(im, 0, 0);
          const d = c.getImageData(0, 0, im.width, im.height).data; const n = {}; for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255) { const k = [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''); n[k] = (n[k] || 0) + 1; }
          return { w: im.width, top: Object.entries(n).sort((x, y) => y[1] - x[1])[0][0] };
        }, URL + src);
        if (r.w !== size || r.top !== '8b7cff') bad.push(`${src}: ${r.w} px, #${r.top}`);
        if (!sw.includes(`'./${src}'`)) bad.push(`${src} lipsește din sw.js`);
      }
      await ctx.close();
      if (!/rel="icon"[^>]*8b7cff/i.test(html)) bad.push('favicon');
      assert(!bad.length, bad.join(' | ')); return `${new Set(list.map((x) => x[0])).size} imagini + favicon, #8B7CFF`;
    }),
  ]);

  await test('L12 Fără erori în consolă', async () => { assert(!consoleErrors.length, consoleErrors.slice(0, 3).join(' | ')); return '0 erori'; });

  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} teste de așezare trecute.`);
  await browser.close();
  server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
