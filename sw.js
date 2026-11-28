/* Lift Log service worker: caches the app shell so it works offline. */
const CACHE = 'liftlog-shell-v22';
const SHELL = [
  './',
  './index.html',
  './voice.html',
  './voice-frame.js',
  './config.js',
  './sync.js',
  './cloud.js',
  './vendor/firebase/firebase-app.js',
  './vendor/firebase/firebase-auth.js',
  './vendor/firebase/firebase-firestore.js',
  './styles.css',
  './app.js',
  './parser.js',
  './progress.js',
  './data/exercises.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Stale-while-revalidate for same-origin GETs: serve from cache instantly,
// refresh the cache in the background so the next launch gets updates.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      // Only the app's own address maps to index.html. Other pages (e.g. the
      // mic iframe, voice.html) are navigations too and must keep their own entry.
      const path = new URL(req.url).pathname;
      const isAppRoot = req.mode === 'navigate' && (path.endsWith('/') || path.endsWith('/index.html'));
      const key = isAppRoot ? './index.html' : req;
      const cached = await cache.match(key, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put(key, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      const res = await network;
      return res || new Response('Offline', { status: 503, statusText: 'Offline' });
    })
  );
});
