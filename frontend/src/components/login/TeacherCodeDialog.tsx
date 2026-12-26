// Asked once per device when the site locks the teacher role (TEACHER_CODES on the class server).
import { useState, type FormEvent } from 'react';
import { unlockTeacherRole } from '../../lib/class-session';
import { Modal } from '../ui';

/** `onClose` must be stable: the dialog moves the focus to its first field when it changes. */
export function TeacherCodeDialog({ open, onClose, onUnlocked }: { open: boolean; onClose: () => void; onUnlocked: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return setError('Nhập mã giáo viên.');
    setBusy(true);
    setError('');
    try {
      await unlockTeacherRole(code);
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa kiểm tra được mã. Thử lại nhé.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal id="modal-teacher-code" open={open} title="Mã giáo viên" onClose={onClose}>
      <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
        <label className="block">
          <span className="label">Mã nhà trường hoặc nhóm Chạm Sử đã cấp</span>
          <input
            id="teacher-code"
            className="field font-semibold uppercase tracking-widest"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={40}
            value={code}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'teacher-code-error' : undefined}
            onChange={(e) => { setCode(e.target.value); setError(''); }}
          />
        </label>
        {error && <p id="teacher-code-error" className="t-sm text-warn" role="alert">{error}</p>}
        <p className="t-sm muted">Máy này nhớ mã cho tới khi thầy cô đăng xuất. Trên máy dùng chung, nhớ bấm Đăng xuất khi dạy xong.</p>
        <button type="submit" className="btn btn-primary self-start" disabled={busy}>{busy ? 'Đang kiểm tra…' : 'Vào vai Giáo viên'}</button>
      </form>
    </Modal>
  );
}
