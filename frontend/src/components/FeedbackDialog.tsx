// "Báo lỗi, góp ý" (lib/feedback.ts). Opened from the footer, the account menu and the error page.
import { useState, type FormEvent } from 'react';
import { currentUser } from '../lib/auth';
import { FEEDBACK_KINDS, FEEDBACK_TEXT_MAX, sendFeedback, technicalDetail, type FeedbackKind } from '../lib/feedback';
import { Modal } from './ui';

/** `onClose` must be stable: the dialog moves the focus to its first field when it changes. */
export default function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const role = currentUser()?.role ?? 'student';
  // The screen the reader was on when they opened the dialog.
  const [hash] = useState(() => location.hash);
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [message, setMessage] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!kind) return setError('Chọn một mục trước khi gửi.');
    setState('sending');
    setError('');
    try {
      await sendFeedback(role, kind, hash, message);
      setState('sent');
    } catch (err) {
      setState('idle');
      setError(err instanceof Error ? err.message : 'Chưa gửi được. Thử lại sau nhé.');
    }
  };

  return (
    <Modal id="modal-feedback" open title="Báo lỗi, góp ý" onClose={onClose}>
      {state === 'sent' ? (
        <div className="flex flex-col items-start gap-4" data-feedback-sent>
          <p role="status">Đã gửi. Cảm ơn {role === 'teacher' ? 'thầy cô' : 'em'}! Nhóm Chạm Sử đọc từng mục để sửa.</p>
          <button type="button" className="btn btn-primary" onClick={onClose}>Đóng</button>
        </div>
      ) : (
        <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
          <fieldset>
            <legend className="label">{role === 'teacher' ? 'Thầy cô gặp chuyện gì?' : 'Em gặp chuyện gì?'}</legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {FEEDBACK_KINDS.map((k) => (
                <label key={k.id} className="variable-option">
                  <input type="radio" name="feedback-kind" value={k.id} checked={kind === k.id} onChange={() => { setKind(k.id); setError(''); }} />
                  <span className="font-semibold">{k.label}</span>
                </label>
              ))}
            </div>
            <p className="mt-2 min-h-[1.5em] t-sm muted" aria-live="polite">{FEEDBACK_KINDS.find((k) => k.id === kind)?.hint}</p>
          </fieldset>
          {role === 'teacher' && (
            <label className="block">
              <span className="label">Nói rõ hơn (không bắt buộc)</span>
              <textarea className="field" rows={3} maxLength={FEEDBACK_TEXT_MAX} value={message} placeholder="Ví dụ: Bài 1, đoạn 2 ghi năm 1921, trong SGK là 1922." onChange={(e) => setMessage(e.target.value)} />
              <span className="mt-1 block t-xs muted">Đừng ghi tên học sinh, email hay số điện thoại.</span>
            </label>
          )}
          <p className="t-xs muted">
            Gửi ẩn danh, không kèm tên hay tài khoản. Tự xoá sau 180 ngày. Gửi kèm trang đang mở và lỗi gần nhất nếu có: <span className="break-all" data-feedback-detail>{technicalDetail(hash)}</span>
          </p>
          {error && <p className="t-sm text-warn" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary self-start" disabled={state === 'sending'}>{state === 'sending' ? 'Đang gửi…' : 'Gửi'}</button>
        </form>
      )}
    </Modal>
  );
}
