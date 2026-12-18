const { test, expect } = require('@playwright/test');
const { login, PILOT } = require('./helpers');

test('Ba vai trò chữ dùng phông cục bộ có dấu tiếng Việt', async ({ page }) => {
  await page.goto('/classroom.html#/fonttest');
  const samples = page.locator('#view-fonttest');
  await expect(samples.getByRole('listitem')).toHaveCount(7);
  await expect(samples).not.toContainText('chưa tải');
  for (const [role, font] of [['heading', 'Lora'], ['body', 'Be Vietnam Pro'], ['article', 'Source Serif 4']]) {
    await expect(samples.locator('p.font-' + role).first()).toHaveCSS('font-family', new RegExp(font));
  }
  const fonts = await page.evaluate(() => [...new Set(performance.getEntriesByType('resource')
    .filter(e => /\.woff/.test(e.name)).map(e => new URL(e.name).pathname))]);
  expect(fonts.length).toBeGreaterThanOrEqual(6);
  for (const path of fonts) expect(path).toMatch(/^\/fonts\/(lora|be-vietnam-pro|source-serif-4)-(latin|vietnamese)-\d+-normal\.woff2$/);
});

test('Thanh chính bám mép trên khi cuộn, mục lục bài học ở ngay bên dưới', async ({ page }) => {
  await login(page);
  const header = page.locator('#main-header');
  await page.evaluate(() => document.fonts.ready.then(() => window.scrollTo(0, 600)));
  await expect.poll(async () => (await header.boundingBox()).y).toBe(0);
  const before = await header.boundingBox();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await header.boundingBox()).toEqual(before);
  expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole('button', { name: 'Tuỳ chọn' }).click();
  await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await page.goto('/classroom.html#/lesson/' + PILOT);
  const nav = page.locator('.lesson-sticky-nav');
  await nav.waitFor();
  await page.evaluate(() => document.getElementById('section-knowledge-flow').scrollIntoView());
  await expect.poll(async () => (await nav.boundingBox()).y).toBeCloseTo(before.height, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Trợ lý giữ tiêu điểm, mở đúng chủ đề, tìm không dấu và chuyển tới công cụ ra đề', async ({ page }) => {
  await login(page);
  const launcher = page.getByRole('button', { name: 'Mở trợ lý giảng dạy' });
  const dialog = page.getByRole('dialog', { name: 'Trợ lý giảng dạy' });
  await launcher.click();
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(launcher).toBeFocused();
  await launcher.click();
  await dialog.getByRole('button', { name: 'Xoay sa bàn thế nào?' }).click();
  await expect(dialog.getByRole('log')).toContainText('360');
  await dialog.getByRole('button', { name: 'Xem trong Hướng dẫn' }).click();
  await expect(page).toHaveURL(/#\/guide#scene-orbit$/);
  await expect(page.locator('#scene-orbit')).toBeInViewport();
  await page.locator('#guide-search').fill('mo phien lop');
  await page.getByRole('navigation', { name: 'Mục lục hướng dẫn' }).getByRole('link', { name: /^Mở phiên lớp/ }).first().click();
  await expect(page).toHaveURL(/#\/guide#class-open$/);
  await expect(page.locator('#class-open')).toBeInViewport();
  await launcher.click();
  await dialog.getByRole('button', { name: 'Tạo đề kiểm tra' }).click();
  await dialog.getByRole('button', { name: 'Mở công cụ tạo đề' }).click();
  await expect(page.locator('#view-teacher-copilot h1')).toHaveText('Trợ lý soạn bài & ra đề');
  await page.getByRole('button', { name: 'Tạo đề kiểm tra', exact: true }).click();
  await page.getByRole('button', { name: 'Tạo đề', exact: true }).click();
  await expect(page.locator('.exam-print-sheet')).toContainText('Mã đề 101');
});

test('Học sinh không có trợ lý hoặc quyền mở hướng dẫn giáo viên', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/classroom.html#/guide');
  await expect(page).toHaveURL(/#\/student$/);
  await expect(page.locator('.teacher-assistant, #view-guide, #main-header a[href*="/guide"]')).toHaveCount(0);
});

test('Điều chỉnh góc sa bàn bằng nút và chuột, đặt lại và tắt tự xoay', async ({ page }) => {
  test.slow();
  await page.addInitScript(() => localStorage.setItem('ff_enableAdaptiveRender', '0'));
  await login(page);
  await page.goto('/classroom.html#/lesson/' + PILOT);
  const reset = page.locator('#btn-reset-view-lesson');
  await expect(reset).toBeDisabled({ timeout: 30000 });
  await page.locator('#btn-rotate-left-lesson').click();
  await expect(reset).toBeEnabled();
  await page.locator('#btn-rotate-right-lesson').click();
  await page.locator('#btn-zoom-in-lesson').click();
  const orbit = page.locator('#btn-orbit-lesson');
  await orbit.click();
  await expect(orbit).toHaveAttribute('aria-pressed', 'true');
  await reset.click();
  await expect(orbit).toHaveAttribute('aria-pressed', 'false');
  await expect(reset).toBeDisabled();
  const canvas = page.locator('#viewport-lesson-canvas canvas');
  await canvas.evaluate(el => el.dispatchEvent(new WheelEvent('wheel', { deltaY: -80, bubbles: true })));
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(reset).toBeDisabled();
  await canvas.evaluate(el => {
    for (const [type, clientX] of [['pointerdown', 70], ['pointermove', 130], ['pointerup', 130]]) {
      el.dispatchEvent(new PointerEvent(type, { pointerId: 1, buttons: 1, clientX, clientY: 100, bubbles: true }));
    }
  });
  await expect(reset).toBeEnabled();
  if (page.viewportSize().width === 360) {
    const bounds = await canvas.boundingBox();
    expect((await page.locator('.scene-tools').boundingBox()).y).toBeGreaterThanOrEqual(bounds.y + bounds.height - 1);
  }
});
