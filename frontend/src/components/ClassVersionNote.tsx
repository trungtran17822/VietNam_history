// Shown to a student above a lesson their class was sent: it is the teacher's version, not the app's. The way back
// matters because that version would otherwise hide later corrections to the built-in lesson.
import { useNavigate, useRouter } from '@tanstack/react-router';
import { getBundledLessonIds } from '../data/contentLoader';
import { formatCode, getJoined, leave } from '../lib/class-session';
import { getClassLesson, removeClassLesson } from '../lib/storage';

export function ClassVersionNote({ lessonId }: { lessonId: string }) {
  const router = useRouter();
  const navigate = useNavigate();
  const sent = getClassLesson(lessonId);
  if (!sent) return null;
  const bundled = getBundledLessonIds().includes(lessonId);
  const inClass = getJoined(lessonId)?.code === sent.code;
  const drop = () => {
    const question = bundled ? 'Bỏ bản của lớp và mở lại bài có sẵn trong ứng dụng?' : 'Xoá bài này khỏi máy em? Muốn mở lại, em cần mã lớp mới.';
    if (!window.confirm(inClass ? `${question} Em cũng sẽ rời phiên lớp.` : question)) return;
    if (inClass) leave();
    removeClassLesson(lessonId);
    if (bundled) void router.invalidate();
    else void navigate({ to: '/student' });
  };
  return (
    <aside className="class-version-note" aria-label="Bản bài của lớp" data-class-version={sent.code}>
      <p>Bản bài thầy cô gửi cho lớp <strong>{formatCode(sent.code)}</strong>, chưa được chuyên gia duyệt.</p>
      <button type="button" className="btn btn-quiet btn-sm underline" data-class-version-drop onClick={drop}>
        {bundled ? 'Dùng bản gốc' : 'Xoá khỏi máy'}
      </button>
    </aside>
  );
}
