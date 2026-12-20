const { test, expect } = require('@playwright/test');
const { login } = require('./helpers');

// The assistant's real-streaming UI. The AI endpoint is served by the test (no network, no key), so these run offline.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
const sse = (events) => events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');

// `delayMs` holds the answer back, like a model that is still thinking (route.fulfill cannot trickle a body out).
async function serveAgent(page, chat, delayMs = 0) {
  await page.route('**/api/agent/health', (route) => route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: '{"enabled":true,"model":"test"}' }));
  await page.route('**/api/agent/chat', (route) => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : (async () => {
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      await route.fulfill(chat).catch(() => {}); // the teacher may have pressed Stop meanwhile
    })());
}

const LONG = 'Dạ, để tạo đề kiểm tra thầy/cô vào mục Trợ lý soạn bài và ra đề, chọn bài cần kiểm tra rồi chọn số câu và độ khó phù hợp với lớp mình. ' +
  'Em khuyên thầy/cô xem lại từng câu hỏi trước khi in hoặc phát cho học sinh, vì nội dung trong ứng dụng là minh họa. Chúc thầy/cô soạn đề thuận lợi nhé!';

test('Trợ lý trả lời từng chút một, có nút Dừng, rồi hiện thẻ hành động', async ({ page }) => {
  const pieces = LONG.split(/(?<=\s)/).map((t) => ['delta', { t }]);
  await serveAgent(page, {
    status: 200, headers: { ...CORS, 'Content-Type': 'text/event-stream' },
    body: sse([...pieces, ['action', { kind: 'navigate', to: '/atlas', label: 'Mở Atlas' }], ['done', { model: 'test', promptVersion: 't', usage: null }]])
  }, 1500);
  await login(page);
  await page.getByRole('button', { name: 'Mở trợ lý giảng dạy' }).click();
  const dialog = page.getByRole('dialog', { name: 'Trợ lý giảng dạy' });
  await expect(dialog.getByText('Sẵn sàng trả lời')).toBeVisible();
  await dialog.getByRole('textbox').fill('Tạo đề kiểm tra thế nào?');
  await page.keyboard.press('Enter');

  const log = dialog.getByRole('log');
  await expect(log).toHaveAttribute('aria-busy', 'true');
  await expect(dialog.getByRole('button', { name: 'Dừng' })).toBeVisible(); // while the answer is awaited
  // Everything arrives at once, but the bubble still writes it gradually instead of dumping it.
  await expect.poll(async () => (await log.innerText()).includes('Chúc thầy/cô soạn đề')).toBe(false);
  await expect(log).toContainText('Dạ, để tạo đề kiểm tra');
  await expect(log).toContainText('Chúc thầy/cô soạn đề thuận lợi nhé!', { timeout: 15_000 });
  await expect(log).toHaveAttribute('aria-busy', 'false');
  await expect(dialog.getByRole('button', { name: /^(Dừng|Hiện hết)$/ })).toBeHidden();
  await expect(dialog.getByRole('button', { name: /Mở Atlas/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Sao chép' })).toBeVisible();
});

test('Bấm Dừng khi đang chờ thì trợ lý dừng lại ngay và cho hỏi tiếp', async ({ page }) => {
  const pieces = LONG.split(/(?<=\s)/).map((t) => ['delta', { t }]);
  await serveAgent(page, { status: 200, headers: { ...CORS, 'Content-Type': 'text/event-stream' }, body: sse([...pieces, ['done', { model: 'test', promptVersion: 't', usage: null }]]) }, 4000);
  await login(page);
  await page.getByRole('button', { name: 'Mở trợ lý giảng dạy' }).click();
  const dialog = page.getByRole('dialog', { name: 'Trợ lý giảng dạy' });
  await dialog.getByRole('textbox').fill('Tạo đề kiểm tra thế nào?');
  await page.keyboard.press('Enter');
  const stop = dialog.getByRole('button', { name: 'Dừng' });
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(dialog.getByRole('log')).toHaveAttribute('aria-busy', 'false');
  await expect(dialog.getByRole('log')).toContainText('em đã dừng lại');
  await expect(dialog.getByRole('log')).not.toContainText('Chúc thầy/cô soạn đề thuận lợi nhé!');
  await expect(dialog.getByRole('textbox')).toBeEnabled();
});

test('Dịch vụ AI lỗi thì trợ lý trả lời bằng bộ luật trên máy và báo nhẹ nhàng', async ({ page }) => {
  await serveAgent(page, { status: 503, headers: { ...CORS, 'Content-Type': 'application/json' }, body: '{"error":"agent_unavailable","message":"x"}' });
  await login(page);
  await page.getByRole('button', { name: 'Mở trợ lý giảng dạy' }).click();
  const dialog = page.getByRole('dialog', { name: 'Trợ lý giảng dạy' });
  await dialog.getByRole('textbox').fill('Xoay sa bàn thế nào?');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('log')).toContainText('360', { timeout: 15_000 });
  await expect(dialog.getByRole('button', { name: 'Xem trong Hướng dẫn' })).toBeVisible();
  await expect(dialog.locator('.assistant-status-line')).toContainText('ngoại tuyến');
});

test('AI tắt: câu hỏi lịch sử được trả lời từ bài học, có nhãn "Tra cứu bài học (ngoại tuyến)" và liên kết', async ({ page }) => {
  await serveAgent(page, { status: 503, headers: { ...CORS, 'Content-Type': 'application/json' }, body: '{"error":"agent_unavailable","message":"x"}' });
  await login(page);
  await page.getByRole('button', { name: 'Mở trợ lý giảng dạy' }).click();
  const dialog = page.getByRole('dialog', { name: 'Trợ lý giảng dạy' });
  await dialog.getByRole('textbox').fill('Quang Trung đánh đồn Ngọc Hồi năm nào?');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('log')).toContainText('1789', { timeout: 20_000 });
  await expect(dialog.getByRole('log')).toContainText('Đồn Ngọc Hồi');
  await expect(dialog.locator('.assistant-mode[data-mode="lookup"]')).toContainText('Tra cứu bài học (ngoại tuyến)');
  await expect(dialog.getByRole('button', { name: /Mở bài|Xem trên Atlas/ }).first()).toBeVisible();
});

test('Nút trợ lý nằm trong thanh dọc ở giữa mép phải và cửa sổ thu lại bằng hiệu ứng', async ({ page }) => {
  await login(page);
  const rail = page.getByRole('complementary', { name: 'Công cụ nhanh' });
  const launcher = rail.getByRole('button', { name: 'Mở trợ lý giảng dạy' });
  await expect(launcher).toBeVisible();
  await page.waitForTimeout(1200); // the rail slides in
  const box = await launcher.boundingBox();
  const view = page.viewportSize();
  expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(4);
  expect(view.width - (box.x + box.width)).toBeLessThan(20);
  await launcher.click();
  const dialog = page.getByRole('dialog', { name: 'Trợ lý giảng dạy' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Đóng trợ lý' }).click();
  await expect(dialog).toBeHidden();
  await expect(launcher).toBeFocused();
});
