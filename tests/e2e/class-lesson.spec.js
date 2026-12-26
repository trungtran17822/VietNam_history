// The teacher's own version of a lesson reaches the class with the code; plus the teacher code and "Báo lỗi, góp ý".
const { test, expect } = require('@playwright/test');
const { login, goToStage } = require('./helpers');

// A timeline lesson: no WebGL, so three pages stay fast.
const LESSON = 'bai-1-lien-xo';
const NEW_QUESTION = 'Câu hỏi thầy cô vừa sửa cho lớp?';

/** Edits the stored lesson the way the editor saves it, then opens step 3. */
async function editLesson(page, change, id = LESSON) {
  await page.evaluate(([lessonId, patch]) => {
    const key = 'history_sim_lessons_db_v2';
    const all = JSON.parse(localStorage.getItem(key));
    const lesson = all.find((l) => l.id === lessonId);
    if (patch.newId) all.push(Object.assign(structuredClone(lesson), { id: patch.newId, title: patch.title, status: 'Nháp' }));
    else if (patch.question) lesson.questions[0].text = patch.question;
    if (patch.narration) lesson.sections[0].narration += patch.narration;
    if (patch.notes) lesson.privateNotes = patch.notes;
    localStorage.setItem(key, JSON.stringify(all));
  }, [id, change]);
  await page.goto(`/#/lesson/${change.newId ?? id}/interactive`);
  await page.reload();
  await expect(page.locator('#view-lesson-detail')).toHaveClass(/active/);
  await goToStage(page, 3);
}

async function openClass(page) {
  await page.click('[data-class-open]');
  const code = page.locator('[data-class-code]');
  await expect(code).toBeVisible();
  return code.getAttribute('data-class-code');
}

async function newStudent(browser, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  return { context, page };
}

async function joinFromLogin(page, code) {
  await page.goto('/classroom.html');
  const form = page.getByRole('form', { name: 'Vào lớp bằng mã' });
  await form.getByRole('textbox').fill(code);
  await form.getByRole('button', { name: 'Vào lớp' }).click();
  await page.locator('#btn-skip-transition').click({ timeout: 2500 }).catch(() => {});
}

test('an edited lesson reaches the class, a later edit is offered again, and the student can go back', async ({ browser, page, viewport }) => {
  test.setTimeout(120_000);
  await login(page, 'teacher');
  await editLesson(page, { question: NEW_QUESTION, notes: 'Ghi chú riêng của cô' });
  const code = await openClass(page);
  await expect(page.locator('[data-class-delivery="sent"]')).toBeVisible();

  const student = await newStudent(browser, viewport);
  const downloaded = student.page.waitForResponse((r) => r.url().endsWith(`/api/sessions/${code}/lesson`));
  await joinFromLogin(student.page, code);
  expect(await (await downloaded).text()).not.toContain('Ghi chú riêng của cô');
  await expect(student.page).toHaveURL(new RegExp(`#/lesson/${LESSON}/interactive\\?step=3$`));
  await expect(student.page.getByText(NEW_QUESTION)).toBeVisible();
  await expect(student.page.locator('[data-class-version]')).toContainText('chưa được chuyên gia duyệt');
  const overflow = await student.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // The teacher edits again: the panel says the class is behind and sends the new version.
  await editLesson(page, { question: 'Câu hỏi bản thứ hai?' });
  await expect(page.locator('[data-class-delivery="stale"]')).toContainText('bản cũ');
  await page.click('[data-class-send]');
  await expect(page.locator('[data-class-delivery="sent"]')).toBeVisible();

  // Inside the lesson, joining again swaps the version on the same step.
  await student.page.click('[data-class-leave]');
  await student.page.fill('#class-join-code', code);
  await student.page.locator('.class-join-form').getByRole('button', { name: 'Vào lớp' }).click();
  await expect(student.page.getByText('Câu hỏi bản thứ hai?')).toBeVisible();

  student.page.on('dialog', (d) => d.accept());
  await student.page.click('[data-class-version-drop]');
  await expect(student.page.locator('[data-class-version]')).toHaveCount(0);
  await expect(student.page.getByText('Câu hỏi bản thứ hai?')).toHaveCount(0);
  await student.context.close();
});

