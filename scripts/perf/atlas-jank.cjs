// Atlas jank profile on a low-end machine: Chrome without GPU raster, CPU throttled, 1280x720 at DPR 1.
// Logs in with the demo account, opens #/atlas, then measures idle, pan, wheel zoom in/out, pan while zoomed,
// typing in the search and opening a place: frames per second, frame-time percentiles, long tasks and
// main-thread layout/style/script time per phase (one JSON line).
//
// Usage (against a running build, e.g. `npm run build && npm run preview`):
//   node scripts/perf/atlas-jank.cjs http://localhost:8080 [label] [low|high|auto] [cpuRate] [width] [height]
//   CHROME=/usr/bin/google-chrome ...   use an installed Chrome (headless shell timings are less faithful)
//   FAKE_GPU="ANGLE (Intel, Intel(R) UHD Graphics 620 ...)" ...   pretend to be a GPU the device profile rates "ok",
//                                                                to measure the high-quality path without one
const { chromium } = require('@playwright/test');

const [base, label = 'run', quality = 'auto', rate = '4', w = '1280', h = '720'] = process.argv.slice(2);

const FRAME_PROBE = () => {
  window.__frames = [];
  window.__long = [];
  const gen = (window.__gen = (window.__gen || 0) + 1);
  const loop = (t) => { if (gen !== window.__gen) return; window.__frames.push(t); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  window.__obs?.disconnect();
  window.__obs = new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration)));
  window.__obs.observe({ type: 'longtask', buffered: false });
};

function stats(frames, long) {
  const d = [];
  for (let i = 1; i < frames.length; i++) d.push(frames[i] - frames[i - 1]);
  d.sort((a, b) => a - b);
  const span = frames.length > 1 ? frames[frames.length - 1] - frames[0] : 0;
  const pct = (p) => (d.length ? d[Math.min(d.length - 1, Math.floor(d.length * p))] : 0);
  return {
    fps: span ? +(1000 * (frames.length - 1) / span).toFixed(1) : 0,
    p50: +pct(0.5).toFixed(1),
    p95: +pct(0.95).toFixed(1),
    max: +(d[d.length - 1] ?? 0).toFixed(1),
    over50: d.filter((x) => x > 50).length,
    longTasks: long.length,
    longMs: Math.round(long.reduce((a, b) => a + b, 0)),
  };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--disable-gpu', '--disable-gpu-compositing', '--disable-gpu-rasterization'] });
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.FAKE_GPU) await page.addInitScript((name) => {
    for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const orig = C.prototype.getParameter;
      C.prototype.getParameter = function (p) { return p === 0x9246 ? name : orig.call(this, p); };
    }
  }, process.env.FAKE_GPU);
  await page.addInitScript((q) => {
    if (q !== 'auto') localStorage.setItem('history_sim_quality', q);
    localStorage.setItem('history_sim_reduced_motion', '0');
  }, quality);
  await page.goto(base + '/classroom.html');
  await page.getByRole('button', { name: 'Điền tài khoản mẫu' }).click();
  await page.click('#btn-submit-login');
  try { await page.locator('#btn-skip-transition').click({ timeout: 2500 }); } catch {}
  await page.waitForURL(/#\/teacher$/);
  await page.waitForTimeout(500);

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: +rate });
  await cdp.send('Performance.enable');

  const t0 = Date.now();
  await page.evaluate(() => { location.hash = '#/atlas'; });
  await page.locator('.aw-land img').first().waitFor({ state: 'visible', timeout: 60000 });
  await page.waitForFunction(() => { const i = document.querySelector('.aw-land img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 60000 });
  // two frames after the relief is decoded
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const openMs = Date.now() - t0;
  const q = await page.locator('.aw-map').getAttribute('data-quality');

  const box = await page.locator('.aw-viewport').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const out = { label, quality: q, cpu: rate + 'x', size: `${w}x${h}`, openMs };

  async function measure(name, fn) {
    await page.evaluate(FRAME_PROBE);
    const m0 = (await cdp.send('Performance.getMetrics')).metrics;
    const s = Date.now();
    await fn();
    await page.waitForTimeout(300);
    const wall = Date.now() - s;
    const m1 = (await cdp.send('Performance.getMetrics')).metrics;
    const get = (m, k) => m.find((x) => x.name === k)?.value ?? 0;
    const r = await page.evaluate(() => ({ f: window.__frames, l: window.__long }));
    out[name] = { ...stats(r.f, r.l), wall, layoutMs: Math.round((get(m1, 'LayoutDuration') - get(m0, 'LayoutDuration')) * 1000), styleMs: Math.round((get(m1, 'RecalcStyleDuration') - get(m0, 'RecalcStyleDuration')) * 1000), scriptMs: Math.round((get(m1, 'ScriptDuration') - get(m0, 'ScriptDuration')) * 1000) };
  }

  await measure('idle', () => page.waitForTimeout(1500));
  await measure('pan', async () => {
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) { await page.mouse.move(cx + i * 6, cy + Math.sin(i / 6) * 40); await page.waitForTimeout(16); }
    await page.mouse.up();
  });
  await measure('zoom', async () => {
    for (let i = 0; i < 10; i++) { await page.mouse.move(cx, cy); await page.mouse.wheel(0, -180); await page.waitForTimeout(60); }
  });
  await measure('panZoomed', async () => {
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) { await page.mouse.move(cx - i * 6, cy - i * 3); await page.waitForTimeout(16); }
    await page.mouse.up();
  });
  await measure('zoomOut', async () => {
    for (let i = 0; i < 10; i++) { await page.mouse.move(cx, cy); await page.mouse.wheel(0, 180); await page.waitForTimeout(60); }
  });
  await measure('type', async () => {
    await page.locator('#atlas-q').click();
    await page.keyboard.type('ha noi', { delay: 80 });
    await page.waitForTimeout(400);
    await page.locator('#atlas-q').fill('');
  });
  await measure('openPlace', async () => {
    await page.locator('#atlas-results [role="option"]').nth(2).click();
    await page.waitForTimeout(800);
  });
  out.errors = errors;
  console.log(JSON.stringify(out));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
