// The "Chương trình & SGK" page without the UI: the Ministry's history programme by grade, the three textbook
// series' tables of contents, and the links between them and the app's own lessons (content/compiled/curriculum.json).
import type { CurriculumMap, CurriculumTopic, Textbook, TextbookLesson } from '@schemas/index';
import { fold } from './text';

export const GRADES = [6, 7, 8, 9, 10, 11, 12] as const;
export const DEFAULT_GRADE = 9; // the app's own lessons follow Lịch sử và Địa lí 9
export const ALL_GRADES = 0;

export const SERIES = [
  { key: 'kntt', name: 'Kết nối tri thức với cuộc sống', short: 'Kết nối tri thức' },
  { key: 'ctst', name: 'Chân trời sáng tạo', short: 'Chân trời sáng tạo' },
  { key: 'cd', name: 'Cánh diều', short: 'Cánh diều' }
] as const;
export type SeriesKey = (typeof SERIES)[number]['key'];

export type CurriculumView = 'program' | 'books';
export type CurriculumSearch = { view?: CurriculumView; grade?: number; series?: SeriesKey; q?: string };

/** Sanitise `?view=&grade=&series=&q=`; defaults are left out so the plain URL stays `#/curriculum`. */
export function validateCurriculumSearch(raw: Record<string, unknown>): CurriculumSearch {
  const out: CurriculumSearch = {};
  if (raw.view === 'books') out.view = 'books';
  const grade = Number(raw.grade);
  if ((grade === ALL_GRADES || (GRADES as readonly number[]).includes(grade)) && grade !== DEFAULT_GRADE && raw.grade !== undefined && raw.grade !== '') out.grade = grade;
  if (SERIES.some((s) => s.key === raw.series)) out.series = raw.series as SeriesKey;
  if (typeof raw.q === 'string' && raw.q.trim()) out.q = raw.q.slice(0, 80);
  return out;
}

export const seriesOf = (book: Pick<Textbook, 'series'>) => SERIES.find((s) => s.name === book.series) ?? SERIES[0];

/**
 * Grade 6-9: one Lịch sử và Địa lí book per series (history part); 10-12: the Lịch sử book, then its chuyên đề
 * book. Grade 0: every grade, in grade order.
 */
export function booksFor(map: CurriculumMap, grade: number, series?: SeriesKey): Textbook[] {
  const order = (b: Textbook) => b.grade * 100 + SERIES.findIndex((s) => s.name === b.series) * 10 + (b.kind === 'sgk' ? 0 : 1);
  return map.books
    .filter((b) => (grade === ALL_GRADES || b.grade === grade) && (!series || seriesOf(b).key === series))
    .sort((a, b) => order(a) - order(b));
}

/** The book's lessons, grouped by chapter in book order. */
export function chaptersOf(lessons: readonly TextbookLesson[]): { chapter: string; lessons: TextbookLesson[] }[] {
  const out: { chapter: string; lessons: TextbookLesson[] }[] = [];
  for (const lesson of lessons) {
    const last = out[out.length - 1];
    if (last && last.chapter === lesson.chapter) last.lessons.push(lesson);
    else out.push({ chapter: lesson.chapter, lessons: [lesson] });
  }
  return out;
}

export type TopicLesson = { book: Textbook; lesson: TextbookLesson };

/** Every textbook lesson that teaches each programme topic, series by series. */
export function lessonsByTopic(map: CurriculumMap): Map<string, TopicLesson[]> {
  const out = new Map<string, TopicLesson[]>();
  for (const book of map.books) {
    for (const lesson of book.lessons) {
      for (const topicId of lesson.topicIds ?? []) out.set(topicId, [...(out.get(topicId) ?? []), { book, lesson }]);
    }
  }
  return out;
}

/** The app lessons (ids) a programme topic leads to, through the textbook lessons they follow. */
export function appLessonsByTopic(map: CurriculumMap): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const book of map.books) {
    for (const lesson of book.lessons) {
      for (const topicId of lesson.topicIds ?? []) {
        const ids = new Set([...(out.get(topicId) ?? []), ...(lesson.appLessonIds ?? [])]);
        if (ids.size) out.set(topicId, [...ids]);
      }
    }
  }
  return out;
}

export function topicTitles(map: CurriculumMap): Map<string, string> {
  return new Map(map.grades.flatMap((g) => g.topics.map((t) => [t.id, t.title] as const)));
}

const syllables = (text: string) => fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * The query as a run of whole syllables, diacritics ignored ("dien bien phu" finds "Điện Biên Phủ"); the last one
 * may be cut short while typing ("hoang s"). Syllables apart do not match: "hoàng sa" must not find "Hoàng thành …
 * sa mạc".
 */
export function matcher(query: string): (text: string) => boolean {
  const q = syllables(query);
  return (text) => {
    if (!q.length) return true;
    const t = syllables(text);
    for (let i = 0; i + q.length <= t.length; i += 1) {
      let ok = true;
      for (let j = 0; j < q.length && ok; j += 1) ok = j === q.length - 1 ? t[i + j].startsWith(q[j]) : t[i + j] === q[j];
      if (ok) return true;
    }
    return false;
  };
}

export type TopicHit = { grade: number; topic: CurriculumTopic };

/** Topics of a grade (0: every grade) whose title, contents or requirements match the query. */
export function findTopics(map: CurriculumMap, grade: number, query = ''): TopicHit[] {
  const match = matcher(query);
  return map.grades
    .filter((g) => grade === ALL_GRADES || g.grade === grade)
    .flatMap((g) => g.topics.map((topic) => ({ grade: g.grade, topic })))
    .filter(({ topic }) => match([topic.title, ...topic.contents, ...topic.requirements].join(' ')));
}

/** A book's lessons whose title or chapter match the query. */
export function findLessons(book: Textbook, query = ''): TextbookLesson[] {
  const match = matcher(query);
  return book.lessons.filter((l) => match(`${l.chapter} ${l.title}`));
}

/** "Bài 16" or "Chủ đề chung 2" or "Chuyên đề 1": how the book names the lesson. */
export function lessonLabel(lesson: Pick<TextbookLesson, 'number' | 'chapter'>): string {
  if (lesson.chapter === 'Chủ đề chung') return `Chủ đề chung ${lesson.number}`;
  if (lesson.chapter === 'Chuyên đề học tập') return `Chuyên đề ${lesson.number}`;
  return `Bài ${lesson.number}`;
}

export const totals = (map: CurriculumMap) => ({
  topics: map.grades.reduce((n, g) => n + g.topics.length, 0),
  requirements: map.grades.reduce((n, g) => n + g.topics.reduce((m, t) => m + t.requirements.length, 0), 0),
  books: map.books.length,
  lessons: map.books.reduce((n, b) => n + b.lessons.length, 0),
  official: map.books.filter((b) => b.verifiedBy === 'official').length
});
