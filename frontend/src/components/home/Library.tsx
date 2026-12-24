// The library under a dashboard: search, one row of status chips (teachers), two small selects,
// then the cards. Filters are plain state; the rules live in lib/home.ts.
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { CURRICULUM_CHAPTERS, getLessonChapter } from '../../lib/illustration';
import { filterLessons, isFiltered, NO_FILTER, type LibraryFilter } from '../../lib/home';
import type { AppLesson } from '../../lib/storage';
import { Icon } from '../ui';

const STATUSES = [['all', 'Tất cả'], ['Đã dạy', 'Đã phát hành'], ['Đã lên lịch', 'Lên lịch'], ['Nháp', 'Nháp']] as const;

export function Library({ lessons, role, title, renderCard, empty }: {
  lessons: AppLesson[];
  role: 'teacher' | 'student';
  title: string;
  renderCard: (lesson: AppLesson) => ReactNode;
  empty?: ReactNode;
}) {
  const [filter, setFilter] = useState<LibraryFilter>(NO_FILTER);
  const set = (patch: Partial<LibraryFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const shown = useMemo(() => filterLessons(lessons, filter), [lessons, filter]);
  const chapters = useMemo(() => {
    const present = new Set(lessons.map((l) => getLessonChapter(l).id));
    return CURRICULUM_CHAPTERS.filter((c) => present.has(c.id));
  }, [lessons]);

  return (
    <section className="library" aria-labelledby="library-title">
      <div className="library-head reveal">
        <h2 id="library-title" className="classroom-list-title">
          {title} <span className="library-count">{shown.length === lessons.length ? lessons.length : `${shown.length}/${lessons.length}`}</span>
        </h2>
        <label className="library-search">
          <span className="sr-only">Tìm bài</span>
          <Icon name="search" className="icon library-search-icon" />
          <input id="input-search-lessons" className="field" type="search" placeholder="Tìm bài, lớp, năm…" value={filter.query} onChange={(e) => set({ query: e.target.value })} />
        </label>
      </div>

      <div className="classroom-library-tools library-tools">
        {role === 'teacher' && (
          <div className="library-filter-scroll" role="group" aria-label="Lọc theo trạng thái">
            {STATUSES.map(([value, label]) => (
              <button key={value} type="button" className="chip" data-filter={value} aria-pressed={filter.status === value} onClick={() => set({ status: value })}>
                {label} <span className="muted tabular-nums">{value === 'all' ? lessons.length : lessons.filter((l) => l.status === value).length}</span>
              </button>
            ))}
          </div>
        )}
        <div className="library-selects">
          <label className="library-select">
            <span className="sr-only">Loại bài</span>
            <select className="field" value={filter.kind} onChange={(e) => set({ kind: e.target.value as LibraryFilter['kind'] })}>
              <option value="all">Mọi loại bài</option>
              <option value="diorama_3d">Sa bàn 3D</option>
              <option value="storytime_pov">Kể chuyện</option>
            </select>
          </label>
          {chapters.length > 1 && (
            <label className="library-select">
              <span className="sr-only">Chương</span>
              <select className="field" value={filter.chapter} onChange={(e) => set({ chapter: e.target.value })}>
                <option value="all">Mọi chương</option>
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>{c.shortLabel} · {c.label}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      <div id={role === 'teacher' ? 'teacher-lessons-grid' : 'student-lessons-grid'} className="library-grid stagger">
        {shown.map((lesson) => <Fragment key={lesson.id}>{renderCard(lesson)}</Fragment>)}
        {!shown.length && (
          <div className="library-empty">
            {lessons.length && isFiltered(filter) ? (
              <>
                <p>Không có bài nào khớp.</p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFilter(NO_FILTER)}>Đặt lại bộ lọc</button>
              </>
            ) : (
              empty ?? <p>Chưa có bài nào.</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
