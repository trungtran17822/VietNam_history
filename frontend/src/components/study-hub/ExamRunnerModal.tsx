/**
 * Interactive Exam Runner Modal/View (Lazy-loaded):
 * - Countdown timer (pausable), 1–30 question navigation palette (answered / flagged)
 * - Supports both Multiple-Choice and Short-Answer (graded locally off-Main-Thread via Micro-Rubric Worker)
 * - Transitions directly into `DiagnosticReportCard` on submit.
 * - Zero `backdrop-blur`, >= 44px touch targets, 360px responsive.
 */
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Flag,
  Pause,
  Play,
  Send
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FourAxisCompetency, StudentExamQuestion } from '@packages/adaptive-engine/index';
import { computeFourAxisCompetency } from '@packages/adaptive-engine/index';
import type { SavedStudentExamEnvelope } from '@packages/offline-store/index';
import { evaluateMicroRubric, type MicroRubricEvaluation } from '@packages/rubric-evaluator/index';
import type { GraphDeepLink } from '@schemas/index';

const LazyDiagnosticReportCard = lazy(() =>
  import('./DiagnosticReportCard').then((m) => ({ default: m.DiagnosticReportCard }))
);

export interface ExamRunnerModalProps {
  envelope: SavedStudentExamEnvelope;
  mode: 'full' | 'wrong_only';
  unlockedBadges: readonly string[];
  onCompleteAttempt: (result: {
    mode: 'full' | 'wrong_only';
    score: number;
    correctCount: number;
    totalCount: number;
    durationSec: number;
    axisScores: FourAxisCompetency;
    wrongQuestionIds: string[];
    mcAnswers: Record<string, string>;
    shortAnswers: Record<string, string>;
    shortAnswerScores: Record<string, number>;
    answeredSovereigntyCorrectly: boolean;
  }) => Promise<string[]>;
  onOpenDeepLink: (link: GraphDeepLink) => void;
  onExit: () => void;
  onSwitchMode: (mode: 'full' | 'wrong_only') => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function ExamRunnerModal({
  envelope,
  mode,
  unlockedBadges,
  onCompleteAttempt,
  onOpenDeepLink,
  onExit,
  onSwitchMode
}: ExamRunnerModalProps) {
  const activeQuestions = useMemo<StudentExamQuestion[]>(() => {
    if (mode !== 'wrong_only') return envelope.questions;
    const last = envelope.attempts[envelope.attempts.length - 1];
    if (!last || last.wrongQuestionIds.length === 0) return envelope.questions;
    const wrongSet = new Set(last.wrongQuestionIds);
    const filtered = envelope.questions.filter((q) => wrongSet.has(q.id));
    return filtered.length > 0 ? filtered : envelope.questions;
  }, [envelope, mode]);

  const durationSec = mode === 'wrong_only' ? Math.max(300, activeQuestions.length * 90) : envelope.durationMinutes * 60;
  const [idx, setIdx] = useState(0);
  const [mcAnswers, setMcAnswers] = useState<Record<string, string>>({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [elapsedSec, setElapsedSec] = useState(0);
  const [paused, setPaused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [report, setReport] = useState<{
    score: number;
    correctCount: number;
    totalCount: number;
    durationSec: number;
    axisScores: FourAxisCompetency;
    shortEvaluations: Record<string, MicroRubricEvaluation>;
    badges: string[];
  } | null>(null);

  const mcRef = useRef(mcAnswers);
  mcRef.current = mcAnswers;
  const shortRef = useRef(shortAnswers);
  shortRef.current = shortAnswers;
  const elapsedRef = useRef(elapsedSec);
  elapsedRef.current = elapsedSec;
  const doneRef = useRef(false);

  const handleSubmit = useCallback(async () => {
    if (doneRef.current || submitting) return;
    doneRef.current = true;
    setSubmitting(true);
    try {
      const shortEvaluations: Record<string, MicroRubricEvaluation> = {};
      const shortAnswerScores: Record<string, number> = {};

      for (const q of activeQuestions) {
        if (q.kind === 'short_answer' && q.rubric) {
          const ev = await evaluateMicroRubric(shortRef.current[q.id] ?? '', q.rubric, q.sourceCitation);
          shortEvaluations[q.id] = ev;
          shortAnswerScores[q.id] = ev.contradictions.length > 0 ? Math.min(40, ev.score) : ev.score;
        }
      }

      let pointsSum = 0;
      let correctCount = 0;
      const wrongQuestionIds: string[] = [];
      let answeredSovereigntyCorrectly = false;

      for (const q of activeQuestions) {
        if (q.kind === 'multiple_choice') {
          const ok = mcRef.current[q.id] === q.correctOptionId;
          if (ok) {
            pointsSum += 1;
            correctCount += 1;
            if (q.id.includes('hoang-sa') || q.id.includes('truong-sa') || q.lessonId.includes('bien-dong')) {
              answeredSovereigntyCorrectly = true;
            }
          } else {
            wrongQuestionIds.push(q.id);
          }
        } else {
          const pct = shortAnswerScores[q.id] ?? 0;
          pointsSum += pct / 100;
          if (pct >= 70 && (shortEvaluations[q.id]?.contradictions.length ?? 0) === 0) {
            correctCount += 1;
          } else {
            wrongQuestionIds.push(q.id);
          }
        }
      }

      const totalCount = Math.max(1, activeQuestions.length);
      const score = Math.round(((pointsSum / totalCount) * 10) * 10) / 10;
      const axisScores = computeFourAxisCompetency(activeQuestions, mcRef.current, shortAnswerScores);

      const latestBadges = await onCompleteAttempt({
        mode,
        score,
        correctCount,
        totalCount,
        durationSec: elapsedRef.current,
        axisScores,
        wrongQuestionIds,
        mcAnswers: mcRef.current,
        shortAnswers: shortRef.current,
        shortAnswerScores,
        answeredSovereigntyCorrectly
      });

      setReport({
        score,
        correctCount,
        totalCount,
        durationSec: elapsedRef.current,
        axisScores,
        shortEvaluations,
        badges: latestBadges
      });
    } finally {
      setSubmitting(false);
    }
  }, [activeQuestions, mode, onCompleteAttempt, submitting]);

  useEffect(() => {
    if (report || paused) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (next >= durationSec) {
          window.setTimeout(() => void handleSubmit(), 0);
          return durationSec;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [report, paused, durationSec, handleSubmit]);

  if (report) {
    return (
      <Suspense fallback={<div className="rounded-2xl border border-[#C8A96A] bg-[#F7F3EA] p-8 text-center text-sm text-[#0A2920]">Đang tổng hợp báo cáo chẩn đoán…</div>}>
        <LazyDiagnosticReportCard
          title={mode === 'wrong_only' ? `${envelope.title} (Chữa câu sai)` : envelope.title}
          score={report.score}
          correctCount={report.correctCount}
          totalCount={report.totalCount}
          durationSec={report.durationSec}
          axisScores={report.axisScores}
          questions={activeQuestions}
          mcAnswers={mcAnswers}
          shortAnswers={shortAnswers}
          shortEvaluations={report.shortEvaluations}
          unlockedBadges={report.badges.length > 0 ? report.badges : unlockedBadges}
          onOpenDeepLink={onOpenDeepLink}
          onRetakeFull={() => onSwitchMode('full')}
          onRetakeWrongOnly={() => onSwitchMode('wrong_only')}
          onClose={onExit}
        />
      </Suspense>
    );
  }

  const current = activeQuestions[idx] ?? null;
  const remainingSec = Math.max(0, durationSec - elapsedSec);
  const answeredCount = activeQuestions.reduce((acc, q) => {
    if (q.kind === 'multiple_choice') return acc + (mcAnswers[q.id] ? 1 : 0);
    return acc + (shortAnswers[q.id]?.trim() ? 1 : 0);
  }, 0);

  return (
    <section aria-label="Phòng thi Trạm Ôn Thi Di Sản" className="space-y-4">
      {/* Top Bar (NO backdrop-blur) */}
      <div className="rounded-2xl border-2 border-[#C8A96A] bg-white p-3.5 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#C8A96A] bg-[#F7F3EA] px-3 py-2 text-xs font-semibold text-[#0A2920]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Thoát</span>
            </button>
            <div className="min-w-0">
              <h2 className="truncate font-heading text-base font-bold text-[#0A2920] sm:text-lg">
                {mode === 'wrong_only' ? `${envelope.title} · Chữa câu sai` : envelope.title}
              </h2>
              <p className="text-[11px] text-[#6B6256] tabular-nums">
                Đã làm {answeredCount} / {activeQuestions.length} câu
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 font-body text-sm font-bold tabular-nums ${
                remainingSec <= 120
                  ? 'border-[#9E2A22]/50 bg-[#FFF6F2] text-[#9E2A22]'
                  : 'border-[#C8A96A] bg-[#F7F3EA] text-[#0A2920]'
              }`}
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              {formatClock(remainingSec)}
            </span>

            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Tiếp tục đồng hồ' : 'Tạm dừng đồng hồ'}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#C8A96A] bg-white text-[#0A2920]"
            >
              {paused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-4 py-2 text-xs font-bold text-[#E6C77A] hover:bg-[#144234] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{submitting ? 'Đang chấm…' : 'Nộp bài'}</span>
            </button>
          </div>
        </div>
      </div>

      {paused ? (
        <div className="rounded-2xl border border-[#C8A96A] bg-[#F7F3EA] p-10 text-center">
          <p className="font-heading text-xl font-bold text-[#0A2920]">Đồng hồ đang tạm dừng</p>
          <button
            type="button"
            onClick={() => setPaused(false)}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0A2920] px-5 py-2.5 text-sm font-bold text-white"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>Tiếp tục làm bài</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_260px]">
          {current && (
            <div className="rounded-2xl border border-[#C8A96A]/70 bg-white p-4 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE5CD] pb-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#0A2920] px-3 py-1 font-body font-bold text-[#E6C77A]">
                    Câu {idx + 1} / {activeQuestions.length}
                  </span>
                  <span className="rounded-full bg-[#F7F3EA] px-2.5 py-1 font-semibold text-[#0A2920]">
                    {current.kind === 'short_answer'
                      ? 'Tự luận ngắn (Micro-Rubric)'
                      : current.subject === 'geography'
                        ? 'Địa lý & Atlat'
                        : 'Lịch sử'}
                  </span>
                </div>

                <button
                  type="button"
                  aria-pressed={Boolean(flagged[current.id])}
                  onClick={() => setFlagged((prev) => ({ ...prev, [current.id]: !prev[current.id] }))}
                  className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    flagged[current.id]
                      ? 'border-[#C99A63] bg-[#F3E1C9] text-[#5B3410]'
                      : 'border-[#C8A96A]/60 bg-white text-[#6B6256]'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{flagged[current.id] ? 'Đã gắn cờ' : 'Phân vân'}</span>
                </button>
              </div>

              <h3 className="mt-4 font-heading text-lg font-bold leading-snug text-[#2A2622] sm:text-xl">
                {current.prompt}
              </h3>

              {current.kind === 'multiple_choice' && current.options ? (
                <div className="mt-4 space-y-2.5">
                  {current.options.map((opt, oi) => {
                    const selected = mcAnswers[current.id] === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setMcAnswers((prev) => ({ ...prev, [current.id]: opt.id }))}
                        className={`flex min-h-[50px] w-full items-start gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm transition-colors ${
                          selected
                            ? 'border-[#0A2920] bg-[#0A2920] text-white'
                            : 'border-[#C8A96A]/50 bg-[#F7F3EA] text-[#2A2622] hover:border-[#0A2920]'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded font-body text-xs font-bold ${
                            selected ? 'bg-[#E6C77A] text-[#0A2920]' : 'bg-white text-[#0A2920]'
                          }`}
                        >
                          {OPTION_LETTERS[oi] ?? oi + 1}
                        </span>
                        <span className="flex-1 leading-relaxed">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-4">
                  <p className="text-xs font-semibold text-[#0A2920]">
                    Trình bày ngắn gọn các ý cốt lõi chuẩn SGK (chấm bằng Micro-Rubric Worker tại máy, 0đ API):
                  </p>
                  <textarea
                    rows={5}
                    value={shortAnswers[current.id] ?? ''}
                    onChange={(e) => setShortAnswers((prev) => ({ ...prev, [current.id]: e.target.value }))}
                    placeholder="Viết câu trả lời ngắn gọn, rõ mốc sự kiện và ý nghĩa lịch sử…"
                    className="mt-2 w-full rounded-xl border border-[#C8A96A] bg-[#F7F3EA] p-3.5 text-sm text-[#2A2622] focus:border-[#0A2920] focus:bg-white focus:outline-none"
                  />
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE5CD] pt-4">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => setIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8A96A] bg-white px-4 py-2 text-xs font-semibold text-[#0A2920] disabled:opacity-40"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Câu trước</span>
                </button>

                {idx + 1 < activeQuestions.length ? (
                  <button
                    type="button"
                    onClick={() => setIdx((i) => Math.min(activeQuestions.length - 1, i + 1))}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-5 py-2 text-xs font-bold text-white"
                  >
                    <span>Câu tiếp theo</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSubmit()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-5 py-2 text-xs font-bold text-[#E6C77A]"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>{submitting ? 'Đang chấm…' : 'Nộp bài & Xem chẩn đoán'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 1-30 Question Palette */}
          <aside className="rounded-2xl border border-[#C8A96A]/70 bg-[#F7F3EA] p-4 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
              Lưới câu hỏi (1–{activeQuestions.length})
            </p>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {activeQuestions.map((q, qIdx) => {
                const isCur = qIdx === idx;
                const isAns =
                  q.kind === 'multiple_choice' ? Boolean(mcAnswers[q.id]) : Boolean(shortAnswers[q.id]?.trim());
                const isFlg = Boolean(flagged[q.id]);

                let cls = 'border-[#C8A96A]/65 bg-white text-[#2A2622]';
                if (isCur) cls = 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A]';
                else if (isFlg) cls = 'border-[#C99A63] bg-[#F3E1C9] text-[#5B3410]';
                else if (isAns) cls = 'border-[#1A4B35]/50 bg-[#DDE9D8] text-[#1A4B35]';

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setIdx(qIdx)}
                    className={`flex min-h-[44px] items-center justify-center rounded-lg border font-body text-xs font-bold ${cls}`}
                  >
                    {qIdx + 1}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
