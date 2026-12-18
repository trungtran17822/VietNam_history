import {
  AlertTriangle,
  Check,
  Clock,
  Eye,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Trophy
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  MAX_SAVED_EXAMS,
  type LessonSummary,
  type MilestoneTag,
  type PracticeQuestion,
  type PracticeStorageState,
  type SavedExamSlot
} from '@schemas/index';
import { CURRICULUM_CHAPTERS } from '../../lib/illustration';
import {
  MILESTONE_PRESETS,
  formatSecondsClock,
  generateExamQuestions,
  getMilestonePreset,
  type DifficultyMix
} from './examGenerator';

export interface StartExamRequest {
  examSlotId: string | null;
  title: string;
  milestoneTag: MilestoneTag;
  durationSec: number;
  questionIds: string[];
  mode: 'exam' | 'review_last';
  initialAnswers?: Record<string, string>;
  initialDurationUsedSec?: number;
}

interface ExamBuilderTabProps {
  summaries: readonly LessonSummary[];
  questions: readonly PracticeQuestion[];
  state: PracticeStorageState;
  onCreateAndStartSlot: (input: {
    name: string;
    milestoneTag: MilestoneTag;
    durationSec: number;
    difficultyMix: DifficultyMix;
    scopeLessonIds: string[];
    questionIds: string[];
  }) => void;
  onStartTransientExam: (req: StartExamRequest) => void;
  onStartSavedExam: (slot: SavedExamSlot, mode: 'exam' | 'review_last') => void;
  onDeleteSlot: (examId: string) => void;
}

const DIFFICULTY_OPTIONS: ReadonlyArray<{
  value: DifficultyMix;
  label: string;
  hint: string;
}> = [
  { value: 'basic', label: 'Cơ bản', hint: 'Ưu tiên Nhận biết & mốc sự kiện cốt lõi' },
  { value: 'balanced', label: 'Cân đối', hint: 'Phân bổ đều Nhận biết – Thông hiểu – Vận dụng' },
  { value: 'challenge', label: 'Nâng cao', hint: 'Ưu tiên Thông hiểu, Vận dụng & câu từng làm sai' }
];

