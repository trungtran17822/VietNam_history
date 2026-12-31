// The library of one grade: every lesson and chủ đề of its Kết nối tri thức book, chapter by chapter.
// A textbook lesson the teacher has written shows its lesson card; one not written yet shows a "Chưa soạn"
// card whose "Soạn bài" button opens a blank draft with the textbook title. Rules live in lib/grade-library.ts.
import { useMemo, useState } from 'react';
import type { CurriculumMap } from '@schemas/curriculum.schema';
import {
  countEntries,
  filterGradeLibrary,
  gradeLibrary,
  knttBooks,
  NO_GRADE_FILTER,
  PLANNED,
  type GradeFilter,
  type KnttPlace,
  type TocRow
} from '../../lib/grade-library';
import { getLessonModeKind } from '../../lib/illustration';
import type { AppLesson } from '../../lib/storage';
import { Icon } from '../ui';
import { LessonCard } from './LessonCard';

const STATUSES = [['all', 'Tất cả'], ['Đã dạy', 'Đã phát hành'], ['Đã lên lịch', 'Lên lịch'], ['Nháp', 'Nháp'], [PLANNED, 'Chưa soạn']] as const;

export function GradeLibrary({ grade, map, failed, onRetry, lessons, onChanged, onDelete, onCompose }: {
  grade: number;
  map: CurriculumMap | undefined;
  failed: boolean;
  onRetry: () => void;
  lessons: AppLesson[];
  onChanged: () => void;
  onDelete: (lesson: AppLesson) => void;
  onCompose: (row: TocRow, place: KnttPlace) => void;
}) {
  const [filter, setFilter] = useState<GradeFilter>(NO_GRADE_FILTER);
  const set = (patch: Partial<GradeFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const sections = useMemo(() => (map ? gradeLibrary(map, grade, lessons) : []), [map, grade, lessons]);
  const shown = useMemo(() => filterGradeLibrary(sections, filter, getLessonModeKind), [sections, filter]);
  const total = countEntries(sections);
  const planned = countEntries(sections, (e) => e.kind === 'planned');
  const shownCount = countEntries(shown);
  const book = map ? knttBooks(map, grade)[0] : undefined;
  const source = book?.tocSources.find((s) => s.startsWith('https://'));
  const countOf = (status: string) =>
    status === 'all' ? total : countEntries(sections, (e) => (status === PLANNED ? e.kind === 'planned' : e.kind === 'lesson' && e.lesson.status === status));

  return (
    <section className="library grade-library" aria-labelledby="library-title">
      <div className="library-head reveal">
        <div>
          <h2 id="library-title" className="classroom-list-title">
            Thư viện bài giảng · Khối {grade}{' '}
            {map && <span className="library-count">{shownCount === total ? total : `${shownCount}/${total}`}</span>}
          </h2>
          {book && (
            <p className="grade-library-sub">
              {book.title} · Kết nối tri thức với cuộc sống · {total - planned} đã soạn, {planned} chưa soạn
            </p>
          )}
        </div>
        <label className="library-search">
          <span className="sr-only">Tìm bài</span>
          <Icon name="search" className="icon library-search-icon" />
          <input id="input-search-lessons" className="field" type="search" placeholder="Tìm bài, chủ đề, lớp…" value={filter.query} onChange={(e) => set({ query: e.target.value })} />
        </label>
      </div>

      {!map ? (
        failed ? (
          <div className="library-empty">
            <p>Chưa tải được danh mục bài của khối {grade}.</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>Thử lại</button>
          </div>
        ) : (
          <p className="library-empty" role="status">Đang tải bài giảng khối {grade}…</p>
        )
      ) : (
        <>
          <div className="classroom-library-tools library-tools">
            <div className="library-filter-scroll" role="group" aria-label="Lọc theo trạng thái">
              {STATUSES.map(([value, label]) => (
                <button key={value} type="button" className="chip" data-filter={value} aria-pressed={filter.status === value} onClick={() => set({ status: value })}>
                  {label} <span className="muted tabular-nums">{countOf(value)}</span>
                </button>
              ))}
            </div>
            <div className="library-selects">
              <label className="library-select">
                <span className="sr-only">Loại bài</span>
                <select className="field" value={filter.kind} onChange={(e) => set({ kind: e.target.value as GradeFilter['kind'] })}>
                  <option value="all">Mọi loại bài</option>
                  <option value="diorama_3d">Sa bàn 3D</option>
                  <option value="storytime_pov">Kể chuyện</option>
                </select>
              </label>
              <label className="library-select">
                <span className="sr-only">Chương, chủ đề</span>
                <select className="field" value={filter.chapter} onChange={(e) => set({ chapter: e.target.value })}>
                  <option value="all">Mọi chương, chủ đề</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>{s.label ? `${s.label} · ${s.title}` : s.title}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div id="teacher-lessons-grid" className="grade-sections" key={grade}>
            {shown.map((section) => (
              <section key={section.id} className="grade-section" data-section={section.id} aria-labelledby={`grade-section-${section.id}`}>
                <h3 id={`grade-section-${section.id}`} className="grade-section-title">
                  {section.label && <small>{section.label}</small>}
                  {section.title}
                </h3>
                <div className="library-grid">
                  {section.entries.map((entry) =>
                    entry.kind === 'lesson' ? (
                      <LessonCard key={entry.key} lesson={entry.lesson} role="teacher" onChanged={onChanged} onDelete={onDelete} place={entry.place.label ? entry.place : undefined} />
                    ) : (
                      <PlannedCard key={entry.key} grade={grade} row={entry.row} place={entry.place} onCompose={onCompose} />
                    )
                  )}
                </div>
              </section>
            ))}
            {!shown.length && (
              <div className="library-empty">
                <p>Không có bài nào khớp.</p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFilter(NO_GRADE_FILTER)}>Đặt lại bộ lọc</button>
              </div>
            )}
          </div>

          {book && (
            <p className="grade-library-source">
              Danh mục bài theo {book.title}, bộ Kết nối tri thức với cuộc sống ({book.publisher}), đối chiếu từ nguồn thứ cấp, chờ chuyên gia duyệt.
              {source && <> <a href={source} target="_blank" rel="noreferrer">Nguồn danh mục ↗</a></>}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** A textbook lesson nobody has written yet: its number, chapter and title, and one way to start it. */
function PlannedCard({ grade, row, place, onCompose }: { grade: number; row: TocRow; place: KnttPlace; onCompose: (row: TocRow, place: KnttPlace) => void }) {
  return (
    <article className="lesson-card lesson-planned-card" data-planned={row.id}>
      <div className="lesson-card-art planned-art" aria-hidden="true">
        <span className="planned-art-label">{row.label}</span>
        <span className="planned-art-book">Kết nối tri thức · Lớp {grade}</span>
      </div>
      <div className="lesson-card-body">
        <p className="lesson-card-meta">
          <span className="truncate">{place.chapterLabel}</span>
          <span className="status-chip planned">Chưa soạn</span>
        </p>
        <h3 className="lesson-card-title">{row.title}</h3>
        <div className="lesson-card-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCompose(row, place)} aria-label={`Soạn bài: ${row.title}`}>
            <Icon name="edit" /> Soạn bài
          </button>
        </div>
      </div>
    </article>
  );
}
