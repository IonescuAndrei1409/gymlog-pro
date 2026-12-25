/* Actualizarea automată: se publică o versiune nouă (simulată pe un server local), iar aplicația
 * deschisă trebuie să treacă singură pe ea, fără să piardă ce scrii.
 *   node tests/update.test.js <cale>/node_modules/playwright [folder capturi] */
const { chromium } = require(process.argv[2] || 'playwright');
const { execFileSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.resolve(process.argv[3] || path.join(__dirname, 'capturi'));
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const NEW = '9.9.9';
const results = [];
function assert(c, msg) { if (!c) throw new Error(msg); }
async function test(name, fn) {
  try { const i = await fn(); results.push(true); console.log('TRECUT  ' + name + (i ? '  · ' + i : '')); }
  catch (e) { results.push(false); console.log('EȘUAT   ' + name + '  · ' + e.message.split('\n')[0]); }
}
/* Serverul ține fișierele 10 minute în cache-ul browserului, ca GitHub Pages. publish() = versiunea nouă. */
function site(port) {
  let live = false;
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    let d = fs.readFileSync(f);
    if (live && p === '/sw.js') d = d.toString().replace(/const VERSION = '[^']+'/, "const VERSION = 'gymlog-test-nou'");
    if (live && p === '/js/app.js') d = d.toString().replace(/const APP_VERSION = '[^']+'/, `const APP_VERSION = '${NEW}'`);
    r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); r.end(d);
  });
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${port}/`, publish: () => { live = true; }, close: () => srv.close() })));
}
const KG = '#ex-list [data-ex="0"] [data-set="0"] [data-field="kg"]';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  const errors = [];
  const open = async (s) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ro-RO' });
    await ctx.addInitScript(() => { if (!localStorage.getItem('gymlog-pro/session')) localStorage.setItem('gymlog-pro/session', JSON.stringify({ mode: 'guest' })); });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(s.url); await p.waitForSelector('.tpl-card');
    await p.waitForFunction(() => navigator.serviceWorker.controller && GymApp.PWA.offlineReady);
    await p.reload(); await p.waitForSelector('.tpl-card');       // de aici pagina e controlată, ca la o folosire normală
    return p;
  };
  const ver = (p) => p.evaluate(() => window.GymApp && GymApp.version).catch(() => null);
  const until = async (p, v, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ver(p) === v) return Date.now() - t0; await p.waitForTimeout(200); } return -1; };
  const back = (p) => p.evaluate(() => { GymApp.PWA.lastCheck = 0; document.dispatchEvent(new Event('visibilitychange')); });   // revii în aplicație
  const swNew = (p) => p.waitForFunction(() => caches.keys().then((k) => k.includes('gymlog-test-nou') && !!GymApp.PWA.waitTimer), null, { timeout: 15000 });

  await Promise.all([
    (async () => {
      const s = await site(8820); const p = await open(s); const v0 = await ver(p);
      await test('U1 Aplicația redeschisă după o publicare trece singură pe versiunea nouă', async () => {
        s.publish(); await p.reload(); await p.waitForSelector('.tpl-card');
        const ms = await until(p, NEW, 15000);
        assert(ms >= 0, 'a rămas pe ' + await ver(p));
        await p.waitForSelector('.toast'); const t = await p.textContent('.toast');
        const keys = await p.evaluate(() => caches.keys());
        await p.screenshot({ path: path.join(SHOTS, 'actualizare_gata.png') });
        assert(/actualizat la versiunea 9\.9\.9/.test(t) && !keys.some((k) => /^gymlog-v/.test(k)), t + keys);
        await p.waitForTimeout(4000); assert(await ver(p) === NEW, 'versiune instabilă');
        return `${v0} → ${NEW} în ${(ms / 1000).toFixed(1)} s, fără nicio apăsare; cache-ul vechi e șters`;
      });
      await p.context().close(); s.close();
    })(),
    (async () => {
      const s = await site(8821); const p = await open(s); const v0 = await ver(p);
      await test('U2 Cât scrii în tabel nu se reîncarcă; după ce termini, revii în același loc cu datele păstrate', async () => {
        await p.click('.tpl-card[data-id="legs"]'); await p.waitForSelector(KG); await p.fill(KG, '102,5');
        await p.evaluate(() => window.scrollTo(0, 300)); await p.focus(KG);
        const y0 = await p.evaluate(() => Math.round(scrollY));
        s.publish(); await back(p); await swNew(p);
        await p.waitForTimeout(9500);
        const still = await ver(p); const toast = await p.$eval('#toast-root', (x) => x.textContent);
        assert(still === v0 && /se aplică singură/.test(toast), still + ' ' + toast);
        await p.evaluate(() => document.activeElement.blur());
        const ms = await until(p, NEW, 12000); assert(ms >= 0, 'nu s-a actualizat după ce am ieșit din câmp');
        await p.waitForSelector('.session-bar'); await p.waitForTimeout(300);
        const r = await p.evaluate((k) => ({ v: document.querySelector(k).value, hash: location.hash, y: Math.round(scrollY) }), KG);
        assert(r.v === '102,5' && r.hash === '#antrenament/sesiune' && Math.abs(r.y - y0) <= 2, JSON.stringify([r, y0]));
        return `10 s fără reîncărcare cât scriam; apoi ${NEW}, cu ${r.v} kg și poziția ${r.y}px păstrate`;
      });
      await p.context().close(); s.close();
    })(),
    (async () => {
      const s = await site(8822); const p = await open(s); const v0 = await ver(p);
      await test('U3 Fereastră deschisă, cronometru sau formular nesalvat: actualizarea așteaptă', async () => {
        const can = () => p.evaluate(() => { GymApp.PWA.lastTouch = 0; return GymApp.PWA.canReload(); });
        const free = await can();
        await p.evaluate(() => GymApp.Timer.start(90)); const timer = await can();
        await p.click('#rest-timer [aria-label="Închide cronometrul"]'); const afterTimer = await can();
        await p.click('.tab[data-tab="body"]'); await p.fill('#view-body input[inputmode], #view-body input[type="number"]', '80'); await p.evaluate(() => document.activeElement.blur()); const form = await can();
        await p.click('.tab[data-tab="account"]'); await p.click('#view-account .sect-link'); await p.waitForTimeout(100); const afterForm = await can();
        await p.click('[data-action="clear-all"]'); await p.waitForSelector('#modal-backdrop'); const modal = await can();
        s.publish(); await back(p); await swNew(p); await p.waitForTimeout(5000);
        const still = await ver(p); await p.click('.modal [data-action="modal-close"]'); 
        assert(free && !timer && afterTimer && !form && afterForm && !modal && still === v0, JSON.stringify({ free, timer, afterTimer, form, afterForm, modal, still }));
        const ms = await until(p, NEW, 12000); assert(ms >= 0, 'nu s-a actualizat după închiderea ferestrei');
        return `în așteptare la cronometru, formular și fereastră; aplicată la ${(ms / 1000).toFixed(1)} s după închidere`;
      });
      await p.context().close(); s.close();
    })(),
    (async () => {
      const s = await site(8823); const p = await open(s);
      await test('U4 Aplicația trecută în fundal se actualizează imediat; fără internet nu se întâmplă nimic', async () => {
        await p.context().setOffline(true); await back(p); await p.waitForTimeout(800); const off = await ver(p); await p.context().setOffline(false);
        await p.click('.tpl-card[data-id="chest"]'); await p.waitForSelector(KG); await p.fill(KG, '60'); await p.focus(KG);
        s.publish(); await back(p); await swNew(p); assert(await ver(p) === off, 'reîncărcată prea devreme');
        await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }).catch(() => {});
        const ms = await until(p, NEW, 6000); assert(ms >= 0, 'nu s-a actualizat în fundal');
        await p.waitForSelector(KG); const v = await p.inputValue(KG); assert(v === '60', 'valoare pierdută: ' + v);
        return `aplicată în ${(ms / 1000).toFixed(1)} s, cu ${v} kg păstrat`;
      });
      await p.context().close(); s.close();
    })(),
  ]);

  await test('U5 Versiunea e crescută față de cea publicată, dacă s-a schimbat vreun fișier al aplicației', async () => {
    const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const shell = [...sw.match(/const APP_SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]);
    const missing = shell.filter((f) => !fs.existsSync(path.join(ROOT, f)));
    const used = [...fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map((m) => m[1]).filter((f) => !shell.includes(f));
    assert(!missing.length && !used.length, `lipsesc: ${missing}; nu sunt în APP_SHELL: ${used}`);
    const changed = git('diff', '--name-only', 'origin/main', '--', 'sw.js', ...shell).trim().split('\n').filter(Boolean);
    const pick = (t, re) => (t.match(re) || [])[1];
    const now = [pick(sw, /const VERSION = '([^']+)'/), pick(fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8'), /const APP_VERSION = '([^']+)'/)];
    const pub = [pick(git('show', 'origin/main:sw.js'), /const VERSION = '([^']+)'/), pick(git('show', 'origin/main:js/app.js'), /const APP_VERSION = '([^']+)'/)];
    assert(!changed.length || (now[0] !== pub[0] && now[1] !== pub[1]), `s-au schimbat ${changed.join(', ')}, dar versiunea a rămas ${now.join(' / ')}`);
    return changed.length ? `${pub.join(' / ')} → ${now.join(' / ')} (${changed.length} fișiere schimbate)` : 'nimic de publicat';
  });
  await test('U6 Fără erori ale aplicației', async () => { assert(!errors.length, errors.join(' | ')); return '0 erori'; });
  await browser.close();
  const bad = results.filter((x) => !x).length;
  console.log(`\n${results.length - bad}/${results.length} teste de actualizare trecute.`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