export function ExamBuilderTab({
  summaries,
  questions,
  state,
  onCreateAndStartSlot,
  onStartTransientExam,
  onStartSavedExam,
  onDeleteSlot
}: ExamBuilderTabProps) {
  const lessonsWithQuestions = useMemo(
    () => summaries.filter((s) => s.questionCount > 0),
    [summaries]
  );

  const allLessonIdsWithQ = useMemo(
    () => lessonsWithQuestions.map((s) => s.lessonId),
    [lessonsWithQuestions]
  );

  const [milestoneTag, setMilestoneTag] = useState<MilestoneTag>('15p');
  const [difficultyMix, setDifficultyMix] = useState<DifficultyMix>('balanced');
  const [selectedLessons, setSelectedLessons] = useState<string[]>(() =>
    allLessonIdsWithQ.slice(0, Math.min(8, allLessonIdsWithQ.length))
  );
  const [chapterView, setChapterView] = useState<string>('all');
  const [customName, setCustomName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);

  const preset = getMilestonePreset(milestoneTag);
  const isFull = state.savedExams.length >= MAX_SAVED_EXAMS;

  const selectedSet = useMemo(() => new Set(selectedLessons), [selectedLessons]);

  const scopeStats = useMemo(() => {
    const inScope = questions.filter((q) => selectedSet.has(q.lessonId));
    const exactMilestone = inScope.filter((q) => q.milestoneTag === milestoneTag).length;
    return {
      available: inScope.length,
      exactMilestone,
      actualCount: Math.min(preset.targetCount, inScope.length)
    };
  }, [questions, selectedSet, milestoneTag, preset.targetCount]);

  const visibleLessons = useMemo(() => {
    if (chapterView === 'all') return lessonsWithQuestions;
    return lessonsWithQuestions.filter((l) => l.chapterId === chapterView);
  }, [lessonsWithQuestions, chapterView]);

  const activeChapters = useMemo(() => {
    const present = new Set<string>(lessonsWithQuestions.map((l) => l.chapterId));
    return CURRICULUM_CHAPTERS.filter((c) => present.has(c.id));
  }, [lessonsWithQuestions]);

  const toggleLesson = (lessonId: string) => {
    setFormNotice(null);
    setSelectedLessons((prev) =>
      prev.includes(lessonId) ? prev.filter((id) => id !== lessonId) : [...prev, lessonId]
    );
  };

  const applyQuickScope = (mode: 'all' | 'hk1' | 'hk2' | 'none') => {
    setFormNotice(null);
    if (mode === 'none') {
      setSelectedLessons([]);
      return;
    }
    if (mode === 'all') {
      setSelectedLessons(allLessonIdsWithQ);
      return;
    }
    if (mode === 'hk1') {
      setSelectedLessons(
        lessonsWithQuestions
          .filter((l) => l.chapterId === 'c1' || l.chapterId === 'c2')
          .map((l) => l.lessonId)
      );
      return;
    }
    setSelectedLessons(
      lessonsWithQuestions
        .filter((l) => l.chapterId === 'c3' || l.chapterId === 'c4' || l.chapterId === 'c5' || l.chapterId === 'heritage')
        .map((l) => l.lessonId)
    );
  };

  const handleMilestoneChange = (tag: MilestoneTag) => {
    setMilestoneTag(tag);
    setFormNotice(null);
    // For midterm / final presets, auto-expand scope if current selection has fewer than 15 questions
    if ((tag === 'giuaky' || tag === 'cuoiky') && scopeStats.available < 20) {
      setSelectedLessons(allLessonIdsWithQ);
    }
  };

  const buildDefaultName = () => {
    if (selectedLessons.length === allLessonIdsWithQ.length) {
      return `${preset.label} · Toàn chương trình`;
    }
    return `${preset.label} · ${selectedLessons.length} bài chọn`;
  };

  const handleGenerate = (saveToSlot: boolean) => {
    if (selectedLessons.length === 0 || scopeStats.available === 0) {
      setFormNotice('Hãy chọn ít nhất 1 bài học có câu hỏi để tạo bộ đề.');
      return;
    }
    const plan = generateExamQuestions(questions, {
      milestoneTag,
      scopeLessonIds: selectedLessons,
      difficultyMix,
      mistakeBank: state.mistakeBank
    });
    if (plan.questionIds.length === 0) {
      setFormNotice('Không tìm thấy câu hỏi phù hợp trong phạm vi đã chọn.');
      return;
    }

    const finalTitle = customName.trim() || buildDefaultName();
    setFormNotice(null);

    if (saveToSlot) {
      if (isFull) {
        setFormNotice(`Đã dùng hết ${MAX_SAVED_EXAMS}/${MAX_SAVED_EXAMS} bộ đề mẫu. Hãy xoá bớt 1 bộ đề hoặc chọn "Luyện nhanh".`);
        return;
      }
      onCreateAndStartSlot({
        name: finalTitle,
        milestoneTag,
        durationSec: plan.durationSec,
        difficultyMix,
        scopeLessonIds: selectedLessons,
        questionIds: plan.questionIds
      });
      setCustomName('');
    } else {
      onStartTransientExam({
        examSlotId: null,
        title: `${finalTitle} (Đề nhanh)`,
        milestoneTag,
        durationSec: plan.durationSec,
        questionIds: plan.questionIds,
        mode: 'exam'
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* SECTION 1: Saved Exam Slots (Max 5) */}
      <section
        aria-label="Danh sách bộ đề mẫu đã lưu"
        className="rounded-2xl border border-[#CDBF9F] bg-white p-4 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-xl font-bold text-[#0A2920]">
              Bộ đề mẫu đã lưu trên máy
            </h2>
            <p className="mt-0.5 text-xs text-[#6B6256]">
              Lưu tối đa {MAX_SAVED_EXAMS} bộ đề trong trình duyệt để làm lại, phá kỷ lục điểm hoặc xoá bớt bất kỳ lúc nào.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1" aria-hidden="true">
              {Array.from({ length: MAX_SAVED_EXAMS }, (_, i) => (
                <span
                  key={i}
                  className={`h-2.5 w-5 rounded-full transition-colors ${
                    i < state.savedExams.length ? 'bg-[#0A2920]' : 'bg-[#E8DCC4]'
                  }`}
                />
              ))}
            </div>
            <span
              className={`rounded-full px-3 py-1 font-body text-xs font-bold tabular-nums ${
                isFull ? 'bg-[#FBF0E8] text-[#9E2A22]' : 'bg-[#F7F2E7] text-[#0A2920]'
              }`}
            >
              {state.savedExams.length}/{MAX_SAVED_EXAMS} bộ đề
            </span>
          </div>
        </div>

        {state.savedExams.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#CDBF9F] bg-[#FBF7EC] px-4 py-8 text-center">
            <p className="text-sm font-medium text-[#0A2920]">Chưa có bộ đề mẫu nào được lưu.</p>
            <p className="mt-1 text-xs text-[#6B6256]">
              Chọn mốc kiểm tra (15 phút, 1 tiết, Giữa kỳ, Cuối kỳ) và phạm vi bài học ở khung bên dưới để tạo bộ đề đầu tiên.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {state.savedExams.map((slot) => {
              const slotPreset = getMilestonePreset(slot.milestoneTag);
              const confirmingDelete = confirmDeleteId === slot.id;
              return (
                <article
                  key={slot.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#CDBF9F] bg-[#FBF7EC] p-4 transition-colors hover:border-[#0A2920]/45"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-md bg-[#0A2920] px-2.5 py-0.5 text-[11px] font-bold text-[#E6C77A]">
                        {slotPreset.label}
                      </span>
                      <span className="text-[11px] font-medium text-[#6B6256] tabular-nums">
                        {slot.questionIds.length} câu · {slotPreset.durationLabel}
                      </span>
                    </div>

                    <h3 className="mt-2 font-heading text-base font-bold leading-snug text-[#0A2920]">
                      {slot.name}
                    </h3>

                    {/* Score & Time Metrics */}
                    <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-[#EFE5CD] bg-white p-2.5 text-xs">
                      <div>
                        <span className="flex items-center gap-1 text-[11px] text-[#6B6256]">
                          <Trophy className="h-3.5 w-3.5 text-[#C59B47]" aria-hidden="true" />
                          Điểm cao nhất
                        </span>
                        <p className="mt-0.5 font-body text-sm font-bold tabular-nums text-[#0A2920]">
                          {slot.bestScore !== null
                            ? `${slot.bestScore.toFixed(1)}/10 (${slot.bestCorrect}/${slot.questionIds.length})`
                            : 'Chưa nộp bài'}
                        </p>
                      </div>
                      <div>
                        <span className="flex items-center gap-1 text-[11px] text-[#6B6256]">
                          <Clock className="h-3.5 w-3.5 text-[#0A2920]" aria-hidden="true" />
                          Thời gian làm
                        </span>
                        <p className="mt-0.5 font-body text-sm font-bold tabular-nums text-[#0A2920]">
                          {slot.lastAttempt
                            ? `${formatSecondsClock(slot.lastAttempt.durationUsedSec)} · ${slot.attemptsCount} lượt`
                            : `Quy định ${formatSecondsClock(slot.durationSec)}`}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Slot Actions */}
                  <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#EFE5CD] pt-3">
                    <button
                      type="button"
                      onClick={() => onStartSavedExam(slot, 'exam')}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0A2920] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#144234]"
                    >
                      {slot.attemptsCount > 0 ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Làm lại</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Bắt đầu làm</span>
                        </>
                      )}
                    </button>

                    {slot.lastAttempt && (
                      <button
                        type="button"
                        onClick={() => onStartSavedExam(slot, 'review_last')}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#0A2920]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#F7F2E7]"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Xem đáp án</span>
                      </button>
                    )}

                    {confirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteSlot(slot.id);
                            setConfirmDeleteId(null);
                          }}
                          className="inline-flex min-h-[44px] items-center rounded-xl bg-[#9E2A22] px-3 py-2 text-xs font-semibold text-white hover:bg-[#83211B]"
                        >
                          Xoá hẳn
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="inline-flex min-h-[44px] items-center rounded-xl border border-[#CDBF9F] bg-white px-2.5 py-2 text-xs font-semibold text-[#6B6256]"
                        >
                          Huỷ
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(slot.id)}
                        aria-label={`Xoá bộ đề ${slot.name}`}
                        title="Xoá bộ đề"
                        className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[#CDBF9F] bg-white px-3 py-2 text-xs font-semibold text-[#9E2A22] hover:border-[#9E2A22] hover:bg-[#FFF6F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Xoá</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 2: Exam Generator Configurator */}
      <section
        aria-label="Trình tạo bộ đề mẫu mới"
        className="rounded-2xl border border-[#CDBF9F] bg-white p-4 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0A2920]">
              Sinh đề ngẫu nhiên không trùng lặp · 100% câu hỏi SGK
            </p>
            <h2 className="mt-0.5 font-heading text-xl font-bold text-[#0A2920]">
              Tạo bộ đề luyện tập mới
            </h2>
          </div>
          <span className="rounded-lg bg-[#F7F2E7] px-3 py-1 text-xs font-semibold text-[#0A2920] tabular-nums">
            Kho gốc: {questions.length} câu chuẩn SGK
          </span>
        </div>

        {/* Step 1: 4 Milestones */}
        <div className="mt-5">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
            1. Chọn mốc kiểm tra
          </p>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Chọn mốc kiểm tra">
            {MILESTONE_PRESETS.map((m) => {
              const active = milestoneTag === m.tag;
              return (
                <button
                  key={m.tag}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleMilestoneChange(m.tag)}
                  className={`flex min-h-[84px] flex-col items-start justify-between rounded-2xl border-2 p-3.5 text-left transition-all ${
                    active
                      ? 'border-[#0A2920] bg-[#0A2920] text-white shadow-sm'
                      : 'border-[#EFE5CD] bg-[#FBF7EC] text-[#0A2920] hover:border-[#0A2920]/45'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className={`font-heading text-base font-bold ${active ? 'text-[#E6C77A]' : 'text-[#0A2920]'}`}>
                      {m.shortLabel}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-body text-[11px] font-bold ${
                        active ? 'bg-white/15 text-white' : 'bg-white text-[#0A2920]'
                      }`}
                    >
                      {m.targetCount} câu
                    </span>
                  </div>
                  <p className={`mt-1.5 text-xs leading-snug ${active ? 'text-white/85' : 'text-[#6B6256]'}`}>
                    {m.durationLabel} · {m.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2: Lesson Scope */}
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
              2. Chọn phạm vi bài học ({selectedLessons.length}/{lessonsWithQuestions.length} bài)
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'Tất cả bài'],
                  ['hk1', 'HK1 (Ch.1–2)'],
                  ['hk2', 'HK2 (Ch.3–5)'],
                  ['none', 'Bỏ chọn']
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => applyQuickScope(mode)}
                  className="min-h-[36px] rounded-lg border border-[#CDBF9F] bg-[#FBF7EC] px-2.5 py-1 text-xs font-semibold text-[#0A2920] hover:border-[#0A2920] hover:bg-white"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Chapter filter bar for lesson picker */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setChapterView('all')}
              className={`min-h-[34px] rounded-full border px-3 py-1 text-xs font-semibold ${
                chapterView === 'all'
                  ? 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A]'
                  : 'border-[#CDBF9F] bg-white text-[#6B6256]'
              }`}
            >
              Mọi chương
            </button>
            {activeChapters.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setChapterView(ch.id)}
                className={`min-h-[34px] rounded-full border px-3 py-1 text-xs font-semibold ${
                  chapterView === ch.id
                    ? 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A]'
                    : 'border-[#CDBF9F] bg-white text-[#6B6256]'
                }`}
              >
                {ch.shortLabel}
              </button>
            ))}
          </div>

          <div className="mt-3 grid max-h-64 grid-cols-1 gap-2 overflow-y-auto rounded-xl border border-[#EFE5CD] bg-[#FBF7EC]/70 p-2.5 sm:grid-cols-2">
            {visibleLessons.map((lesson) => {
              const checked = selectedSet.has(lesson.lessonId);
              return (
                <button
                  key={lesson.lessonId}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggleLesson(lesson.lessonId)}
                  className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                    checked
                      ? 'border-[#0A2920] bg-white font-semibold text-[#0A2920] shadow-xs'
                      : 'border-transparent bg-white/55 text-[#5A5247] hover:border-[#CDBF9F]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        checked
                          ? 'border-[#0A2920] bg-[#0A2920] text-white'
                          : 'border-[#CDBF9F] bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    </span>
                    <span className="truncate">
                      <strong className="font-body text-[11px]">{lesson.badgeCode}</strong> · {lesson.title.replace(/^Bài \d+\.\s*/, '')}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-[#F7F2E7] px-2 py-0.5 font-body text-[10px] font-bold tabular-nums text-[#0A2920]">
                    {lesson.questionCount} câu
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 3: Difficulty Mix & Custom Name */}
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
              3. Mức độ phân bổ câu hỏi
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {DIFFICULTY_OPTIONS.map((opt) => {
                const active = difficultyMix === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDifficultyMix(opt.value)}
                    className={`min-h-[44px] rounded-xl border p-2.5 text-left transition-colors ${
                      active
                        ? 'border-[#0A2920] bg-[#0A2920] text-white'
                        : 'border-[#CDBF9F] bg-[#FBF7EC] text-[#0A2920] hover:border-[#0A2920]/50'
                    }`}
                  >
                    <span className="block text-xs font-bold">{opt.label}</span>
                    <span className={`mt-0.5 block text-[11px] leading-tight ${active ? 'text-white/80' : 'text-[#6B6256]'}`}>
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="exam-custom-name" className="block text-xs font-bold uppercase tracking-wider text-[#0A2920]">
              4. Đặt tên bộ đề (tuỳ chọn)
            </label>
            <input
              id="exam-custom-name"
              type="text"
              maxLength={80}
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={buildDefaultName()}
              className="mt-2 min-h-[44px] w-full rounded-xl border border-[#CDBF9F] bg-[#FBF7EC] px-3.5 py-2 text-sm text-[#2A2622] placeholder:text-[#6B6256] focus:border-[#0A2920] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A2920]/20"
            />
            <p className="mt-1.5 text-[11px] text-[#6B6256]">
              Nếu để trống, hệ thống tự đặt tên theo mốc kiểm tra và phạm vi bạn chọn.
            </p>
          </div>
        </div>

        {/* Availability Preview & Action Bar */}
        <div className="mt-6 rounded-2xl border border-[#0A2920]/20 bg-[#F7F2E7] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#0A2920]">
              Cấu hình dự kiến: <strong className="tabular-nums">{scopeStats.actualCount} câu</strong> · Thời gian{' '}
              <strong>{preset.durationLabel}</strong>
            </span>
            <span className="text-[#6B6256] tabular-nums">
              Khả dụng trong phạm vi: <strong className="text-[#0A2920]">{scopeStats.available}</strong> câu ({scopeStats.exactMilestone} câu đúng mốc {preset.shortLabel})
            </span>
          </div>

          {scopeStats.available < preset.targetCount && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C99A63]/60 bg-[#F3E1C9]/65 px-3 py-2 text-xs text-[#4D2C12]">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Phạm vi đã chọn hiện có {scopeStats.available}/{preset.targetCount} câu chuẩn SGK. Đề sẽ gồm tối đa{' '}
                  <strong>{scopeStats.available} câu</strong> (không tự bịa thêm câu).
                </span>
              </span>
              {selectedLessons.length < allLessonIdsWithQ.length && (
                <button
                  type="button"
                  onClick={() => applyQuickScope('all')}
                  className="rounded-lg bg-[#0A2920] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#144234]"
                >
                  Chọn toàn bộ ngân hàng ({questions.length} câu)
                </button>
              )}
            </div>
          )}

          {formNotice && (
            <p className="mt-2.5 rounded-xl border border-[#9E2A22]/30 bg-[#FFF6F2] px-3 py-2 text-xs font-medium text-[#9E2A22]">
              {formNotice}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isFull || scopeStats.actualCount === 0}
              onClick={() => handleGenerate(true)}
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#0A2920] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#144234] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>
                {isFull
                  ? `Đã đầy ${MAX_SAVED_EXAMS}/${MAX_SAVED_EXAMS} bộ đề`
                  : `Tạo & Lưu bộ đề (${state.savedExams.length}/${MAX_SAVED_EXAMS})`}
              </span>
            </button>

            <button
              type="button"
              disabled={scopeStats.actualCount === 0}
              onClick={() => handleGenerate(false)}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#0A2920] bg-white px-4 py-2.5 text-xs font-semibold text-[#0A2920] transition-colors hover:bg-[#0A2920] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Luyện nhanh (không lưu slot)</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
