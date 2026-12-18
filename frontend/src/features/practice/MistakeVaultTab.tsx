import { useNavigate } from '@tanstack/react-router';
import { AlertCircle, ArrowRight, CheckCircle2, Play, RotateCcw, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import type { LessonSummary, PracticeQuestion, PracticeStorageState } from '@schemas/index';
import { getLesson, saveLessonProgress } from '../../lib/storage';

interface MistakeVaultTabProps {
  summaries: readonly LessonSummary[];
  questions: readonly PracticeQuestion[];
  state: PracticeStorageState;
  onStartMistakeReview: (questionIds: string[], title: string) => void;
  onRemoveResolvedMistake: (questionId: string) => void;
}

export function MistakeVaultTab({
  summaries,
  questions,
  state,
  onStartMistakeReview,
  onRemoveResolvedMistake
}: MistakeVaultTabProps) {
  const navigate = useNavigate();

  const questionMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const summaryMap = useMemo(() => new Map(summaries.map((s) => [s.lessonId, s])), [summaries]);

  const { unresolved, resolved } = useMemo(() => {
    const entries = Object.values(state.mistakeBank)
      .map((entry) => ({
        entry,
        question: questionMap.get(entry.questionId)
      }))
      .filter((item): item is { entry: typeof item.entry; question: PracticeQuestion } => Boolean(item.question))
      .sort((a, b) => b.entry.lastWrongAt.localeCompare(a.entry.lastWrongAt));

    return {
      unresolved: entries.filter((e) => !e.entry.resolved),
      resolved: entries.filter((e) => e.entry.resolved)
    };
  }, [state.mistakeBank, questionMap]);

  const openSectionInLesson = (lessonId: string, sectionId: string) => {
    const storedLesson = getLesson(lessonId);
    const sections = storedLesson?.sections ?? [];
    const idx = Math.max(0, sections.findIndex((sec) => sec.id === sectionId));
    const ratio = sections.length > 1 ? idx / (sections.length - 1) : 0;
    saveLessonProgress(lessonId, { progress: ratio, chapter: idx });
    void navigate({ to: '/lesson/$id', params: { id: lessonId } });
  };

  return (
    <section aria-label="Kho câu từng làm sai" className="space-y-5">
      {/* Top Action Banner */}
      <div className="rounded-2xl border border-[#CDBF9F] bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0A2920]">
              Mistake Review · Tự động lưu sau mỗi lượt nộp đề
            </p>
            <h2 className="mt-0.5 font-heading text-xl font-bold text-[#0A2920]">
              Ôn lại câu từng làm sai
            </h2>
            <p className="mt-1 text-sm text-[#6B6256]">
              Trả lời đúng <strong>2 lần liên tiếp</strong> cho một câu từng sai để chuyển sang trạng thái <em>Đã khắc phục</em> và mở khoá huy hiệu Sạch kho câu sai.
            </p>
          </div>

          {unresolved.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onStartMistakeReview(
                  unresolved.map((u) => u.question.id),
                  `Ôn lại ${unresolved.length} câu từng sai`
                )
              }
              className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0A2920] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#144234]"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Ôn lại ngay ({unresolved.length} câu)</span>
            </button>
          )}
        </div>
      </div>

      {/* Unresolved Mistakes List */}
      {unresolved.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CDBF9F] bg-[#FBF7EC] px-6 py-12 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[#1A4B35]" aria-hidden="true" />
          <h3 className="mt-3 font-heading text-lg font-bold text-[#0A2920]">
            Kho câu sai đang sạch bóng!
          </h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-[#6B6256]">
            {resolved.length > 0
              ? `Tuyệt vời! Bạn đã khắc phục toàn bộ ${resolved.length} câu từng làm sai trước đó.`
              : 'Mỗi khi bạn làm đề mẫu và trả lời nhầm câu nào, câu đó sẽ tự động lưu tại đây kèm trích dẫn bài học để ôn lại.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {unresolved.map(({ entry, question }) => {
            const lesson = summaryMap.get(question.lessonId);
            const wrongOpt = question.options.find((o) => o.id === entry.lastChosenOptionId);
            return (
              <article
                key={question.id}
                className="rounded-2xl border border-[#D9A99C] bg-white p-4 shadow-sm sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#0A2920] px-2 py-0.5 font-body text-[11px] font-bold text-[#E6C77A]">
                      {lesson?.badgeCode ?? question.lessonId}
                    </span>
                    <span className="rounded-full bg-[#F7F2E7] px-2.5 py-0.5 font-semibold text-[#0A2920]">
                      {question.difficultyLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FBF0E8] px-2.5 py-0.5 font-semibold text-[#9E2A22]">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Sai {entry.wrongCount} lần
                    </span>
                  </div>

                  <span className="font-body text-[11px] font-semibold text-[#6B6256]">
                    Tiến độ gỡ: {entry.consecutiveCorrect}/2 lần đúng
                  </span>
                </div>

                <h3 className="mt-2.5 font-heading text-base font-bold leading-snug text-[#2A2622]">
                  {question.prompt}
                </h3>

                {wrongOpt && (
                  <p className="mt-2 rounded-xl border border-[#D9A99C]/60 bg-[#FFF6F2] px-3 py-2 text-xs text-[#83211B]">
                    Lần trước bạn chọn nhầm: <strong>{wrongOpt.text}</strong>
                  </p>
                )}

                <p className="mt-2 text-xs text-[#6B6256]">
                  Mục bài học: <strong className="text-[#0A2920]">{question.sourceSection}</strong>
                </p>

                <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#EFE5CD] pt-3">
                  <button
                    type="button"
                    onClick={() =>
                      onStartMistakeReview([question.id], `Ôn lại câu hỏi · ${lesson?.badgeCode ?? ''}`)
                    }
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#144234]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Luyện lại câu này</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openSectionInLesson(question.lessonId, question.sectionId)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#0A2920]/30 bg-[#FBF7EC] px-3.5 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#EFE5CD]"
                  >
                    <span>Xem lại trong bài học</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Resolved Mistakes Archive */}
      {resolved.length > 0 && (
        <div className="rounded-2xl border border-[#CDBF9F] bg-[#FBF7EC] p-4 sm:p-5">
          <h3 className="font-heading text-base font-bold text-[#0A2920]">
            Đã khắc phục ({resolved.length} câu)
          </h3>
          <div className="mt-3 space-y-2">
            {resolved.map(({ entry, question }) => {
              const lesson = summaryMap.get(question.lessonId);
              return (
                <div
                  key={question.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1A4B35]/20 bg-white px-3.5 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1A4B35]" aria-hidden="true" />
                    <span className="shrink-0 font-body text-[11px] font-bold text-[#0A2920]">
                      {lesson?.badgeCode ?? question.lessonId}
                    </span>
                    <span className="truncate text-[#2A2622]">{question.prompt}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveResolvedMistake(entry.questionId)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#6B6256] hover:bg-[#F7F2E7] hover:text-[#9E2A22]"
                    title="Xoá khỏi danh sách đã khắc phục"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Gỡ</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
