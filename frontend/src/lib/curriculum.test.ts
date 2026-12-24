import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CurriculumMapSchema } from '@schemas/index';
import { loadCompiledCurriculum } from '../data/contentLoader';

const compiled = new URL('../../../content/compiled/', import.meta.url);
const raw = readFileSync(new URL('curriculum.json', compiled), 'utf8');
const appIds = new Set(readdirSync(new URL('lessons/', compiled)).map((f) => f.replace(/\.json$/, '')));
const map = CurriculumMapSchema.parse(JSON.parse(raw));
const lessons = map.books.flatMap((book) => book.lessons);
const topics = map.grades.flatMap((grade) => grade.topics);

describe('curriculum map', () => {
  it('matches the schema and is what the loader returns', async () => {
    expect((await loadCompiledCurriculum()).books).toHaveLength(map.books.length);
  });

  it('links only to real compiled lessons and existing topics of the same grade', () => {
    for (const book of map.books) {
      const own = new Set(map.grades.find((g) => g.grade === book.grade)!.topics.map((t) => t.id));
      for (const lesson of book.lessons) {
        for (const id of lesson.appLessonIds ?? []) expect(appIds).toContain(id);
        for (const id of lesson.topicIds ?? []) expect(own).toContain(id);
      }
    }
    expect(lessons.some((l) => l.appLessonIds?.length)).toBe(true);
  });

  it('has unique ids', () => {
    const ids = [...map.programs, ...topics, ...map.books, ...lessons].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('covers grades 6 to 12 in all three series', () => {
    const grades = [6, 7, 8, 9, 10, 11, 12];
    expect(map.grades.map((g) => g.grade)).toEqual(grades);
    for (const series of ['Kết nối tri thức với cuộc sống', 'Chân trời sáng tạo', 'Cánh diều']) {
      const covered = map.books.filter((b) => b.series === series && b.kind === 'sgk').map((b) => b.grade);
      expect(covered.sort((a, b) => a - b)).toEqual(grades);
    }
  });

  it('is NFC, including the programme text', () => {
    const dir = new URL('../../../content/raw-sgk/curriculum/', import.meta.url);
    for (const text of [raw, ...readdirSync(dir).map((f) => readFileSync(new URL(f, dir), 'utf8'))]) {
      expect(text).toBe(text.normalize('NFC'));
    }
  });

  it('keeps the archipelago names in the programme requirements', () => {
    const text = topics.flatMap((t) => t.requirements).join(' ');
    expect(text).toContain('quần đảo Hoàng Sa');
    expect(text).toContain('quần đảo Trường Sa');
  });
});
