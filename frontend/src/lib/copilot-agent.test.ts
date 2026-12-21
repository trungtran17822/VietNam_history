import { describe, expect, it } from 'vitest';
import { askAgent, relatedSuggestions, STARTER_SUGGESTIONS } from './copilot-agent';
import { findTopics, TEACHER_HELP_TOPICS } from './teacher-help';

const ctx = { route: '/teacher', lessons: [{ id: 'ngoc-hoi-ha-hoi-1789', title: 'Trận Ngọc Hồi – Hạ Hồi (1789)' }, { id: 'rach-gam-xoai-mut-1785', title: 'Rạch Gầm – Xoài Mút (1785)' }] };

describe('teacher help search', () => {
  it('finds the orbit topic without diacritics', () => {
    expect(findTopics('lam sao de xoay sa ban')[0]?.id).toBe('scene-orbit');
  });
  it('every topic has steps and keywords', () => {
    for (const t of TEACHER_HELP_TOPICS) { expect(t.steps.length).toBeGreaterThan(0); expect(t.keywords.length).toBeGreaterThan(0); }
    expect(new Set(TEACHER_HELP_TOPICS.map((t) => t.id)).size).toBe(TEACHER_HELP_TOPICS.length);
  });
});

describe('askAgent', () => {
  it('greets on empty input with suggestions', () => {
    const r = askAgent('', ctx);
    expect(r.intent).toBe('greet');
    expect(r.suggestions).toEqual(STARTER_SUGGESTIONS);
  });
  it('opens a lesson by name', () => {
    const r = askAgent('mở bài Ngọc Hồi', ctx);
    expect(r.intent).toBe('open-lesson');
    expect(r.actions[0]).toMatchObject({ kind: 'navigate', to: '/lesson/ngoc-hoi-ha-hoi-1789' });
  });
  it('opens the atlas', () => {
    expect(askAgent('mở atlas', ctx).actions[0]).toMatchObject({ kind: 'navigate', to: '/atlas' });
  });
  it('points to the exam tool', () => {
    const r = askAgent('tôi muốn tạo đề kiểm tra 15 phút', ctx);
    expect(r.intent).toBe('make-exam');
    expect(r.actions[0]).toMatchObject({ to: '/copilot' });
  });
  it('explains a button from the knowledge base', () => {
    const r = askAgent('xoay sa bàn thế nào', ctx);
    expect(r.intent).toBe('explain');
    expect(r.text).toContain('360');
  });
  it('does not hijack a button question that merely says "kiểm tra" or "trang này"', () => {
    expect(askAgent('Nút kiểm tra đáp án dùng để làm gì?', ctx).intent).not.toBe('make-exam');
    expect(askAgent('xoay sa bàn trên trang này thế nào', ctx).intent).toBe('explain');
  });
  it('falls back to the guide, never invents', () => {
    const r = askAgent('zzzz qqqq', ctx);
    expect(r.intent).toBe('fallback');
    expect(r.actions[0]).toMatchObject({ to: '/guide' });
  });
});

describe('askAgent: no hijacking of questions that merely mention a trigger word', () => {
  it.each([
    'Bản đồ trận Ngọc Hồi mô phỏng thế nào',
    'Vào năm 1789 quân Thanh có bao nhiêu người ở bản đồn Ngọc Hồi',
    'Đề thi năm 2024 hỏi gì về trận Ngọc Hồi',
    'Làm sao để xem bản đồ này rõ hơn',
    'Em xem bài giảng này làm thế nào cho học sinh',
    'Quang Trung đánh đồn Ngọc Hồi năm nào?',
  ])('“%s” is not turned into an action', (q) => {
    const r = askAgent(q, ctx);
    expect(['open-atlas', 'make-exam', 'make-deck', 'open-lesson']).not.toContain(r.intent);
  });

  it('still opens things on a plain request', () => {
    expect(askAgent('cho em xem Atlas', ctx).intent).toBe('open-atlas');
    expect(askAgent('Xem bản đồ Atlas giúp thầy', ctx).intent).toBe('open-atlas');
    expect(askAgent('giúp tôi ra đề thi 15 phút', ctx).intent).toBe('make-exam');
    expect(askAgent('tạo bài giảng trình chiếu', ctx).intent).toBe('make-deck');
    expect(askAgent('Dạy bài Rạch Gầm giúp em', ctx).intent).toBe('open-lesson');
  });

  it('a stray "là" or "ai" no longer explains an unrelated button', () => {
    for (const q of ['Nguyễn Huệ là ai', 'Lê Lợi lên ngôi năm nào?', 'Bạch Đằng 1288']) expect(askAgent(q, ctx).intent, q).toBe('fallback');
  });

  it('the fallback offers related, not random, suggestions', () => {
    const r = askAgent('Ngọc Hồi ở đâu zzz', ctx);
    expect(r.intent).toBe('fallback');
    expect(r.text).toMatch(/cách dùng ứng dụng/);
    expect(r.text).toMatch(/kiến thức trong các bài học/);
    expect(r.suggestions.length).toBeGreaterThanOrEqual(2);
    expect(r.suggestions.length).toBeLessThanOrEqual(3);
    expect(r.suggestions[0]).toContain('Ngọc Hồi');
    expect(r.suggestions.filter((x, i, a) => a.indexOf(x) === i)).toEqual(r.suggestions);
  });

  it('relatedSuggestions falls back to the starters when nothing matches', () => {
    expect(relatedSuggestions('zzzz', { lessons: [] })).toEqual(STARTER_SUGGESTIONS.slice(0, 3));
  });
});

describe('Hướng dẫn giáo viên', () => {
  it.each([
    ['Tôi bắt đầu từ đâu?', 'dashboard-start'],
    ['mo phien lop', 'class-open'],
    ['ve goc nhin goc', 'scene-reset'],
    ['tự xoay', 'scene-auto'],
    ['thêm giai đoạn', 'editor-section'],
    ['đăng xuất', 'general-logout'],
    ['chọn mã đề', 'copilot-code'],
    ['ranh gioi tinh', 'atlas-boundary'],
    ['xem trên sân khấu', 'lesson-stage']
  ])('tìm đúng mục cho “%s”', (query, id) => {
    expect(findTopics(query)[0]?.id).toBe(id);
  });

  it('các mục có đường dẫn, nội dung NFC và hành động mở đúng mục', () => {
    const ids = new Set(TEACHER_HELP_TOPICS.map((topic) => topic.id));
    for (const topic of TEACHER_HELP_TOPICS) {
      expect(topic.id).toMatch(/^[a-z0-9-]+$/);
      expect(topic.route).toMatch(/^\//);
      expect(JSON.stringify(topic)).toBe(JSON.stringify(topic).normalize('NFC'));
      expect(topic.purpose.trim()).not.toBe('');
    }
    for (const question of STARTER_SUGGESTIONS) {
      const reply = askAgent(question, ctx);
      for (const action of reply.actions) {
        if (action.kind === 'guide') expect(ids.has(action.topicId)).toBe(true);
      }
    }
  });
});
