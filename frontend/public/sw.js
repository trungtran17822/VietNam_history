// Chạm Sử Offline-First Service Worker (v3).
// - Pre-caches minimal app shell without trapping stale HTML across Vercel deployments.
// - Cache-first for immutable hashed /assets/* and local media.
// - Stale-while-revalidate / cache-first for verified /compiled/* content packs (stored in cham-su-compiled-v1).
// - Never intercepts /api/* or TanStack Router client navigations.
const SHELL_CACHE = 'cham-su-shell-v3';
const COMPILED_CACHE = 'cham-su-compiled-v1';
const ACTIVE_CACHES = new Set([SHELL_CACHE, COMPILED_CACHE]);

const SHELL = [
  './',
  './classroom.html',
  './index.html',
  './manifest.webmanifest',
  './logo-icon.png',
  './atlas/illustration-v2.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !ACTIVE_CACHES.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isApi = (url) => /\/api\//.test(url.pathname) || /\/relay-status$/.test(url.pathname) || url.port === '8787';
const isCompiled = (url) => /\/compiled\/.+\.json$/.test(url.pathname);
const isHashedOrMedia = (url) =>
  /\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(js|css)$/.test(url.pathname) || /\.(woff2?|webp|png|jpg|svg)$/.test(url.pathname);

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isApi(url)) return;

  // Network-first for HTML navigations so Vercel deploys & TanStack Router chunks stay fresh.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(request)));
    return;
  }

  // Compiled content packs: serve SHA-256 verified cache first when available, else network.
  // Never cache manifest-checksums.json aggressively so integrity checks always see latest hashes when online.
  if (isCompiled(url)) {
    if (url.pathname.endsWith('manifest-checksums.json')) {
      event.respondWith(fetch(request).catch(() => caches.match(request)));
      return;
    }
    event.respondWith(
      caches.open(COMPILED_CACHE).then((cache) =>
        cache.match(request).then(
          (hit) =>
            hit ||
            fetch(request).then((res) => {
              if (res.ok) cache.put(request, res.clone());
              return res;
            })
        )
      )
    );
    return;
  }

  if (!isHashedOrMedia(url)) return;

  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
    )
  );
});
