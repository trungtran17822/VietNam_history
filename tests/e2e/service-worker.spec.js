// CS-04 / CS-00 hotfix: the service worker must never serve a stale page after a deploy. The first version
// cached the HTML of navigations and served /assets/* cache-first, so a new deploy left the browser asking for
// a chunk the deploy had deleted ("Failed to fetch dynamically imported module"). This checks the fix: the
// worker caches the shell but not the HTML of a navigation, and a stale-chunk error reloads the page once.
const { test, expect } = require('@playwright/test');

test('service worker caches the shell but not navigation HTML, and recovers from a stale chunk', async ({ page }) => {
  await page.goto('/classroom.html', { waitUntil: 'load' });
  // The worker registers on window load; wait until it is active.
  await expect.poll(async () => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state), { timeout: 15_000 }).toBe('activated');

  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const shellName = names.find((name) => /^cham-su-(?:shell-)?v\d+$/.test(name)) ?? 'cham-su-shell-v3';
    const cache = await caches.open(shellName);
    return (await cache.keys()).map((r) => new URL(r.url).pathname);
  });
  // The shell is cached (so a second visit is fast)...
  expect(cached).toContain('/classroom.html');
  // ...but a navigation's HTML is not re-cached under its own URL: only the shell entries above exist.
  expect(cached.filter((p) => p.endsWith('.html')).sort()).toEqual(['/classroom.html', '/index.html']);

  // A lazy chunk that 404s (as after a deploy) makes the app reload once, not hang on the error.
  let navigations = 0;
  page.on('framenavigated', () => navigations++);
  await page.route('**/assets/_id-*.js', (route) => route.fulfill({ status: 404, body: 'NOT_FOUND' }));
  await page.goto('/classroom.html#/lesson/ngoc-hoi-ha-hoi-1789', { waitUntil: 'load' }).catch(() => {});
  await expect.poll(() => navigations, { timeout: 10_000 }).toBeGreaterThanOrEqual(2); // the load + one reload
});
