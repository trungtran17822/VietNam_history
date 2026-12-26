// The adaptive loop: a question missed in a lesson points to its part of the lesson, comes back first in
// "Ôn luyện" once it is due (FSRS), and is asked again within the session when missed there.
const { test, expect } = require('@playwright/test');
const { login } = require('./helpers');

const BAI1 = 'bai-1-lien-xo';
const PROMPT = 'Chính sách cộng sản thời chiến được thực hiện chủ yếu nhằm mục đích gì?';
const RIGHT = 'Bảo đảm lương thực';
const WRONG = 'Thu hút đầu tư nước ngoài';

async function openQuickReview(page) {
  await page.goto('/#/review?tab=quick');
  await expect(page.locator('#view-quick-review')).toBeVisible();
}

test('a question missed in the lesson leads the quick review the next day', async ({ page }) => {
  await page.clock.install();
  await login(page, 'student');
  await page.goto(`/#/lesson/${BAI1}`);
  await page.click('[data-workspace-tab="questions"]');
  await page.locator('label.variable-option', { hasText: WRONG }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Chưa đúng' })).toBeVisible();
  // The wrong answer opens the part of the lesson it is about.
  const back = page.locator('[data-review-section="sec-1"]').first();
  await expect(back).toContainText('Xem lại: Giai đoạn 1');
  await back.click();
  await expect(page.locator('#lesson-chapter-list [data-chapter-index="0"]')).toHaveAttribute('aria-current', 'step');
  // A second pick after the feedback is not a recall: it must not turn the lapse into a success.
  await page.locator('label.variable-option', { hasText: RIGHT }).click();

  await page.clock.fastForward('25:00:00');
  await openQuickReview(page);
  const view = page.locator('#view-quick-review');
  const question = view.locator('h2', { hasText: PROMPT });
  await expect(question).toBeVisible({ timeout: 20000 });
  await expect(view.locator('[data-review-reason]')).toHaveText('Đến hạn ôn · Từng sai 1 lần');

  // The other questions come from this lesson or the Atlas, never from a lesson not studied yet; the missed one
  // is asked again after them.
  await view.getByRole('button', { name: WRONG }).click();
  await expect(view).toContainText('Cuối phiên em sẽ được hỏi lại câu này');
  for (let i = 0; i < 20; i++) {
    await view.getByRole('button', { name: /Câu tiếp theo/ }).click();
    const reason = await view.locator('[data-review-reason]').textContent();
    if (reason.includes('Hỏi lại')) break;
    expect(['Câu mới', 'Câu mới từ Atlas']).toContain(reason);
    await view.locator('[data-review-option]:enabled').first().click();
  }
  await expect(view.locator('[data-review-reason]')).toHaveText('Hỏi lại câu em vừa sai');
  await expect(question).toBeVisible();
});

test('a new student is only asked about the lesson offered to them, and a guess is taken at its word', async ({ page }) => {
  await login(page, 'student');
  await openQuickReview(page);
  const view = page.locator('#view-quick-review');
  await expect(view.locator('[data-review-reason]')).toHaveText(/^Câu mới/, { timeout: 20000 });
  // Answer until one is right, then say it was a guess.
  for (let i = 0; i < 20; i++) {
    await view.locator('[data-review-option]:enabled').first().click();
    if (await view.locator('[data-review-guessed]').isVisible()) break;
    await view.getByRole('button', { name: /Câu tiếp theo|Xem kết quả/ }).click();
  }
  await view.locator('[data-review-guessed]').click();
  await expect(view).toContainText('Đúng, nhưng em đoán');
  await expect(view.locator('[data-review-guessed]')).toHaveCount(0);
});
