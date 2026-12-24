import { describe, expect, it } from 'vitest';
import { continueLesson, filterLessons, isFiltered, NO_FILTER, nextClassLesson, shortDate } from './home';
import type { AppLesson } from './storage';

const lesson = (over: Partial<AppLesson>): AppLesson =>
  ({ id: 'x', title: 'Bài', date: '2026-10-01', status: 'Nháp', class: '9A1', era: '', sections: [], questions: [], ...over }) as AppLesson;

const pilot = lesson({ id: 'ngoc-hoi-ha-hoi-1789', title: 'Trận Ngọc Hồi - Hạ Hồi', date: '2026-10-27', status: 'Đã dạy', isPilot: true, simulation: {} as never, factions: {} as never });
const draft = lesson({ id: 'bai-8-cach-mang-thang-tam-1945', title: 'Bài 8. Cách mạng tháng Tám năm 1945', date: '2026-12-12', status: 'Nháp', explorationMode: 'timeline' as never });
const soon = lesson({ id: 'bai-1-lien-xo', title: 'Bài 1. Nước Nga và Liên Xô', date: '2026-12-30', status: 'Đã lên lịch', class: '9A2', explorationMode: 'ussr_charts' as never });

describe('dashboard rules', () => {
  it("the teacher's next class: today, then the next scheduled, then the pilot", () => {
    expect(nextClassLesson([pilot, draft, soon], '2026-12-12')?.id).toBe(draft.id);
    expect(nextClassLesson([pilot, draft, soon], '2026-12-23')?.id).toBe(soon.id);
    expect(nextClassLesson([pilot, draft, soon], '2027-01-05')?.id).toBe(pilot.id);
    expect(nextClassLesson([], '2026-12-23')).toBeNull();
  });

  it('"Học tiếp" resumes the lesson opened last, else starts with the pilot', () => {
    expect(continueLesson([draft, pilot], draft.id)).toEqual({ lesson: draft, resumed: true });
    expect(continueLesson([draft, pilot], 'gone')).toEqual({ lesson: pilot, resumed: false });
    expect(continueLesson([draft], null)).toEqual({ lesson: draft, resumed: false });
    expect(continueLesson([], null)).toBeNull();
  });

  it('library filters combine status, kind, chapter and an accent-free search', () => {
    const all = [pilot, draft, soon];
    expect(filterLessons(all, NO_FILTER)).toHaveLength(3);
    expect(filterLessons(all, { ...NO_FILTER, status: 'Nháp' }).map((l) => l.id)).toEqual([draft.id]);
    expect(filterLessons(all, { ...NO_FILTER, kind: 'diorama_3d' }).map((l) => l.id)).toEqual([pilot.id]);
    expect(filterLessons(all, { ...NO_FILTER, chapter: 'c1' }).map((l) => l.id)).toEqual([soon.id]);
    expect(filterLessons(all, { ...NO_FILTER, query: 'cach mang' }).map((l) => l.id)).toEqual([draft.id]);
    expect(filterLessons(all, { ...NO_FILTER, query: '9a2' }).map((l) => l.id)).toEqual([soon.id]);
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(isFiltered({ ...NO_FILTER, query: '  ' })).toBe(false);
    expect(isFiltered({ ...NO_FILTER, chapter: 'c2' })).toBe(true);
  });

  it('cards show a short day/month date', () => {
    expect(shortDate('2026-10-25')).toBe('25/10');
    expect(shortDate('25/10/2026')).toBe('25/10/2026');
    expect(shortDate('')).toBe('');
  });
});
