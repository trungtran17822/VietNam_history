// Atlas Việt Nam (#/atlas): Đông Sơn Bronze Drum map with hotspots, collapsible search drawer,
// kind chips, URL state, lesson links both ways, AI caption, OSM credit, and no 3D/three.js.
const { test, expect } = require('@playwright/test');
const { login, PILOT } = require('./helpers');

const results = (page) => page.locator('#atlas-results [role="option"]');
const modal = (page) => page.getByRole('dialog');
const hot = (page, id) => page.locator(`.atlas-hot[data-id="${id}"]`);
const CAPTION = 'Ảnh minh hoạ do AI tạo, chưa kiểm duyệt: hình dạng lãnh thổ và vị trí công trình không theo tỉ lệ địa lý.';

async function ensureDrawerCollapsed(page) {
  const collapseBtn = page.getByRole('button', { name: 'Thu gọn bảng tra cứu' });
  const expandBtn = page.getByRole('button', { name: 'Mở rộng bảng tra cứu địa danh' });
  await collapseBtn.or(expandBtn).first().waitFor({ state: 'visible', timeout: 15_000 });
  if (await collapseBtn.isVisible()) {
    await collapseBtn.click();
    await expect(expandBtn).toBeVisible();
  }
}

async function ensureDrawerExpanded(page) {
  const input = page.locator('#atlas-q');
  const expandBtn = page.getByRole('button', { name: 'Mở rộng bảng tra cứu địa danh' });
  await input.or(expandBtn).first().waitFor({ state: 'visible', timeout: 15_000 });
  if (await expandBtn.isVisible()) {
    await expandBtn.click();
    await expect(input).toBeVisible();
  }
}

test('atlas: the illustration, hotspots, labels and no 3D', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ff_enableAtlasRelief', '0'));
  const errors = [], requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => requests.push(r.url()));
  await login(page, 'teacher');

  // The dashboard links to the atlas.
  await page.click('.atlas-card');
  await expect(page).toHaveURL(/#\/atlas$/);
  await expect(page.locator('#view-atlas')).toBeVisible();
  const illustration = page.getByRole('img', { name: 'Khối bản đồ nổi 3D Việt Nam đúc trong lòng mặt Trống Đồng Đông Sơn' });
  await expect(illustration).toBeVisible();

  // Mandatory labels: the OSM credit (ODbL) is shown permanently on the page, not only in the popover.
  await expect(page.locator('#view-atlas').getByText('Bản đồ © OpenStreetMap contributors, Natural Earth, SRTM')).toBeVisible();
  // The AI caption and content notice are in the info popover.
  await page.getByRole('button', { name: 'Thông tin bản đồ và bản quyền' }).click();
  await expect(page.locator('#view-atlas').getByText(CAPTION)).toBeVisible();
  await expect(page.locator('#view-atlas').getByText('Nội dung minh họa, chưa được chuyên gia duyệt.')).toBeVisible();

  // No 3D: no canvas, and three.js / the 3D terrain were never requested.
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(requests.filter((u) => /three|terrain\.png|scene/.test(u))).toEqual([]);

  // 17 hotspots (real buttons with the place's name); Hoàng Sa and Trường Sa are on the picture and in the list.
  // CS-06C: hotspots that would overlap at this size are drawn as one group marker; their own buttons stay in the
  // DOM (hidden), so the count is always 17 and every place stays reachable through search and links.
  await expect(page.locator('.atlas-hot[data-id]')).toHaveCount(17);
  await expect(hot(page, 'hoang-sa')).toHaveAccessibleName('Quần đảo Hoàng Sa');
  await expect(hot(page, 'truong-sa')).toHaveAccessibleName('Quần đảo Trường Sa');
  // A group marker opens the list of the places it stands for (on a phone the search drawer starts collapsed;
  // on desktop collapse it first so the map is unobstructed).
  const group = page.locator('.atlas-cluster').first();
  if (await group.count()) {
    await ensureDrawerCollapsed(page);
    await group.click();
    await expect(page.locator('.atlas-cluster-list [role="option"]').first()).toBeVisible();
    await group.click();
  }
  await ensureDrawerExpanded(page); // the list below needs the drawer open on both desktop and mobile
  // The list scrolls (on a phone the drawer is short): the archipelagos are in it, not necessarily on screen.
  await expect(results(page).filter({ hasText: 'Quần đảo Hoàng Sa' })).toHaveCount(1);
  await expect(results(page).filter({ hasText: 'Quần đảo Trường Sa' })).toHaveCount(1);

  expect(errors).toEqual([]);
});

