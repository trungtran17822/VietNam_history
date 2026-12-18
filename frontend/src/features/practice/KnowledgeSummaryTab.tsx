import { Link, useNavigate } from '@tanstack/react-router';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  RotateCw,
  Search
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { LessonSummary, PracticeQuestion, PracticeStorageState } from '@schemas/index';
import { CURRICULUM_CHAPTERS } from '../../lib/illustration';
import { getLesson, saveLessonProgress } from '../../lib/storage';
import { fold } from '../../lib/text';
import { computeLessonMastery } from './gamification';
import type { SummaryCardKey } from './practiceStore';

interface KnowledgeSummaryTabProps {
  summaries: readonly LessonSummary[];
  questions: readonly PracticeQuestion[];
  state: PracticeStorageState;
  onToggleCard: (lessonId: string, cardKey: SummaryCardKey) => void;
  onToggleLessonRead: (lessonId: string) => void;
}

type ReadFilter = 'all' | 'unread' | 'read';

const CARD_META: ReadonlyArray<{
  key: SummaryCardKey;
  indexLabel: string;
  title: string;
  hint: string;
  accentBg: string;
  accentText: string;
  accentBorder: string;
}> = [
  {
    key: 'context',
    indexLabel: '01',
    title: 'Bối cảnh',
    hint: 'Hoàn cảnh lịch sử & nguyên nhân mở đầu',
    accentBg: 'bg-[#0A2920]/8',
    accentText: 'text-[#0A2920]',
    accentBorder: 'border-[#0A2920]/20'
  },
  {
    key: 'events',
    indexLabel: '02',
    title: 'Diễn biến trọng tâm',
    hint: 'Các mốc sự kiện & quyết định then chốt',
    accentBg: 'bg-[#C8A96A]/18',
    accentText: 'text-[#5C4313]',
    accentBorder: 'border-[#C8A96A]/45'
  },
  {
    key: 'significance',
    indexLabel: '03',
    title: 'Kết quả & Ý nghĩa',
    hint: 'Thành tựu, bài học & giá trị lịch sử',
    accentBg: 'bg-[#1D5B45]/10',
    accentText: 'text-[#144736]',
    accentBorder: 'border-[#1D5B45]/25'
  }
];

const CHAPTER_MAP = new Map(CURRICULUM_CHAPTERS.map((c) => [c.id, c]));

