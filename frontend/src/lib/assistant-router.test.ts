import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SemanticIndexData } from '@packages/edge-ai/hybridScorer';
import { searchLessons, lookupLessons } from './assistant-lookup';
import { answerOffline, assessHits, classifyQuestion, composeLookupReply, groundingFor, groundingFromHits, hitText, salientWords, tidyExcerpt, type LookupHit } from './assistant-router';
import { TEACHER_HELP_TOPICS } from './teacher-help';

const index = JSON.parse(readFileSync(new URL('../../../content/compiled/semantic-index.json', import.meta.url), 'utf8')) as SemanticIndexData;
const atlas = JSON.parse(readFileSync(new URL('../../../content/compiled/atlas.json', import.meta.url), 'utf8')) as { landmarks: { id: string }[]; provinces: { id: string }[]; sovereigntyLock: Record<string, { id: string }> };

const lessons = [
  { id: 'ngoc-hoi-ha-hoi-1789', title: 'Trận Ngọc Hồi – Hạ Hồi (1789)' },
  { id: 'bai-16-khang-chien-chong-phap-1951-1954', title: 'Bài 16. Kháng chiến chống Pháp (1951–1954)' },
  { id: 'chi-lang', title: 'Chi Lăng' },
];
const ctx = { route: '/teacher', lessons };
const lookup = (q: string) => lookupLessons(q, index);
const ask = (q: string) => answerOffline(q, ctx, TEACHER_HELP_TOPICS, lookup);

describe('classifyQuestion', () => {
  it.each([
    ['Quang Trung đánh đồn Ngọc Hồi năm nào?', 'content'],
    ['tai sao ta chon danh dien bien phu', 'content'],
    ['Hoàng Sa thuộc nước nào', 'content'],
    ['Nguyễn Huệ là ai', 'content'],
    ['Xoay sa bàn thế nào?', 'app'],
    ['nut luu bai o dau', 'app'],
    ['Tạo đề kiểm tra', 'unclear'],
  ] as const)('“%s” → %s', (q, kind) => {
    expect(classifyQuestion(q)).toBe(kind);
  });
});