test('atlas: a hotspot opens its detail modal', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ff_enableAtlasRelief', '0'));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, 'teacher');
  await page.goto('/#/atlas');

  // Collapse the floating search drawer if open so hotspots are uncovered on both desktop and 360px phone.
  await ensureDrawerCollapsed(page);
  // CS-06C: on a small screen Hồ Hoàn Kiếm may sit under a group marker; its own hotspot is still in the DOM.
  await hot(page, 'ho-hoan-kiem').evaluate((el) => el.click()); // a grouped hotspot is not drawn: click it in the DOM
  await expect(page).toHaveURL(/place=ho-hoan-kiem/);
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Hồ Hoàn Kiếm');
  await expect(hot(page, 'ho-hoan-kiem')).toHaveAttribute('aria-current', 'true');

  // Close the detail modal.
  await modal(page).getByRole('button', { name: 'Đóng' }).click();
  await expect(modal(page)).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('atlas: any id opens a modal; unknown id does not crash', async ({ page }) => {
  await login(page, 'teacher');
  await page.goto('/#/atlas?place=ha-noi');
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Hà Nội');
  await expect(page.locator('.aw-pin[data-id="ha-noi"]')).toHaveAttribute('aria-current', 'location');

  await page.goto('/#/atlas?place=ngoc-hoi');
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Đồn Ngọc Hồi');

  await page.goto('/#/atlas?place=truong-sa');
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Quần đảo Trường Sa');
  await expect(page.locator('.aw-arch[data-id="truong-sa"]')).toHaveAttribute('aria-current', 'location');

  await page.goto('/#/atlas?place=khong-co-id');
  await expect(page.locator('#view-atlas')).toBeVisible();
  await expect(modal(page)).toHaveCount(0);
});

test('atlas relief: both archipelagos are on the map before the browser draws a frame', async ({ page }) => {
  await login(page, 'teacher');
  // A slow device can take seconds to draw the first frame, and ResizeObserver only reports with one. Here it never
  // reports: the map must still know its size and place its pins.
  await page.addInitScript(() => {
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  });
  await page.goto('/#/atlas?place=truong-sa');
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Quần đảo Trường Sa');
  await expect(page.locator('.aw-arch[data-id="hoang-sa"]')).toBeVisible();
  await expect(page.locator('.aw-arch[data-id="truong-sa"]')).toHaveAttribute('aria-current', 'location');
});

test('atlas: a shared link opens its place after signing in', async ({ page }) => {
  await page.goto('/#/atlas?place=truong-sa');
  await page.locator('#btn-quick-teacher').click();
  // A fast device can finish the transition before Playwright clicks Skip.
  await page.locator('#btn-skip-transition').click({ timeout: 2500 }).catch(() => {});
  await expect(page).toHaveURL(/#\/atlas\?place=truong-sa$/);
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Quần đảo Trường Sa');
});

test('atlas: search and chips filter the list and light the hotspots; URL state round-trips', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ff_enableAtlasRelief', '0'));
  await login(page, 'teacher');
  await page.goto('/#/atlas');
  await ensureDrawerExpanded(page);

  const input = page.locator('#atlas-q');
  await input.fill('ha hoi');
  await expect(results(page).first()).toContainText('Đồn Hạ Hồi');
  await expect(page).toHaveURL(/q=ha(\+|%20)hoi/);

  // The search lights the matching hotspot and dims the others.
  await input.fill('ho hoan');
  await expect(results(page).first()).toContainText('Hồ Hoàn Kiếm');
  await expect(hot(page, 'ho-hoan-kiem')).toHaveClass(/match/);
  await expect(hot(page, 'mui-ne')).toHaveClass(/dim/);

  // With diacritics, then pick from results.
  await input.fill('Điện Biên Phủ');
  await expect(results(page).first()).toContainText('Điện Biên Phủ');
  await results(page).first().click();
  await expect(page).toHaveURL(/place=dien-bien-phu/);
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Chiến trường Điện Biên Phủ');
  await expect(modal(page).locator('.atlas-lessons a', { hasText: /Điện Biên Phủ/ }).first()).toBeVisible();

  // Close modal, then test kind chips.
  await modal(page).getByRole('button', { name: 'Đóng' }).click();
  await ensureDrawerExpanded(page);
  await input.fill('');
  await page.locator('[aria-label="Lọc theo loại địa danh"] button', { hasText: 'Di sản UNESCO' }).click();
  await expect(page).toHaveURL(/kind=unesco/);
  await expect(hot(page, 'vinh-ha-long')).toHaveClass(/match/);
  await expect(hot(page, 'hoang-sa')).toHaveClass(/dim/);
  await page.locator('[aria-label="Lọc theo loại địa danh"] button', { hasText: 'Chiến trường' }).click();
  await results(page).filter({ hasText: 'Đồn Ngọc Hồi' }).click();
  await expect(page).toHaveURL(/place=ngoc-hoi/);

  // URL state round-trips through a reload.
  const url = page.url();
  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Đồn Ngọc Hồi');
  await modal(page).getByRole('button', { name: 'Đóng' }).click();
  await ensureDrawerExpanded(page);
  await expect(page.locator('[aria-label="Lọc theo loại địa danh"] button', { hasText: 'Chiến trường' })).toHaveAttribute('aria-pressed', 'true');
});

test('atlas: lesson chips link to the atlas and back', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, 'teacher');
  await page.goto('/#/atlas?place=ngoc-hoi');
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Đồn Ngọc Hồi');
  await modal(page).locator('.atlas-lessons a', { hasText: 'Ngọc Hồi' }).click();
  await expect(page).toHaveURL(new RegExp(`#/lesson/${PILOT}$`));
  const chip = page.locator('.lesson-atlas-places a', { hasText: 'Đồn Ngọc Hồi' });
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(page).toHaveURL(/#\/atlas\?place=ngoc-hoi$/);
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Đồn Ngọc Hồi');

  await page.goto('/#/atlas?place=dien-bien');
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Điện Biên');
  await expect(modal(page).locator('.atlas-lessons a', { hasText: /Điện Biên Phủ/ }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('atlas: a student only sees lessons that are published to students', async ({ page }) => {
  await login(page, 'student');
  await page.click('.atlas-card');
  await expect(page).toHaveURL(/#\/atlas$/);
  await page.goto('/#/atlas?place=ngoc-hoi');
  await expect(modal(page).locator('.atlas-lessons a')).toHaveCount(1);
  await page.goto('/#/atlas?place=chi-lang');
  await expect(modal(page).locator('#atlas-modal-title')).toContainText('Chi Lăng');
  await expect(modal(page).locator('.atlas-lessons a')).toHaveCount(0);
});

test('atlas: the picture stays in view and no page scrolls sideways', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ff_enableAtlasRelief', '0'));
  await login(page, 'teacher');
  await page.goto('/#/atlas');
  await expect(page.locator('.atlas-picture')).toBeVisible();
  const box = await page.locator('.atlas-picture').boundingBox();
  const vw = page.viewportSize().width;
  expect(box.width).toBeGreaterThan(150);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// CS-06A: photos are local (public/atlas/photos), so the modal shows them with no network at all.
test('atlas: a place photo is local, credited, and shows with the network blocked', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, 'teacher');
  // Everything outside the app's own origin is refused: Wikimedia must not be needed.
  await page.route('**/*', (route) => (route.request().url().startsWith('http://localhost:') ? route.continue() : route.abort()));
  await page.goto('/#/atlas?place=co-loa');
  const dialog = modal(page);
  await expect(dialog.locator('#atlas-modal-title')).toHaveText('Thành Cổ Loa');
  const photo = dialog.locator('section[aria-label="Thư viện ảnh chụp thực tế"] img').first();
  await expect(photo).toBeVisible();
  await expect(photo).toHaveAttribute('src', /atlas\/photos\/co-loa\/\d+\.webp$/);
  // The credit (author and licence) is part of the licence.
  await expect(dialog.getByText(/Ảnh: .+ · .+ ·/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('atlas relief: full map and both archipelagos fit the viewport, including on phones', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await login(page, 'teacher');
  await page.goto('/#/atlas');
  const map = page.locator('.aw-land');
  await expect(map).toBeVisible();
  await expect(map.locator('img')).toHaveCount(2);
  await expect(page.locator('.aw-credit')).toBeInViewport();
  await expect.poll(() => map.locator('img').evaluateAll(imgs => imgs.every(img => img.naturalWidth > 0))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const labels = [];
  for (const name of ['Quần đảo Hoàng Sa', 'Quần đảo Trường Sa']) {
    const button = page.getByRole('button', { name, exact: true }).first();
    await expect(button).toBeInViewport();
    await expect(button.locator('span')).toHaveText(name);
    labels.push(await button.locator('span').boundingBox());
  }
  expect(labels[0].y + labels[0].height).toBeLessThan(labels[1].y);
  const box = await map.boundingBox();
  await page.getByRole('button', { name: 'Phóng to bản đồ' }).click();
  await expect.poll(async () => (await map.boundingBox()).width).toBeGreaterThan(box.width);
  await page.getByRole('button', { name: 'Về toàn cảnh' }).click();
  await expect.poll(async () => (await map.boundingBox()).width).toBeCloseTo(box.width, 0);
  await page.getByRole('button', { name: 'Ranh giới tỉnh' }).click();
  await expect(map.locator('img')).toHaveCount(1);
  await page.locator('.aw-arch[data-id="truong-sa"]').click();
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Quần đảo Trường Sa');
  await expect(page.locator('.aw-arch[data-id="truong-sa"]')).toHaveAttribute('aria-current', 'location');
  await page.keyboard.press('Escape');
  await expect(modal(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Thông tin bản đồ và bản quyền' }).click();
  await expect(modal(page)).toContainText('© OpenStreetMap contributors');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('atlas relief: search, keyboard, filters, links and inline details', async ({ page }) => {
  await login(page, 'teacher');
  await page.goto('/#/atlas');
  const input = page.locator('#atlas-q');
  await input.fill('ngoc hoi');
  await expect(results(page).first()).toContainText('Đồn Ngọc Hồi');
  await input.press('Enter');
  await expect(page).toHaveURL(/place=ngoc-hoi/);
  await expect(modal(page).locator('.atlas-lessons a').first()).toBeVisible();
  await expect(page.locator('.aw-pin[data-id="ngoc-hoi"]')).toBeInViewport();
  await page.getByRole('button', { name: 'Danh sách', exact:true }).click();
  await input.fill('');
  await page.getByRole('button', { name:'Mọi loại hình' }).click();
  await page.getByRole('button', { name:'Di sản UNESCO', exact:true }).click();
  await page.getByRole('button', {name:'Xong'}).click();
  await expect(page).toHaveURL(/kind=unesco/);
  await expect(results(page).first()).toContainText('Di sản UNESCO');
  await page.getByRole('combobox', { name:'Lọc theo vùng địa lý' }).selectOption('islands');
  await expect(results(page)).toHaveCount(2);
  await results(page).first().click();
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Quần đảo Hoàng Sa');
  await page.getByRole('button', { name:'Địa danh tiếp theo' }).click();
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Quần đảo Trường Sa');
  await page.reload();
  await expect(modal(page).locator('#atlas-modal-title')).toHaveText('Quần đảo Trường Sa');
  await page.getByRole('button', { name: 'Danh sách', exact: true }).click();
  await expect(results(page)).toHaveCount(2);
});