test('a lesson only the teacher has opens for a student with the code and stays in their list', async ({ browser, page, viewport }) => {
  await login(page, 'teacher');
  await editLesson(page, { newId: 'lesson-cua-co-lan', title: 'Bài cô tự soạn' });
  const code = await openClass(page);
  const student = await newStudent(browser, viewport);
  await joinFromLogin(student.page, code);
  await expect(student.page).toHaveURL(/#\/lesson\/lesson-cua-co-lan\/interactive\?step=3$/);
  await student.page.goto('/#/student');
  await expect(student.page.getByText('Bài cô tự soạn').first()).toBeVisible();
  await student.context.close();
});

test('a lesson the publishing gate refuses does not open a session, and says why', async ({ page }) => {
  await login(page, 'teacher');
  await editLesson(page, { narration: ' Quần đảo Hoang Sa.' });
  await page.click('[data-class-open]');
  await expect(page.locator('[data-class-blocked]')).toContainText('Hoàng Sa');
  await expect(page.locator('[data-class-code]')).toHaveCount(0);
});

test('a locked site asks for the teacher code, and forgets it when the teacher signs out', async ({ page }) => {
  await page.route('**/api/teacher/lock', (route) => route.fulfill({ json: { locked: true } }));
  await page.route('**/api/teacher/unlock', (route) => {
    const ok = route.request().postDataJSON().code === 'K7M2QXAB';
    return route.fulfill(ok ? { json: { ok: true } } : { status: 403, json: { error: 'teacher_code', message: 'Mã giáo viên không đúng hoặc đã đổi.' } });
  });
  await page.goto('/classroom.html');
  await page.click('#btn-quick-teacher');
  await page.fill('#teacher-code', 'SAIMAROI');
  await page.getByRole('button', { name: 'Vào vai Giáo viên' }).click();
  await expect(page.locator('#teacher-code-error')).toContainText('không đúng');
  await expect(page).not.toHaveURL(/#\/teacher/);
  await page.fill('#teacher-code', 'K7M2QXAB');
  await page.getByRole('button', { name: 'Vào vai Giáo viên' }).click();
  await page.locator('#btn-skip-transition').click({ timeout: 2500 }).catch(() => {});
  await expect(page).toHaveURL(/#\/teacher$/);

  await page.click('.classroom-user');
  await page.click('#btn-logout');
  await page.click('#btn-quick-teacher');
  await expect(page.locator('#teacher-code')).toBeVisible();
  await page.keyboard.press('Escape');
  // Students are never asked.
  await page.click('#btn-quick-student');
  await expect(page).toHaveURL(/#\/student$/);
});

test('feedback: a student only picks a kind; a teacher can add a sentence without contact details', async ({ page }) => {
  await login(page, 'student');
  await page.goto(`/#/lesson/${LESSON}`);
  await page.click('.classroom-user');
  await page.click('#btn-menu-feedback');
  const dialog = page.locator('#modal-feedback');
  await expect(dialog.getByRole('radio').first()).toBeVisible();
  await expect(dialog.locator('textarea')).toHaveCount(0);
  await expect(dialog.locator('[data-feedback-detail]')).toContainText(`/lesson/${LESSON}`);
  await dialog.getByText('Khó hiểu').click();
  const sent = page.waitForResponse((r) => r.url().endsWith('/api/feedback'));
  await dialog.getByRole('button', { name: 'Gửi', exact: true }).click();
  expect((await sent).status()).toBe(201);
  await expect(dialog.locator('[data-feedback-sent]')).toBeVisible();
  await dialog.locator('[data-feedback-sent]').getByRole('button', { name: 'Đóng' }).click();

  await page.click('.classroom-user');
  await page.click('#btn-logout');
  await login(page, 'teacher');
  await page.click('#btn-feedback');
  await dialog.getByText('Sai kiến thức').click();
  await dialog.locator('textarea').fill('Gọi tôi số 0912 345 678');
  await dialog.getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Bỏ email và số điện thoại');
  await dialog.locator('textarea').fill('Đoạn 2 ghi sai năm.');
  await dialog.getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(dialog.locator('[data-feedback-sent]')).toBeVisible();
});

test('a screen that crashes says so in Vietnamese and offers to report it', async ({ page }) => {
  await login(page, 'teacher');
  await page.evaluate((id) => {
    const key = 'history_sim_lessons_db_v2';
    const all = JSON.parse(localStorage.getItem(key));
    all.find((l) => l.id === id).questions = null;
    localStorage.setItem(key, JSON.stringify(all));
  }, LESSON);
  await page.goto(`/#/lesson/${LESSON}`);
  await expect(page.locator('#view-error')).toContainText('Trang này đang gặp lỗi');
  await page.getByRole('button', { name: 'Báo lỗi này' }).click();
  await expect(page.locator('[data-feedback-detail]')).toContainText('TypeError');
});
