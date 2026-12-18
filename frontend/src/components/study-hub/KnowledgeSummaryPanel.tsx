/**
 * Knowledge Summary Panel (Lazy-loaded Tab 1 of Student Study Hub):
 * - 2-tier filter (Milestone & Subject)
 * - Mastery Heatmap with FSRS Memory Decay badges ("Đang mờ dần — Làm mới 3p")
 * - 3-Minute Timeline Cheat-Sheet with active-recall "Che mốc năm để tự nhẩm" toggle
 * - FSRS Flashcards (GPU transform flip, Đã nhớ / Còn lơ mơ updating IndexedDB FSRS)
 * - Trap Radar (SGK comparison cards + Hoàng Sa/Trường Sa Atlas 1-tap jump)
 */
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  Eye,
  EyeOff,
  MapPin,
  RotateCw,
  Sparkles
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CompiledAtlas, CompiledLesson, GraphDeepLink, KnowledgeGraph } from '@schemas/index';
import {
  buildLessonCheatSheet,
  buildMasteryHeatmap,
  buildStudyFlashcards,
  buildTrapRadarCards,
  type FsrsReviewState,
  type StudentExamMilestone,
  type SubjectFilter
} from '@packages/adaptive-engine/index';

export interface KnowledgeSummaryPanelProps {
  lessons: readonly CompiledLesson[];
  atlas: CompiledAtlas | null;
  graph: KnowledgeGraph | null;
  fsrsCards: Record<string, Partial<FsrsReviewState>>;
  onRateFlashcard: (nodeId: string, remembered: boolean) => Promise<void>;
  onOpenDeepLink: (link: GraphDeepLink) => void;
}

type MilestoneFilter = 'all' | StudentExamMilestone;

function matchesMilestoneScope(lessonId: string, milestone: MilestoneFilter): boolean {
  if (milestone === 'all' || milestone === 'final') return true;
  const m = /^bai-(\d+)-/.exec(lessonId);
  const num = m ? Number(m[1]) : 99;
  if (milestone === 'quiz_15m') return num <= 4;
  if (milestone === 'test_45m') return num <= 8;
  if (milestone === 'midterm') return num <= 16;
  return true;
}

