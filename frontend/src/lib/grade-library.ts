// UI-free rules behind the teacher's grade picker: which grade a lesson belongs to, and where it sits
// in the Kết nối tri thức textbook of that grade. The textbook catalogue comes from content/compiled/curriculum.json.
import type { CurriculumMap, Textbook, TextbookLesson } from '@schemas/curriculum.schema';
import type { LessonModeKind } from './illustration';
import { blankLesson } from './intake';
import type { AppLesson } from './storage';
import { fold } from './text';

export const KNTT_SERIES = 'Kết nối tri thức với cuộc sống';
export const GRADES = [6, 7, 8, 9, 10, 11, 12] as const;

const GRADE_IN_TEXT = /(?:^|\D)(1[0-2]|[6-9])(?!\d)/;

/** The lesson's grade: its "Khối N" field, else the class name ("9A1"), else null. */
export function lessonGrade(lesson: { grade?: string; class?: string }): number | null {
  const match = GRADE_IN_TEXT.exec(lesson.grade ?? '') ?? GRADE_IN_TEXT.exec(lesson.class ?? '');
  return match ? Number(match[1]) : null;
}

export function lessonsOfGrade<T extends { grade?: string; class?: string }>(lessons: T[], grade: number | null): T[] {
  return grade === null ? lessons : lessons.filter((lesson) => lessonGrade(lesson) === grade);
}

/** One group of the table of contents: a chapter, the chủ đề chung, or the separate chuyên đề book. */
export type TocGroup = { id: string; label: string; title: string; rows: TocRow[] };
export type TocRow = { id: string; label: string; title: string; appLessonIds: string[] };

/** The KNTT books of a grade, the main textbook first (grades 10–12 also have a chuyên đề book). */
export function knttBooks(map: CurriculumMap, grade: number): Textbook[] {
  return map.books
    .filter((book) => book.series === KNTT_SERIES && book.grade === grade)
    .sort((a, b) => Number(a.kind === 'chuyen-de') - Number(b.kind === 'chuyen-de'));
}

const isTopic = (lesson: TextbookLesson) => /-chu-de-chung-\d+$/.test(lesson.id);

function rowLabel(book: Textbook, lesson: TextbookLesson): string {
  if (book.kind === 'chuyen-de') return `Chuyên đề ${lesson.number}`;
  return isTopic(lesson) ? `Chủ đề ${lesson.number}` : `Bài ${lesson.number}`;
}

/** "Chương 1: Thế giới…" → ["Chương 1", "Thế giới…"]; a heading without a label keeps its text. */
export function splitHeading(heading: string): { label: string; title: string } {
  const match = /^((?:Chương|Chủ đề)\s+\d+)\s*[:.]\s*(.+)$/i.exec(heading.trim());
  if (!match) return { label: '', title: heading.trim() };
  return { label: match[1].replace(/^chủ đề/i, 'Chủ đề'), title: match[2] };
}

/** The KNTT table of contents of a grade in book order, grouped by chapter. */
export function knttContents(map: CurriculumMap, grade: number): TocGroup[] {
  const groups: TocGroup[] = [];
  for (const book of knttBooks(map, grade)) {
    for (const lesson of book.lessons) {
      const heading = book.kind === 'chuyen-de' ? 'Chuyên đề học tập' : lesson.chapter;
      const key = `${book.id}:${heading}`;
      let group = groups.find((g) => g.id === key);
      if (!group) {
        group = { id: key, ...splitHeading(heading), rows: [] };
        groups.push(group);
      }
      group.rows.push({ id: lesson.id, label: rowLabel(book, lesson), title: lesson.title, appLessonIds: lesson.appLessonIds ?? [] });
    }
  }
  return groups;
}

/** Where a library entry sits in the KNTT book of its grade. `order` follows the book. */
export type KnttPlace = { order: number; chapterId: string; chapterLabel: string; chapterTitle: string; label: string; title: string };

/** One card of the grade library: a lesson the teacher has, or a textbook lesson nobody has written yet. */
export type GradeEntry<T> =
  | { kind: 'lesson'; key: string; lesson: T; place: KnttPlace }
  | { kind: 'planned'; key: string; row: TocRow; place: KnttPlace };
export type GradeSection<T> = { id: string; label: string; title: string; entries: GradeEntry<T>[] };

export const OTHER_SECTION = 'other';

type LibraryLesson = Pick<AppLesson, 'id' | 'title' | 'grade' | 'class'>;

/**
 * The whole grade as the library shows it: every lesson and chủ đề of the KNTT book(s) in book order, grouped by
 * chapter. A row shows the teacher's lessons that cover it (linked in the curriculum map, or a draft titled like
 * the row), else one "planned" card. Lessons of the grade the book does not place come last, under "Bài khác".
 */
