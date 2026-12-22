// Chạm Sử Offline-First Service Worker (v4).
// - Pre-caches minimal app shell without trapping stale HTML across Vercel deployments.
// - Cache-first for immutable hashed /assets/* and local media.
// - Network-first for /compiled/* content (lessons, narration manifest): their names carry no hash, so a cached copy
//   would hide every later deploy. The copy in cham-su-compiled-v1 (also holds the downloaded offline packs) answers
//   only when the network fails, returns an error or is slower than COMPILED_TIMEOUT_MS.
// - Never intercepts /api/* or TanStack Router client navigations.
const SHELL_CACHE = 'cham-su-shell-v3';
const COMPILED_CACHE = 'cham-su-compiled-v1';
const COMPILED_TIMEOUT_MS = 4000;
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

async function compiledResponse(request, fresh) {
  const stored = await caches.open(COMPILED_CACHE).then((cache) => cache.match(request)).catch(() => undefined);
  if (!stored) return fresh;
  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(() => resolve(stored), COMPILED_TIMEOUT_MS); });
  const online = fresh.then((res) => (res.ok ? res : stored), () => stored);
  return Promise.race([online, slow]).finally(() => clearTimeout(timer));
}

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

  if (isCompiled(url)) {
    // Never store manifest-checksums.json, so integrity checks always see the latest hashes when online.
    if (url.pathname.endsWith('manifest-checksums.json')) {
      event.respondWith(fetch(request).catch(() => caches.match(request)));
      return;
    }
    const fresh = fetch(request, { cache: 'no-cache' }).then(async (res) => {
      if (res.ok) {
        const copy = res.clone();
        await caches.open(COMPILED_CACHE).then((cache) => cache.put(request, copy)).catch(() => {}); // storage full: still answer
      }
      return res;
    });
    event.waitUntil(fresh.catch(() => {})); // a slow answer still refreshes the copy
    event.respondWith(compiledResponse(request, fresh));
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
