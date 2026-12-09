import { describe, expect, it } from 'vitest';
import { canPublish, ungroundedYears, verificationFindings, yearsIn } from './verification';
import type { Lesson } from './lesson-schema';

/** A minimal valid lesson; each test overrides what it needs. */
function lesson(over: Partial<Lesson> = {}): Lesson {
  return {
    schemaVersion: 2,
    id: 'test-lesson',
    title: 'Bài thử',
    era: '1789',
    teacher: 'Cô giáo',
    class: 'Lớp 9A',
    date: '2025-01-01',
    subject: 'Lịch sử',
    grade: 'Khối 9',
    objectives: 'Hiểu bài.',
    focusQuestion: 'Vì sao?',
    status: 'Nháp',
    sections: [
      {
        id: 'sec-1',
        title: 'Mở màn',
        narration: 'Năm 1789, quân Tây Sơn tiến ra Bắc.',
        timelineRange: 0.1,
        timeLabel: '1789',
        source: { book: 'Hoàng Lê nhất thống chí', quote: 'Năm 1789, quân Tây Sơn tiến ra Bắc.' }
      }
    ],
    keyNotes: [],
    privateNotes: '',
    questions: [{ id: 'q1', text: 'Ai lãnh đạo?', type: 'open_discussion' }],
    ...over
  } as Lesson;
}

describe('yearsIn', () => {
  it('finds years and dates, once each', () => {
    expect(yearsIn('Năm 1789 và 1789, ngày 30-4-1975, tháng 3-2')).toEqual(['1789', '1975', '30-4-1975', '3-2']);
  });
  it('ignores numbers that are not years', () => {
    expect(yearsIn('có 12 người và 3000 lính')).toEqual([]);
  });
});

describe('ungroundedYears', () => {
  it('accepts a year the corpus names, and a range whose parts it names', () => {
    expect(ungroundedYears('Năm 1789', 'Năm 1789 quân Tây Sơn')).toEqual([]);
    expect(ungroundedYears('Giai đoạn 1918–1945', 'Chiến tranh 1918 đến 1945')).toEqual([]);
  });
  it('reports a year the corpus never mentions', () => {
    expect(ungroundedYears('Năm 1789 và 1792', 'Năm 1789 quân Tây Sơn')).toEqual(['1792']);
  });
});

describe('verificationFindings', () => {
  it('passes a lesson whose stage cites its source and whose years are in it', () => {
    const findings = verificationFindings(lesson());
    expect(findings.filter((f) => f.level === 'error')).toEqual([]);
    expect(canPublish(findings)).toBe(true);
  });

  it('warns (not blocks) about a stage with no cited source, and blocks it when sources are required', () => {
    const l = lesson();
    delete l.sections[0]!.source;
    const soft = verificationFindings(l);
    expect(soft.some((f) => f.level === 'warning' && f.message.includes('Chưa ghi nguồn'))).toBe(true);
    expect(canPublish(soft)).toBe(true);
    const strict = verificationFindings(l, { requireSources: true });
    expect(strict.some((f) => f.level === 'error' && f.message.includes('Chưa ghi nguồn'))).toBe(true);
    expect(canPublish(strict)).toBe(false);
  });

  it('blocks a non-HTTPS source link', () => {
    const l = lesson();
    l.sections[0]!.source!.url = 'http://example.com/sach';
    expect(verificationFindings(l).some((f) => f.message.includes('https://'))).toBe(true);
  });

  it('blocks a silently empty quote but accepts the "not read yet" note', () => {
    const l = lesson();
    l.sections[0]!.source!.quote = '';
    expect(verificationFindings(l).some((f) => f.message.includes('Trích dẫn đang để trống'))).toBe(true);
    l.sections[0]!.source!.note = 'Cần bổ sung trích dẫn nguyên văn';
    expect(verificationFindings(l).some((f) => f.message.includes('Trích dẫn đang để trống'))).toBe(false);
  });

  it('warns (not blocks) about an ungrounded year, and blocks it in strict mode', () => {
    const l = lesson();
    l.sections[0]!.narration = 'Năm 1789 và 1792, quân Tây Sơn tiến ra Bắc.';
    const soft = verificationFindings(l);
    expect(soft.some((f) => f.level === 'warning' && f.message.includes('1792'))).toBe(true);
    expect(canPublish(soft)).toBe(true);
    const strict = verificationFindings(l, { strictYears: true });
    expect(strict.some((f) => f.level === 'error' && f.message.includes('1792'))).toBe(true);
    expect(canPublish(strict)).toBe(false);
  });

  it('blocks a sovereignty place written wrong, but not the word "trường" in another phrase', () => {
    const l = lesson();
    l.sections[0]!.narration = 'Quần đảo Trường sa thuộc Việt Nam.';
    expect(verificationFindings(l).some((f) => f.message.includes('Trường Sa'))).toBe(true);
    l.sections[0]!.narration = 'Thị trường sau chiến tranh mở rộng.';
    expect(verificationFindings(l).some((f) => f.where === 'Chủ quyền biển đảo')).toBe(false);
  });

  it('blocks a lesson with no sections at all', () => {
    const findings = verificationFindings(lesson({ sections: [] }));
    expect(findings.some((f) => f.level === 'error' && f.message.includes('chưa có giai đoạn'))).toBe(true);
  });
});