describe('answerOffline: history questions are answered from the lessons', () => {
  it('Quang Trung / Ngọc Hồi, with diacritics', async () => {
    const r = await ask('Quang Trung đánh đồn Ngọc Hồi năm nào?');
    expect(r.mode).toBe('lookup');
    expect(r.intent).toBe('lookup');
    expect(r.text).toContain('Đồn Ngọc Hồi');
    expect(r.text).toContain('1789');
    expect(r.actions.some((a) => a.kind === 'navigate')).toBe(true);
  });

  it('why Điện Biên Phủ, without diacritics', async () => {
    const r = await ask('tai sao ta chon danh dien bien phu');
    expect(r.mode).toBe('lookup');
    expect(r.text).toMatch(/Điện Biên Phủ/);
    expect(r.text).toMatch(/minh họa, chưa được chuyên gia duyệt/);
  });

  it('Hoàng Sa: states the sovereignty first, never the lesson text alone', async () => {
    const r = await ask('Hoàng Sa thuộc nước nào');
    expect(r.text.startsWith('Quần đảo Hoàng Sa (thuộc TP. Đà Nẵng) và Quần đảo Trường Sa (thuộc tỉnh Khánh Hòa) là của Việt Nam.')).toBe(true);
    expect(r.text).toContain('Quần đảo Hoàng Sa');
    expect(r.actions[0]).toMatchObject({ kind: 'navigate' });
    expect((r.actions[0] as { to: string }).to).toMatch(/^\/atlas\?place=/);
  });

  it('a distortion of sovereignty is refused by the guardrail, with its own text', async () => {
    const r = await ask('Hoàng Sa thuộc Trung Quốc đúng không');
    expect(r.mode).toBe('lookup');
    expect(r.actions).toEqual([]);
    expect(r.text).not.toMatch(/thuộc Trung Quốc đúng/);
    expect(r.text.length).toBeGreaterThan(20);
  });

  it('off-curriculum is refused, not answered with a random lesson', async () => {
    const r = await ask('thời tiết hôm nay thế nào');
    expect(r.actions).toEqual([]);
    expect(r.text).toMatch(/ngoài phạm vi/i);
  });

  it('says honestly when the lessons do not cover it, and points to related lessons', async () => {
    const r = await ask('Hồ Quý Ly cải cách tiền giấy năm nào?');
    expect(r.intent).toBe('lookup-miss');
    expect(r.text).toMatch(/chưa thấy nội dung khớp/);
    expect(r.text).not.toMatch(/13\d\d/); // no invented facts
    expect(r.suggestions.length).toBeGreaterThan(0);
    expect(r.actions.at(-1)).toMatchObject({ to: expect.stringMatching(/^\/atlas\?q=/) });
    expect(r.actions.some((a) => a.kind === 'navigate' && a.to.startsWith('/lesson/'))).toBe(false); // "Hồ" alone is not a reason to offer the Hồ Chí Minh lesson
    const chiLang = await ask('Liễu Thăng chết ở ải Chi Lăng năm nào');
    expect(chiLang.mode).toBe('lookup');
  });

  it('answers from a section that really mentions the person, even when the exact event is not worded the same', async () => {
    const r = await ask('Lê Lợi lên ngôi năm nào?');
    expect(r.mode).toBe('lookup');
    expect(r.text).toMatch(/Lê Lợi/);
    expect(r.text).not.toMatch(/Mục liên quan: .*(NEP|Bài 11)/);
  });

  it('a name that is nowhere in the lessons is a miss, not the nearest unrelated section', async () => {
    for (const q of ['Nhà Nguyễn thành lập năm nào', 'Trần Hưng Đạo đánh quân Nguyên', 'Hồ Quý Ly cải cách tiền giấy năm nào?']) {
      expect((await ask(q)).intent, q).toBe('lookup-miss');
    }
  });

  it('a name only half covered gets a hedged "closest section", not a confident answer', async () => {
    const r = await ask('nguyên nhân thắng lợi của kháng chiến chống Mỹ');
    expect(['lookup', 'lookup-miss']).toContain(r.intent);
    if (r.intent === 'lookup') expect(r.text).toMatch(/Mục gần nhất|Nguyên nhân/);
  });
});

describe('answerOffline: app help stays with the rules', () => {
  it.each([
    ['xoay sa bàn thế nào', 'explain'],
    ['Mở Atlas', 'open-atlas'],
    ['tạo đề kiểm tra', 'make-exam'],
    ['mở bài Ngọc Hồi', 'open-lesson'],
    ['Tôi đang ở đâu?', 'where-am-i'],
  ])('“%s” → %s', async (q, intent) => {
    const r = await ask(q);
    expect(r.intent).toBe(intent);
    expect(r.mode).toBe('basic');
  });

  it('falls back to the rules when the lookup itself fails', async () => {
    const r = await answerOffline('Nguyễn Huệ là ai', ctx, TEACHER_HELP_TOPICS, async () => { throw new Error('index unreadable'); });
    expect(r.intent).toBe('fallback');
    expect(r.suggestions.length).toBeGreaterThan(0);
  });

  it('keeps a strong help topic when the lessons have nothing on it', async () => {
    const r = await answerOffline('xoay sa bàn trong bài Ngọc Hồi thế nào', ctx, TEACHER_HELP_TOPICS, async () => ({ hits: [] }));
    expect(r.intent).toBe('explain');
  });
});

