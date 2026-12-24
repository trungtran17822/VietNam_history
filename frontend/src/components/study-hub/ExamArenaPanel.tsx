/**
 * Exam Arena Panel (Lazy-loaded Tab 2 of Student Study Hub):
 * - 3-step Envelope Creator across 4 milestones (`quiz_15m`, `test_45m`, `midterm`, `final`)
 * - Hard-locked 5-Envelope Personal Shelf (`MAX_STUDENT_EXAMS = 5`) with pure-SVG progression sparkline
 * - Unlimited Retake ("Làm bài / Thi lại"), Wrong-Only Retake ("Chữa riêng câu sai"),
 *   and clean `@media print` sheet (`.exam-print-sheet` + `.exam-answer-key`).
 */
import {
  Check,
  Clock,
  FileText,
  Lock,
  Play,
  Printer,
  RotateCcw,
  Sparkles,
  Trophy
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  CompiledAtlas,
  CompiledLesson,
  KnowledgeGraph,
  RubricBank
} from '@schemas/index';
import {
  STUDENT_EXAM_PRESETS,
  generateStudentPracticeExam,
  type FsrsReviewState,
  type GeneratedStudentExam,
  type StudentExamMilestone,
  type SubjectFilter
} from '@packages/adaptive-engine/index';
import {
  MAX_STUDENT_EXAMS,
  type SavedStudentExamEnvelope,
  type StudentStudyHubState
} from '@packages/offline-store/index';

export interface ExamArenaPanelProps {
  lessons: readonly CompiledLesson[];
  atlas: CompiledAtlas | null;
  rubrics: RubricBank | null;
  graph: KnowledgeGraph | null;
  fsrsCards: Record<string, Partial<FsrsReviewState>>;
  hubState: StudentStudyHubState;
  onCreateEnvelope: (generated: GeneratedStudentExam) => Promise<{ ok: boolean; message?: string }>;
  onLaunchEnvelope: (envelope: SavedStudentExamEnvelope, mode: 'full' | 'wrong_only') => void;
}

const PRESET_LIST = [
  STUDENT_EXAM_PRESETS.quiz_15m,
  STUDENT_EXAM_PRESETS.test_45m,
  STUDENT_EXAM_PRESETS.midterm,
  STUDENT_EXAM_PRESETS.final
] as const;

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

/** Pure-SVG mini progression chart for attempts (Lần 1 -> Lần 2 -> Lần 3). */
function AttemptSparklineSvg({ scores }: { scores: number[] }) {
  if (scores.length === 0) return null;
  const w = 132;
  const h = 34;
  const pad = 6;
  const step = scores.length > 1 ? (w - pad * 2) / (scores.length - 1) : 0;
  const pts = scores.map((s, i) => {
    const x = scores.length > 1 ? pad + i * step : w / 2;
    const y = h - pad - (Math.max(0, Math.min(10, s)) / 10) * (h - pad * 2);
    return { x, y, s };
  });
  const polyline = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-9 w-32" role="img" aria-label={`Biểu đồ tiến bộ ${scores.length} lần làm`}>
      <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="#C8A96A" strokeOpacity={0.45} strokeWidth={1} />
      {pts.length > 1 && <polyline fill="none" stroke="#0A2920" strokeWidth={2} points={polyline} />}
      {pts.map((p, idx) => (
        <circle key={idx} cx={p.x} cy={p.y} r={3} fill={idx === pts.length - 1 ? '#C8A96A' : '#0A2920'} />
      ))}
    </svg>
  );
}

