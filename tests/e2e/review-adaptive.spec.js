// A question a student gets wrong in a lesson comes back first in "Ôn luyện" once it is due (FSRS).
const { test, expect } = require('@playwright/test');
const { login } = require('./helpers');

const BAI1 = 'bai-1-lien-xo';
const PROMPT = 'Chính sách cộng sản thời chiến được thực hiện chủ yếu nhằm mục đích gì?';

test('a question missed in the lesson leads the quick review the next day', async ({ page }) => {
  await page.clock.install();
  await login(page, 'student');
  await page.goto(`/#/lesson/${BAI1}`);
  await page.click('[data-workspace-tab="questions"]');
  await page.locator('label.variable-option', { hasText: 'Thu hút đầu tư nước ngoài' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Chưa đúng' })).toBeVisible();
  // A second pick after the feedback is not a recall: it must not turn the lapse into a success.
  await page.locator('label.variable-option', { hasText: 'Bảo đảm lương thực' }).click();

  await page.clock.fastForward('25:00:00');
  await page.goto('/#/review');
  await page.getByRole('tab', { name: /Ôn tập nhanh 5 phút/ }).click();
  await expect(page.locator('#view-quick-review h2', { hasText: PROMPT })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#view-quick-review')).toContainText('Từng sai 1 lần');
});
