import { describe, expect, it } from 'vitest';
import type { CurriculumMap } from '@schemas/index';
import curriculumJson from '@content/compiled/curriculum.json';
import {
  ALL_GRADES,
  appLessonsByTopic,
  booksFor,
  chaptersOf,
  findLessons,
  findTopics,
  lessonLabel,
  lessonsByTopic,
  matcher,
  totals,
  validateCurriculumSearch
} from './curriculum-view';

const map = curriculumJson as unknown as CurriculumMap;

describe('curriculum page data', () => {
  it('reads the URL state, leaving defaults out of the URL', () => {
    expect(validateCurriculumSearch({})).toEqual({});
    expect(validateCurriculumSearch({ view: 'books', grade: '11', series: 'cd', q: 'Biển Đông' })).toEqual({ view: 'books', grade: 11, series: 'cd', q: 'Biển Đông' });
    expect(validateCurriculumSearch({ view: 'program', grade: 9, series: 'x', q: '   ' })).toEqual({});
    expect(validateCurriculumSearch({ grade: 0 })).toEqual({ grade: ALL_GRADES });
    expect(validateCurriculumSearch({ grade: 13 })).toEqual({});
    expect(validateCurriculumSearch({ q: 'a'.repeat(200) }).q).toHaveLength(80);
  });

  it('counts the whole map', () => {
    const t = totals(map);
    expect(t.books).toBe(map.books.length);
    expect(t.topics).toBeGreaterThan(50);
    expect(t.requirements).toBeGreaterThan(t.topics);
    expect(t.official).toBeGreaterThan(0);
  });

  it('lists a grade\'s books series by series, the chuyên đề book after its textbook', () => {
    expect(booksFor(map, 9).map((b) => b.id)).toEqual(['kntt-lsdl-9', 'ctst-lsdl-9', 'cd-lsdl-9']);
    expect(booksFor(map, 11, 'cd').map((b) => b.id)).toEqual(['cd-ls-11', 'cd-chuyende-11']);
    const all = booksFor(map, ALL_GRADES);
    expect(all).toHaveLength(map.books.length);
    expect(all.map((b) => b.grade)).toEqual([...all.map((b) => b.grade)].sort((a, b) => a - b));
  });

  it('finds topics without diacritics, across the requirements too', () => {
    expect(matcher('dien bien phu')('Chiến dịch Điện Biên Phủ năm 1954')).toBe(true);
    expect(matcher('Điện Biên Ph')('Chiến dịch Điện Biên Phủ năm 1954')).toBe(true);
    expect(matcher('dien bien phu')('Chiến dịch Hồ Chí Minh')).toBe(false);
    expect(matcher('hoang sa')('Hoàng thành Thăng Long; sa mạc')).toBe(false);
    expect(matcher('')('anything')).toBe(true);
    const hits = findTopics(map, ALL_GRADES, 'hoang sa');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every(({ topic }) => /Hoàng Sa/.test([topic.title, ...topic.contents, ...topic.requirements].join(' ')))).toBe(true);
    expect(findTopics(map, 9).every((h) => h.grade === 9)).toBe(true);
    expect(findTopics(map, 9, 'zzzz')).toEqual([]);
  });

  it("links a programme topic to each series' lessons and to the app's lessons", () => {
    const byTopic = lessonsByTopic(map);
    const lessons = byTopic.get('lsdl9-the-gioi-tu-nam-1918-den-nam-1945') ?? [];
    expect(new Set(lessons.map((l) => l.book.series)).size).toBe(3);
    expect(appLessonsByTopic(map).get('lsdl9-the-gioi-tu-nam-1918-den-nam-1945')).toEqual(expect.arrayContaining(['bai-1-lien-xo', 'bai-2-chau-au-my']));
  });

  it('groups a book by chapter in book order and names lessons the way the book does', () => {
    const book = map.books.find((b) => b.id === 'ctst-lsdl-9')!;
    const chapters = chaptersOf(book.lessons);
    expect(chapters[0].chapter).toMatch(/^Chương 1/);
    expect(chapters.flatMap((c) => c.lessons)).toEqual(book.lessons);
    expect(lessonLabel({ number: 2, chapter: 'Chủ đề chung' })).toBe('Chủ đề chung 2');
    expect(lessonLabel({ number: 1, chapter: 'Chuyên đề học tập' })).toBe('Chuyên đề 1');
    expect(lessonLabel(book.lessons[0])).toBe('Bài 1');
    expect(findLessons(book, 'lien xo').map((l) => l.id)).toEqual(['ctst-lsdl-9-bai-1', 'ctst-lsdl-9-bai-10']);
  });
});