export function gradeLibrary<T extends LibraryLesson>(map: CurriculumMap, grade: number, lessons: T[]): GradeSection<T>[] {
  const own = lessonsOfGrade(lessons, grade);
  const used = new Set<string>();
  const sections: GradeSection<T>[] = [];
  let order = 0;
  for (const group of knttContents(map, grade)) {
    const section: GradeSection<T> = { id: group.id, label: group.label, title: group.title, entries: [] };
    for (const row of group.rows) {
      order += 1;
      const place: KnttPlace = { order, chapterId: group.id, chapterLabel: group.label || group.title, chapterTitle: group.title, label: row.label, title: row.title };
      const rowTitle = fold(row.title);
      const covering = own.filter((l) => !used.has(l.id) && (row.appLessonIds.includes(l.id) || fold(plainTitle(l.title)) === rowTitle));
      covering.sort((a, b) => rank(row.appLessonIds, a.id) - rank(row.appLessonIds, b.id));
      for (const lesson of covering) {
        used.add(lesson.id);
        section.entries.push({ kind: 'lesson', key: lesson.id, lesson, place });
      }
      if (!covering.length) section.entries.push({ kind: 'planned', key: row.id, row, place });
    }
    sections.push(section);
  }
  const rest = own.filter((l) => !used.has(l.id));
  if (rest.length) {
    const title = 'Bài khác (ngoài mục lục SGK)';
    sections.push({
      id: OTHER_SECTION,
      label: '',
      title,
      entries: rest.map((lesson) => ({
        kind: 'lesson' as const,
        key: lesson.id,
        lesson,
        place: { order: Number.POSITIVE_INFINITY, chapterId: OTHER_SECTION, chapterLabel: 'Bài khác', chapterTitle: title, label: '', title: lesson.title }
      }))
    });
  }
  return sections;
}

const rank = (ids: string[], id: string) => (ids.includes(id) ? ids.indexOf(id) : ids.length);

/** Status "planned" keeps only the textbook lessons nobody has written yet. */
export const PLANNED = 'planned';
export type GradeFilter = { status: string; kind: 'all' | LessonModeKind; chapter: string; query: string };
export const NO_GRADE_FILTER: GradeFilter = { status: 'all', kind: 'all', chapter: 'all', query: '' };

export function filterGradeLibrary<T extends LibraryLesson & { status?: string; era?: string; subtitle?: string; objectives?: string }>(
  sections: GradeSection<T>[],
  filter: GradeFilter,
  kindOf: (lesson: T) => LessonModeKind
): GradeSection<T>[] {
  const q = fold(filter.query.trim());
  const keep = (entry: GradeEntry<T>, section: GradeSection<T>) => {
    if (filter.chapter !== 'all' && section.id !== filter.chapter) return false;
    if (entry.kind === 'planned') {
      if (filter.status !== 'all' && filter.status !== PLANNED) return false;
      if (filter.kind !== 'all') return false;
    } else {
      if (filter.status !== 'all' && entry.lesson.status !== filter.status) return false;
      if (filter.kind !== 'all' && kindOf(entry.lesson) !== filter.kind) return false;
    }
    if (!q) return true;
    // The same fields the whole-library search reads (lib/home.ts filterLessons), plus the textbook row.
    const l = entry.kind === 'lesson' ? entry.lesson : undefined;
    const own = l ? `${l.title} ${l.class} ${l.era ?? ''} ${l.subtitle ?? ''} ${l.objectives ?? ''}` : '';
    return fold(`${entry.place.label} ${entry.place.title} ${section.label} ${section.title} ${own}`).includes(q);
  };
  return sections
    .map((section) => ({ ...section, entries: section.entries.filter((entry) => keep(entry, section)) }))
    .filter((section) => section.entries.length > 0);
}

export const countEntries = <T>(sections: GradeSection<T>[], test: (entry: GradeEntry<T>) => boolean = () => true) =>
  sections.reduce((n, section) => n + section.entries.filter(test).length, 0);

/** A blank draft for a textbook lesson nobody has written yet: the row's title and grade, nothing invented. */
export function draftForRow(row: TocRow, place: KnttPlace, grade: number, teacher: string): AppLesson {
  const draft = blankLesson(teacher);
  return {
    ...draft,
    title: row.title,
    subtitle: `${row.label} · ${place.chapterLabel === place.chapterTitle ? place.chapterTitle : `${place.chapterLabel}: ${place.chapterTitle}`} · SGK ${KNTT_SERIES}`,
    grade: `Khối ${grade}`,
    class: `Lớp ${grade}`,
    objectives: '',
    focusQuestion: ''
  };
}

/** A title without the "Bài 13." numbering of another textbook, for showing it under a KNTT number. */
export function plainTitle(title: string): string {
  return title.replace(/^(?:Bài|Chủ đề)\s+\d+\s*[.:]\s*/i, '').trim() || title;
}
