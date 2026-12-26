// "Chương trình & SGK" (#/curriculum): the Ministry's history programme by grade, and the tables of contents of
// the three textbook series, linked to each other and to the app's lessons. Catalogue only: no textbook text.
import { Link } from '@tanstack/react-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { CurriculumMap, Textbook } from '@schemas/index';
import {
  ALL_GRADES,
  appLessonsByTopic,
  booksFor,
  chaptersOf,
  DEFAULT_GRADE,
  findLessons,
  findTopics,
  GRADES,
  lessonLabel,
  lessonsByTopic,
  SERIES,
  seriesOf,
  topicTitles,
  totals,
  type CurriculumSearch,
  type CurriculumView,
  type TopicLesson
} from '../../lib/curriculum-view';
import { getAllLessons } from '../../lib/storage';
import { fold } from '../../lib/text';
import { useIndicator } from '../../lib/use-motion';

type Props = { map: CurriculumMap; search: CurriculumSearch; onSearch: (next: CurriculumSearch, replace?: boolean) => void };

const VIEWS: { id: CurriculumView; label: string }[] = [
  { id: 'program', label: 'Theo chương trình' },
  { id: 'books', label: 'Theo sách giáo khoa' }
];

/** The book's chapter already names the programme topic ("Chủ đề 1: Lịch sử và sử học" / "LỊCH SỬ VÀ SỬ HỌC"). */
const sameAsChapter = (chapter: string, topic = '') => Boolean(topic) && fold(chapter).includes(fold(topic).trim());

function sourceLabel(source: string) {
  if (source.startsWith('file:')) return { text: 'sách in (bản lưu trong dự án)', href: null };
  try {
    return { text: new URL(source).hostname.replace(/^www\./, ''), href: source };
  } catch {
    return { text: source, href: null };
  }
}

