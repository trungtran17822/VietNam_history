// The lesson that travels with a class code. Lessons live in each browser, so a lesson the teacher wrote or edited
// exists only on their machine; opening a class session sends it, and a student who joins gets that version
// (`class-session.ts`). Loaded lazily: it pulls in the lesson schema and the publishing gates.
//
// Sending a lesson is publishing it, so it passes the same gates as "Phát hành". Teacher, class and private notes
// never leave the machine, and what a student receives is checked again before it is shown: a code can come from
// anyone.
import { getBundledLessonIds, loadRuntimeLesson } from '../data/contentLoader';
import { loadMasterGlossary, runDraftVerificationGate } from './autoLessonDraftEngine';
import { validateLesson } from './lesson-schema';
import type { AppLesson } from './storage';
import { nfc, today } from './text';
import { verificationFindings } from './verification';

export type Delivery =
  /** The class can use the lesson built into the app: nothing to send. */
  | { kind: 'bundled' }
  | { kind: 'send'; lesson: AppLesson; hash: string }
  /** The gate refuses the lesson; `reasons` are ready to show. */
  | { kind: 'blocked'; reasons: string[] };

const REMOTE = /^\s*(?:(?:https?|data|blob|javascript|vbscript|file|ftp):|\/\/)/i;

/**
 * Drops every address that points outside the app, except the HTTPS link of a source (`url`). A picture or video
 * on another server would tell that server who is in class, and a `javascript:` link must never be rendered.
 */
function withoutRemoteMedia(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    if (!REMOTE.test(value) || /\s/.test(value.trim())) return value;
    return key === 'url' && /^https:\/\//i.test(value.trim()) ? value : '';
  }
  if (Array.isArray(value)) return value.map((v) => withoutRemoteMedia(v, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutRemoteMedia(v, k)]));
  return value;
}

/** The lesson as the class sees it: no teacher, class, notes or drafting data; open today. */
export function forClass(lesson: AppLesson): AppLesson {
  const { sourceReview: _review, aiEditPrompt: _prompt, ...content } = withoutRemoteMedia(lesson) as AppLesson;
  return { ...content, teacher: '', class: '', privateNotes: '', status: 'Đã dạy', date: today() };
}

/** JSON with sorted keys, so an edit and its undo compare equal whatever order the editor left the keys in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Changes when anything the class can see changes; plan fields (status, date, period) and `revision` do not count.
 * Two 32-bit FNV-1a runs, forwards and backwards: enough to notice an edit, and it works without HTTPS
 * (crypto.subtle does not).
 */
export function contentHash(lesson: AppLesson): string {
  const { status: _s, date: _d, period: _p, revision: _r, ...content } = forClass(lesson);
  const text = canonical(nfc(content));
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = Math.imul(b ^ text.charCodeAt(text.length - 1 - i), 16777619);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** What opening a class session has to do for this lesson. */
export async function deliveryFor(lesson: AppLesson): Promise<Delivery> {
  const hash = contentHash(lesson);
  const bundled = getBundledLessonIds().includes(lesson.id) ? nfc(await loadRuntimeLesson<AppLesson>(lesson.id)) : null;
  if (bundled && contentHash(bundled) === hash) return { kind: 'bundled' };

  const invalid = validateLesson(lesson);
  if (invalid.length) return { kind: 'blocked', reasons: invalid };
  // What the gate already says about the lesson built into the app is not the teacher's doing. The private notes
  // are not sent, so nothing in them can hold the lesson back.
  const glossary = await loadMasterGlossary().catch(() => null);
  const known = new Set(bundled ? runDraftVerificationGate(bundled, glossary).blockers.map((b) => b.message) : []);
  const blockers = runDraftVerificationGate({ ...lesson, privateNotes: '' }, glossary).blockers.filter((b) => !known.has(b.message));
  const reasons = blockers.map((b) => b.message);
  // The two gates share two rules; each is reported once.
  const reported = new Set(blockers.map((b) => b.id));
  if (lesson.sourceReview?.claimStatus === 'pending' && !reported.has('source-review-pending')) reasons.push('Bài nháp còn nguồn chờ đối chiếu.');
  for (const f of verificationFindings(lesson, { strictYears: Boolean(lesson.sourceReview) })) {
    if (f.level === 'error' && !(f.where === 'Chủ quyền biển đảo' && reported.has('sovereignty-lock'))) reasons.push(`${f.where}: ${f.message}`);
  }
  return reasons.length ? { kind: 'blocked', reasons: [...new Set(reasons)] } : { kind: 'send', lesson: forClass(lesson), hash };
}

/** A lesson received from a class session, or null when it is not a valid version of `lessonId`. */
export function readSentLesson(raw: unknown, lessonId: string): AppLesson | null {
  if (!raw || typeof raw !== 'object' || (raw as AppLesson).id !== lessonId) return null;
  if (validateLesson(raw).length) return null;
  const lesson = nfc(forClass(raw as AppLesson));
  // The sovereignty names hold on the receiving side too, whoever sent the lesson.
  return verificationFindings(lesson).some((f) => f.level === 'error') ? null : lesson;
}
