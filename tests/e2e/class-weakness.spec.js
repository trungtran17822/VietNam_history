// The teacher's "Nội dung lớp cần củng cố" card: students who joined a class session answer the lesson's
// questions; their first picks reach the API anonymously and the teacher's dashboard ranks the questions.
const { test, expect } = require('@playwright/test');
const { login, goToStage } = require('./helpers');

const LESSON = 'bai-1-lien-xo';

async function studentAnswers(browser, code, picks) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  await page.goto('/classroom.html');
  const form = page.getByRole('form', { name: 'Vào lớp bằng mã' });
  await form.getByRole('textbox').fill(code);
  await form.getByRole('button', { name: 'Vào lớp' }).click();
  await page.locator('#btn-skip-transition').click({ timeout: 2500 }).catch(() => {});
  await expect(page).toHaveURL(new RegExp(`#/lesson/${LESSON}/interactive\\?step=3$`));
  for (const option of picks) await page.click(`.variable-option:has(input[value="${option}"])`);
  // Answers wait 15 s before a send; leaving the page sends them at once (keepalive).
  const sent = page.waitForResponse((r) => r.url().includes(`/api/sessions/${code}/attempts/`) && r.request().method() === 'POST');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect((await sent).status()).toBe(200);
  await context.close();
}

test("the class's wrong answers reach the teacher's dashboard, worst question first", async ({ browser, page }) => {
  test.setTimeout(150_000);
  await login(page, 'teacher');
  await page.goto(`/#/lesson/${LESSON}/interactive`);
  await expect(page.locator('#view-lesson-detail')).toHaveClass(/active/);
  await goToStage(page, 3);
  await page.click('[data-class-open]');
  const code = await page.locator('[data-class-code]').getAttribute('data-class-code');
  expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);

  // q1: 2 of 3 wrong; q2: 1 of 3 wrong; q4: one answer only (below the 3 a question needs to be listed).
  await studentAnswers(browser, code, ['b1-q1-a', 'b1-q2-c']);
  await studentAnswers(browser, code, ['b1-q1-c', 'b1-q2-a']);
  await studentAnswers(browser, code, ['b1-q1-b', 'b1-q2-c', 'b1-q4-b']);

  await page.goto('/#/teacher');
  const card = page.getByRole('region', { name: 'Nội dung lớp cần củng cố' });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('7 lượt trả lời từ 3 máy học sinh ẩn danh');
  await expect(card).toContainText('1 phiên lớp gần đây');
  const items = card.locator('li');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('Sai 66.7% (2/3)');
  await expect(items.nth(0)).toContainText('Câu 1. Chính sách cộng sản thời chiến');
  await expect(items.nth(1)).toContainText('Sai 33.3% (1/3)');
  await items.nth(0).getByRole('link', { name: /Mở bài giảng/ }).click();
  await expect(page).toHaveURL(new RegExp(`#/lesson/${LESSON}$`));

  // Stage 1 of the next lesson asks the same questions again; the clicker drives the dialog, not the stages.
  await page.goto('/#/lesson/bai-2-chau-au-my/interactive');
  await page.locator('#btn-warm-up').click();
  const warmUp = page.getByRole('dialog', { name: 'Khởi động · Câu 1/2' });
  await expect(warmUp).toContainText('Chính sách cộng sản thời chiến');
  await expect(warmUp.locator('.warm-up-option')).toHaveCount(4);
  await expect(warmUp.locator('[data-correct]')).toHaveCount(0);
  await page.keyboard.press('PageDown');
  await expect(warmUp.locator('[data-correct]')).toHaveCount(1);
  await expect(warmUp).toContainText('2/3 lượt trả lời đầu tiên chưa đúng');
  await page.keyboard.press('PageDown');
  const second = page.getByRole('dialog', { name: 'Khởi động · Câu 2/2' });
  await expect(second.locator('[data-correct]')).toHaveCount(0);
  await second.getByRole('button', { name: 'Hiện đáp án' }).click();
  await second.getByRole('button', { name: 'Vào bài mới' }).click();
  await expect(second).toBeHidden();
  await expect(page.locator('.step-node.active')).toHaveAttribute('data-step', '1');

  // Never the questions of the lesson about to be taught, and never for a student.
  await page.goto(`/#/lesson/${LESSON}/interactive`);
  await expect(page.locator('#btn-start-6stages')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#btn-warm-up')).toHaveCount(0);
});

test('the curriculum page: programme by grade, textbooks by series, links to the app lessons', async ({ page }) => {
  await login(page, 'teacher');
  await page.getByRole('link', { name: /Chương trình & SGK/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Chương trình và sách giáo khoa Lịch sử' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lớp 9' })).toHaveAttribute('aria-pressed', 'true');
  const topic = page.locator('article', { hasText: 'THẾ GIỚI TỪ NĂM 1918 ĐẾN NĂM 1945' });
  await expect(topic).toContainText('Kết nối tri thức');
  await expect(topic.getByRole('link', { name: /Bài giảng:/ }).first()).toBeVisible();

  await page.getByLabel('Tìm chủ đề, yêu cầu cần đạt').fill('hoang sa');
  await page.getByRole('button', { name: 'Mọi lớp' }).click();
  await expect(page).toHaveURL(/grade=0/);
  await expect(page.getByRole('status').first()).toContainText('khớp với "hoang sa"');
  await expect(page.locator('#curriculum-results article').first()).toContainText('Hoàng Sa');

  await page.getByRole('tab', { name: 'Theo sách giáo khoa' }).click();
  await page.getByLabel('Tìm tên bài, tên chương').fill('');
  await page.getByRole('button', { name: 'Lớp 11' }).click();
  await page.getByRole('button', { name: 'Cánh diều' }).click();
  await expect(page).toHaveURL(/view=books/);
  const books = page.locator('#curriculum-results article');
  await expect(books).toHaveCount(2);
  await expect(books.first()).toContainText('Nguồn chính thức');
});