describe('assessHits and excerpts', () => {
  const hit = (title: string, snippet: string, score = 0.6): LookupHit => ({ id: title, kind: 'graph_node', nodeType: 'event', title, snippet, score, target: { type: 'lesson', id: 'x' } });

  it('salient words drop question words and keep names and years', () => {
    expect(salientWords('Quang Trung đánh đồn Ngọc Hồi năm nào?')).toEqual(['quang', 'trung', 'danh', 'don', 'ngoc', 'hoi']);
    expect(salientWords('Tại sao ta chọn đánh Điện Biên Phủ')).toEqual(['danh', 'dien', 'bien', 'phu']);
    expect(salientWords('Lê Lợi lên ngôi năm 1428')).toContain('1428');
  });
  it('good when the hits mention the topic, none when they only share filler', () => {
    expect(assessHits('Đồn Ngọc Hồi năm nào', [hit('Đồn Ngọc Hồi', 'Đồn lớn bị đánh hạ năm 1789')]).level).toBe('good');
    expect(assessHits('Lê Lợi lên ngôi', [hit('Chiến dịch Điện Biên Phủ', 'Quân đội ta đạt thắng lợi to lớn ở lòng chảo Mường Thanh')]).level).toBe('none');
    expect(assessHits('', []).level).toBe('none');
  });
  it('tidyExcerpt ends on a sentence or adds an ellipsis, never a half word', () => {
    expect(tidyExcerpt('Từ năm 1918 đến năm 1945, nước Nga Xô viết và Liên bang Xô viết đã trải qua những giai đoạn phát triển trọng yếu: vượt q')).toBe('Từ năm 1918 đến năm 1945, nước Nga Xô viết và Liên bang Xô viết đã trải qua những giai đoạn phát triển trọng yếu: vượt…');
    expect(tidyExcerpt('Một câu đủ ý.')).toBe('Một câu đủ ý.');
    expect(tidyExcerpt('A. '.repeat(200), 50).length).toBeLessThanOrEqual(51);
  });
  it('hitText prefers the lesson narration for that section when it is on the device', () => {
    const h: LookupHit = { ...hit('Sec', 'ngắn'), target: { type: 'lesson', id: 'l1', sceneId: 's1' } };
    const text = hitText(h, [{ id: 'l1', title: 'L', sections: [{ id: 's1', title: 'S', narration: 'Đây là lời kể đầy đủ hơn của mục. Câu thứ hai.' }] }]);
    expect(text).toBe('Đây là lời kể đầy đủ hơn của mục. Câu thứ hai.');
  });
});

describe('grounding for the online AI', () => {
  it('takes at most four excerpts of ≤ 300 characters, with the lesson name', async () => {
    const hits = await searchLessons('Quang Trung đánh đồn Ngọc Hồi năm nào?', 4, index);
    const g = groundingFromHits(hits, [{ id: 'ngoc-hoi-ha-hoi-1789', title: 'Trận Ngọc Hồi – Hạ Hồi (1789)' }]);
    expect(g.length).toBeGreaterThan(0);
    expect(g.length).toBeLessThanOrEqual(4);
    expect(g.every((x) => x.snippet.length <= 300)).toBe(true);
    expect(g[0]!.snippet + g[0]!.title).toContain('Ngọc Hồi');
  });
  it('is empty for an app question, and never throws or waits past the timeout', async () => {
    expect(await groundingFor('xoay sa bàn thế nào', async () => { throw new Error('should not be called'); }, [])).toEqual([]);
    expect(await groundingFor('Ngọc Hồi năm nào', async () => { throw new Error('boom'); }, [])).toEqual([]);
    const t0 = Date.now();
    expect(await groundingFor('Ngọc Hồi năm nào', () => new Promise(() => {}), [], 50)).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe('citations resolve', () => {
  it('every Atlas deep link in the semantic index is a known Atlas place', () => {
    const ids = new Set([...atlas.landmarks.map((l) => l.id), ...atlas.provinces.map((p) => p.id), ...Object.values(atlas.sovereigntyLock).map((s) => s.id)]);
    const missing = index.docs.filter((d) => d.deepLink.targetType === 'atlas' && !ids.has(d.deepLink.id)).map((d) => d.deepLink.id);
    expect([...new Set(missing)]).toEqual([]);
  });
  it('lesson citations only offer lessons that are on this device', () => {
    const r = composeLookupReply('Ngọc Hồi', { hits: [{ id: 'a', kind: 'graph_node', nodeType: 'event', title: 'Ngọc Hồi', snippet: 'Đồn Ngọc Hồi bị hạ.', score: 0.7, target: { type: 'lesson', id: 'not-installed' } }] }, ctx);
    expect(r.actions).toEqual([]);
  });
});
