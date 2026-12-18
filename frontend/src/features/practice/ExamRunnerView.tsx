import { useNavigate } from '@tanstack/react-router';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  XCircle
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LessonSummary, MilestoneTag, PracticeQuestion } from '@schemas/index';
import { getLesson, saveLessonProgress } from '../../lib/storage';
import { formatSecondsClock, getMilestonePreset, gradeExamAttempt } from './examGenerator';
import { PRACTICE_BADGES } from './gamification';
import type { RecordAttemptOutcome } from './practiceStore';

export interface ActiveExamSession {
  examSlotId: string | null;
  title: string;
  milestoneTag: MilestoneTag;
  durationSec: number;
  questions: PracticeQuestion[];
  mode: 'exam' | 'mistake_review' | 'review_last';
  initialAnswers?: Record<string, string>;
  initialDurationUsedSec?: number;
}

interface ExamRunnerViewProps {
  session: ActiveExamSession;
  summaries: readonly LessonSummary[];
  onSubmitAttempt: (payload: {
    examId: string | null;
    questions: readonly PracticeQuestion[];
    answers: Record<string, string>;
    durationUsedSec: number;
    isMistakeReview: boolean;
  }) => RecordAttemptOutcome;
  onExit: () => void;
  onRetake: () => void;
  onReviewWrongQuestions: (questionIds: string[]) => void;
}