export function CurriculumPage({ map, search, onSearch }: Props) {
  const view = search.view ?? 'program';
  const grade = search.grade ?? DEFAULT_GRADE;
  const [query, setQuery] = useState(search.q ?? '');
  useEffect(() => setQuery(search.q ?? ''), [search.q]);

  const counts = useMemo(() => totals(map), [map]);
  const byTopic = useMemo(() => lessonsByTopic(map), [map]);
  const appByTopic = useMemo(() => appLessonsByTopic(map), [map]);
  const titles = useMemo(() => topicTitles(map), [map]);
  // The teacher's own lessons (titles for the links); the store is read once per page.
  const appTitles = useMemo(() => new Map(getAllLessons().map((l) => [l.id, l.title])), []);
  const tabsRef = useIndicator<HTMLDivElement>(view);

  const update = (patch: Partial<CurriculumSearch>, replace = false) => onSearch({ ...search, ...patch }, replace);
  const clear = useCallback(() => onSearch({ ...search, q: undefined }), [onSearch, search]);
  const q = search.q ?? '';

  return (
    <main id="view-curriculum" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8">
      <p className="text-xs font-semibold uppercase tracking-wider text-[#0A2920]/75">Tra cứu cho giáo viên</p>
      <h1 className="mt-1 font-heading text-3xl font-bold text-[#0A2920]">Chương trình và sách giáo khoa Lịch sử</h1>
      <p className="mt-2 muted">
        Lớp 6 đến lớp 12 · {counts.topics} chủ đề, {counts.requirements} yêu cầu cần đạt · {counts.books} cuốn của ba bộ sách, {counts.lessons} bài
      </p>
      <p className="mt-3 rounded-lg border border-[#C8A96A]/60 bg-[#F7F2E7] px-3 py-2 text-sm text-[#0A2920]">{map.notice}</p>
      <details className="disclosure mt-3 text-sm">
        <summary className="cursor-pointer py-1 font-semibold">Văn bản chương trình đã dùng</summary>
        <ul className="mt-2 space-y-2">
          {map.programs.map((p) => (
            <li key={p.id}>
              <span className="font-semibold">{p.title}</span>. {p.legalBasis}.{' '}
              <a href={p.url} target="_blank" rel="noreferrer">Xem văn bản</a>
            </li>
          ))}
        </ul>
      </details>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div ref={tabsRef} role="tablist" aria-label="Cách xem" className="ind-host ind-pill flex gap-2">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              id={`curriculum-tab-${v.id}`}
              aria-selected={view === v.id}
              aria-controls="curriculum-results"
              onClick={() => update({ view: v.id })}
              className={`seg-item min-h-[44px] rounded-xl border px-4 py-2 text-sm font-bold ${view === v.id ? 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A]' : 'border-transparent text-[#0A2920] hover:bg-[#0A2920]/[0.07]'}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <form className="w-full sm:w-80" role="search" onSubmit={(e) => e.preventDefault()}>
          <label className="label" htmlFor="curriculum-search">{view === 'program' ? 'Tìm chủ đề, yêu cầu cần đạt' : 'Tìm tên bài, tên chương'}</label>
          <input
            id="curriculum-search"
            type="search"
            className="field"
            value={query}
            placeholder="Ví dụ: Điện Biên Phủ, Hoàng Sa"
            onChange={(e) => {
              setQuery(e.target.value);
              update({ q: e.target.value }, true);
            }}
          />
        </form>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Lớp">
        {[...GRADES, ALL_GRADES].map((g) => (
          <button key={g} type="button" className="chip" aria-pressed={grade === g} onClick={() => update({ grade: g })}>
            {g === ALL_GRADES ? 'Mọi lớp' : `Lớp ${g}`}
          </button>
        ))}
      </div>
      {view === 'books' && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Bộ sách">
          <button type="button" className="chip" aria-pressed={!search.series} onClick={() => update({ series: undefined })}>Cả ba bộ</button>
          {SERIES.map((s) => (
            <button key={s.key} type="button" className="chip" aria-pressed={search.series === s.key} onClick={() => update({ series: s.key })}>
              {s.short}
            </button>
          ))}
        </div>
      )}

      <div id="curriculum-results" role="tabpanel" aria-labelledby={`curriculum-tab-${view}`} className="mt-6">
        {view === 'program' ? (
          <ProgramView map={map} grade={grade} query={q} byTopic={byTopic} appByTopic={appByTopic} appTitles={appTitles} onClear={clear} />
        ) : (
          <BooksView books={booksFor(map, grade, search.series)} query={q} titles={titles} appTitles={appTitles} onClear={clear} />
        )}
      </div>
    </main>
  );
}

function AppLessonLinks({ ids, appTitles }: { ids: readonly string[]; appTitles: Map<string, string> }) {
  const present = ids.filter((id) => appTitles.has(id));
  if (!present.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {present.map((id) => (
        <Link key={id} to="/lesson/$id" params={{ id }} className="rounded-lg border border-[#0A2920]/30 bg-[#0A2920]/[0.06] px-2.5 py-1 text-xs font-semibold text-[#0A2920] no-underline hover:bg-[#0A2920]/[0.12]">
          Bài giảng: {appTitles.get(id)}
        </Link>
      ))}
    </span>
  );
}

function NoMatch({ onClear }: { onClear: () => void }) {
  return (
    <div className="card p-6 text-center" role="status">
      <p className="font-semibold">Không tìm thấy mục nào khớp.</p>
      <p className="mt-1 text-sm muted">Thử từ ngắn hơn, chọn "Mọi lớp", hoặc đổi cách xem.</p>
      <button type="button" className="btn btn-secondary mt-3" onClick={onClear}>Xóa tìm kiếm</button>
    </div>
  );
}

const ProgramView = memo(function ProgramView({ map, grade, query, byTopic, appByTopic, appTitles, onClear }: {
  map: CurriculumMap;
  grade: number;
  query: string;
  byTopic: Map<string, TopicLesson[]>;
  appByTopic: Map<string, string[]>;
  appTitles: Map<string, string>;
  onClear: () => void;
}) {
  const hits = useMemo(() => findTopics(map, grade, query), [map, grade, query]);
  if (!hits.length) return <NoMatch onClear={onClear} />;
  return (
    <div className="space-y-4">
      <p className="text-sm muted" role="status">{hits.length} chủ đề{query ? ` khớp với "${query}"` : ''}</p>
      {hits.map(({ grade: g, topic }) => {
        const lessons = byTopic.get(topic.id) ?? [];
        return (
          <article key={topic.id} id={`topic-${topic.id}`} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="font-heading text-lg font-bold text-[#0A2920]">{topic.title}</h2>
              <span className="rounded-full bg-[#0A2920]/[0.07] px-2.5 py-0.5 text-xs font-semibold text-[#0A2920]">Lớp {g}</span>
            </div>
            {topic.contents.length > 0 && <p className="mt-1 text-sm muted">{topic.contents.join(' · ')}</p>}
            {topic.requirements.length > 0 && (
              <details className="disclosure mt-3">
                <summary className="cursor-pointer py-1 text-sm font-semibold">Yêu cầu cần đạt ({topic.requirements.length})</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {topic.requirements.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </details>
            )}
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {SERIES.map((s) => {
                const inSeries = lessons.filter((l) => seriesOf(l.book).key === s.key);
                return (
                  <div key={s.key} className="rounded-lg border border-[#0A2920]/15 bg-[#F7F2E7]/50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#0A2920]/80">{s.short}</p>
                    {inSeries.length ? (
                      <ul className="mt-1 space-y-1 text-sm">
                        {inSeries.map(({ book, lesson }) => (
                          <li key={lesson.id}>
                            <span className="font-semibold">{lessonLabel(lesson)}.</span> {lesson.title}
                            {book.kind === 'chuyen-de' && <span className="muted"> (chuyên đề)</span>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-sm muted">Chưa ghép được bài.</p>
                    )}
                  </div>
                );
              })}
            </div>
            {(appByTopic.get(topic.id)?.length ?? 0) > 0 && (
              <div className="mt-3"><AppLessonLinks ids={appByTopic.get(topic.id)!} appTitles={appTitles} /></div>
            )}
          </article>
        );
      })}
    </div>
  );
});

const BooksView = memo(function BooksView({ books, query, titles, appTitles, onClear }: {
  books: Textbook[];
  query: string;
  titles: Map<string, string>;
  appTitles: Map<string, string>;
  onClear: () => void;
}) {
  const shown = useMemo(() => books.map((book) => ({ book, lessons: findLessons(book, query) })).filter((b) => b.lessons.length), [books, query]);
  if (!shown.length) return <NoMatch onClear={onClear} />;
  return (
    <div className="space-y-4">
      <p className="text-sm muted" role="status">
        {shown.length} cuốn, {shown.reduce((n, b) => n + b.lessons.length, 0)} bài{query ? ` khớp với "${query}"` : ''}
      </p>
      {shown.map(({ book, lessons }) => (
        <article key={book.id} id={`book-${book.id}`} className="card p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#0A2920]/80">{seriesOf(book).short} · Lớp {book.grade}</p>
              <h2 className="font-heading text-lg font-bold text-[#0A2920]">{book.title}</h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${book.verifiedBy === 'official' ? 'bg-ok-tint text-ok' : 'bg-warn-tint text-warn'}`}
              title={book.verifiedBy === 'official' ? 'Mục lục đọc từ sách hoặc trang của nhà xuất bản' : 'Mục lục đọc từ trang tham khảo, đã so với trang thứ hai'}
            >
              {book.verifiedBy === 'official' ? 'Nguồn chính thức' : 'Nguồn tham khảo, chưa so với sách gốc'}
            </span>
          </div>
          <p className="mt-1 text-xs muted">
            {book.publisher}. Mục lục đọc từ{' '}
            {book.tocSources.map((src, i) => {
              const label = sourceLabel(src);
              return (
                <span key={src}>
                  {i > 0 && ', '}
                  {label.href ? <a href={label.href} target="_blank" rel="noreferrer">{label.text}</a> : label.text}
                </span>
              );
            })}
            , ngày {book.accessedDate.split('-').reverse().join('/')}.
          </p>
          {book.note && <p className="mt-1 text-xs muted">{book.note}</p>}
          {chaptersOf(lessons).map(({ chapter, lessons: inChapter }) => (
            <section key={chapter} className="mt-3">
              <h3 className="text-sm font-bold text-[#0A2920]">{chapter}</h3>
              <ol className="mt-1 space-y-1.5 text-sm">
                {inChapter.map((lesson) => (
                  <li key={lesson.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span><span className="font-semibold">{lessonLabel(lesson)}.</span> {lesson.title}{lesson.pages && <span className="muted"> · tr. {lesson.pages}</span>}</span>
                    {lesson.topicIds?.[0] && !sameAsChapter(chapter, titles.get(lesson.topicIds[0])) && (
                      <span className="text-xs muted">Chủ đề trong chương trình: {titles.get(lesson.topicIds[0])}</span>
                    )}
                    {lesson.appLessonIds && <AppLessonLinks ids={lesson.appLessonIds} appTitles={appTitles} />}
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </article>
      ))}
    </div>
  );
});
