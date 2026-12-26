// "Vào lớp bằng mã": the student types the code the teacher projects; the code says which lesson,
// so the student lands on that lesson's question step without looking for it.
import { useNavigate } from '@tanstack/react-router';
import { useId, useState, type FormEvent } from 'react';
import * as api from '../lib/class-session';
import { studentLesson } from '../lib/storage';
import { Icon } from './ui';

export function JoinClassForm({ beforeOpen, className = '' }: { beforeOpen?: () => boolean; className?: string }) {
  const navigate = useNavigate();
  const inputId = useId();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!api.isConfigured()) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const joined = await api.joinByCode(code);
      if (!studentLesson(joined.lessonId)) {
        api.leave();
        setError('Thầy cô chưa gửi bài này cho lớp. Em nhờ thầy cô bấm "Gửi bài cho lớp" rồi nhập lại mã nhé.');
        return;
      }
      if (beforeOpen && !beforeOpen()) return;
      void navigate({ to: '/lesson/$id/interactive', params: { id: joined.lessonId }, search: { step: 3 } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa vào được lớp. Em thử lại nhé.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={`join-class ${className}`} noValidate onSubmit={submit} aria-label="Vào lớp bằng mã">
      <label htmlFor={inputId} className="join-class-label">Mã lớp</label>
      <div className="join-class-row">
        <input
          id={inputId}
          data-join-code
          className="field join-class-input"
          maxLength={7}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          placeholder="K7M 2QX"
          value={code}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          onChange={(e) => { setCode(e.target.value); setError(''); }}
        />
        <button type="submit" className="btn btn-primary join-class-submit" disabled={busy || api.normalizeCode(code).length < 6}>
          {busy ? 'Đang vào…' : 'Vào lớp'} <Icon name="next" />
        </button>
      </div>
      {error && <p id={`${inputId}-error`} className="join-class-error" role="alert">{error}</p>}
    </form>
  );
}
