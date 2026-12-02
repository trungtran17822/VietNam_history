// Stage 4: the sand table follows the student's choices, and the block beside it says what differs.
const { test, expect } = require('@playwright/test');
const { PILOT, login, openLoop, goToStage } = require('./helpers');

test('stage 4 lists what the chosen options change on the table', async ({ page }) => {
  await login(page, 'teacher');
  await openLoop(page);
  await goToStage(page, 3);
  await page.click('.variable-option:has(input[value="frontal_allout"])');
  await page.click('#btn-run-simulation');
  await expect(page.locator('#screen-sim-custom')).toBeVisible();
  await expect(page.locator('#viewport-custom-canvas canvas')).toHaveCount(1);
  const block = page.locator('#sand-table-changes');
  await expect(block).toBeVisible();
  await expect(block).toContainText('Trên sa bàn này khác gì bản gốc');
  expect(await block.locator('li.sand-table-change').count()).toBeGreaterThanOrEqual(1);
  await expect(block).not.toContainText('giữ nguyên các phương án gốc');
  await expect(block).toContainText('minh họa');
});

test('stage 4 with the original choices says the table matches the original', async ({ page }) => {
  await login(page, 'teacher');
  await openLoop(page);
  await goToStage(page, 3);
  await page.click('#btn-run-simulation');
  await expect(page.locator('#screen-sim-custom')).toBeVisible();
  const block = page.locator('#sand-table-changes');
  await expect(block).toContainText('Em giữ nguyên các phương án gốc nên sa bàn giống diễn biến gốc.');
  await expect(block.locator('li')).toHaveCount(0);
});

// ---- The sand table shows the right century, and its controls work (S7).
const PREMODERN = ['ngoc-hoi-ha-hoi-1789', 'rach-gam-xoai-mut-1785', 'chi-lang-xuong-giang-1427', 'khang-chien-mong-nguyen-vuon-khong'];
const MODERN_ONLY = ['tank', 'howitzer', 'rifleman', 'bunker', 'pine'];
const ALL_3D = [...PREMODERN, 'dien-bien-phu-1954', 'chien-dich-ho-chi-minh-1975', 'bai-4-chien-tranh-the-gioi-2'];

// Building a table in software WebGL (CI) takes several seconds: these tests get triple time and a long wait for the canvas.
const BUILD = { timeout: 30_000 };

async function openTable(page, id) {
  // Same-document navigation, like "Bài tiếp theo": the table must be rebuilt for the new lesson
  // (LessonPage keys the Player by lesson id), so wait for a canvas other than the previous one.
  const previous = await page.$('#viewport-lesson-canvas canvas');
  await page.goto(`/classroom.html#/lesson/${id}`);
  await page.waitForFunction(
    (prev) => {
      const c = document.querySelector('#viewport-lesson-canvas canvas');
      return Boolean(c && c !== prev && c.dataset.models);
    },
    previous,
    BUILD
  );
  const canvas = page.locator('#viewport-lesson-canvas canvas');
  await expect(canvas).toHaveCount(1, BUILD);
  await expect(canvas).toHaveAttribute('data-models', /\w/, BUILD);
  return canvas;
}

test.beforeEach(({}, testInfo) => {
  if (testInfo.title.startsWith('stage 4')) return;
  test.slow();
});

test('every sand table draws the models of its own era and stays within the draw-call budget', async ({ page }) => {
  await login(page, 'teacher');
  for (const id of ALL_3D) {
    const canvas = await openTable(page, id);
    const models = (await canvas.getAttribute('data-models')).split(' ');
    expect(models.length, id).toBeGreaterThan(3);
    expect(Number(await canvas.getAttribute('data-draw-calls')), `${id} draw calls`).toBeLessThanOrEqual(160);
    if (PREMODERN.includes(id)) for (const m of MODERN_ONLY) expect(models, `${id} has no ${m}`).not.toContain(m);
    if (id === 'ngoc-hoi-ha-hoi-1789' || id === 'chi-lang-xuong-giang-1427') expect(models, id).toContain('elephant');
    if (id === 'rach-gam-xoai-mut-1785' || id === 'khang-chien-mong-nguyen-vuon-khong') expect(models, id).toContain('boat');
  }
});

test('wheel zoom redraws while paused, in perspective and in the top-down view', async ({ page }) => {
  await login(page, 'teacher');
  const canvas = await openTable(page, PILOT);
  await page.waitForTimeout(800);
  for (const preset of ['overview', 'top_down']) {
    await page.click(`[data-preset="${preset}"]`);
    await page.waitForTimeout(500);
    const before = await canvas.screenshot();
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(500);
    const after = await canvas.screenshot();
    expect(Buffer.compare(before, after), `${preset}: pixels changed after the wheel`).not.toBe(0);
  }
});

test('models grow with the camera distance so troops read in the overview, and are true size close up', async ({ page }) => {
  await login(page, 'teacher');
  const canvas = await openTable(page, PILOT);
  await page.waitForTimeout(800);
  await page.click('[data-preset="overview"]');
  await expect.poll(async () => Number(await canvas.getAttribute('data-unit-scale'))).toBeGreaterThan(1.5);
  await page.click('[data-preset="close_up"]');
  await expect.poll(async () => Number(await canvas.getAttribute('data-unit-scale')), { timeout: 6000 }).toBeLessThan(1.15);
  await page.click('[data-preset="first_person"]');
  await expect.poll(async () => Number(await canvas.getAttribute('data-unit-scale')), { timeout: 6000 }).toBeLessThan(1.15);
});

test('a camera preset picked during playback sticks when the timeline crosses a keyframe', async ({ page }) => {
  await login(page, 'teacher');
  await openTable(page, PILOT);
  await page.click('#btn-play-lesson');
  await page.waitForTimeout(500);
  await page.click('[data-preset="top_down"]');
  // The pilot's keyframes switch to follow_troops at 35 %; the user's pick must win.
  await page.locator('#timeline-slider-lesson').fill('40');
  await page.waitForTimeout(800);
  await expect(page.locator('[data-preset="top_down"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-preset="follow_troops"]')).toHaveAttribute('aria-pressed', 'false');
  // Rewinding to the start hands the camera back to the keyframes.
  await page.click('#btn-rewind-lesson');
  await page.locator('#timeline-slider-lesson').fill('50');
  await expect(page.locator('[data-preset="close_up"], [data-preset="follow_troops"]').first()).toBeVisible();
});

test('opening the (i) popover while playing does not freeze the table', async ({ page }) => {
  await login(page, 'teacher');
  const canvas = await openTable(page, PILOT);
  await page.click('#btn-play-lesson');
  await page.waitForTimeout(600);
  await page.click('[aria-label="Lưu ý về sa bàn mô phỏng"]');
  await expect(page.locator('.lesson-scene-popover')).toBeVisible();
  const readout = () => page.locator('#time-readout-lesson').textContent();
  const [t0, shot0] = [await readout(), await canvas.screenshot()];
  // software WebGL (CI) draws the full-frame table at 1-2 frames a second and a frame moves time by at most 50 ms: poll
  await expect.poll(readout, { timeout: 20_000 }).not.toBe(t0);
  expect(Buffer.compare(shot0, await canvas.screenshot())).not.toBe(0);
});
