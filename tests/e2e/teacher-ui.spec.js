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
  // The page's tab, not the assistant's quick action: without a view transition (low graphics) the closing
  // assistant panel is still in the DOM for its exit animation.
  await page.locator('#view-teacher-copilot').getByRole('button', { name: 'Tạo đề kiểm tra', exact: true }).click();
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

test('Trợ lý mở bằng Ctrl+/, chọn lệnh bằng bàn phím và lưu phản hồi trên máy', async ({ page }) => {
  await login(page);
  const launcher = page.getByRole('button', { name: 'Mở trợ lý giảng dạy' });
  const dialog = page.getByRole('dialog', { name: 'Trợ lý giảng dạy' });
  const input = dialog.getByRole('textbox');
  const commands = dialog.getByRole('listbox', { name: 'Lệnh nhanh' });
  const log = dialog.getByRole('log');
  const helpful = dialog.getByRole('button', { name: 'Hữu ích' });

  await launcher.focus();
  await page.keyboard.press('Control+/');
  await expect(input).toBeFocused();
  await page.keyboard.type('/');
  await expect(commands).toBeVisible();
  await expect(dialog.getByRole('combobox')).toBeFocused();
  await expect(commands.getByRole('option', { selected: true })).toContainText('/vitri');
  await page.keyboard.press('Escape');
  await expect(commands).toBeHidden();
  await expect(input).toBeFocused();
  await input.fill('');
  await page.keyboard.type('/');
  await page.keyboard.press('ArrowDown');
  await expect(commands.getByRole('option', { selected: true })).toContainText('/de');
  await page.keyboard.press('Enter');
  await expect(commands).toBeHidden();
  await expect(log.getByRole('button', { name: 'Mở công cụ tạo đề' })).toBeVisible();
  await expect(log).toHaveAttribute('aria-busy', 'false');
  await expect(log.getByRole('button', { name: 'Sao chép' })).toBeVisible();
  await expect(log.getByRole('button', { name: 'Đọc to' })).toHaveCount(0); // the assistant has no voice
  await expect(log.getByRole('button', { name: 'Chưa đúng' })).toBeVisible();
  await helpful.click();
  await expect(helpful).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Control+/');
  await expect(launcher).toBeFocused();
  await launcher.click();
  await expect(log).toContainText('Tạo đề kiểm tra');
  await page.reload();
  await launcher.click();
  await expect(log).toContainText('Tạo đề kiểm tra');
  await expect(helpful).toHaveAttribute('aria-pressed', 'true');

  await input.fill('/xoa');
  await expect(commands.getByRole('option', { selected: true })).toContainText('Xóa cuộc trò chuyện');
  await page.keyboard.press('Enter');
  await expect(log).toContainText('Chào thầy/cô');
  await expect(log).not.toContainText('Tạo đề kiểm tra');
  await page.reload();
  await launcher.click();
  await expect(log).toContainText('Chào thầy/cô');
  await expect(helpful).toHaveCount(0);
});

test('Trợ lý vừa khung nhìn ở cả hai cỡ, kể cả khi có lệnh và câu hỏi dài', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page);
  await page.getByRole('button', { name: 'Mở trợ lý giảng dạy' }).click();
  const dialog = page.getByRole('dialog', { name: 'Trợ lý giảng dạy' });
  const input = dialog.getByRole('textbox');
  const fits = async () => {
    await expect(dialog).toBeInViewport({ ratio: 0.99 });
    expect(await dialog.evaluate(el => {
      const areas = [document.documentElement, el, el.querySelector('.assistant-history'), el.querySelector('form')];
      return areas.every(area => area.scrollWidth <= area.clientWidth);
    })).toBe(true);
    if (page.viewportSize().width === 360) {
      expect(await dialog.locator('button').evaluateAll(buttons => buttons.every(button => {
        const rect = button.getBoundingClientRect();
        return rect.width >= 44 && rect.height >= 44;
      }))).toBe(true);
    }
  };
  await fits();
  await input.fill('/');
  await expect(dialog.getByRole('listbox')).toBeVisible();
  await fits();
  await page.keyboard.press('Escape');
  await input.fill('ư'.repeat(500));
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Sao chép' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Bỏ qua' })).toHaveCount(0);
  await fits();
  await dialog.getByRole('button', { name: 'Mở rộng' }).click();
  await expect(dialog.getByRole('button', { name: 'Thu nhỏ' })).toBeVisible();
  await fits();
});