export function KnowledgeSummaryTab({
  summaries,
  questions,
  state,
  onToggleCard,
  onToggleLessonRead
}: KnowledgeSummaryTabProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [readFilter, setReadFilter] = useState<ReadFilter>('all');
  const [expandedLessons, setExpandedLessons] = useState<Record<string, boolean>>(() =>
    summaries[0] ? { [summaries[0].lessonId]: true } : {}
  );
  // Key format `${lessonId}:${cardKey}` -> true means flipped open (showing detailed points)
  const [flippedCards, setFlippedCards] = useState<Record<string, boolean>>(() =>
    summaries[0]
      ? {
          [`${summaries[0].lessonId}:context`]: true,
          [`${summaries[0].lessonId}:events`]: false,
          [`${summaries[0].lessonId}:significance`]: false
        }
      : {}
  );

  const questionsByLesson = useMemo(() => {
    const map = new Map<string, PracticeQuestion[]>();
    for (const q of questions) {
      const list = map.get(q.lessonId) ?? [];
      list.push(q);
      map.set(q.lessonId, list);
    }
    return map;
  }, [questions]);

  const counts = useMemo(() => {
    let read = 0;
    for (const s of summaries) {
      if (state.readLessons[s.lessonId]?.isRead) read++;
    }
    return { all: summaries.length, read, unread: summaries.length - read };
  }, [summaries, state.readLessons]);

  const activeChapters = useMemo(() => {
    const present = new Set<string>(summaries.map((s) => s.chapterId));
    return CURRICULUM_CHAPTERS.filter((c) => present.has(c.id));
  }, [summaries]);

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    return summaries.filter((s) => {
      if (chapterFilter !== 'all' && s.chapterId !== chapterFilter) return false;
      const isRead = Boolean(state.readLessons[s.lessonId]?.isRead);
      if (readFilter === 'read' && !isRead) return false;
      if (readFilter === 'unread' && isRead) return false;
      if (q) {
        const hay = fold(
          `${s.badgeCode} ${s.title} ${s.era} ${s.overview} ${s.cards.context.points.join(' ')} ${s.cards.events.points.join(' ')} ${s.cards.significance.points.join(' ')}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [summaries, chapterFilter, readFilter, query, state.readLessons]);

  const toggleLessonExpanded = (lessonId: string) => {
    setExpandedLessons((prev) => ({ ...prev, [lessonId]: !prev[lessonId] }));
  };

  const toggleCardFlipped = (lessonId: string, cardKey: SummaryCardKey) => {
    const k = `${lessonId}:${cardKey}`;
    setFlippedCards((prev) => ({ ...prev, [k]: !prev[k] }));
  };

  const setAllCardsFlipped = (lessonId: string, open: boolean) => {
    setFlippedCards((prev) => ({
      ...prev,
      [`${lessonId}:context`]: open,
      [`${lessonId}:events`]: open,
      [`${lessonId}:significance`]: open
    }));
  };

  const openSectionInLesson = (lessonId: string, sectionId: string) => {
    const storedLesson = getLesson(lessonId);
    const sections = storedLesson?.sections ?? [];
    const idx = Math.max(0, sections.findIndex((sec) => sec.id === sectionId));
    const ratio = sections.length > 1 ? idx / (sections.length - 1) : 0;
    saveLessonProgress(lessonId, { progress: ratio, chapter: idx });
    void navigate({ to: '/lesson/$id', params: { id: lessonId } });
  };

  return (
    <section aria-label="Khu vực Tổng hợp Kiến thức trọng tâm" className="space-y-5">
      {/* Search & Filter Toolbar */}
      <div className="rounded-2xl border border-[#CDBF9F] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <label className="relative block w-full md:max-w-md">
            <span className="sr-only">Tìm bài học hoặc sự kiện lịch sử</span>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6256]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tên bài, niên đại, sự kiện (VD: NEP, Điện Biên Phủ, Hoàng Sa…)"
              className="min-h-[44px] w-full rounded-xl border border-[#CDBF9F] bg-[#FBF7EC] py-2.5 pl-10 pr-3.5 text-sm text-[#2A2622] placeholder:text-[#6B6256] focus:border-[#0A2920] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A2920]/20"
            />
          </label>

          {/* Read status filter pills */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lọc theo trạng thái đọc">
            {(
              [
                ['all', 'Tất cả', counts.all],
                ['unread', 'Chưa đọc', counts.unread],
                ['read', 'Đã đọc', counts.read]
              ] as const
            ).map(([key, label, count]) => {
              const active = readFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setReadFilter(key)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-[#0A2920] bg-[#0A2920] text-white'
                      : 'border-[#CDBF9F] bg-[#FBF7EC] text-[#0A2920] hover:border-[#0A2920]/60 hover:bg-white'
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-[#0A2920]/10 text-[#0A2920]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Chapter Filter Chips */}
        <div
          className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#EFE5CD] pt-3.5"
          role="group"
          aria-label="Lọc theo chương SGK"
        >
          <button
            type="button"
            aria-pressed={chapterFilter === 'all'}
            onClick={() => setChapterFilter('all')}
            className={`min-h-[38px] rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              chapterFilter === 'all'
                ? 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A]'
                : 'border-[#CDBF9F] bg-white text-[#2A2622] hover:border-[#0A2920]/50'
            }`}
          >
            Tất cả chương
          </button>
          {activeChapters.map((ch) => {
            const active = chapterFilter === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                aria-pressed={active}
                onClick={() => setChapterFilter(ch.id)}
                className={`min-h-[38px] rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A]'
                    : 'border-[#CDBF9F] bg-white text-[#2A2622] hover:border-[#0A2920]/50'
                }`}
              >
                <span>{ch.shortLabel}</span>
                <span className="hidden opacity-80 sm:inline"> · {ch.label}</span>
              </button>
            );
          })}
        </div>

        <p className="mt-3 text-xs text-[#6B6256]">
          Hiển thị <strong className="tabular-nums text-[#0A2920]">{filtered.length}</strong> / {summaries.length} bài tổng hợp trọng tâm (trích xuất trực tiếp từ nội dung bài giảng SGK).
        </p>
      </div>

      {/* Lesson Summary Accordion + Flip Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CDBF9F] bg-[#FBF7EC] px-6 py-12 text-center">
          <p className="text-sm text-[#6B6256]">Không tìm thấy bài học nào khớp bộ lọc hiện tại.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setChapterFilter('all');
              setReadFilter('all');
            }}
            className="mt-4 inline-flex min-h-[44px] items-center rounded-xl border border-[#0A2920] bg-white px-4 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
          >
            Xoá tất cả bộ lọc
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((lesson) => {
            const lessonQuestions = questionsByLesson.get(lesson.lessonId) ?? [];
            const mastery = computeLessonMastery(lesson.lessonId, state, lessonQuestions);
            const checkedCards = new Set(state.readLessons[lesson.lessonId]?.checkedCards ?? []);
            const isExpanded = Boolean(expandedLessons[lesson.lessonId]);
            const chapter = CHAPTER_MAP.get(lesson.chapterId);
            const allFlipped =
              Boolean(flippedCards[`${lesson.lessonId}:context`]) &&
              Boolean(flippedCards[`${lesson.lessonId}:events`]) &&
              Boolean(flippedCards[`${lesson.lessonId}:significance`]);

            return (
              <article
                key={lesson.lessonId}
                className={`overflow-hidden rounded-2xl border bg-white transition-shadow ${
                  mastery.isRead
                    ? 'border-[#0A2920]/35 shadow-sm'
                    : 'border-[#CDBF9F] shadow-sm hover:border-[#0A2920]/40'
                }`}
              >
                {/* Lesson Card Header */}
                <div className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-lg bg-[#0A2920] px-2.5 py-1 font-body text-[11px] font-bold tracking-wide text-[#E6C77A]">
                        {lesson.badgeCode}
                      </span>
                      {chapter && (
                        <span className="rounded-lg bg-[#F7F2E7] px-2.5 py-1 font-semibold text-[#0A2920]">
                          {chapter.shortLabel}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[#6B6256]">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {lesson.era}
                      </span>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        mastery.isRead
                          ? 'bg-[#DDE9D8] text-[#1A4B35]'
                          : 'border border-[#CDBF9F] bg-[#FBF7EC] text-[#6B6256]'
                      }`}
                    >
                      {mastery.isRead ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Đã đọc
                        </>
                      ) : (
                        'Chưa đọc'
                      )}
                    </span>
                  </div>

                  <h2 className="mt-2.5 font-heading text-lg font-bold leading-snug text-[#0A2920] sm:text-xl">
                    {lesson.title}
                  </h2>

                  <p className={`mt-1.5 text-sm leading-relaxed text-[#4C453B] ${isExpanded ? '' : 'line-clamp-2'}`}>
                    {lesson.overview}
                  </p>

                  {/* Per-lesson Mastery Progress Bar */}
                  <div className="mt-4 rounded-xl border border-[#EFE5CD] bg-[#FBF7EC] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#0A2920]">
                        Độ thông thạo bài học
                      </span>
                      <span className="font-body text-xs font-bold tabular-nums text-[#0A2920]">
                        {mastery.percent}%
                      </span>
                    </div>
                    <div
                      className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#E8DCC4]"
                      role="progressbar"
                      aria-valuenow={mastery.percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`Độ thông thạo ${lesson.title}`}
                    >
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#0A2920] to-[#1D5B45] transition-all duration-300"
                        style={{ width: `${mastery.percent}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-[#6B6256]">
                      <span>Đã nắm {mastery.checkedCount}/3 thẻ trọng tâm</span>
                      <span>
                        {mastery.totalQuestions > 0
                          ? `Ngân hàng luyện đề: ${mastery.masteredQuestions}/${mastery.totalQuestions} câu đã vững`
                          : 'Trọng tâm đọc hiểu & mô phỏng'}
                      </span>
                    </div>
                  </div>

                  {/* Card Footer Action Buttons (360px friendly wrapping) */}
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleLessonExpanded(lesson.lessonId)}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
                        isExpanded
                          ? 'border border-[#0A2920] bg-[#F7F2E7] text-[#0A2920] hover:bg-[#EFE5CD]'
                          : 'bg-[#0A2920] text-white hover:bg-[#144234]'
                      }`}
                    >
                      <BookOpen className="h-4 w-4" aria-hidden="true" />
                      <span>{isExpanded ? 'Thu gọn thẻ kiến thức' : 'Mở 3 thẻ kiến thức'}</span>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleLessonRead(lesson.lessonId)}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                        mastery.isRead
                          ? 'border-[#1A4B35]/40 bg-[#EEF5EC] text-[#1A4B35] hover:bg-[#DDE9D8]'
                          : 'border-[#CDBF9F] bg-white text-[#0A2920] hover:border-[#0A2920]'
                      }`}
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>{mastery.isRead ? 'Bỏ đánh dấu đã đọc' : 'Đánh dấu đã đọc'}</span>
                    </button>

                    <Link
                      to="/lesson/$id"
                      params={{ id: lesson.lessonId }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#0A2920] no-underline hover:bg-[#F7F2E7] sm:ml-auto"
                    >
                      <span>Xem bài giảng</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                {/* Expanded 3-Card Flip Section: Bối cảnh – Diễn biến – Ý nghĩa */}
                {isExpanded && (
                  <div className="border-t border-[#EFE5CD] bg-[#F7F2E7]/65 p-4 sm:p-5">
                    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#0A2920]">
                        Chạm từng thẻ để lật xem kiến thức trọng tâm (Bối cảnh – Diễn biến – Ý nghĩa)
                      </p>
                      <button
                        type="button"
                        onClick={() => setAllCardsFlipped(lesson.lessonId, !allFlipped)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#0A2920]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
                      >
                        {allFlipped ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Úp lại cả 3 thẻ</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Lật mở cả 3 thẻ</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                      {CARD_META.map((meta) => {
                        const block = lesson.cards[meta.key];
                        const isFlipped = Boolean(flippedCards[`${lesson.lessonId}:${meta.key}`]);
                        const isChecked = mastery.isRead || checkedCards.has(meta.key);

                        return (
                          <div
                            key={meta.key}
                            className={`flex flex-col rounded-2xl border transition-all duration-200 ${
                              isFlipped
                                ? 'border-[#0A2920]/30 bg-white shadow-sm'
                                : 'border-[#CDBF9F] bg-[#FBF7EC] hover:border-[#0A2920]/50'
                            }`}
                          >
                            {/* Card Top Bar */}
                            <div className="flex items-center justify-between gap-2 border-b border-[#EFE5CD] px-4 py-3">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className={`flex h-6 w-6 flex-none items-center justify-center rounded-md font-body text-[11px] font-bold ${meta.accentBg} ${meta.accentText}`}
                                >
                                  {meta.indexLabel}
                                </span>
                                <h3 className="truncate font-heading text-base font-bold text-[#0A2920]">
                                  {meta.title}
                                </h3>
                              </div>
                              {isChecked && (
                                <span className="inline-flex flex-none items-center gap-1 rounded-full bg-[#DDE9D8] px-2 py-0.5 text-[10px] font-bold text-[#1A4B35]">
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                  Đã nắm
                                </span>
                              )}
                            </div>

                            {/* Flip Body */}
                            {!isFlipped ? (
                              <button
                                type="button"
                                onClick={() => toggleCardFlipped(lesson.lessonId, meta.key)}
                                className="flex flex-1 flex-col items-start justify-between gap-4 p-4 text-left transition-colors hover:bg-white/60"
                              >
                                <div className="w-full space-y-2">
                                  <p className="text-xs font-medium text-[#6B6256]">{meta.hint}</p>
                                  <div className={`rounded-xl border px-3 py-2 text-xs ${meta.accentBorder} bg-white/80`}>
                                    <span className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6256]">
                                      Mục nguồn trong bài
                                    </span>
                                    <span className="mt-0.5 block font-semibold leading-snug text-[#0A2920]">
                                      {block.sourceSection}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex w-full items-center justify-between border-t border-dashed border-[#CDBF9F] pt-3 text-xs font-semibold text-[#0A2920]">
                                  <span>{block.points.length} ý trọng tâm SGK</span>
                                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A2920] px-2.5 py-1.5 text-[11px] text-white">
                                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                                    Lật xem
                                  </span>
                                </div>
                              </button>
                            ) : (
                              <div className="flex flex-1 flex-col justify-between p-4">
                                <div>
                                  <p className="mb-2.5 text-[11px] font-semibold text-[#6B6256]">
                                    Nguồn mục: <span className="text-[#0A2920]">{block.sourceSection}</span>
                                  </p>
                                  <ul className="space-y-2.5 text-sm leading-relaxed text-[#2A2622]">
                                    {block.points.map((pt, idx) => (
                                      <li key={idx} className="flex items-start gap-2">
                                        <span
                                          className="mt-2 h-1.5 w-1.5 flex-none rounded-full bg-[#0A2920]"
                                          aria-hidden="true"
                                        />
                                        <span>{pt}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>

                                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE5CD] pt-3">
                                  <button
                                    type="button"
                                    onClick={() => onToggleCard(lesson.lessonId, meta.key)}
                                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                      isChecked
                                        ? 'border-[#1A4B35]/35 bg-[#EEF5EC] text-[#1A4B35]'
                                        : 'border-[#0A2920] bg-[#0A2920] text-white hover:bg-[#144234]'
                                    }`}
                                  >
                                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>{isChecked ? 'Đã nắm vững' : 'Đánh dấu đã nắm'}</span>
                                  </button>

                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openSectionInLesson(lesson.lessonId, block.sectionId)}
                                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#F7F2E7]"
                                      title="Mở đúng mục này trong bài giảng"
                                    >
                                      <span>Mở mục</span>
                                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleCardFlipped(lesson.lessonId, meta.key)}
                                      className="inline-flex min-h-[40px] items-center rounded-lg border border-[#CDBF9F] bg-[#FBF7EC] px-2.5 py-1.5 text-xs font-medium text-[#6B6256] hover:text-[#0A2920]"
                                      aria-label={`Úp thẻ ${meta.title}`}
                                      title="Úp thẻ lại"
                                    >
                                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Timeline Highlights & SGK Citation */}
                    {lesson.timelineHighlights.length > 0 && (
                      <div className="mt-4 rounded-xl border border-[#CDBF9F]/70 bg-white p-3.5">
                        <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
                          Mốc thời gian cốt lõi
                        </p>
                        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {lesson.timelineHighlights.map((item, idx) => (
                            <div
                              key={`${item.year}-${idx}`}
                              className="flex items-start gap-2 rounded-lg bg-[#FBF7EC] px-3 py-2 text-xs"
                            >
                              <span className="shrink-0 rounded bg-[#0A2920] px-1.5 py-0.5 font-body text-[11px] font-bold text-[#E6C77A]">
                                {item.year}
                              </span>
                              <span className="leading-snug text-[#2A2622]">{item.event}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <p className="mt-3 text-[11px] text-[#6B6256]">
                      Nguồn trích dẫn: <strong className="font-medium text-[#0A2920]">{lesson.textbookCitation}</strong>
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
