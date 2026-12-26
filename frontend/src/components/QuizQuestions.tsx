// The lesson's questions as radio groups. Used by the lesson page (Questions tab) and by stage 3 of a
// lesson without a simulation, where the answers feed the opinion summary.
import { useEffect, useRef, useState } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { getQuizAnswers, saveQuizAnswer, type AppLesson } from '../lib/storage';
import { Icon } from './ui';

// `record`: only a real student's picks are stored (the teacher's preview must not write to the device).
// A student's first pick on a question also feeds the "Ôn luyện" review schedule (`lib/lesson-mastery.ts`) and,
// anonymously, the teacher's "cần củng cố" card when the student is in a class session (`lib/class-telemetry.ts`).
// `onReviewSection`: opens the part of the lesson a question is about; a wrong answer then offers it.
export function QuizQuestions({ lesson, interactive, record, onAnswer, onReviewSection }: { lesson: AppLesson; interactive: boolean; record: boolean; onAnswer?: () => void; onReviewSection?: (sectionIndex: number) => void }) {
  const [picked, setPicked] = useState<Record<string, string>>(() => (record ? getQuizAnswers(lesson.id) : {}));
  // When each question first came into view: the answer time runs from there, not from the page load.
  const listRef = useRef<HTMLOListElement>(null);
  const shownAt = useRef<Record<string, number>>({});
  const mountedAt = useRef(performance.now());
  useEffect(() => {
    const list = listRef.current;
    if (!record || !list || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.questionId;
        if (entry.isIntersecting && id && shownAt.current[id] === undefined) shownAt.current[id] = performance.now();
      }
    }, { threshold: 0.4 });
    list.querySelectorAll('[data-question-id]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [record, lesson.questions]);
  if (!lesson.questions.length) return <p className="muted">Thầy cô chưa thêm câu hỏi luyện tập cho bài học này.</p>;
  const choice = lesson.questions.filter((q) => q.type === 'multiple_choice' && q.options?.length);
  const wrong = choice.filter((q) => picked[q.id] !== undefined && !q.options!.some((o) => o.id === picked[q.id] && o.isCorrect));
  const done = choice.length > 0 && choice.every((q) => picked[q.id] !== undefined);
  const sectionOf = (q: { sectionId?: string }) => lesson.sections.findIndex((s) => s.id === q.sectionId);
  const toReview = [...new Set(wrong.map(sectionOf))].filter((i) => i >= 0).sort((a, b) => a - b);
  const reviewButton = (i: number) => (
    <button key={i} type="button" className="btn btn-secondary btn-sm" data-review-section={lesson.sections[i].id} onClick={() => onReviewSection!(i)}>
      <Icon name="play" /> Xem lại: {lesson.sections[i].title}
    </button>
  );
  return (
    <>
    <ol ref={listRef} className="flex max-w-3xl flex-col gap-4">
      {lesson.questions.map((q, i) => {
        const chosen = q.options?.find((o) => o.id === picked[q.id]);
        return (
          <li key={q.id} data-question-id={q.id} className="card p-5">
            <p className="font-semibold">Câu {i + 1}. {q.text}</p>
            {q.type === 'multiple_choice' && q.options ? (
              <fieldset className="mt-3 flex flex-col gap-2" disabled={!interactive}>
                <legend className="sr-only">Chọn một đáp án</legend>
                {q.options.map((o) => (
                  <label key={o.id} className="variable-option">
                    <input type="radio" name={`q-${q.id}`} value={o.id} checked={picked[q.id] === o.id} onChange={() => {
                      const firstPick = picked[q.id] === undefined;
                      setPicked({ ...picked, [q.id]: o.id });
                      if (record) saveQuizAnswer(lesson.id, q.id, o.id);
                      // Only the first pick is a real recall: later picks come after the right/wrong feedback.
                      if (record && firstPick && isFeatureEnabled('enableAdaptiveReview')) {
                        const isCorrect = o.isCorrect === true;
                        const latencyMs = performance.now() - (shownAt.current[q.id] ?? mountedAt.current);
                        void import('../lib/lesson-mastery').then((m) => m.recordLessonAnswer(lesson.id, q.id, isCorrect)).catch(() => {});
                        // Node id as adaptive-engine's checkpointNodeId builds it: `<lessonId>:<questionId>`.
                        void import('../lib/class-telemetry').then((m) => m.recordClassAttempt({ nodeId: `${lesson.id}:${q.id}`, isCorrect, latencyMs })).catch(() => {});
                      }
                      onAnswer?.();
                    }} />
                    <span>{o.text}{!interactive && o.isCorrect && <span className="original-badge">Đáp án</span>}</span>
                  </label>
                ))}
              </fieldset>
            ) : (
              interactive ? <textarea className="field mt-3" placeholder="Em ghi suy nghĩ của mình (chỉ lưu trên màn hình này)…" aria-label={`Trả lời câu ${i + 1}`} /> : q.guide && <p className="mt-2 t-sm muted">Gợi ý: {q.guide}</p>
            )}
            {chosen && (
              <>
              <p className={`mt-3 rounded-lg px-3 py-2 t-sm ${chosen.isCorrect ? 'bg-ok-tint text-ok' : 'bg-warn-tint text-warn'}`} role="status">
                <strong>{chosen.isCorrect ? 'Chính xác. ' : 'Chưa đúng, em thử nghĩ thêm nhé. '}</strong>
                {q.isExplanationReleased ? chosen.explanation : chosen.isCorrect ? 'Thầy cô sẽ giải thích chi tiết trên lớp.' : 'Hãy xem lại sa bàn và lời dẫn từng giai đoạn.'}
              </p>
              {!chosen.isCorrect && onReviewSection && sectionOf(q) >= 0 && <div className="mt-3">{reviewButton(sectionOf(q))}</div>}
              </>
            )}
          </li>
        );
      })}
    </ol>
    {record && done && (
      <section className="card mt-4 max-w-3xl p-5" aria-label="Bước tiếp theo của em" data-quiz-next>
        <p className="font-semibold">Em đúng {choice.length - wrong.length}/{choice.length} câu trắc nghiệm.</p>
        {toReview.length > 0 && onReviewSection ? (
          <>
            <p className="mt-1 t-sm muted">Xem lại các đoạn này rồi chọn lại đáp án:</p>
            <div className="mt-3 flex flex-wrap gap-2">{toReview.map(reviewButton)}</div>
          </>
        ) : (
          <p className="mt-1 t-sm muted">{wrong.length ? 'Em đọc lại giải thích ở các câu sai nhé.' : 'Em có thể sang bài tiếp theo.'}</p>
        )}
        {isFeatureEnabled('enableAdaptiveReview') && <p className="mt-3 t-sm muted">Các câu này sẽ được hỏi lại trong mục Ôn luyện, câu sai được hỏi sớm hơn.</p>}
      </section>
    )}
    </>
  );
}
