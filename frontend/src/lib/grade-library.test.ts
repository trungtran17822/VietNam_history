import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CurriculumMapSchema } from '@schemas/index';
import {
  countEntries, draftForRow, filterGradeLibrary, GRADES, gradeLibrary, KNTT_SERIES, knttBooks, knttContents, lessonGrade,
  lessonsOfGrade, NO_GRADE_FILTER, OTHER_SECTION, plainTitle, PLANNED, splitHeading, type GradeEntry
} from './grade-library';

const compiled = new URL('../../../content/compiled/', import.meta.url);
const map = CurriculumMapSchema.parse(JSON.parse(readFileSync(new URL('curriculum.json', compiled), 'utf8')));
const appLessons = readdirSync(new URL('lessons/', compiled)).map(
  (f) => JSON.parse(readFileSync(new URL(`lessons/${f}`, compiled), 'utf8')) as { id: string; title: string; grade: string; class?: string }
);

describe('grade of a lesson', () => {
  it('reads the "Khối N" field, else the class name', () => {
    expect(lessonGrade({ grade: 'Khối 9', class: '' })).toBe(9);
    expect(lessonGrade({ grade: 'Khối 11', class: '9A1' })).toBe(11);
    expect(lessonGrade({ grade: '', class: '12A3' })).toBe(12);
    expect(lessonGrade({ grade: '', class: 'Lớp 6B' })).toBe(6);
    expect(lessonGrade({ grade: '', class: '' })).toBeNull();
    expect(lessonGrade({ grade: 'Khối 5', class: '' })).toBeNull();
    expect(lessonGrade({ grade: '', class: '13A' })).toBeNull();
  });

  it('keeps every lesson for "Tất cả khối"', () => {
    const lessons = [{ grade: 'Khối 9', class: '' }, { grade: '', class: '7A' }];
    expect(lessonsOfGrade(lessons, null)).toHaveLength(2);
    expect(lessonsOfGrade(lessons, 7)).toEqual([lessons[1]]);
  });
});

describe('Kết nối tri thức table of contents', () => {
  it('has a KNTT textbook for every grade 6–12, the textbook before the chuyên đề book', () => {
    for (const grade of GRADES) {
      const books = knttBooks(map, grade);
      expect(books[0]?.kind, `grade ${grade}`).toBe('sgk');
      expect(books.every((b) => b.series === KNTT_SERIES && b.grade === grade)).toBe(true);
      expect(books.filter((b) => b.kind === 'chuyen-de')).toHaveLength(grade >= 10 ? 1 : 0);
    }
  });

  it('lists every lesson of the grade once, in book order', () => {
    for (const grade of GRADES) {
      const groups = knttContents(map, grade);
      const rows = groups.flatMap((g) => g.rows.map((r) => r.id));
      expect(rows, `grade ${grade}`).toEqual(knttBooks(map, grade).flatMap((b) => b.lessons.map((l) => l.id)));
      expect(groups.every((g) => g.title && g.rows.length)).toBe(true);
    }
  });

  it('numbers lessons, chủ đề chung and chuyên đề as the book does', () => {
    const nine = knttContents(map, 9);
    expect(nine[0]).toMatchObject({ label: 'Chương 1', title: 'Thế giới từ năm 1918 đến năm 1945' });
    expect(nine[0].rows[0]).toMatchObject({ label: 'Bài 1', title: 'Nước Nga và Liên Xô từ năm 1918 đến năm 1945' });
    const topics = nine.find((g) => g.title === 'Chủ đề chung')!;
    expect(topics.rows.map((r) => r.label)).toEqual(['Chủ đề 1', 'Chủ đề 2', 'Chủ đề 3']);
    const twelve = knttContents(map, 12);
    expect(twelve.at(-1)).toMatchObject({ title: 'Chuyên đề học tập' });
    expect(twelve.at(-1)!.rows.map((r) => r.label)).toEqual(['Chuyên đề 1', 'Chuyên đề 2', 'Chuyên đề 3']);
  });

  it('splits a chapter heading into its label and title', () => {
    expect(splitHeading('Chương 4: Việt Nam từ năm 1945 đến năm 1975')).toEqual({ label: 'Chương 4', title: 'Việt Nam từ năm 1945 đến năm 1975' });
    expect(splitHeading('Chủ Đề 5: Một số cuộc cải cách')).toEqual({ label: 'Chủ đề 5', title: 'Một số cuộc cải cách' });
    expect(splitHeading('Chủ đề chung')).toEqual({ label: '', title: 'Chủ đề chung' });
  });
});

