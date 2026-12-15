// FR-019: the lesson runs with the class server unreachable.
// US5: an auto-draft created from teacher material validates HTTPS URLs and locks Publish until blockers are resolved.
const { test, expect } = require('@playwright/test');
const { login, openLoop, goToStage } = require('./helpers');

test('FR-019: class server down, every stage still works and the teacher is told plainly', async ({ page }) => {
  await page.route('http://localhost:8787/**', (route) => route.abort('connectionrefused'));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, 'teacher');
  await openLoop(page);
  await goToStage(page, 3);
  await page.click('[data-class-open]');
  await expect(page.locator('#class-panel .class-panel-status')).toHaveText(
    'Chưa kết nối được máy chủ lớp học; bài học vẫn chạy bình thường trên máy này.'
  );
  await page.click('#btn-run-simulation');
  await expect(page.locator('#screen-sim-custom')).toBeVisible();
  await goToStage(page, 5);
  await expect(page.locator('#comp-cust-score')).not.toContainText('--');
  await goToStage(page, 6);
  await expect(page.locator('#explanation-points-list > *')).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('US5: unified auto-draft validates HTTPS source URL, locks publish on missing source blocker, and unlocks once fixed', async ({ page }) => {
  await login(page, 'teacher');
  // Unified single create button opens 3-step Auto-Draft flow.
  await page.click('#btn-create-lesson');
  await expect(page.locator('#view-auto-draft-intake')).toHaveClass(/active/);
  await page.click('[data-intake-mode="from_material"]');

  await page.fill('#intake-material-title', 'Chuyên đề nghiên cứu tư liệu địa phương');
  await page.fill('#intake-material-text', '1. Bối cảnh ban đầu\nGhi chú tư liệu địa phương để biên tập thành lời dẫn.\n2. Ý nghĩa giáo dục\nTổng kết bài học cho học sinh.');
  await page.fill('#intake-material-url', 'http://example.com/sach');
  await page.click('#btn-auto-generate-draft');
  await expect(page.locator('#auto-draft-intake-error')).toContainText('https://');

  // Clear invalid URL and leave source blank -> generates draft with missing-source blocker
  await page.fill('#intake-material-url', '');
  await page.click('#btn-auto-generate-draft');
  await expect(page.locator('#view-teacher-editor')).toHaveClass(/active/);
  await expect(page.locator('#verification-gate-panel')).toBeVisible();
  await expect(page.locator('#btn-editor-publish')).toBeDisabled();

  // Fix stage sources via Quick Fix -> Publish button unlocks and opens confirm modal
  await page.locator('#verification-gate-panel button', { hasText: 'Sửa nhanh' }).first().click();
  await page.getByLabel('Nguồn tư liệu (Sách / SGK / Giáo án) *').fill('Tư liệu Lịch sử địa phương · NXB Giáo dục');
  await page.locator('#review-card-stages button', { hasText: 'Sửa' }).nth(1).click();
  await page.getByLabel('Nguồn tư liệu (Sách / SGK / Giáo án) *').fill('Tư liệu Lịch sử địa phương · NXB Giáo dục');

  await expect(page.locator('#btn-editor-publish')).toBeEnabled();
  await page.click('#btn-editor-publish');
  await expect(page.locator('#modal-confirm-publish')).toHaveClass(/active/);
});
