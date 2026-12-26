/**
 * Stage 1, teacher only: "Khởi động 3 phút". The questions the teacher's classes missed most in earlier lessons,
 * one at a time on the projector; students answer by raising a hand, so no device is needed. Nothing is shown
 * until there is a question to ask. Rules: `lib/warm-up.ts`.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { stepKeyDelta } from '../lib/stage-keys';
import { getAllLessons, getWarmUpUses, saveWarmUpUses, type AppLesson } from '../lib/storage';
import { today } from '../lib/text';
import { useClassWeakness } from '../lib/use-class-weakness';
import { warmUpQuestions, withUse } from '../lib/warm-up';
import { Icon, Modal } from './ui';

/** Enough to fill the warm-up after this lesson's own questions and unusable ones are left out. */
const POOL = 40;
const LETTERS = 'ABCDEFGH';

export default function WarmUp({ lesson }: { lesson: AppLesson }) {
  const [lessons] = useState(getAllLessons);
  const weakness = useClassWeakness(lessons, POOL);
  const questions = useMemo(
    () => (weakness ? warmUpQuestions(weakness.spots, lessons, { lessonId: lesson.id, day: today(), uses: getWarmUpUses() }) : []),
    [weakness, lessons, lesson.id]
  );
  const [open, setOpen] = useState(false);
  const [{ index, revealed }, setAt] = useState({ index: 0, revealed: false });
  const close = useCallback(() => setOpen(false), []);
  const question = questions[index];
  const last = index === questions.length - 1;

  const forward = () => {
    if (!revealed) {
      setAt({ index, revealed: true });
      saveWarmUpUses(withUse(getWarmUpUses(), question.nodeId, { lessonId: lesson.id, day: today() }));
    } else if (last) close();
    else setAt({ index: index + 1, revealed: false });
  };
  const back = () => {
    if (revealed) setAt({ index, revealed: false });
    else if (index > 0) setAt({ index: index - 1, revealed: true });
  };

  // The presentation clicker drives the warm-up while it is open. Capture phase + preventDefault: the stage loop
  // listens to the same keys and must not change the step behind the dialog.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const delta = stepKeyDelta({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, defaultPrevented: e.defaultPrevented, target: null });
      if (!delta) return;
      e.preventDefault();
      if (delta > 0) forward();
      else back();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  });

  if (!question) return null;
  return (
    <div>
      <button id="btn-warm-up" type="button" className="btn btn-secondary" onClick={() => { setAt({ index: 0, revealed: false }); setOpen(true); }}>
        <Icon name="target" /> Khởi động 3 phút
      </button>
      <p className="mt-1 t-sm muted">Hỏi lại {questions.length} câu lớp hay sai</p>
      {/* On the body: inside the stage the sticky header covers the dialog, and the stage restyles its title. */}
      {createPortal(<Modal
        id="modal-warm-up"
        open={open}
        title={`Khởi động · Câu ${index + 1}/${questions.length}`}
        onClose={close}
        footer={
          <>
            {(index > 0 || revealed) && <button type="button" className="btn btn-quiet" onClick={back}>{revealed ? 'Ẩn đáp án' : 'Câu trước'}</button>}
            <button key="forward" type="button" className="btn btn-primary btn-lg" data-warm-up-forward onClick={forward}>
              {!revealed ? 'Hiện đáp án' : last ? 'Vào bài mới' : 'Câu tiếp theo'} {revealed && <Icon name="next" />}
            </button>
          </>
        }
      >
        <p className="t-sm muted">Ôn lại: {question.lessonTitle}</p>
        <p className="warm-up-question">{question.text}</p>
        <ol className="mt-4 grid gap-3 md:grid-cols-2">
          {question.options.map((o, i) => {
            const right = revealed && o.isCorrect;
            return (
              <li key={o.id} className={`warm-up-option${right ? ' is-right' : ''}`} data-correct={right || undefined}>
                <span className="warm-up-letter" aria-hidden>{LETTERS[i]}</span>
                <span className="min-w-0"><span className="sr-only">{LETTERS[i]}. </span>{o.text}{right && <span className="original-badge">Đáp án</span>}</span>
              </li>
            );
          })}
        </ol>
        <div aria-live="polite" className="mt-4">
          {revealed ? (
            <>
              {question.explanation && <p className="warm-up-explanation">{question.explanation}</p>}
              <p className="mt-2 t-sm muted">Trong các phiên gần đây: {question.wrong}/{question.attempts} lượt trả lời đầu tiên chưa đúng.</p>
            </>
          ) : (
            <p className="muted">Cho cả lớp nghĩ 30 giây, rồi giơ tay chọn {LETTERS.slice(0, question.options.length).split('').join(', ')}.</p>
          )}
        </div>
      </Modal>, document.body)}
    </div>
  );
}
