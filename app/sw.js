// Service worker: makes the PWA installable and lets it open offline.
// Network first for everything same-origin, so a new Pages deploy shows up on the next launch
// without bumping a version; the cache is only the offline fallback. Cross-origin requests
// (Kakao API) are not touched.
const CACHE = 'synapse-v1';
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'ble.js', 'config.js', 'db.js', 'icons.js', 'match.js', 'mock.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'assets/home-bg.png', 'assets/alert.mp3',
  'fonts/Paperlogy-4Regular.woff2', 'fonts/Paperlogy-5Medium.woff2', 'fonts/Paperlogy-6SemiBold.woff2',
  'fonts/Paperlogy-7Bold.woff2', 'fonts/Paperlogy-9Black.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === 'navigate' ? 'index.html' : req; // ?page=&mock= etc. are one document
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) cache.put(key, res.clone());
      return res;
    } catch {
      return (await cache.match(key, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
