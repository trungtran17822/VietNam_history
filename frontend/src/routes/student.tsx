import { Link, createFileRoute } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { MAX_STUDENT_EXAMS, getAllFsrsCards, loadStudyHubState } from '@packages/offline-store/index';
import { computeRetrievability } from '@packages/adaptive-engine/index';
import { isFeatureEnabled } from '../config/featureFlags';
import { requireUser } from '../lib/guards';
import { getLessonProgress, getStudentRun, getVisibleForStudent } from '../lib/storage';
import { comparisonRows } from '../lib/comparison';
import { fold } from '../lib/text';
import {
  CURRICULUM_CHAPTERS,
  getLessonChapter,
  getLessonModeKind,
  type LessonModeKind
} from '../lib/illustration';
import { Thumbnail } from '../components/Thumbnail';
import { AtlasCard, Icon } from '../components/ui';

export const Route = createFileRoute('/student')({ beforeLoad: requireUser('student'), component: StudentDashboard });

type ModeFilter = 'all' | LessonModeKind;

function StudentDashboard() {
  const lessons = useMemo(getVisibleForStudent, []);
  const [query, setQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [hubSnapshot, setHubSnapshot] = useState<{ streak: number; decaying: number; usedExams: number }>({
    streak: 0,
    decaying: 0,
    usedExams: 0
  });

  useEffect(() => {
    let alive = true;
    Promise.all([loadStudyHubState(), getAllFsrsCards()])
      .then(([hub, cards]) => {
        if (!alive) return;
        const decaying = cards.filter((c) => c.reps > 0 && computeRetrievability(c) < 0.72).length;
        setHubSnapshot({
          streak: hub.retention.streakDays,
          decaying,
          usedExams: Math.max(hub.savedExams.length, hub.totalExamsCreatedCount)
        });
      })
      .catch(() => {
        // Offline / private storage safe fallback
      });
    return () => {
      alive = false;
    };
  }, []);

  const featured = lessons.find((lesson) => lesson.isPilot) ?? lessons[0];

  const modeCounts = useMemo(() => {
    let diorama = 0;
    let pov = 0;
    for (const l of lessons) {
      if (getLessonModeKind(l) === 'diorama_3d') diorama++;
      else pov++;
    }
    return { all: lessons.length, diorama_3d: diorama, storytime_pov: pov };
  }, [lessons]);

  const activeChapters = useMemo(() => {
    const present = new Set(lessons.map((l) => getLessonChapter(l).id));
    return CURRICULUM_CHAPTERS.filter((c) => present.has(c.id));
  }, [lessons]);

  const shown = useMemo(() => {
    const q = fold(query.trim());
    return lessons.filter((l) => {
      if (modeFilter !== 'all' && getLessonModeKind(l) !== modeFilter) return false;
      if (chapterFilter !== 'all' && getLessonChapter(l).id !== chapterFilter) return false;
      if (q && !fold(`${l.title} ${l.era} ${l.subtitle ?? ''} ${l.objectives}`).includes(q)) return false;
      return true;
    });
  }, [lessons, modeFilter, chapterFilter, query]);

  return (
    <main id="view-student-dashboard" className="app-view active mx-auto max-w-6xl overflow-x-clip px-4 pb-12 pt-8">
      <div className="classroom-heading">
        <div>
          <h1>Bài đã học</h1>
          <p className="muted">Xem lại diễn biến, đọc nguồn tư liệu và thử cách làm của em.</p>
        </div>
        {(isFeatureEnabled('enableAdaptiveReview') || isFeatureEnabled('enablePracticeHub')) && (
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <Link
              to="/review"
              className="btn btn-primary min-h-[44px] max-w-full flex-wrap justify-center gap-2 no-underline"
            >
              <Icon name="book" />
              <span>Tổng hợp &amp; Luyện đề</span>
              <span className="inline-flex items-center rounded-full border border-[#E6C77A]/55 bg-white/15 px-2 py-0.5 font-body text-[11px] font-bold text-[#E6C77A] tabular-nums">
                5p • {hubSnapshot.usedExams}/{MAX_STUDENT_EXAMS} đề
              </span>
            </Link>
          </div>
        )}
      </div>

      {featured && (
        <section className="classroom-feature" aria-label="Bài học nổi bật">
          <div className="feature-copy">
            <p className="inline-flex items-center gap-2 font-body text-xs font-semibold tracking-wider text-[#E6C77A]">
              <span>{getLessonChapter(featured).shortLabel}</span>
              <span aria-hidden="true">•</span>
              <span>{featured.era}</span>
            </p>
            <h2>{featured.title}</h2>
            <p className="muted">{featured.objectives || featured.subtitle}</p>
            <div className="feature-actions">
              <Link to="/lesson/$id" params={{ id: featured.id }} className="btn btn-primary">
                <Icon name="play" /> Khám phá bài học
              </Link>
              {featured.question?.variables.length ? (
                <Link to="/lesson/$id/interactive" params={{ id: featured.id }} className="btn btn-secondary">
                  Thử cách khác
                </Link>
              ) : null}
            </div>
          </div>
          <div className="feature-art group">
            <Thumbnail lesson={featured} showOverlays={false} priority />
            <span>{getLessonModeKind(featured) === 'diorama_3d' ? 'Sa bàn 3D lịch sử' : 'Storytime POV'}</span>
          </div>
        </section>
      )}

      <AtlasCard />

      {isFeatureEnabled('enableAdaptiveReview') && (
        <Link
          to="/review"
          className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-[#C8A96A] bg-[#0A2920] p-4 text-[#F7F3EA] no-underline shadow-sm transition-colors hover:bg-[#10382C]"
        >
          <div className="min-w-0">
            <p className="font-body text-[11px] font-bold uppercase tracking-wider text-[#E6C77A]">
              Trạm ôn thi Di sản · Dùng được cả khi không có mạng
            </p>
            <p className="mt-0.5 font-heading text-lg font-bold text-white">
              Trạm Ôn Thi Di Sản &amp; 5 Đề Mẫu
            </p>
            <p className="mt-0.5 text-xs text-white/80">
              Sổ tay tóm tắt 3 phút, thẻ lật FSRS, 4 mốc đề (15p · 1 tiết · Giữa kỳ · Cuối kỳ) tối đa 30 câu/đề.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-[#C8A96A]/60 bg-white/10 px-3 py-1 font-body font-bold text-[#E6C77A]">
              Chuỗi {hubSnapshot.streak} ngày học
            </span>
            <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 font-semibold text-white">
              {hubSnapshot.decaying > 0 ? `${hubSnapshot.decaying} mục cần làm mới` : 'Trí nhớ ổn định'}
            </span>
            <span className="rounded-full bg-[#C8A96A] px-3 py-1 font-body font-bold text-[#0A2920]">
              {hubSnapshot.usedExams}/{MAX_STUDENT_EXAMS} đề
            </span>
          </div>
        </Link>
      )}

      <div className="mt-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="classroom-list-title !mt-0 !mb-0">Thư viện bài học</h2>
          <p className="mt-1 t-sm muted">
            Hiển thị <strong className="text-[#0A2920] tabular-nums">{shown.length}</strong> / {lessons.length} bài học Lịch sử &amp; Di sản
          </p>
        </div>
        <label className="relative block w-full sm:w-80">
          <span className="sr-only">Tìm bài học</span>
          <Icon name="search" className="icon pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
          <input
            className="field !pl-9"
            type="search"
            placeholder="Tìm theo tên bài, niên đại…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      {/* Fast Experience-Mode & Chapter Filter Toolbar (touch-friendly >= 44px) */}
      <div className="classroom-library-tools mt-4 flex flex-col gap-3">
        <div className="library-filter-scroll" role="group" aria-label="Lọc theo loại hình trải nghiệm">
          <button
            type="button"
            className="chip"
            aria-pressed={modeFilter === 'all'}
            onClick={() => setModeFilter('all')}
          >
            <Icon name="layers" className="h-4 w-4" />
            <span>Tất cả</span>
            <span className="muted tabular-nums">{modeCounts.all}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={modeFilter === 'diorama_3d'}
            onClick={() => setModeFilter('diorama_3d')}
          >
            <Icon name="cube" className="h-4 w-4" />
            <span>Sa bàn 3D</span>
            <span className="muted tabular-nums">{modeCounts.diorama_3d}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={modeFilter === 'storytime_pov'}
            onClick={() => setModeFilter('storytime_pov')}
          >
            <Icon name="film" className="h-4 w-4" />
            <span>Storytime POV</span>
            <span className="muted tabular-nums">{modeCounts.storytime_pov}</span>
          </button>
        </div>

        {activeChapters.length > 1 && (
          <div className="library-filter-scroll" role="group" aria-label="Lọc theo chương SGK">
            <button
              type="button"
              className="chip"
              aria-pressed={chapterFilter === 'all'}
              onClick={() => setChapterFilter('all')}
            >
              Tất cả chương
            </button>
            {activeChapters.map((ch) => (
              <button
                key={ch.id}
                type="button"
                className="chip"
                aria-pressed={chapterFilter === ch.id}
                onClick={() => setChapterFilter(ch.id)}
              >
                <span>{ch.shortLabel}</span>
                <span className="hidden text-xs font-normal opacity-80 md:inline">· {ch.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((lesson) => {
          const run = getStudentRun(lesson.id);
          const progress = getLessonProgress(lesson.id);
          const pct = Math.min(100, Math.round((progress.progress ?? 0) * 100));
          const chapter = getLessonChapter(lesson);
          const highlightSummary = lesson.introSummary || lesson.subtitle || lesson.objectives;

          return (
            <article
              key={lesson.id}
              className="group card flex flex-col overflow-hidden border-[#CDBF9F] bg-[#FBF7EC] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C8A96A] hover:shadow-[0_12px_28px_rgba(10,41,32,0.12)]"
            >
              <Link
                to="/lesson/$id"
                params={{ id: lesson.id }}
                className="block aspect-[16/9] border-b border-[#C8A96A]/45 bg-[#0A2920]"
                tabIndex={-1}
                aria-hidden="true"
              >
                <Thumbnail lesson={lesson} showModeBadge />
              </Link>

              <div className="flex flex-1 flex-col gap-2.5 p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-[#635B4E]">
                  <span className="truncate font-semibold text-[#0A2920]/80">{chapter.shortLabel}</span>
                  <span className="flex-none tabular-nums">
                    {lesson.sections.length} mục · {lesson.questions.length} câu hỏi
                  </span>
                </div>

                <h2 className="line-clamp-2 font-heading text-[1.12rem] font-bold leading-snug text-[#0A2920]">
                  <Link
                    to="/lesson/$id"
                    params={{ id: lesson.id }}
                    className="text-inherit no-underline hover:underline"
                  >
                    {lesson.title}
                  </Link>
                </h2>

                <p className="line-clamp-2 text-sm leading-relaxed text-[#524B41]">
                  {highlightSummary}
                </p>

                {run ? (
                  <p className="inline-flex items-center gap-1.5 rounded-md border border-[#345743]/25 bg-[#EEF4EC] px-2.5 py-1 text-xs font-medium text-[#1F4A33]">
                    <Icon name="check" className="h-3.5 w-3.5 flex-none" />
                    <span className="truncate">
                      Đã thử phương án: {comparisonRows(lesson)[2].label.toLowerCase()}{' '}
                      {comparisonRows(lesson)[2].value(run.student.positionScore)}
                    </span>
                  </p>
                ) : pct > 0 ? (
                  <div className="flex items-center gap-2 text-xs text-[#635B4E]">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E6DAC2]">
                      <div
                        className="h-full rounded-full bg-[#0A2920]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="font-body text-[11px] font-semibold tabular-nums text-[#0A2920]">{pct}%</span>
                  </div>
                ) : null}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#E6DAC2] pt-3">
                  <Link to="/lesson/$id" params={{ id: lesson.id }} className="btn btn-primary btn-sm">
                    <Icon name="play" /> Khám phá bài học
                  </Link>
                  {Boolean(lesson.question?.variables.length) && (
                    <Link to="/lesson/$id/interactive" params={{ id: lesson.id }} className="btn btn-secondary btn-sm">
                      Thử cách khác
                    </Link>
                  )}
                </div>
              </div>
            </article>
          );
        })}

        {!shown.length && (
          <div className="col-span-full rounded-xl border border-dashed border-rule bg-[#FBF7EC] p-10 text-center">
            <p className="muted">
              {lessons.length
                ? 'Không có bài học nào khớp bộ lọc hiện tại.'
                : 'Thầy cô chưa phát hành bài học nào. Bài sẽ hiện ở đây sau buổi học.'}
            </p>
            {(query || modeFilter !== 'all' || chapterFilter !== 'all') && (
              <button
                type="button"
                className="btn btn-secondary btn-sm mt-3"
                onClick={() => {
                  setQuery('');
                  setModeFilter('all');
                  setChapterFilter('all');
                }}
              >
                Xoá bộ lọc
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
