/* =====================================================================
 * GymLog Pro — sw.js (service worker)
 * ---------------------------------------------------------------------
 * Face aplicația să meargă FĂRĂ INTERNET după prima deschidere de pe un link
 * https (sau localhost). Pe file:// (dublu-click) nu se folosește.
 *
 *   • la instalare: salvează în cache toate fișierele aplicației
 *   • Tailwind / Chart.js din CDN → servite din copiile locale js/vendor/
 *   • fișierele proprii: răspuns imediat din cache + actualizare în fundal
 *   • fontul Archivo (Google Fonts): luat la instalare, păstrat apoi în cache
 *
 * La o versiune nouă a aplicației, crește VERSION: aplicația o preia și se reîncarcă singură
 * (vezi PWA.watchUpdates din js/app.js). tests/update.test.js verifică asta.
 * ===================================================================== */
const VERSION = 'gymlog-v15';
const FONTS = 'gymlog-fonts-2';
/* Același link ca în index.html. */
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..800&display=swap';

const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/data.js',
  './js/storage.js',
  './js/stats.js',
  './js/coach.js',
  './js/visuals.js',
  './js/charts.js',
  './js/firebase-config.js',
  './js/auth-sync.js',
  './js/app.js',
  './js/vendor/chart.umd.min.js',
  './js/vendor/tailwind-browser.js',
  './js/vendor/firebase-app-compat.js',
  './js/vendor/firebase-auth-compat.js',
  './js/vendor/firebase-firestore-compat.js',
  './manifest.webmanifest',
  './icons/gymlog-192.png',
  './icons/gymlog-512.png',
  './icons/gymlog-maskable-512.png',
  './icons/gymlog-180.png',
  './icons/qr.png',
];

/* Aceleași versiuni ca în index.html → servim copia locală, fără rețea. */
const CDN_TO_LOCAL = {
  'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5/dist/index.global.js': './js/vendor/tailwind-browser.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.6.1/dist/chart.umd.min.js': './js/vendor/chart.umd.min.js',
  'https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js': './js/vendor/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth-compat.js': './js/vendor/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore-compat.js': './js/vendor/firebase-firestore-compat.js',
};

/* Fontul se ia din timp, ca să existe și fără internet. Dacă nu reușește (sau durează), aplicația
 * se instalează oricum și folosește fontul sistemului până la următoarea deschidere cu internet. */
async function precacheFonts() {
  try {
    const cache = await caches.open(FONTS);
    const res = await fetch(FONT_CSS);
    if (!res.ok) return;
    await cache.put(FONT_CSS, res.clone());
    const urls = (await res.text()).split('/* ').filter((b) => b.startsWith('latin')).map((b) => (b.match(/https:[^)]+/) || [])[0]).filter(Boolean);
    await Promise.all(urls.map(async (url) => { const f = await fetch(url); if (f.ok) await cache.put(url, f); }));
  } catch (e) { /* fără font */ }
}

self.addEventListener('install', (event) => {
  // cache: 'reload' → direct de pe server; altfel browserul ar putea pune fișiere vechi în versiunea nouă
  const fresh = APP_SHELL.map((url) => new Request(url, { cache: 'reload' }));
  const fonts = Promise.race([precacheFonts(), new Promise((done) => setTimeout(done, 5000))]);
  event.waitUntil(Promise.all([caches.open(VERSION).then((cache) => cache.addAll(fresh)), fonts]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== FONTS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/* Răspunde din cache, apoi actualizează cache-ul din rețea (stale-while-revalidate). */
async function staleWhileRevalidate(request, cacheName, matchOptions) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, matchOptions);
  const network = fetch(request)
    .then((response) => {
      if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  const fresh = await network;
  return fresh || Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // 1. Biblioteci din CDN → copia locală din cache
  const local = CDN_TO_LOCAL[url.href];
  if (local) {
    event.respondWith(caches.match(new URL(local, self.location).href).then((r) => r || fetch(request)));
    return;
  }

  // 2. Fișierele aplicației (aceeași origine)
  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      // orice pagină din aplicație → index.html (navigarea internă folosește #hash)
      event.respondWith(staleWhileRevalidate(new Request(new URL('./index.html', self.location).href), VERSION));
      return;
    }
    event.respondWith(staleWhileRevalidate(request, VERSION, { ignoreSearch: true }));
    return;
  }

  // 3. Fontul (opțional — fără el se folosește fontul sistemului)
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(request, FONTS, { ignoreVary: true }));
  }
});
