// CS-04: the service worker. It caches the app shell (the built JS/CSS/fonts/atlas art) so a second visit, or a
// whole class opening the same lesson, is served from the device instead of the network; the lesson JSON is
// already bundled. Never for the class API (live data).
//
// CS-00 hotfix: the first version cached the HTML of navigations and served /assets/* cache-first. After a new
// deploy the browser kept the old classroom.html (and its old chunks), so a lazy route asked for a chunk the new
// deploy had deleted: "Failed to fetch dynamically imported module". Now:
//   - navigations are network-first and NEVER cached (a new deploy is picked up at once; offline falls back to
//     the last HTML copy, which is only ever the one the network gave us in this session);
//   - /assets/* is cache-first but a cache miss goes to the network, and a 404 is never cached;
//   - a new worker deletes every old cache and claims the clients, so a stale cache cannot outlive a deploy.
const CACHE = 'cham-su-v2';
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
    // Network first, and the HTML is never written to the cache: a new deploy must be seen at once, or the
    // page would keep asking for chunks the deploy has already replaced. Offline, the browser's own HTTP cache
    // (or the last copy this session fetched) serves the page.
    event.respondWith(fetch(request).catch(() => caches.match(request)));
    return;
  }

  if (!isHashed(url)) return; // other files: let the browser handle them
  // Cache first: hashed names never change, so a hit is always the right file. A miss goes to the network; a
  // 404 is never cached (a chunk the deploy removed must fail cleanly, not be remembered as missing).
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
