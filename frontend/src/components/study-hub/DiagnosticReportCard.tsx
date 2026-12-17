/**
 * Diagnostic Report Card (Lazy-loaded) — Pure-SVG 4-Axis Competency Radar, Badges,
 * Micro-Rubric breakdown, and 1-tap Remediation Deep Links to 3D Diorama / POV / Atlas.
 */
import { ArrowLeft, ArrowRight, Award, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FourAxisCompetency, StudentExamQuestion } from '@packages/adaptive-engine/index';
import { STUDY_HUB_BADGES } from '@packages/adaptive-engine/index';
import type { MicroRubricEvaluation } from '@packages/rubric-evaluator/index';
import type { GraphDeepLink } from '@schemas/index';

export interface DiagnosticReportCardProps {
  title: string;
  score: number;
  correctCount: number;
  totalCount: number;
  durationSec: number;
  axisScores: FourAxisCompetency;
  questions: readonly StudentExamQuestion[];
  mcAnswers: Record<string, string>;
  shortAnswers: Record<string, string>;
  shortEvaluations: Record<string, MicroRubricEvaluation>;
  unlockedBadges: readonly string[];
  onOpenDeepLink: (link: GraphDeepLink) => void;
  onRetakeFull: () => void;
  onRetakeWrongOnly?: () => void;
  onClose: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Pure-SVG 4-axis diamond competency radar (0..100 per axis). */
function CompetencyRadarSvg({ scores }: { scores: FourAxisCompetency }) {
  const cx = 110;
  const cy = 110;
  const maxR = 72;

  const pt = (angleDeg: number, pct: number) => {
    const rad = (angleDeg * Math.PI) / 180;
    const r = (Math.max(8, Math.min(100, pct)) / 100) * maxR;
    return `${(cx + Math.cos(rad) * r).toFixed(1)},${(cy + Math.sin(rad) * r).toFixed(1)}`;
  };

  const ring = (ratio: number) => {
    const r = maxR * ratio;
    return `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
  };

  const polygonPoints = [
    pt(-90, scores.chronology),
    pt(0, scores.causality),
    pt(90, scores.atlas),
    pt(180, scores.essay)
  ].join(' ');

  return (
    <svg viewBox="0 0 220 220" className="mx-auto h-52 w-52 max-w-full" role="img" aria-label="Biểu đồ 4 trục năng lực Lịch sử và Địa lý">
      {[0.25, 0.5, 0.75, 1].map((ratio) => (
        <polygon key={ratio} points={ring(ratio)} fill="none" stroke="#C8A96A" strokeOpacity={0.38} strokeWidth={1} />
      ))}
      <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} stroke="#C8A96A" strokeOpacity={0.45} strokeWidth={1} />
      <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} stroke="#C8A96A" strokeOpacity={0.45} strokeWidth={1} />
      <polygon points={polygonPoints} fill="#E6C77A" fillOpacity={0.35} stroke="#E6C77A" strokeWidth={2.2} />
      <text x={cx} y={20} textAnchor="middle" fill="#F7F3EA" fontSize="10" fontWeight="700">
        Niên đại ({scores.chronology}%)
      </text>
      <text x={cx + maxR + 6} y={cy + 3} textAnchor="start" fill="#F7F3EA" fontSize="10" fontWeight="700">
        Nhân quả
      </text>
      <text x={cx + maxR + 6} y={cy + 15} textAnchor="start" fill="#E6C77A" fontSize="9.5" fontWeight="700">
        {scores.causality}%
      </text>
      <text x={cx} y={206} textAnchor="middle" fill="#F7F3EA" fontSize="10" fontWeight="700">
        Atlat/Địa lý ({scores.atlas}%)
      </text>
      <text x={cx - maxR - 6} y={cy + 3} textAnchor="end" fill="#F7F3EA" fontSize="10" fontWeight="700">
        Tự luận
      </text>
      <text x={cx - maxR - 6} y={cy + 15} textAnchor="end" fill="#E6C77A" fontSize="9.5" fontWeight="700">
        {scores.essay}%
      </text>
    </svg>
  );
}

export function DiagnosticReportCard({
  title,
  score,
  correctCount,
  totalCount,
  durationSec,
  axisScores,
  questions,
  mcAnswers,
  shortAnswers,
  shortEvaluations,
  unlockedBadges,
  onOpenDeepLink,
  onRetakeFull,
  onRetakeWrongOnly,
  onClose
}: DiagnosticReportCardProps) {
  const [filter, setFilter] = useState<'all' | 'wrong' | 'correct'>('all');

  const items = useMemo(() => {
    return questions.map((q, idx) => {
      if (q.kind === 'multiple_choice') {
        const chosen = mcAnswers[q.id] ?? null;
        const ok = chosen === q.correctOptionId;
        return { q, idx, isCorrect: ok, chosen };
      }
      const ev = shortEvaluations[q.id];
      const ok = Boolean(ev && ev.score >= 70 && ev.contradictions.length === 0);
      return { q, idx, isCorrect: ok, chosen: shortAnswers[q.id] ?? '' };
    });
  }, [questions, mcAnswers, shortAnswers, shortEvaluations]);

  const wrongCount = items.filter((i) => !i.isCorrect).length;
  const shown = items.filter((i) => (filter === 'all' ? true : filter === 'wrong' ? !i.isCorrect : i.isCorrect));
  const badgeMap = useMemo(() => new Map(STUDY_HUB_BADGES.map((b) => [b.id, b])), []);

  return (
    <div className="space-y-5">
      {/* Deep Forest Heritage Score Summary + 4-Axis Radar */}
      <section className="rounded-3xl border border-[#C8A96A]/55 bg-[#0A2920] p-5 text-[#F7F3EA] shadow-md sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#C8A96A]">
              Chẩn đoán Năng lực &amp; Chữa lỗi Chạm Sử
            </p>
            <h2 className="mt-1 font-heading text-xl font-bold leading-snug text-white sm:text-2xl">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8A96A]/50 bg-white/10 px-4 py-2 text-xs font-semibold text-[#F7F3EA] hover:bg-white/20"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Về kệ đề</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 items-center gap-5 md:grid-cols-[1fr_240px]">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-white/15 bg-white/8 p-3.5">
                <p className="text-xs text-white/75">Điểm tổng kết</p>
                <p className="mt-1 font-body text-3xl font-bold tabular-nums text-[#E6C77A]">
                  {score.toFixed(1)}
                  <span className="text-sm font-normal text-white/70"> / 10</span>
                </p>
              </div>
              <div className="rounded-2xl border border-white/15 bg-white/8 p-3.5">
                <p className="text-xs text-white/75">Đạt yêu cầu</p>
                <p className="mt-1 font-body text-3xl font-bold tabular-nums text-white">
                  {correctCount}
                  <span className="text-sm font-normal text-white/70"> / {totalCount}</span>
                </p>
              </div>
              <div className="rounded-2xl border border-white/15 bg-white/8 p-3.5">
                <p className="text-xs text-white/75">Thời gian làm</p>
                <p className="mt-1 font-body text-2xl font-bold tabular-nums text-white">
                  {formatClock(durationSec)}
                </p>
              </div>
            </div>

            {unlockedBadges.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#C8A96A]/40 bg-black/15 px-3.5 py-2.5 text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-[#E6C77A]">
                  <Award className="h-4 w-4" aria-hidden="true" />
                  Huy hiệu sở hữu:
                </span>
                {unlockedBadges.slice(0, 4).map((bid) => (
                  <span
                    key={bid}
                    className="rounded-full border border-[#C8A96A]/50 bg-[#C8A96A]/15 px-2.5 py-0.5 text-[11px] font-semibold text-white"
                  >
                    {badgeMap.get(bid)?.title ?? bid}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onRetakeFull}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#C8A96A] px-4 py-2 text-xs font-bold text-[#0A2920] hover:bg-[#d8bc82]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Thi lại toàn bộ đề</span>
              </button>
              {wrongCount > 0 && onRetakeWrongOnly && (
                <button
                  type="button"
                  onClick={onRetakeWrongOnly}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#C8A96A]/60 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
                >
                  <span>Chỉ làm lại {wrongCount} câu sai</span>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#C8A96A]/35 bg-black/15 p-3">
            <CompetencyRadarSvg scores={axisScores} />
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#C8A96A]/60 bg-[#F7F3EA] p-3.5">
        <h3 className="font-heading text-lg font-bold text-[#0A2920]">
          Chi tiết bài làm &amp; Nút chữa lỗi trực quan ({shown.length})
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['all', `Tất cả (${totalCount})`],
              ['wrong', `Câu sai (${wrongCount})`],
              ['correct', `Câu đạt (${correctCount})`]
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                filter === key
                  ? 'border-[#0A2920] bg-[#0A2920] text-white'
                  : 'border-[#C8A96A]/60 bg-white text-[#0A2920] hover:bg-[#F7F3EA]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Per-Question Diagnostic Cards */}
      <div className="space-y-3.5">
        {shown.map(({ q, idx, isCorrect, chosen }) => {
          const ev = q.kind === 'short_answer' ? shortEvaluations[q.id] : undefined;
          return (
            <article
              key={q.id}
              className={`rounded-2xl border bg-white p-4 shadow-sm sm:p-5 ${
                isCorrect ? 'border-[#0A2920]/25' : 'border-[#9E2A22]/45'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-[#0A2920] px-2.5 py-0.5 font-body text-[11px] font-bold text-[#C8A96A]">
                    Câu {idx + 1}
                  </span>
                  <span className="rounded-md bg-[#F7F3EA] px-2.5 py-0.5 font-semibold text-[#0A2920]">
                    {q.kind === 'short_answer' ? 'Tự luận ngắn (Micro-Rubric)' : q.subject === 'geography' ? 'Địa lý & Atlat' : 'Lịch sử'}
                  </span>
                  <span className="text-[#6B6256]">{q.lessonTitle}</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold ${
                    isCorrect ? 'bg-[#DDE9D8] text-[#1A4B35]' : 'bg-[#FBF0E8] text-[#9E2A22]'
                  }`}
                >
                  {isCorrect ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Đạt
                    </>
                  ) : (
                    <>
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Cần củng cố
                    </>
                  )}
                </span>
              </div>

              <h4 className="mt-2.5 font-heading text-base font-bold leading-snug text-[#2A2622]">{q.prompt}</h4>

              {q.kind === 'multiple_choice' && q.options && (
                <div className="mt-3 space-y-2">
                  {q.options.map((opt, oi) => {
                    const isRight = opt.id === q.correctOptionId;
                    const isPicked = opt.id === chosen;
                    let cls = 'border-[#EFE5CD] bg-[#F7F3EA]/50 text-[#4C453B]';
                    if (isRight) cls = 'border-[#1A4B35] bg-[#EEF5EC] font-semibold text-[#0F3323]';
                    else if (isPicked && !isRight) cls = 'border-[#9E2A22] bg-[#FFF6F2] text-[#83211B]';
                    return (
                      <div key={opt.id} className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${cls}`}>
                        <span className="font-body text-xs font-bold">{OPTION_LETTERS[oi] ?? oi + 1}.</span>
                        <span className="flex-1">{opt.text}</span>
                        {isRight && <span className="shrink-0 text-[11px] font-bold text-[#1A4B35]">Đáp án đúng</span>}
                        {isPicked && !isRight && <span className="shrink-0 text-[11px] font-bold text-[#9E2A22]">Bạn chọn</span>}
                      </div>
                    );
                  })}
                </div>
              )}

              {q.kind === 'short_answer' && (
                <div className="mt-3 space-y-2.5 rounded-xl border border-[#C8A96A]/50 bg-[#F7F3EA] p-3.5 text-xs">
                  <p className="text-[#6B6256]">
                    Bài viết của bạn:{' '}
                    <span className="font-medium text-[#2A2622]">
                      {typeof chosen === 'string' && chosen.trim() ? chosen : '(Chưa nhập câu trả lời)'}
                    </span>
                  </p>
                  {ev && (
                    <>
                      <p className="font-bold text-[#0A2920]">
                        Độ phủ ý cốt lõi: {ev.score}% · {ev.verdict}
                      </p>
                      {ev.contradictions.length > 0 && (
                        <p className="rounded-lg border border-[#9E2A22]/40 bg-[#FFF6F2] p-2 font-semibold text-[#9E2A22]">
                          Cảnh báo sai lệch sử/chủ quyền: {ev.contradictions.join(' ')}
                        </p>
                      )}
                      {ev.matchedConcepts.length > 0 && (
                        <p className="text-[#1A4B35]">Đã đạt: {ev.matchedConcepts.join(' · ')}</p>
                      )}
                      {ev.missingConcepts.length > 0 && (
                        <p className="text-[#7A4A12]">Cần bổ sung: {ev.missingConcepts.join(' · ')}</p>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* SGK Explanation + Remediation Deep Link */}
              <div className="mt-3.5 rounded-xl border border-[#0A2920]/15 bg-[#F7F3EA] p-3.5 text-xs">
                <p className="font-bold text-[#0A2920]">Giải thích chuẩn SGK:</p>
                <p className="mt-1 text-sm leading-relaxed text-[#2A2622]">{q.explanation}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#C8A96A]/45 pt-2.5">
                  <span className="text-[11px] text-[#6B6256]">{q.sourceCitation}</span>
                  <button
                    type="button"
                    onClick={() => onOpenDeepLink(q.remediationDeepLink)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#144234]"
                  >
                    <span>
                      {q.remediationDeepLink.targetType === 'atlas'
                        ? 'Chạm lại trên Ghim Atlas'
                        : 'Chạm lại trên Sa bàn 3D / Cảnh POV'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
