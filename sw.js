// Keeps the app's own files on the device so it opens without internet.
// Change VERSION whenever any file changes. It never sees or stores notes.
const VERSION = '10';
const CACHE = `consecration-app-${VERSION}`;
const FILES = ['./', 'app.css', 'theme.js', 'app.js', 'store.js', 'format.js', 'past.js', 'export.js', 'manifest.webmanifest', 'fonts/latin.woff2', 'fonts/latin-ext.woff2', 'fonts/latin-italic.woff2', 'fonts/latin-ext-italic.woff2', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (event) => {
  self.skipWaiting(); // the new version shows the next time the app is opened
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith('consecration-app-') && k !== CACHE).map((k) => caches.delete(k)))));
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(caches.open(CACHE).then(async (cache) =>
    (await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true })) || fetch(request)));
});