type ReviewFilter = 'all' | 'wrong' | 'correct';
const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export function ExamRunnerView({
  session,
  summaries,
  onSubmitAttempt,
  onExit,
  onRetake,
  onReviewWrongQuestions
}: ExamRunnerViewProps) {
  const navigate = useNavigate();
  const isCountdown = session.mode === 'exam';
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>(() => ({
    ...(session.initialAnswers ?? {})
  }));
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [elapsedSec, setElapsedSec] = useState(session.initialDurationUsedSec ?? 0);
  const [paused, setPaused] = useState(false);
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);
  const [submitted, setSubmitted] = useState(session.mode === 'review_last');
  const [submitOutcome, setSubmitOutcome] = useState<RecordAttemptOutcome | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const elapsedRef = useRef(elapsedSec);
  elapsedRef.current = elapsedSec;
  const submittedRef = useRef(submitted);
  submittedRef.current = submitted;

  const summaryMap = useMemo(() => new Map(summaries.map((s) => [s.lessonId, s])), [summaries]);
  const badgeMap = useMemo(() => new Map(PRACTICE_BADGES.map((b) => [b.id, b])), [summaries]);

  const handleFinalizeSubmit = useCallback(() => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitted(true);
    setConfirmingSubmit(false);
    const outcome = onSubmitAttempt({
      examId: session.examSlotId,
      questions: session.questions,
      answers: answersRef.current,
      durationUsedSec: elapsedRef.current,
      isMistakeReview: session.mode === 'mistake_review'
    });
    setSubmitOutcome(outcome);
  }, [onSubmitAttempt, session.examSlotId, session.mode, session.questions]);

  // Gentle 1-second timer (countdown for exam mode, count-up for mistake review)
  useEffect(() => {
    if (submitted || paused) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (isCountdown && next >= session.durationSec) {
          window.setTimeout(() => handleFinalizeSubmit(), 0);
          return session.durationSec;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [submitted, paused, isCountdown, session.durationSec, handleFinalizeSubmit]);

  const remainingSec = Math.max(0, session.durationSec - elapsedSec);
  const lowTimeWarning = isCountdown && remainingSec <= 120 && remainingSec > 0;
  const currentQuestion = session.questions[currentIdx] ?? null;

  const answeredCount = useMemo(
    () => session.questions.reduce((acc, q) => acc + (answers[q.id] ? 1 : 0), 0),
    [session.questions, answers]
  );

  const graded = useMemo(
    () => (submitted ? gradeExamAttempt(session.questions, answers) : null),
    [submitted, session.questions, answers]
  );

  const filteredResults = useMemo(() => {
    if (!graded) return [];
    if (reviewFilter === 'wrong') return graded.results.filter((r) => !r.isCorrect);
    if (reviewFilter === 'correct') return graded.results.filter((r) => r.isCorrect);
    return graded.results;
  }, [graded, reviewFilter]);

  const openSectionInLesson = (lessonId: string, sectionId: string) => {
    const storedLesson = getLesson(lessonId);
    const sections = storedLesson?.sections ?? [];
    const idx = Math.max(0, sections.findIndex((sec) => sec.id === sectionId));
    const ratio = sections.length > 1 ? idx / (sections.length - 1) : 0;
    saveLessonProgress(lessonId, { progress: ratio, chapter: idx });
    void navigate({ to: '/lesson/$id', params: { id: lessonId } });
  };

  // -------------------------------------------------------------------------
  // SUMMARY / REVIEW SCREEN AFTER SUBMISSION
  // -------------------------------------------------------------------------
  if (submitted && graded) {
    const preset = getMilestonePreset(session.milestoneTag);
    const accuracyPct = Math.round((graded.correctCount / Math.max(1, graded.totalCount)) * 100);
    const scoreTone =
      graded.score >= 8
        ? 'text-[#E6C77A]'
        : graded.score >= 5
          ? 'text-white'
          : 'text-[#F5B7A5]';

    return (
      <section aria-label="Kết quả bài luyện tập" className="space-y-5">
        {/* Result Summary Hero */}
        <div className="overflow-hidden rounded-3xl bg-[#0A2920] p-5 text-white shadow-md sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-widest text-[#E6C77A]">
                {session.mode === 'mistake_review'
                  ? 'Hoàn thành phiên ôn câu sai'
                  : session.mode === 'review_last'
                    ? 'Xem lại lần nộp gần nhất'
                    : `Kết quả · ${preset.label}`}
              </p>
              <h2 className="mt-1 font-heading text-2xl font-bold leading-snug text-white">
                {session.title}
              </h2>
            </div>

            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Quay lại</span>
            </button>
          </div>

          {/* Score, Accuracy, Time Cards */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/15 bg-white/8 p-4">
              <span className="text-xs text-white/75">Điểm số (thang 10)</span>
              <p className={`mt-1 font-body text-3xl font-bold tabular-nums ${scoreTone}`}>
                {graded.score.toFixed(1)} <span className="text-base font-normal text-white/65">/ 10</span>
              </p>
              {submitOutcome?.isNewRecord && (
                <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#E6C77A] px-2.5 py-0.5 text-[11px] font-bold text-[#0A2920]">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Kỷ lục điểm mới!
                </span>
              )}
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/8 p-4">
              <span className="text-xs text-white/75">Số câu đúng</span>
              <p className="mt-1 font-body text-3xl font-bold tabular-nums text-white">
                {graded.correctCount}{' '}
                <span className="text-base font-normal text-white/65">/ {graded.totalCount}</span>
              </p>
              <p className="mt-1 text-xs text-white/75">Tỉ lệ chính xác: {accuracyPct}%</p>
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/8 p-4">
              <span className="text-xs text-white/75">Thời gian hoàn thành</span>
              <p className="mt-1 font-body text-3xl font-bold tabular-nums text-white">
                {formatSecondsClock(elapsedSec)}
              </p>
              {submitOutcome && (
                <p className="mt-1 text-xs text-[#E6C77A]">+{submitOutcome.xpEarned} XP đã cộng vào hồ sơ</p>
              )}
            </div>
          </div>

          {/* Unlocked Badges / Resolved Mistakes Banner */}
          {submitOutcome && (submitOutcome.newlyUnlockedBadges.length > 0 || submitOutcome.resolvedMistakeIds.length > 0) && (
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-[#E6C77A]/40 bg-[#E6C77A]/15 px-4 py-3 text-xs text-white">
              {submitOutcome.newlyUnlockedBadges.map((id) => {
                const badge = badgeMap.get(id);
                return (
                  <span key={id} className="inline-flex items-center gap-1.5 font-semibold text-[#E6C77A]">
                    <Award className="h-4 w-4" aria-hidden="true" />
                    Mở khoá huy hiệu: {badge?.title ?? id}
                  </span>
                );
              })}
              {submitOutcome.resolvedMistakeIds.length > 0 && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#E6C77A]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Đã khắc phục {submitOutcome.resolvedMistakeIds.length} câu trong Kho câu sai!
                </span>
              )}
            </div>
          )}

          {/* Post-exam Actions */}
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onRetake}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E6C77A] px-4 py-2 text-xs font-bold text-[#0A2920] hover:bg-[#f0d38b]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Làm lại bộ đề này</span>
            </button>

            {graded.wrongQuestionIds.length > 0 && (
              <button
                type="button"
                onClick={() => onReviewWrongQuestions(graded.wrongQuestionIds)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
              >
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <span>Ôn ngay {graded.wrongQuestionIds.length} câu vừa sai</span>
              </button>
            )}
          </div>
        </div>

        {/* Review Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#CDBF9F] bg-white p-4 shadow-sm">
          <h3 className="font-heading text-lg font-bold text-[#0A2920]">
            Giải thích chi tiết từng câu ({filteredResults.length})
          </h3>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc câu hỏi đã chấm">
            {(
              [
                ['all', `Tất cả (${graded.totalCount})`],
                ['wrong', `Câu sai (${graded.wrongQuestionIds.length})`],
                ['correct', `Câu đúng (${graded.correctCount})`]
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={reviewFilter === key}
                onClick={() => setReviewFilter(key)}
                className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  reviewFilter === key
                    ? 'border-[#0A2920] bg-[#0A2920] text-white'
                    : 'border-[#CDBF9F] bg-[#FBF7EC] text-[#0A2920] hover:bg-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Question-by-Question Detailed Explanations */}
        <div className="space-y-4">
          {filteredResults.map((item) => {
            const qIndex = session.questions.findIndex((q) => q.id === item.question.id);
            const lesson = summaryMap.get(item.question.lessonId);
            const chosenOpt = item.question.options.find((o) => o.id === item.chosenOptionId);
            return (
              <article
                key={item.question.id}
                className={`rounded-2xl border bg-white p-4 shadow-sm sm:p-5 ${
                  item.isCorrect ? 'border-[#1A4B35]/30' : 'border-[#D9A99C]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#0A2920] px-2 py-0.5 font-body text-[11px] font-bold text-[#E6C77A]">
                      Câu {qIndex + 1}
                    </span>
                    <span className="rounded-md bg-[#F7F2E7] px-2 py-0.5 font-semibold text-[#0A2920]">
                      {lesson?.badgeCode ?? item.question.lessonId}
                    </span>
                    <span className="rounded-full border border-[#CDBF9F] px-2 py-0.5 text-[11px] text-[#6B6256]">
                      {item.question.difficultyLabel}
                    </span>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      item.isCorrect
                        ? 'bg-[#DDE9D8] text-[#1A4B35]'
                        : 'bg-[#FBF0E8] text-[#9E2A22]'
                    }`}
                  >
                    {item.isCorrect ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Chính xác
                      </>
                    ) : (
                      <>
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        {item.chosenOptionId ? 'Chưa đúng' : 'Chưa trả lời'}
                      </>
                    )}
                  </span>
                </div>

                <h4 className="mt-2.5 font-heading text-base font-bold leading-snug text-[#2A2622]">
                  {item.question.prompt}
                </h4>

                <div className="mt-3 grid grid-cols-1 gap-2">
                  {item.question.options.map((opt, oIdx) => {
                    const isRightOpt = opt.id === item.question.correctOptionId;
                    const isUserPick = opt.id === item.chosenOptionId;
                    let cls = 'border-[#EFE5CD] bg-[#FBF7EC]/50 text-[#4C453B]';
                    if (isRightOpt) {
                      cls = 'border-[#1A4B35] bg-[#EEF5EC] font-semibold text-[#103323]';
                    } else if (isUserPick && !isRightOpt) {
                      cls = 'border-[#9E2A22] bg-[#FFF6F2] text-[#83211B]';
                    }
                    return (
                      <div key={opt.id} className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${cls}`}>
                        <span className="mt-0.5 font-body text-xs font-bold">
                          {OPTION_LETTERS[oIdx] ?? oIdx + 1}.
                        </span>
                        <span className="flex-1">{opt.text}</span>
                        {isRightOpt && (
                          <span className="shrink-0 text-[11px] font-bold text-[#1A4B35]">Đáp án đúng</span>
                        )}
                        {isUserPick && !isRightOpt && (
                          <span className="shrink-0 text-[11px] font-bold text-[#9E2A22]">Bạn chọn</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Explanation & Textbook Section Citation */}
                <div className="mt-3.5 rounded-xl border border-[#0A2920]/15 bg-[#F7F2E7] p-3.5 text-xs leading-relaxed">
                  <p className="font-bold text-[#0A2920]">Giải thích theo SGK:</p>
                  <p className="mt-1 text-sm text-[#2A2622]">{item.question.explanation}</p>
                  {!item.isCorrect && chosenOpt && chosenOpt.explanation !== item.question.explanation && (
                    <p className="mt-1.5 text-xs text-[#83211B]">
                      Vì sao phương án bạn chọn chưa đúng: {chosenOpt.explanation}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#CDBF9F]/70 pt-2.5">
                    <div className="min-w-0 text-[11px] text-[#6B6256]">
                      <p className="font-semibold text-[#0A2920]">
                        Trích mục: {item.question.sourceSection}
                      </p>
                      <p className="truncate">{item.question.textbookCitation}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openSectionInLesson(item.question.lessonId, item.question.sectionId)}
                      className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg bg-[#0A2920] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#144234]"
                    >
                      <span>Mở mục trong bài học</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // ACTIVE EXAM RUNNER SCREEN
  // -------------------------------------------------------------------------
  return (
    <section aria-label="Phòng luyện đề trực tuyến" className="space-y-4">
      {/* Top Runner Bar: Title, Gentle Countdown Timer, Pause & Submit */}
      <div className="sticky top-2 z-10 rounded-2xl border border-[#0A2920]/25 bg-white p-3.5 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#CDBF9F] bg-[#FBF7EC] px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#EFE5CD]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Thoát</span>
            </button>
            <div className="min-w-0">
              <h2 className="truncate font-heading text-base font-bold text-[#0A2920] sm:text-lg">
                {session.title}
              </h2>
              <p className="text-[11px] text-[#6B6256] tabular-nums">
                Đã chọn {answeredCount}/{session.questions.length} câu
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Gentle Timer Pill */}
            <div
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 font-body text-sm font-bold tabular-nums transition-colors ${
                lowTimeWarning
                  ? 'border-[#C99A63] bg-[#F3E1C9] text-[#5B3410]'
                  : 'border-[#0A2920]/20 bg-[#FBF7EC] text-[#0A2920]'
              }`}
              aria-live="off"
              title={isCountdown ? 'Thời gian còn lại' : 'Thời gian đã ôn'}
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              <span>{formatSecondsClock(isCountdown ? remainingSec : elapsedSec)}</span>
            </div>

            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Tiếp tục đồng hồ' : 'Tạm dừng đồng hồ'}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#CDBF9F] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#FBF7EC]"
            >
              {paused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (answeredCount < session.questions.length) {
                  setConfirmingSubmit(true);
                } else {
                  handleFinalizeSubmit();
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#144234]"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nộp bài</span>
            </button>
          </div>
        </div>

        {/* Linear Progress Strip */}
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#E8DCC4]">
          <div
            className="h-full rounded-full bg-[#0A2920] transition-all duration-200"
            style={{ width: `${Math.round((answeredCount / Math.max(1, session.questions.length)) * 100)}%` }}
          />
        </div>

        {/* Inline Unanswered Submit Confirmation */}
        {confirmingSubmit && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C99A63] bg-[#F3E1C9]/70 px-3.5 py-2.5 text-xs text-[#4D2C12]">
            <span>
              Bạn còn <strong>{session.questions.length - answeredCount} câu chưa chọn đáp án</strong>. Vẫn muốn nộp bài và xem giải thích ngay?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleFinalizeSubmit}
                className="min-h-[36px] rounded-lg bg-[#0A2920] px-3 py-1.5 font-semibold text-white hover:bg-[#144234]"
              >
                Nộp bài ngay
              </button>
              <button
                type="button"
                onClick={() => setConfirmingSubmit(false)}
                className="min-h-[36px] rounded-lg border border-[#C99A63] bg-white px-3 py-1.5 font-semibold text-[#4D2C12]"
              >
                Làm tiếp
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Paused Veil */}
      {paused ? (
        <div className="rounded-2xl border border-[#CDBF9F] bg-[#FBF7EC] px-6 py-14 text-center">
          <p className="font-heading text-xl font-bold text-[#0A2920]">Đang tạm dừng đồng hồ</p>
          <p className="mt-1 text-sm text-[#6B6256]">Hít thở nhẹ và bấm Tiếp tục khi bạn sẵn sàng làm bài.</p>
          <button
            type="button"
            onClick={() => setPaused(false)}
            className="mt-5 inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#0A2920] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#144234]"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>Tiếp tục làm bài</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_260px]">
          {/* Active Question Card */}
          {currentQuestion && (
            <div className="rounded-2xl border border-[#CDBF9F] bg-white p-4 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE5CD] pb-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#0A2920] px-3 py-1 font-body font-bold text-[#E6C77A]">
                    Câu {currentIdx + 1} / {session.questions.length}
                  </span>
                  <span className="rounded-full bg-[#F7F2E7] px-2.5 py-1 font-semibold text-[#0A2920]">
                    {summaryMap.get(currentQuestion.lessonId)?.badgeCode ?? currentQuestion.lessonId}
                  </span>
                  <span className="rounded-full border border-[#CDBF9F] px-2.5 py-1 text-[#6B6256]">
                    {currentQuestion.difficultyLabel}
                  </span>
                </div>

                <button
                  type="button"
                  aria-pressed={Boolean(flagged[currentQuestion.id])}
                  onClick={() =>
                    setFlagged((prev) => ({
                      ...prev,
                      [currentQuestion.id]: !prev[currentQuestion.id]
                    }))
                  }
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    flagged[currentQuestion.id]
                      ? 'border-[#C99A63] bg-[#F3E1C9] text-[#5B3410]'
                      : 'border-[#CDBF9F] bg-white text-[#6B6256] hover:text-[#0A2920]'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{flagged[currentQuestion.id] ? 'Đã đánh dấu' : 'Xem lại sau'}</span>
                </button>
              </div>

              <h3 className="mt-4 font-heading text-lg font-bold leading-snug text-[#2A2622] sm:text-xl">
                {currentQuestion.prompt}
              </h3>

              <div className="mt-4 space-y-2.5" role="radiogroup" aria-label={`Các phương án câu ${currentIdx + 1}`}>
                {currentQuestion.options.map((opt, idx) => {
                  const selected = answers[currentQuestion.id] === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() =>
                        setAnswers((prev) => ({ ...prev, [currentQuestion.id]: opt.id }))
                      }
                      className={`flex min-h-[52px] w-full items-start gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm leading-relaxed transition-all ${
                        selected
                          ? 'border-[#0A2920] bg-[#0A2920] text-white shadow-xs'
                          : 'border-[#EFE5CD] bg-[#FBF7EC]/70 text-[#2A2622] hover:border-[#0A2920]/60 hover:bg-white'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-body text-xs font-bold ${
                          selected
                            ? 'bg-[#E6C77A] text-[#0A2920]'
                            : 'bg-white text-[#0A2920] ring-1 ring-[#CDBF9F]'
                        }`}
                      >
                        {OPTION_LETTERS[idx] ?? idx + 1}
                      </span>
                      <span className="flex-1">{opt.text}</span>
                    </button>
                  );
                })}
              </div>

              {/* Prev / Next Navigation */}
              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE5CD] pt-4">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#CDBF9F] bg-white px-4 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#FBF7EC] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Câu trước</span>
                </button>

                {currentIdx + 1 < session.questions.length ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(session.questions.length - 1, i + 1))}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-5 py-2 text-xs font-semibold text-white hover:bg-[#144234]"
                  >
                    <span>Câu tiếp theo</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (answeredCount < session.questions.length) {
                        setConfirmingSubmit(true);
                      } else {
                        handleFinalizeSubmit();
                      }
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-5 py-2 text-xs font-semibold text-white hover:bg-[#144234]"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>Nộp bài &amp; Chấm điểm</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Question Palette Navigator */}
          <aside
            aria-label="Bảng chuyển nhanh câu hỏi"
            className="rounded-2xl border border-[#CDBF9F] bg-white p-4 shadow-sm"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
              Danh sách câu hỏi
            </p>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {session.questions.map((q, idx) => {
                const isCurrent = idx === currentIdx;
                const isAnswered = Boolean(answers[q.id]);
                const isFlagged = Boolean(flagged[q.id]);

                let cls = 'border-[#CDBF9F] bg-[#FBF7EC] text-[#2A2622] hover:border-[#0A2920]';
                if (isCurrent) {
                  cls = 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A] ring-2 ring-[#0A2920]/25';
                } else if (isFlagged) {
                  cls = 'border-[#C99A63] bg-[#F3E1C9] text-[#5B3410]';
                } else if (isAnswered) {
                  cls = 'border-[#1A4B35]/40 bg-[#DDE9D8] text-[#1A4B35]';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    aria-label={`Chuyển đến câu ${idx + 1}`}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`flex min-h-[40px] items-center justify-center rounded-lg border font-body text-xs font-bold transition-colors ${cls}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 space-y-1.5 border-t border-[#EFE5CD] pt-3 text-[11px] text-[#6B6256]">
              <p className="flex items-center gap-2">
                <span className="h-3 w-3 rounded bg-[#0A2920]" aria-hidden="true" />
                Đang xem
              </p>
              <p className="flex items-center gap-2">
                <span className="h-3 w-3 rounded border border-[#1A4B35]/40 bg-[#DDE9D8]" aria-hidden="true" />
                Đã chọn đáp án
              </p>
              <p className="flex items-center gap-2">
                <span className="h-3 w-3 rounded border border-[#C99A63] bg-[#F3E1C9]" aria-hidden="true" />
                Đánh dấu xem lại
              </p>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
