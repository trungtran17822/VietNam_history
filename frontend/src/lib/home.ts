// UI-free rules behind the two dashboards: which lesson leads the page, how the library filters,
// and the short date shown on cards.
import { getLessonChapter, getLessonModeKind, type LessonModeKind } from './illustration';
import type { AppLesson } from './storage';
import { fold } from './text';

/** The teacher's next class: today's lesson, else the next scheduled one, else the pilot, else the earliest. */
export function nextClassLesson<T extends AppLesson>(lessons: T[], now: string): T | null {
  const byDate = [...lessons].sort((a, b) => a.date.localeCompare(b.date));
  return (
    byDate.find((l) => l.date === now) ??
    byDate.find((l) => l.status === 'Đã lên lịch' && l.date >= now) ??
    byDate.find((l) => l.isPilot) ??
    byDate[0] ??
    null
  );
}

/** What "Học tiếp" opens: the lesson opened last if it is still in the list, else the pilot, else the first. */
export function continueLesson<T extends AppLesson>(lessons: T[], lastId: string | null): { lesson: T; resumed: boolean } | null {
  const last = lastId ? lessons.find((l) => l.id === lastId) : undefined;
  if (last) return { lesson: last, resumed: true };
  const lesson = lessons.find((l) => l.isPilot) ?? lessons[0];
  return lesson ? { lesson, resumed: false } : null;
}

export type LibraryFilter = { status: string; kind: 'all' | LessonModeKind; chapter: string; query: string };
export const NO_FILTER: LibraryFilter = { status: 'all', kind: 'all', chapter: 'all', query: '' };

export function filterLessons<T extends AppLesson>(lessons: T[], filter: LibraryFilter): T[] {
  const q = fold(filter.query.trim());
  return lessons.filter((l) => {
    if (filter.status !== 'all' && l.status !== filter.status) return false;
    if (filter.kind !== 'all' && getLessonModeKind(l) !== filter.kind) return false;
    if (filter.chapter !== 'all' && getLessonChapter(l).id !== filter.chapter) return false;
    if (q && !fold(`${l.title} ${l.class} ${l.era} ${l.subtitle ?? ''} ${l.objectives ?? ''}`).includes(q)) return false;
    return true;
  });
}

export const isFiltered = (filter: LibraryFilter) =>
  filter.status !== 'all' || filter.kind !== 'all' || filter.chapter !== 'all' || filter.query.trim() !== '';

/** "2026-10-25" → "25/10"; anything else is shown as given. */
export function shortDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}` : iso ?? '';
}
