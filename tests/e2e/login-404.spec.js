// Sign-in page (heroes' photo reel, role in the URL) and the 404 pages (router notFound and Vercel's static 404.html).
const { test, expect } = require('@playwright/test');
const { login } = require('./helpers');

test('sign-in: heroes reel, credits, and the role kept in the URL', async ({ page }) => {
  await page.goto('/classroom.html#/?role=student');
  await expect(page.getByRole('heading', { name: 'Vào lớp học' })).toBeVisible();
  // a link that names a role opens the account form, on that role
  await expect(page.locator('details.lg-account')).toHaveAttribute('open', '');
  await expect(page.getByRole('radio', { name: 'Học sinh', exact: true })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Đăng nhập với vai trò học sinh' })).toBeVisible();

  // nine heroes, each once for assistive technology (the loop copy is hidden)
  const reel = page.getByRole('region', { name: 'Anh hùng thời kháng chiến chống Pháp, chống Mỹ' });
  await expect(reel.locator('figure.lg-card:not([aria-hidden])')).toHaveCount(9);
  await expect(reel.getByRole('img', { name: 'Đại tướng Võ Nguyên Giáp, năm 1957' })).toBeAttached();

  const pause = page.getByRole('button', { name: 'Dừng ảnh' });
  await pause.click();
  await expect(page.getByRole('button', { name: 'Chạy tiếp ảnh' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Nguồn ảnh và tư liệu' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nguồn ảnh và tư liệu' });
  await expect(dialog.getByRole('listitem')).toHaveCount(9);
  await expect(dialog.getByRole('link', { name: 'Trang ảnh gốc' }).first()).toHaveAttribute('href', /^https:\/\/commons\.wikimedia\.org\//);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // choosing the teacher role drops the parameter (teacher is the default)
  await page.getByRole('radio', { name: 'Giáo viên', exact: true }).check();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('button', { name: 'Đăng nhập với vai trò giáo viên' })).toBeVisible();
});

test('sign-in: an empty form says what is missing, in Vietnamese', async ({ page }) => {
  await page.goto('/classroom.html');
  // The account form is folded under the one-tap role buttons.
  await expect(page.locator('#btn-submit-login')).toBeHidden();
  await page.getByText('Đăng nhập bằng tài khoản').click();
  await page.locator('#btn-submit-login').click();
  await expect(page.getByRole('alert')).toHaveText('Nhập tên đăng nhập.');
  await expect(page.locator('#login-username')).toBeFocused();
  await page.locator('#login-username').fill('admin');
  await page.locator('#btn-submit-login').click();
  await expect(page.getByRole('alert')).toHaveText('Nhập mật khẩu.');
  await expect(page.locator('#login-password')).toBeFocused();
});

test('404: an unknown page offers the way back to sign-in', async ({ page }) => {
  await page.goto('/classroom.html#/khong-co-trang-nay');
  await expect(page.getByRole('heading', { name: 'Trang này chưa có trong sử sách.' })).toBeVisible();
  await expect(page.locator('.nf-sub code')).toHaveText('#/khong-co-trang-nay');
  await expect(page).toHaveTitle('Không tìm thấy trang · Chạm Sử');
  await page.getByRole('link', { name: 'Về trang đăng nhập' }).click();
  await expect(page.getByRole('heading', { name: 'Vào lớp học' })).toBeVisible();
});

test('404: a mistyped lesson link suggests the lesson that was meant', async ({ page }) => {
  await login(page, 'teacher');
  await page.evaluate(() => { location.hash = '/lesson/dien-bien'; });
  await expect(page.getByRole('heading', { name: 'Bài học này chưa có trong sử sách.' })).toBeVisible();
  const suggestions = page.getByRole('navigation', { name: 'Có phải bạn muốn mở:' });
  await suggestions.getByRole('link', { name: 'Chiến dịch lịch sử Điện Biên Phủ (1954)' }).click();
  await expect(page).toHaveURL(/#\/lesson\/dien-bien-phu-1954$/);
});

test('404: the static page Vercel serves for unknown paths', async ({ page }) => {
  await page.goto('/404.html');
  await expect(page.getByRole('heading', { name: 'Trang này chưa có trong sử sách.' })).toBeVisible();
  await expect(page.locator('#missing-path')).toHaveText('/404.html');
  await expect(page.getByText('Nội dung minh họa, chưa được chuyên gia duyệt')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Vào lớp học' })).toHaveAttribute('href', '/classroom.html');
});
