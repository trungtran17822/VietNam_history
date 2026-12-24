const { test, expect } = require('@playwright/test');

test('public exhibition links to role-based classroom sign-in', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Việt Nam. Ngàn năm sử Việt' })).toBeVisible();
  await expect(page.locator('.ribbon-stage')).toBeVisible();
  await expect(page.locator('.global-notice-strip')).toHaveCount(0);
  await expect(page.locator('header .notice')).toHaveText('Nội dung minh họa, chưa được chuyên gia duyệt');

  await page.getByRole('link', { name: 'Bắt đầu hành trình' }).click();
  await expect(page).toHaveURL(/#nien-bieu$/);
  await expect(page.getByRole('tab')).toHaveCount(11);
  await page.getByRole('button', { name: 'Thời đại sau' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('Thời kỳ Bắc thuộc');

  if (page.viewportSize().width <= 800) await page.getByRole('button', { name: 'Mở menu' }).click();
  await page.getByRole('link', { name: 'Vào lớp học', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vào lớp học' })).toBeVisible();
  await page.getByRole('button', { name: /^Học sinh/ }).click();
  await expect(page).toHaveURL(/\/classroom\.html#\/student$/);
  // The page heading, not the login curtain's title: on low graphics (SwiftShader here) pages swap without a
  // view transition, so the curtain is still up when the page heading appears.
  await expect(page.getByRole('heading', { name: 'Bài học', level: 1 })).toBeVisible();
  await expect(page.locator('#cinematic-transition')).not.toHaveClass(/active/);
  await expect(page.getByRole('button', { name: 'Tài khoản học sinh' })).toBeVisible();
});

test('old atlas URL stays usable when opened from the homepage', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.hero-title')).toBeVisible();
  await page.evaluate(() => { location.hash = '/atlas?place=truong-sa'; });
  await expect(page.getByRole('heading', { name: 'Vào lớp học' })).toBeVisible();
  // The account form is folded under the one-tap buttons.
  await page.getByText('Đăng nhập bằng tài khoản').click();
  await page.getByRole('radio', { name: 'Học sinh', exact: true }).check();
  await page.getByRole('radio', { name: 'Giáo viên', exact: true }).check();
  await page.getByRole('button', { name: 'Điền tài khoản mẫu' }).click();
  await page.getByRole('button', { name: 'Đăng nhập với vai trò giáo viên' }).click();
  await expect(page).toHaveURL(/\/classroom\.html#\/atlas\?place=truong-sa$/);
});

test('ribbon hero lands in a grid whose cards open their era', async ({ page }) => {
  await page.goto('/');
  const track = page.locator('.ribbon-track');
  const distance = await track.evaluate(el => el.offsetHeight - el.querySelector('.ribbon-stage').clientHeight);
  await page.evaluate(y => window.scrollTo(0, y), distance);
  const grid = page.getByRole('navigation', { name: 'Mở một thời đại' });
  // without WebGL2 the hero falls back to its still grid, which is always clickable
  if (await page.locator('.ribbon-hero').getAttribute('data-mode') === 'motion') await expect(grid).toHaveAttribute('data-ready', '');
  await grid.getByRole('link', { name: /Nhà Trần/ }).click();
  await expect(page).toHaveURL(/#nien-bieu$/);
  await expect(page.getByRole('tab', { selected: true })).toContainText('Nhà Trần');
});

test('reduced motion shows the hero as a still page', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.ribbon-hero')).toHaveAttribute('data-mode', 'static');
  await expect(page.locator('.ribbon-gl')).toBeHidden();
  const grid = page.getByRole('navigation', { name: 'Mở một thời đại' });
  await expect(grid.getByRole('link')).toHaveCount(6);
  // the cards are the generals, each with the era it opens
  await expect(grid.getByRole('link', { name: 'Hai Bà Trưng, Bắc thuộc' })).toBeVisible();
});
