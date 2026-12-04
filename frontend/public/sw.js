// CS-04: the service worker. It caches the app shell (the built JS/CSS/fonts/atlas art) so a second visit, or a
// whole class opening the same lesson, is served from the device instead of the network; the lesson JSON is
// already bundled. Network-first for navigations (a new deploy is picked up at once), cache-first for hashed
// assets (their name changes when they change), and never for the class API (live data).
const CACHE = 'cham-su-v1';
const SHELL = ['./', './classroom.html', './index.html', './logo-icon.png', './atlas/illustration-v2.webp'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

const isApi = (url) => /\/api\//.test(url.pathname) || url.port === '8787';
const isHashed = (url) => /\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(js|css)$/.test(url.pathname) || /\.(woff2?|webp|png|jpg|svg)$/.test(url.pathname);

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isApi(url)) return; // the class API always goes to the network

  if (request.mode === 'navigate') {
    // Network first: a new deploy shows up immediately; offline, the last copy of the page is used.
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match('./classroom.html')))
    );
    return;
  }

  if (!isHashed(url)) return; // other files: let the browser handle them
  // Cache first: hashed names never change, so a hit is always the right file.
  event.respondWith(
    caches.match(request).then((hit) =>
      hit ||
      fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
    )
  );
});