export function KnowledgeSummaryPanel({
  lessons,
  atlas,
  graph,
  fsrsCards,
  onRateFlashcard,
  onOpenDeepLink
}: KnowledgeSummaryPanelProps) {
  const [milestoneFilter, setMilestoneFilter] = useState<MilestoneFilter>('all');
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>('all');
  const [selectedLessonId, setSelectedLessonId] = useState<string>(() => lessons[0]?.id ?? '');
  const [hideYears, setHideYears] = useState(false);
  const [revealedYears, setRevealedYears] = useState<Record<number, boolean>>({});
  const [flashIdx, setFlashIdx] = useState(0);
  const [flashFlipped, setFlashFlipped] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);

  const heatmap = useMemo(() => buildMasteryHeatmap(lessons, fsrsCards), [lessons, fsrsCards]);

  const filteredHeatmap = useMemo(() => {
    return heatmap.filter((cell) => {
      if (!matchesMilestoneScope(cell.lessonId, milestoneFilter)) return false;
      if (subjectFilter === 'geography') {
        return cell.lessonId.includes('bien-dong') || cell.chapterId === 'heritage';
      }
      return true;
    });
  }, [heatmap, milestoneFilter, subjectFilter]);

  const activeLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) ?? lessons[0] ?? null,
    [lessons, selectedLessonId]
  );

  const cheatSheetRows = useMemo(
    () => (activeLesson ? buildLessonCheatSheet(activeLesson) : []),
    [activeLesson]
  );

  const flashcards = useMemo(() => {
    const all = buildStudyFlashcards(lessons, graph, atlas, fsrsCards);
    if (subjectFilter === 'all') return all;
    return all.filter((c) => c.subject === subjectFilter);
  }, [lessons, graph, atlas, fsrsCards, subjectFilter]);

  const currentFlashcard = flashcards[flashIdx % Math.max(1, flashcards.length)] ?? null;

  const trapCards = useMemo(() => {
    const all = buildTrapRadarCards(lessons, atlas);
    if (subjectFilter === 'history') return all.filter((t) => t.category === 'Lịch sử');
    if (subjectFilter === 'geography') return all.filter((t) => t.category === 'Địa lý & Chủ quyền');
    return all;
  }, [lessons, atlas, subjectFilter]);

  const decayingCount = useMemo(() => heatmap.filter((c) => c.isDecaying).length, [heatmap]);

  const handleRate = async (remembered: boolean) => {
    if (!currentFlashcard || ratingBusy) return;
    setRatingBusy(true);
    try {
      await onRateFlashcard(currentFlashcard.fsrsNodeId, remembered);
      setFlashFlipped(false);
      setFlashIdx((i) => (i + 1) % Math.max(1, flashcards.length));
    } finally {
      setRatingBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 2-Tier Filter Bar */}
      <section className="rounded-2xl border border-[#C8A96A]/65 bg-[#F7F3EA] p-4 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lọc theo mốc thi">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">Mốc thi:</span>
            {(
              [
                ['all', 'Tất cả'],
                ['quiz_15m', '15 phút'],
                ['test_45m', '1 tiết'],
                ['midterm', 'Giữa kỳ'],
                ['final', 'Cuối kỳ']
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={milestoneFilter === id}
                onClick={() => setMilestoneFilter(id)}
                className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  milestoneFilter === id
                    ? 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A]'
                    : 'border-[#C8A96A]/60 bg-white text-[#0A2920] hover:border-[#0A2920]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lọc theo phân môn">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">Phân môn:</span>
            {(
              [
                ['all', 'Tất cả'],
                ['history', 'Lịch sử'],
                ['geography', 'Địa lý']
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={subjectFilter === id}
                onClick={() => {
                  setSubjectFilter(id);
                  setFlashIdx(0);
                  setFlashFlipped(false);
                }}
                className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  subjectFilter === id
                    ? 'border-[#0A2920] bg-[#0A2920] text-white'
                    : 'border-[#C8A96A]/60 bg-white text-[#0A2920] hover:border-[#0A2920]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Mastery Heatmap & Memory Decay */}
      <section className="rounded-2xl border border-[#C8A96A]/60 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-xl font-bold text-[#0A2920]">
              Bản đồ Độ thành thạo &amp; Cảnh báo Suy giảm Trí nhớ
            </h2>
            <p className="mt-0.5 text-xs text-[#6B6256]">
              Chạm vào bất kỳ bài học nào để mở ngay bảng tóm tắt 3 phút (Mốc năm – Sự kiện – Ý nghĩa).
            </p>
          </div>
          {decayingCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C99A63] bg-[#F3E1C9] px-3 py-1 text-xs font-bold text-[#5B3410]">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              {decayingCount} bài đang mờ dần — cần làm mới 3p
            </span>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredHeatmap.map((cell) => {
            const isSelected = activeLesson?.id === cell.lessonId;
            const tone = cell.isDecaying
              ? 'border-[#C99A63] bg-[#FBF3E4]'
              : cell.masteryPercent >= 75
                ? 'border-[#1A4B35]/40 bg-[#EEF5EC]'
                : 'border-[#C8A96A]/45 bg-[#F7F3EA]';

            return (
              <button
                key={cell.lessonId}
                type="button"
                onClick={() => {
                  setSelectedLessonId(cell.lessonId);
                  setRevealedYears({});
                }}
                className={`flex min-h-[76px] flex-col justify-between rounded-xl border p-3 text-left transition-all ${tone} ${
                  isSelected ? 'ring-2 ring-[#0A2920]' : 'hover:border-[#0A2920]'
                }`}
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <span className="line-clamp-2 text-xs font-bold leading-snug text-[#0A2920]">
                    {cell.title}
                  </span>
                  <span className="shrink-0 font-body text-xs font-bold tabular-nums text-[#0A2920]">
                    {cell.masteryPercent}%
                  </span>
                </div>

                <div className="mt-2 w-full">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/80">
                    <div
                      className={`h-full rounded-full ${cell.isDecaying ? 'bg-[#9E2A22]' : 'bg-[#0A2920]'}`}
                      style={{ width: `${cell.masteryPercent}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#6B6256]">{cell.era}</span>
                    <span
                      className={`font-semibold ${
                        cell.isDecaying ? 'text-[#9E2A22]' : 'text-[#0A2920]'
                      }`}
                    >
                      {cell.isDecaying ? 'Đang mờ dần — Làm mới 3p' : cell.statusLabel}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3-Minute Timeline Cheat-Sheet */}
      {activeLesson && (
        <section className="rounded-2xl border border-[#C8A96A]/70 bg-[#F7F3EA] p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0A2920]">
                Trục thời gian rút gọn 3 phút · Trích nguyên văn SGK
              </p>
              <h3 className="mt-0.5 font-heading text-lg font-bold text-[#0A2920] sm:text-xl">
                {activeLesson.title}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={hideYears}
                onClick={() => {
                  setHideYears((h) => !h);
                  setRevealedYears({});
                }}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                  hideYears
                    ? 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A]'
                    : 'border-[#0A2920]/30 bg-white text-[#0A2920] hover:bg-[#0A2920] hover:text-white'
                }`}
              >
                {hideYears ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                <span>{hideYears ? 'Đang che mốc năm (chạm để lật)' : 'Che mốc năm để tự nhẩm'}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenDeepLink({ targetType: 'lesson', id: activeLesson.id })}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8A96A] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                <span>Mở bài giảng</span>
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {cheatSheetRows.map((row, idx) => {
              const yearHidden = hideYears && !revealedYears[idx];
              return (
                <div
                  key={`${row.year}-${idx}`}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-[#C8A96A]/45 bg-white p-3 text-xs sm:grid-cols-[120px_1fr_1fr]"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedYears((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className={`inline-flex min-h-[36px] w-full items-center justify-center rounded-lg px-2.5 py-1.5 font-body text-xs font-bold transition-colors ${
                        yearHidden
                          ? 'bg-[#0A2920] text-[#E6C77A] hover:bg-[#144234]'
                          : 'bg-[#F7F3EA] text-[#0A2920]'
                      }`}
                    >
                      {yearHidden ? 'Lật mốc năm' : row.year}
                    </button>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B6256] sm:hidden">
                      Sự kiện cốt lõi
                    </p>
                    <p className="font-semibold leading-relaxed text-[#2A2622]">{row.event}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B6256] sm:hidden">
                      Ý nghĩa / Hệ quả
                    </p>
                    <p className="leading-relaxed text-[#4C453B]">{row.significance}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[11px] text-[#6B6256]">
            Nguồn SGK: <strong className="text-[#0A2920]">{activeLesson.textbookSource?.citation || activeLesson.textbook}</strong>
          </p>
        </section>
      )}

      {/* FSRS Flashcards + Trap Radar Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* FSRS Flashcard Deck */}
        <section className="flex flex-col justify-between rounded-2xl border border-[#C8A96A]/65 bg-white p-4 shadow-sm sm:p-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#0A2920]">
                  Thẻ lật FSRS · Cập nhật trí nhớ tức thì
                </p>
                <h3 className="font-heading text-lg font-bold text-[#0A2920]">
                  Gợi nhớ chủ động ({flashcards.length} thẻ)
                </h3>
              </div>
              {currentFlashcard && (
                <span className="rounded-full bg-[#F7F3EA] px-2.5 py-1 font-body text-[11px] font-bold text-[#0A2920]">
                  {(flashIdx % Math.max(1, flashcards.length)) + 1} / {flashcards.length}
                </span>
              )}
            </div>

            {currentFlashcard ? (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => setFlashFlipped((f) => !f)}
                  className="flex min-h-[190px] w-full flex-col justify-between rounded-2xl border-2 border-[#C8A96A] bg-[#F7F3EA] p-5 text-left transition-transform duration-200 active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-[#0A2920]">
                    <span>{flashFlipped ? 'Mặt sau · Đáp án chuẩn SGK' : 'Mặt trước · Gợi nhớ'}</span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[#0A2920]">
                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Lật thẻ
                    </span>
                  </div>

                  {!flashFlipped ? (
                    <div className="my-4">
                      <p className="font-heading text-xl font-bold leading-snug text-[#0A2920]">
                        {currentFlashcard.frontTitle}
                      </p>
                      <p className="mt-2 text-xs text-[#6B6256]">{currentFlashcard.frontCue}</p>
                    </div>
                  ) : (
                    <div className="my-3 space-y-2">
                      <p className="text-sm font-medium leading-relaxed text-[#2A2622]">
                        {currentFlashcard.backAnswer}
                      </p>
                      <p className="text-[11px] text-[#6B6256]">{currentFlashcard.sourceCitation}</p>
                    </div>
                  )}

                  <span className="text-[11px] font-semibold text-[#0A2920]/75">
                    {flashFlipped ? 'Đánh giá mức độ nhớ ở 2 nút bên dưới' : 'Chạm vào thẻ để kiểm tra đáp án'}
                  </span>
                </button>

                <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={ratingBusy}
                    onClick={() => void handleRate(false)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#9E2A22]/50 bg-[#FFF6F2] px-4 py-2 text-xs font-bold text-[#9E2A22] hover:bg-[#FBF0E8]"
                  >
                    <span>Còn lơ mơ (Ôn lại sớm)</span>
                  </button>
                  <button
                    type="button"
                    disabled={ratingBusy}
                    onClick={() => void handleRate(true)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0A2920] px-4 py-2 text-xs font-bold text-white hover:bg-[#144234]"
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Đã nhớ vững</span>
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm text-[#6B6256]">Không có thẻ lật phù hợp bộ lọc hiện tại.</p>
            )}
          </div>

          {currentFlashcard && (
            <div className="mt-4 border-t border-[#EFE5CD] pt-3">
              <button
                type="button"
                onClick={() => onOpenDeepLink(currentFlashcard.deepLink)}
                className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[#0A2920] hover:underline"
              >
                <MapPin className="h-4 w-4" aria-hidden="true" />
                <span>
                  {currentFlashcard.deepLink.targetType === 'atlas'
                    ? 'Xem vị trí trực tiếp trên Atlas Việt Nam'
                    : 'Mở bài học liên quan'}
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </section>

        {/* Trap Radar — Confusable Pairs & Sovereignty Lock */}
        <section className="rounded-2xl border border-[#C8A96A]/65 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0A2920]">
                Trap Radar · Tránh bẫy đề thi SGK
              </p>
              <h3 className="font-heading text-lg font-bold text-[#0A2920]">
                So sánh điểm dễ nhầm ({trapCards.length} cặp)
              </h3>
            </div>
            <Sparkles className="h-5 w-5 text-[#C8A96A]" aria-hidden="true" />
          </div>

          <div className="mt-3.5 space-y-3">
            {trapCards.map((trap) => (
              <article key={trap.id} className="rounded-xl border border-[#C8A96A]/55 bg-[#F7F3EA] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-heading text-sm font-bold text-[#0A2920]">{trap.title}</h4>
                  <span className="rounded-full bg-[#0A2920] px-2 py-0.5 text-[10px] font-bold text-[#E6C77A]">
                    {trap.category}
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-lg bg-white p-2.5 text-xs">
                    <p className="font-bold text-[#0A2920]">{trap.leftLabel}</p>
                    <ul className="mt-1 space-y-1 text-[#4C453B]">
                      {trap.leftPoints.map((p, i) => (
                        <li key={i}>• {p}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg bg-white p-2.5 text-xs">
                    <p className="font-bold text-[#0A2920]">{trap.rightLabel}</p>
                    <ul className="mt-1 space-y-1 text-[#4C453B]">
                      {trap.rightPoints.map((p, i) => (
                        <li key={i}>• {p}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <p className="font-semibold text-[#5B3410]">{trap.distinctionTip}</p>
                  <button
                    type="button"
                    onClick={() => onOpenDeepLink(trap.deepLink)}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg bg-[#0A2920] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#144234]"
                  >
                    <span>{trap.deepLink.targetType === 'atlas' ? 'Mở Atlas' : 'Xem bài'}</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
