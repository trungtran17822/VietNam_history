// "Báo lỗi, góp ý": one anonymous report. Students only pick a kind (a text box invites names, and they are
// children); teachers may add a sentence. The technical line is shown to the sender before it goes out.
// The server side is POST /api/feedback (backend/src/handlers.js), which refuses anything else.
import type { Role } from './auth';
import { postFeedback } from './class-session';

export const FEEDBACK_KINDS = [
  { id: 'wrong_fact', label: 'Sai kiến thức', hint: 'Năm, tên người, sự kiện hoặc đáp án chưa đúng' },
  { id: 'typo', label: 'Lỗi chữ', hint: 'Sai chính tả, thiếu dấu, chữ bị che' },
  { id: 'media', label: 'Hình hoặc tiếng', hint: 'Không hiện hình, không có tiếng, sa bàn không chạy' },
  { id: 'confusing', label: 'Khó hiểu', hint: 'Đọc hoặc làm theo mà không hiểu' },
  { id: 'broken', label: 'Bấm không được', hint: 'Nút không chạy, trang bị đứng hoặc báo lỗi' },
  { id: 'idea', label: 'Góp ý', hint: 'Muốn có thêm hoặc đổi điều gì đó' }
] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]['id'];
export const FEEDBACK_TEXT_MAX = 500;
const DETAIL_MAX = 400;

let lastError = '';

/** Remembers the latest error on this page, so a report can say what broke. Nothing is sent by itself. */
export function noteError(error: unknown) {
  lastError = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? '');
}

export function installErrorCapture() {
  window.addEventListener('error', (event) => noteError(event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => noteError(event.reason));
}

/** The lesson a screen is about, from its hash route. */
export const lessonIdOf = (hash: string): string | null => /^#\/lesson\/([a-z0-9-]{1,64})(?:[/?]|$)/.exec(hash)?.[1] ?? null;

/** The screen (without search terms) and the last error, without long numbers or addresses. */
export function technicalDetail(hash: string, error = lastError): string {
  const screen = hash.split('?')[0].replace(/^#/, '') || '/';
  const cause = error.replace(/\S+@\S+/g, '…').replace(/\d{7,}/g, '…').replace(/\s+/g, ' ').trim();
  return (cause ? `${screen} · ${cause}` : screen).slice(0, DETAIL_MAX);
}

export async function sendFeedback(role: Role, kind: FeedbackKind, hash: string, message = ''): Promise<void> {
  const text = message.trim().slice(0, FEEDBACK_TEXT_MAX);
  await postFeedback({
    role,
    kind,
    ...(lessonIdOf(hash) ? { lessonId: lessonIdOf(hash) } : {}),
    ...(role === 'teacher' && text ? { message: text } : {}),
    detail: technicalDetail(hash)
  });
}