test('Micrô cần xác nhận mỗi lần bật và chỉ điền câu hỏi, không tự gửi', async ({ page }) => {
  await page.addInitScript(() => {
    // No hardware, permissions or speech service needed for this flow.
    window.SpeechRecognition = class {
      start() {
        window.micStarts = (window.micStarts ?? 0) + 1;
        window.micLanguage = this.lang;
        this.onstart();
      }
      stop() {
        this.onresult({ results: [[{ transcript: 'Mở Atlas' }]] });
        this.onend();
      }
      abort() { this.onend(); }
    };
  });
  await login(page);
  await page.goto('/classroom.html#/guide');
  await page.locator('#guide-search').focus();
  await page.keyboard.press('Control+/');
  const dialog = page.getByRole('dialog', { name: 'Trợ lý giảng dạy' });
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Mở trợ lý giảng dạy' }).click();
  const warning = dialog.getByText('Trình duyệt có thể gửi âm thanh tới dịch vụ nhận giọng nói của nhà cung cấp');
  const microphone = dialog.getByRole('button', { name: 'Nhập bằng giọng nói' });
  await microphone.click();
  await expect(warning).toBeVisible();
  expect(await page.evaluate(() => window.micStarts ?? 0)).toBe(0);
  await dialog.getByRole('button', { name: 'Bật micrô' }).click();
  await expect(dialog.getByRole('status')).toContainText('Đang nghe');
  await expect(warning).toBeVisible();
  expect(await page.evaluate(() => window.micLanguage)).toBe('vi-VN');
  await dialog.getByRole('button', { name: 'Dừng nghe' }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Mở Atlas');
  await expect(dialog.getByRole('log')).toContainText('Chào thầy/cô');
  await microphone.click();
  await expect(warning).toBeVisible();
  await dialog.getByRole('button', { name: 'Hủy nhập giọng nói' }).click();
  expect(await page.evaluate(() => window.micStarts)).toBe(1);
});

test('Trang Bài giảng: một nút Bắt đầu dạy, thao tác phụ của thẻ nằm trong menu ⋯', async ({ page }) => {
  await login(page);
  const cards = page.locator('#teacher-lessons-grid article');
  const before = await cards.count();
  await cards.first().getByRole('button', { name: /^Thêm thao tác/ }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveCount(6);
  await expect(menu.getByRole('menuitem', { name: 'Dạy 6 bước' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await cards.first().getByRole('button', { name: /^Thêm thao tác/ }).click();
  await page.getByRole('menuitem', { name: 'Nhân bản' }).click();
  await expect(cards).toHaveCount(before + 1);
  await page.locator('[data-start-class]').click();
  await expect(page).toHaveURL(/\/interactive$/);
  await expect(page.locator('#screen-intro')).toBeVisible();
});

test('Chọn khối: thư viện hiện đủ bài và chủ đề Kết nối tri thức của khối, bài chưa soạn có nút Soạn bài', async ({ page }) => {
  await login(page);
  const picker = page.getByRole('combobox', { name: 'Chọn khối' });
  const title = page.locator('#library-title');
  const grid = page.locator('#teacher-lessons-grid');
  await expect(title).toContainText('Thư viện 31');

  // Grade 9: the 27 lessons in KNTT order under their chapters, plus the 2 chủ đề chung not written yet.
  await picker.selectOption('9');
  await expect(title).toContainText('Thư viện bài giảng · Khối 9 29');
  await expect(page.locator('.hub-tiles')).toHaveCount(0);
  await expect(grid.locator('.grade-section')).toHaveCount(8);
  await expect(grid.locator('.grade-section').first()).toContainText('Thế giới từ năm 1918 đến năm 1945');
  await expect(grid.locator('.lesson-card').first()).toContainText('Nước Nga và Liên Xô');
  await expect(grid.locator('.lesson-planned-card')).toHaveCount(2);
  await page.locator('#input-search-lessons').fill('Liên Xô');
  await expect(title).toContainText('4/29');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Grade 6 has no lesson yet: all 20 textbook lessons, the old search cleared.
  await picker.selectOption('6');
  await expect(title).toContainText('Thư viện bài giảng · Khối 6 20');
  await expect(page.locator('#input-search-lessons')).toHaveValue('');
  await expect(grid.locator('.grade-section')).toHaveCount(5);
  await expect(grid.locator('.lesson-planned-card')).toHaveCount(20);
  await page.locator('[data-filter="planned"]').click();
  await expect(title).toContainText('Thư viện bài giảng · Khối 6 20');

  // "Soạn bài" starts a draft with the textbook title and grade; back on the page it takes that row's place.
  await page.getByRole('button', { name: 'Soạn bài: Thời gian trong lịch sử' }).click();
  await expect(page).toHaveURL(/#\/lesson\/[^/]+\/edit\?flow=advanced$/);
  await page.goto('/classroom.html#/teacher');
  await picker.selectOption('6');
  await expect(grid.locator('.lesson-planned-card')).toHaveCount(19);
  await expect(grid.locator('.grade-section').first().locator('.lesson-card').nth(2)).toContainText('Thời gian trong lịch sử');
  await expect(grid.locator('.grade-section').first().locator('.lesson-card').nth(2)).toContainText('Nháp');

  await picker.selectOption('');
  await expect(title).toContainText('Thư viện 32');
  await expect(page.locator('.hub-tiles')).toBeVisible();
});