export function ExamArenaPanel({
  lessons,
  atlas,
  rubrics,
  graph,
  fsrsCards,
  hubState,
  onCreateEnvelope,
  onLaunchEnvelope
}: ExamArenaPanelProps) {
  const [milestone, setMilestone] = useState<StudentExamMilestone>('quiz_15m');
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>('all');
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>(() =>
    lessons.slice(0, Math.min(8, lessons.length)).map((l) => l.id)
  );
  const [creating, setCreating] = useState(false);
  const [quotaNotice, setQuotaNotice] = useState<string | null>(null);
  const [printEnvelope, setPrintEnvelope] = useState<SavedStudentExamEnvelope | null>(null);

  const usedCount = Math.max(hubState.savedExams.length, hubState.totalExamsCreatedCount);
  const quotaReached = usedCount >= MAX_STUDENT_EXAMS;
  const activePreset = STUDENT_EXAM_PRESETS[milestone];
  const selectedSet = useMemo(() => new Set(selectedLessonIds), [selectedLessonIds]);

  const previousQuestionIds = useMemo(
    () => hubState.savedExams.flatMap((e) => e.questions.map((q) => q.id)),
    [hubState.savedExams]
  );

  const toggleLesson = (id: string) => {
    setSelectedLessonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const applyScopePreset = (kind: 'all' | 'hk1' | 'hk2' | 'ch1') => {
    if (kind === 'all') {
      setSelectedLessonIds(lessons.map((l) => l.id));
      return;
    }
    if (kind === 'ch1') {
      setSelectedLessonIds(lessons.filter((l) => /^bai-[1-4]-/.test(l.id)).map((l) => l.id));
      return;
    }
    if (kind === 'hk1') {
      setSelectedLessonIds(lessons.filter((l) => /^bai-([1-9]|1[0-2])-/.test(l.id)).map((l) => l.id));
      return;
    }
    setSelectedLessonIds(
      lessons
        .filter((l) => /^bai-(1[3-9]|2[0-4])-/.test(l.id) || l.id.startsWith('chu-de-'))
        .map((l) => l.id)
    );
  };

  const handleOpenEnvelope = async () => {
    if (quotaReached || creating) return;
    setCreating(true);
    setQuotaNotice(null);
    try {
      const scope = selectedLessonIds.length > 0 ? selectedLessonIds : lessons.map((l) => l.id);
      const generated = generateStudentPracticeExam({
        milestone,
        subjectFilter,
        lessons,
        selectedLessonIds: scope,
        atlas,
        rubrics,
        graph,
        fsrsCards,
        excludeQuestionIds: previousQuestionIds,
        seed: Date.now() + usedCount * 97
      });
      const res = await onCreateEnvelope(generated);
      if (!res.ok) {
        setQuotaNotice(res.message ?? `Đã dùng đủ ${MAX_STUDENT_EXAMS}/${MAX_STUDENT_EXAMS} phong bì đề mẫu.`);
      }
    } finally {
      setCreating(false);
    }
  };

  const handlePrintEnvelope = (env: SavedStudentExamEnvelope) => {
    setPrintEnvelope(env);
    window.setTimeout(() => {
      window.print();
    }, 120);
  };

  return (
    <div className="space-y-6">
      {/* 3-Step Envelope Creator */}
      <section className="no-print rounded-2xl border border-[#C8A96A]/70 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0A2920]">
              Đấu trường 5 đề mẫu · Ưu tiên những phần còn yếu
            </p>
            <h2 className="mt-0.5 font-heading text-xl font-bold text-[#0A2920]">
              Mở Phong Bì Đề Ôn Luyện Mới
            </h2>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 font-body text-xs font-bold tabular-nums ${
              quotaReached ? 'bg-[#FBF0E8] text-[#9E2A22]' : 'bg-[#F7F3EA] text-[#0A2920]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Đã mở {usedCount}/{MAX_STUDENT_EXAMS} đề mẫu
          </span>
        </div>

        {/* Step 1: 4 Milestones */}
        <div className="mt-5">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
            Bước 1 · Chọn mốc kiểm tra (4 chuẩn SGK)
          </p>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {PRESET_LIST.map((p) => {
              const active = milestone === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setMilestone(p.id);
                    if (p.id === 'midterm' || p.id === 'final') {
                      applyScopePreset('all');
                    }
                  }}
                  className={`flex min-h-[96px] flex-col justify-between rounded-2xl border-2 p-3.5 text-left transition-all ${
                    active
                      ? 'border-[#0A2920] bg-[#0A2920] text-[#F7F3EA]'
                      : 'border-[#C8A96A]/55 bg-[#F7F3EA] text-[#0A2920] hover:border-[#0A2920]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className={`font-heading text-base font-bold ${active ? 'text-[#E6C77A]' : 'text-[#0A2920]'}`}>
                      {p.shortLabel}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-body text-[11px] font-bold ${
                        active ? 'bg-white/15 text-white' : 'bg-white text-[#0A2920]'
                      }`}
                    >
                      {p.questionCount} câu · {p.durationMinutes}p
                    </span>
                  </div>
                  <p className={`mt-1.5 text-[11px] leading-snug ${active ? 'text-white/85' : 'text-[#6B6256]'}`}>
                    {p.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2: Subject & Scope */}
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-[240px_1fr]">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
              Bước 2 · Phân môn
            </p>
            <div className="mt-2 flex flex-col gap-2">
              {(
                [
                  ['all', 'Liên môn Lịch sử & Địa lý'],
                  ['history', 'Chuyên sâu Lịch sử 9'],
                  ['geography', 'Địa lý 9 & Atlat Biển đảo']
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={subjectFilter === id}
                  onClick={() => setSubjectFilter(id)}
                  className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-left text-xs font-semibold ${
                    subjectFilter === id
                      ? 'border-[#0A2920] bg-[#0A2920] text-white'
                      : 'border-[#C8A96A]/60 bg-[#F7F3EA] text-[#0A2920] hover:border-[#0A2920]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
                Phạm vi bài học ({selectedLessonIds.length}/{lessons.length} bài)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'Toàn khóa'],
                    ['ch1', 'Chương 1'],
                    ['hk1', 'Học kỳ I'],
                    ['hk2', 'Học kỳ II']
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => applyScopePreset(k)}
                    className="min-h-[38px] rounded-lg border border-[#C8A96A]/70 bg-[#F7F3EA] px-2.5 py-1 text-xs font-semibold text-[#0A2920] hover:bg-white"
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-2 grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-[#C8A96A]/45 bg-[#F7F3EA]/70 p-2 sm:grid-cols-2">
              {lessons.map((l) => {
                const checked = selectedSet.has(l.id);
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => toggleLesson(l.id)}
                    className={`study-choice flex min-h-[44px] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs ${
                      checked
                        ? 'border-[#0A2920] bg-white font-semibold text-[#0A2920]'
                        : 'border-transparent bg-white/50 text-[#5A5247]'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked ? 'border-[#0A2920] bg-[#0A2920] text-white' : 'border-[#C8A96A] bg-white'
                      }`}
                    >
                      {checked && <Check className="choice-check h-3 w-3" aria-hidden="true" />}
                    </span>
                    <span className="truncate">{l.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Step 3: Open Envelope CTA (Hard-locked at 5/5) */}
        <div className="mt-5 rounded-2xl border border-[#C8A96A]/65 bg-[#F7F3EA] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#0A2920]">
              <p className="font-bold">
                Cấu trúc dự kiến: {activePreset.label} · {activePreset.questionCount} câu · {activePreset.durationMinutes} phút
              </p>
              <p className="mt-0.5 text-[#6B6256]">
                40% câu đánh trúng điểm yếu FSRS + 60% phủ đều phạm vi chọn, tự khử trùng lặp với các phong bì cũ.
              </p>
            </div>

            {quotaReached ? (
              <div className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#9E2A22]/35 bg-[#FFF6F2] px-4 py-2 text-xs font-bold text-[#9E2A22]">
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Đã dùng đủ 5/5 phong bì — Hãy thi lại hoặc chữa câu sai bên dưới</span>
              </div>
            ) : (
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleOpenEnvelope()}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#0A2920] px-5 py-2.5 text-sm font-bold text-[#E6C77A] hover:bg-[#144234] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>
                  {creating ? 'Đang niêm phong đề…' : `Mở phong bì đề (#${usedCount + 1}/${MAX_STUDENT_EXAMS})`}
                </span>
              </button>
            )}
          </div>
          {quotaNotice && (
            <p className="mt-2 text-xs font-semibold text-[#9E2A22]">{quotaNotice}</p>
          )}
        </div>
      </section>

      {/* Personal 5-Envelope Heritage Shelf */}
      <section className="no-print rounded-2xl border border-[#C8A96A]/70 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-xl font-bold text-[#0A2920]">
              Kệ 5 Phong Bì Đề Cá Nhân (Thi lại không giới hạn)
            </h2>
            <p className="mt-0.5 text-xs text-[#6B6256]">
              Mỗi phong bì lưu trữ vĩnh viễn trên thiết bị cục bộ (IndexedDB), cho phép thi lại và chữa riêng câu sai nhiều lần để theo dõi đường tiến bộ.
            </p>
          </div>
        </div>

        {hubState.savedExams.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-[#C8A96A] bg-[#F7F3EA] p-8 text-center">
            <p className="font-heading text-base font-bold text-[#0A2920]">Chưa có phong bì đề nào trên kệ</p>
            <p className="mt-1 text-xs text-[#6B6256]">
              Chọn mốc 15 phút, 1 tiết, Giữa kỳ hoặc Cuối kỳ ở trên rồi bấm “Mở phong bì đề (#1/5)”.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {hubState.savedExams.map((env, idx) => {
              const p = STUDENT_EXAM_PRESETS[env.milestone];
              const scores = env.attempts.map((a) => a.score);
              const bestScore = scores.length > 0 ? Math.max(...scores) : null;
              const lastAttempt = env.attempts[env.attempts.length - 1] ?? null;
              const wrongCount = lastAttempt?.wrongQuestionIds.length ?? 0;

              return (
                <article
                  key={env.id}
                  className="flex flex-col justify-between rounded-2xl border-2 border-[#C8A96A] bg-[#F7F3EA] p-4 shadow-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="rounded-md bg-[#0A2920] px-2.5 py-0.5 font-body text-[11px] font-bold text-[#E6C77A]">
                        Phong bì #{hubState.savedExams.length - idx} · {p.shortLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 font-body text-[11px] text-[#6B6256]">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {env.questions.length} câu · {env.durationMinutes}p
                      </span>
                    </div>

                    <h3 className="mt-2 font-heading text-base font-bold leading-snug text-[#0A2920]">
                      {env.title}
                    </h3>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C8A96A]/45 bg-white p-3">
                      <div className="space-y-1 text-xs">
                        <p className="flex items-center gap-1 text-[#6B6256]">
                          <Trophy className="h-3.5 w-3.5 text-[#C8A96A]" aria-hidden="true" />
                          Điểm cao nhất:{' '}
                          <strong className="font-body text-[#0A2920]">
                            {bestScore !== null ? `${bestScore.toFixed(1)}/10` : 'Chưa làm'}
                          </strong>
                        </p>
                        <p className="text-[11px] text-[#6B6256]">
                          Đã thi: <strong className="text-[#0A2920]">{env.attempts.length}</strong> lượt · Câu sai chưa vá:{' '}
                          <strong className={wrongCount > 0 ? 'text-[#9E2A22]' : 'text-[#1A4B35]'}>
                            {wrongCount}
                          </strong>
                        </p>
                      </div>
                      {scores.length > 0 && <AttemptSparklineSvg scores={scores} />}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#C8A96A]/45 pt-3">
                    <button
                      type="button"
                      onClick={() => onLaunchEnvelope(env, 'full')}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0A2920] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#144234]"
                    >
                      {env.attempts.length > 0 ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Thi lại</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Làm bài</span>
                        </>
                      )}
                    </button>

                    {wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onLaunchEnvelope(env, 'wrong_only')}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#9E2A22]/50 bg-white px-3 py-2 text-xs font-bold text-[#9E2A22] hover:bg-[#FFF6F2]"
                      >
                        Chữa {wrongCount} câu sai
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handlePrintEnvelope(env)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[#C8A96A] bg-white px-3 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
                      title="In đề sạch kèm trang đáp án"
                    >
                      <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>In đề</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Clean Printable Exam Sheet (Visible in @media print) */}
      {printEnvelope && (
        <section className="exam-print-sheet hidden print:block">
          <header className="mb-4 border-b-2 border-black pb-2">
            <h1 className="text-lg font-bold">{printEnvelope.title}</h1>
            <p className="text-xs">
              Chạm Sử · Lịch sử &amp; Địa lý 9 (Chân trời sáng tạo) · Thời gian: {printEnvelope.durationMinutes} phút · {printEnvelope.questions.length} câu
            </p>
          </header>
          <ol className="space-y-3 text-sm">
            {printEnvelope.questions.map((q, idx) => (
              <li key={q.id} className="break-inside-avoid">
                <p className="font-semibold">
                  Câu {idx + 1}. {q.prompt}
                </p>
                {q.kind === 'multiple_choice' && q.options ? (
                  <ul className="mt-1 grid grid-cols-2 gap-1 pl-4 text-xs">
                    {q.options.map((opt, oi) => (
                      <li key={opt.id}>
                        {OPTION_LETTERS[oi] ?? oi + 1}. {opt.text}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 border-b border-dashed border-black pb-8 text-xs italic">
                    (Tự luận ngắn — Học sinh trình bày ý cốt lõi chuẩn SGK)
                  </p>
                )}
              </li>
            ))}
          </ol>

          <div className="exam-answer-key">
            <h2 className="mb-2 text-base font-bold">ĐÁP ÁN &amp; TRÍCH DẪN SGK</h2>
            <ol className="space-y-1.5 text-xs">
              {printEnvelope.questions.map((q, idx) => {
                const okIdx = q.options?.findIndex((o) => o.id === q.correctOptionId) ?? -1;
                return (
                  <li key={q.id}>
                    <strong>Câu {idx + 1}:</strong>{' '}
                    {q.kind === 'multiple_choice' && okIdx >= 0 ? `Đáp án ${OPTION_LETTERS[okIdx]}` : 'Tự luận ngắn'} — {q.explanation} ({q.sourceCitation})
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      )}
    </div>
  );
}
