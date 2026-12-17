// FR-019: the lesson runs with the class server unreachable.
// US5 + Pre-Creation Gate: material mode accepts ONLY PDF/Word/Links (no free-text paste),
// blocks creation until pre-creation verification passes, rejects unverified/distorted content
// with a mandatory alertdialog popup that exits back to /teacher without saving any draft,
// and unlocks Create once state-approved verification succeeds.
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

test('US5: pre-creation verification gate locks create button, rejects unverified link with exit popup, and unlocks verified SGK creation', async ({ page }) => {
  await login(page, 'teacher');
  await page.click('#btn-create-lesson');
  await expect(page.locator('#view-auto-draft-intake')).toHaveClass(/active/);

  // Create button is locked by default until verified
  await expect(page.locator('#btn-auto-generate-draft')).toBeDisabled();

  // Switch to Material mode: no free-text paste textarea exists; only File (.pdf/.docx/.doc) & Link tabs
  await page.click('[data-intake-mode="from_material"]');
  await expect(page.locator('#intake-material-text')).toHaveCount(0);
  await page.click('#tab-material-link');
  await page.fill('#intake-material-link-url', 'https://example.org/unverified-doc');
  await expect(page.locator('#btn-auto-generate-draft')).toBeDisabled();

  // Run verification on unreachable/unverifiable link -> triggers mandatory alertdialog popup & exits to /teacher
  await page.click('#btn-verify-pre-creation');
  await expect(page.locator('#modal-pre-creation-rejected [role="alertdialog"]')).toBeVisible();
  await expect(page.locator('#pre-creation-reject-title')).toHaveText(
    'Nội dung lịch sử chưa được kiểm chứng chính xác để có thể tạo bài giảng'
  );
  await page.click('#btn-reject-exit-lesson');
  await expect(page.locator('#view-teacher-dashboard')).toHaveClass(/active/);

  // Re-enter creator with valid SGK lesson -> verify unlocks Create -> creates draft in Review workspace
  await page.click('#btn-create-lesson');
  await expect(page.locator('#view-auto-draft-intake')).toHaveClass(/active/);
  await expect(page.locator('#btn-auto-generate-draft')).toBeDisabled();
  await page.click('#btn-verify-pre-creation');
  await expect(page.locator('#btn-auto-generate-draft')).toBeEnabled();
  await page.click('#btn-auto-generate-draft');
  await expect(page.locator('#view-teacher-editor')).toHaveClass(/active/);
  await expect(page.locator('#verification-gate-panel')).toBeVisible();
});
