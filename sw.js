/*
 * sw.js – Service worker
 *
 * En service worker är ett skript som webbläsaren kör i bakgrunden, separat från sidan.
 * Den sitter mellan appen och nätverket och kan svara på förfrågningar från en cache.
 * Det är det som gör att appen fungerar offline.
 *
 * Livscykel:
 *   install  → ladda ner och cacha alla filer i FILES
 *   activate → rensa gamla cachar (från tidigare CACHE_VERSION)
 *   fetch    → varje gång appen hämtar en fil: svara från cachen i första hand
 *
 * UPPDATERA APPEN: höj CACHE_VERSION (v1 → v2 …) och pusha. Webbläsaren märker att
 * sw.js har ändrats, installerar den nya versionen i bakgrunden och appen visar
 * bannern "Ny version finns – tryck för att uppdatera".
 *
 * OBS: Alla sökvägar är relativa (./) så att appen fungerar i en undermapp
 * på GitHub Pages, t.ex. https://användarnamn.github.io/budget/
 */

const CACHE_VERSION = 'v14';
const CACHE_NAME = `budget-${CACHE_VERSION}`;

// Alla filer som appen behöver för att fungera offline.
// Lägger du till en ny fil i projektet måste den in här också.
const FILES = [
  './',
  './index.html',
  './style.css',
  './manifest.json',
  './js/app.js',
  './js/pwa.js',
  './js/store.js',
  './js/storage.js',
  './js/model.js',
  './js/budget.js',
  './js/dates.js',
  './js/format.js',
  './js/ui.js',
  './js/chart.js',
  './js/backup.js',
  './js/cloud.js',
  './js/firebase-config.js',
  './js/views/settings.js',
  './js/views/home.js',
  './js/views/log.js',
  './js/views/purchase-dialog.js',
  './js/views/item-dialog.js',
  './js/views/planning.js',
  './js/views/goals.js',
  './js/views/month-close.js',
  './js/views/backup-ui.js',
  './js/views/saving-dialog.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // cache: 'reload' hoppar över webbläsarens vanliga HTTP-cache, så att vi
      // garanterat får de nya filerna direkt från GitHub Pages.
      cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))
    )
  );
  // Vi kallar INTE skipWaiting() här: den nya versionen väntar tills användaren
  // trycker på uppdateringsbannern (se 'message' nedan).
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith('budget-') && name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Filer från andra domäner (t.ex. ett CDN) hanteras inte här.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Sidnavigering (öppna appen, ladda om) → alltid den cachade index.html.
      if (request.mode === 'navigate') {
        const page = await cache.match('./index.html');
        return page || fetch(request);
      }
      const cached = await cache.match(request);
      return cached || fetch(request);
    })
  );
});

// Appen skickar detta meddelande när användaren trycker på uppdateringsbannern.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