type Lesson = { id: string; title: string; grade: string; class: string; status?: string; era?: string; subtitle?: string; objectives?: string };
const bundled: Lesson[] = appLessons.map((l) => ({ ...l, class: l.class ?? '', status: 'Nháp' }));
const placeOf = (grade: number, id: string) => {
  for (const section of gradeLibrary(map, grade, bundled)) {
    for (const entry of section.entries) if (entry.kind === 'lesson' && entry.lesson.id === id) return entry.place;
  }
  return undefined;
};

describe('the library of a grade is the whole KNTT book', () => {
  it('has one card per textbook lesson nobody wrote, and the lessons that cover the others', () => {
    for (const grade of GRADES) {
      const sections = gradeLibrary(map, grade, bundled);
      const rows = knttContents(map, grade).flatMap((g) => g.rows);
      const planned = countEntries(sections, (e) => e.kind === 'planned');
      const covered = rows.filter((r) => r.appLessonIds.length).length;
      expect(planned, `grade ${grade}`).toBe(rows.length - covered);
      expect(countEntries(sections, (e) => e.kind === 'lesson'), `grade ${grade}`).toBe(lessonsOfGrade(bundled, grade).length);
      expect(sections.some((s) => s.id === OTHER_SECTION), `grade ${grade}`).toBe(false);
    }
  });

  it('places every bundled lesson under exactly one KNTT lesson of the grade it declares', () => {
    for (const lesson of bundled) {
      const grade = lessonGrade(lesson);
      expect(grade, lesson.id).not.toBeNull();
      const placed = GRADES.filter((g) => placeOf(g, lesson.id));
      expect(placed, lesson.id).toEqual([grade]);
    }
  });

  it('numbers the grade 9 lessons as KNTT does, in book order', () => {
    expect(placeOf(9, 'bai-13-chau-a-1945-1991')).toMatchObject({ label: 'Bài 12', chapterLabel: 'Chương 3' });
    expect(placeOf(9, 'bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946')).toMatchObject({ label: 'Bài 13', chapterLabel: 'Chương 4' });
    expect(placeOf(9, 'dien-bien-phu-1954')).toMatchObject({ label: 'Bài 15' });
    expect(placeOf(9, 'bai-19-viet-nam-1976-1991')).toMatchObject({ label: 'Bài 20', chapterLabel: 'Chương 6' });
    expect(placeOf(9, 'chu-de-3-chu-quyen-bien-dong')).toMatchObject({ label: 'Chủ đề 3', chapterLabel: 'Chủ đề chung' });
    const ids = gradeLibrary(map, 9, bundled).flatMap((s) => s.entries).map((e) => (e.kind === 'lesson' ? e.lesson.id : e.key));
    expect(ids.indexOf('bai-19-viet-nam-1976-1991')).toBeGreaterThan(ids.indexOf('bai-22-chau-a-1991-nay'));
    expect(ids.indexOf('bai-12-my-la-tinh-1945-1991')).toBe(ids.indexOf('bai-13-chau-a-1945-1991') - 1);
  });

  it('puts a teacher draft titled like a textbook lesson in its place, other drafts under "Bài khác"', () => {
    const row = knttContents(map, 6)[0].rows[1];
    const draft: Lesson = { id: 'd1', title: row.title, grade: 'Khối 6', class: 'Lớp 6', status: 'Nháp' };
    const other: Lesson = { id: 'd2', title: 'Ôn tập học kì', grade: '', class: '6A2', status: 'Nháp' };
    const sections = gradeLibrary(map, 6, [draft, other]);
    const first = sections[0].entries[1];
    expect(first.kind === 'lesson' && first.lesson.id).toBe('d1');
    expect(sections.at(-1)).toMatchObject({ id: OTHER_SECTION });
    expect(sections.at(-1)!.entries.map((e) => e.key)).toEqual(['d2']);
    expect(countEntries(sections, (e) => e.kind === 'planned')).toBe(19);
  });

  it('filters by status (Chưa soạn too), chapter, kind and a diacritic-free search', () => {
    const lessons = bundled.map((l) => (l.id === 'bai-1-lien-xo' ? { ...l, status: 'Đã dạy' } : l));
    const sections = gradeLibrary(map, 9, lessons);
    const kind = (l: Lesson) => (l.id === 'bai-4-chien-tranh-the-gioi-2' ? 'diorama_3d' as const : 'storytime_pov' as const);
    const keys = (f: Partial<typeof NO_GRADE_FILTER>) =>
      filterGradeLibrary(sections, { ...NO_GRADE_FILTER, ...f }, kind).flatMap((s) => s.entries.map((e: GradeEntry<Lesson>) => e.key));
    expect(keys({ status: 'Đã dạy' })).toEqual(['bai-1-lien-xo']);
    expect(keys({ status: PLANNED })).toEqual(['kntt-lsdl-9-chu-de-chung-1', 'kntt-lsdl-9-chu-de-chung-2']);
    expect(keys({ kind: 'diorama_3d' })).toEqual(['bai-4-chien-tranh-the-gioi-2']);
    expect(keys({ chapter: sections[0].id })).toHaveLength(4);
    expect(keys({ query: 'lien xo' })).toEqual(expect.arrayContaining(['bai-1-lien-xo', 'bai-10-lien-xo-dong-au-1945-1991']));
    expect(keys({ query: 'do thi' })).toEqual(['kntt-lsdl-9-chu-de-chung-1']);
    const withSubtitle = gradeLibrary(map, 9, lessons.map((l) => (l.id === 'bai-9-chien-tranh-lanh' ? { ...l, subtitle: 'Trật tự hai cực Ianta' } : l)));
    expect(filterGradeLibrary(withSubtitle, { ...NO_GRADE_FILTER, query: 'ianta' }, kind).flatMap((s) => s.entries.map((e) => e.key))).toEqual(['bai-9-chien-tranh-lanh']);
  });

  it('starts a draft from a textbook lesson with its title and grade, nothing invented', () => {
    const [section] = gradeLibrary(map, 7, []);
    const entry = section.entries[0];
    expect(entry.kind).toBe('planned');
    if (entry.kind !== 'planned') return;
    const draft = draftForRow(entry.row, entry.place, 7, 'Cô Lan');
    expect(draft).toMatchObject({ title: entry.row.title, grade: 'Khối 7', class: 'Lớp 7', status: 'Nháp', teacher: 'Cô Lan', objectives: '', focusQuestion: '' });
    expect(draft.subtitle).toBe(`Bài 1 · Chương 1: ${section.title} · SGK ${KNTT_SERIES}`);
    expect(lessonGrade(draft)).toBe(7);
    expect(gradeLibrary(map, 7, [draft])[0].entries[0]).toMatchObject({ kind: 'lesson', key: draft.id });
  });

  it('drops another textbook numbering from a title', () => {
    expect(plainTitle('Bài 13. Một số nước ở châu Á từ năm 1945 đến năm 1991')).toBe('Một số nước ở châu Á từ năm 1945 đến năm 1991');
    expect(plainTitle('Chủ đề 3. Bảo vệ chủ quyền')).toBe('Bảo vệ chủ quyền');
    expect(plainTitle('Chiến dịch lịch sử Điện Biên Phủ (1954)')).toBe('Chiến dịch lịch sử Điện Biên Phủ (1954)');
  });
});
