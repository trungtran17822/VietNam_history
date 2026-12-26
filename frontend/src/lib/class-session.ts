// Class session client (F10, F11). Contract: specs/001-classroom-sim-demo/contracts/api.md.
// The lesson never depends on this module: every failure is a ClassSessionError whose message is
// ready to show in Vietnamese.
import { getBundledLessonIds } from '../data/contentLoader';
import { getClassLesson, removeClassLesson, saveClassLesson, type AppLesson } from './storage';

// Deployed API origin (docs/devops/DEPLOY.md). Empty string turns class features off.
const DEPLOYED_API_BASE = 'https://sv-class-api.suviet.workers.dev';
const host = typeof location === 'undefined' ? '' : location.hostname;
const isLocal = ['localhost', '127.0.0.1', '', '[::1]'].includes(host);

export const API_CONFIG = {
  apiBase: (import.meta.env?.VITE_API_BASE as string | undefined) ?? (isLocal ? 'http://localhost:8787' : DEPLOYED_API_BASE),
  pollIntervalMs: 4000,
  backoffMs: 15000,
  requestTimeoutMs: 6000,
  /** A lesson is ~90-160 KB; a school line can need longer than a normal request gets. */
  lessonTimeoutMs: 30000,
  /** The sign-in waits for this answer, so it gives up early. */
  lockTimeoutMs: 2500
};

const TEACHER_KEY_PREFIX = 'sv_class_teacher_';
// The teacher's recent sessions (the per-lesson key keeps only the latest), for the "cần củng cố" card.
const RECENT_KEY = 'sv_class_recent_sessions';
export const RECENT_MAX = 8;
export const RECENT_DAYS = 30;
const STUDENT_KEY = 'sv_class_student';
const TEACHER_CODE_KEY = 'sv_teacher_code';
const TEACHER_LOCK_KEY = 'sv_teacher_locked';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const MESSAGES = {
  not_configured: 'Máy chủ lớp học chưa được cấu hình cho trang này; bài học vẫn chạy bình thường trên máy này.',
  offline: 'Chưa kết nối được máy chủ lớp học; bài học vẫn chạy bình thường trên máy này.',
  invalid_code: 'Mã phiên gồm 6 ký tự, ví dụ K7M2QX.',
  wrong_lesson: 'Mã phiên này dành cho bài học khác.',
  not_joined: 'Thiết bị này chưa vào phiên lớp.',
  no_session: 'Chưa mở phiên lớp cho bài học này.',
  bad_lesson: 'Bản bài thầy cô gửi bị lỗi nên chưa mở được. Em báo thầy cô gửi lại nhé.',
  code_changed: 'Mã giáo viên đã đổi. Thầy cô đăng xuất, vào lại vai Giáo viên và nhập mã mới.'
} as const;

export class ClassSessionError extends Error {
  constructor(public code: string, message?: string | null, public status = 0) {
    super(message || MESSAGES[code as keyof typeof MESSAGES] || MESSAGES.offline);
    this.name = 'ClassSessionError';
  }
}

/** `lessonHash`: the content (`class-lesson.ts` contentHash) last sent to this session; absent when nothing was. */
export type TeacherSession = { code: string; teacherKey: string; expiresAt: number; lessonHash?: string };
export type Joined = { code: string; lessonId: string; clientId: string; joinedAt: number; expiresAt: number };
export type Summary = {
  code: string;
  lessonId: string;
  expiresAt: number;
  open: boolean;
  count: number;
  distribution: Record<string, Record<string, number>>;
  ratings?: Record<string, { n: number; avg: number }>;
};
export type Answer = { choices?: Record<string, string>; durationSec?: number; ratings?: Record<string, number | null> };
export type RecentSession = TeacherSession & { lessonId: string };
/** One answer to one question; `nodeId` is `<lessonId>:<questionId>`. Nothing else is ever sent. */
export type ClassAttempt = { nodeId: string; correct: boolean; latencyMs: number };
export type WeaknessNode = { nodeId: string; attempts: number; wrong: number; errorRate: number; avgLatencyMs: number };
export type WeaknessReport = { code: string; lessonId: string; devices: number; attempts: number; nodes: WeaknessNode[] };

export const isConfigured = () => Boolean(API_CONFIG.apiBase);

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Private mode: session state lasts for this page only. */
  }
}

export const normalizeCode = (input: string) => String(input || '').toUpperCase().replace(/[\s-]/g, '');
export const isValidCode = (code: string) => code.length === 6 && [...code].every((c) => CODE_ALPHABET.includes(c));
export const formatCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

async function request(method: string, path: string, options: { body?: unknown; teacherKey?: string; teacherCode?: string | null; etag?: string | null; keepalive?: boolean; timeoutMs?: number } = {}) {
  if (!isConfigured()) throw new ClassSessionError('not_configured');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? API_CONFIG.requestTimeoutMs);
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.teacherKey) headers['X-Teacher-Key'] = options.teacherKey;
  if (options.teacherCode) headers['X-Teacher-Code'] = options.teacherCode;
  if (options.etag) headers['If-None-Match'] = options.etag;
  let response: Response;
  try {
    response = await fetch(API_CONFIG.apiBase + path, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
      cache: 'no-store',
      keepalive: options.keepalive
    });
  } catch {
    throw new ClassSessionError('offline');
  } finally {
    clearTimeout(timer);
  }
  if (response.ok || response.status === 304) return response;
  let data: { error?: string; message?: string } | null = null;
  try {
    data = await response.json();
  } catch {
    /* non-JSON error body */
  }
  throw new ClassSessionError(data?.error || 'server_error', data?.message, response.status);
}

/** Sends one anonymous report (`lib/feedback.ts`); throws a ClassSessionError with the message to show. */
export async function postFeedback(report: unknown): Promise<void> {
  await request('POST', '/api/feedback', { body: report });
}

// ---- Teacher role ----------------------------------------------------------------------------
// The server can lock the teacher role with codes (TEACHER_CODES). It keeps students from opening the answers with
// one tap; it is not account security, because the lessons themselves are public files.

let lockCheck: Promise<boolean> | null = null;

/** Whether this site asks for a teacher code. Unreachable server: what this device last heard, else open. */
export function teacherRoleLocked(): Promise<boolean> {
  if (!isConfigured()) return Promise.resolve(false);
  lockCheck ??= request('GET', '/api/teacher/lock', { timeoutMs: API_CONFIG.lockTimeoutMs })
    .then((response) => response.json())
    .then(({ locked }) => {
      writeJson(TEACHER_LOCK_KEY, locked === true ? true : null);
      return locked === true;
    })
    .catch(() => {
      lockCheck = null; // ask again next time
      return readJson<boolean>(TEACHER_LOCK_KEY) === true;
    });
  return lockCheck;
}

const teacherCode = () => readJson<string>(TEACHER_CODE_KEY);
export const hasTeacherCode = () => Boolean(teacherCode());

/** Checks the code with the server and keeps it on this device until the teacher signs out. */
export async function unlockTeacherRole(code: string): Promise<void> {
  await request('POST', '/api/teacher/unlock', { body: { code } });
  writeJson(TEACHER_CODE_KEY, code.trim());
}

export const forgetTeacherCode = () => writeJson(TEACHER_CODE_KEY, null);

// ---- Teacher -------------------------------------------------------------------------------

export function getTeacherSession(lessonId: string): TeacherSession | null {
  const saved = readJson<TeacherSession>(TEACHER_KEY_PREFIX + lessonId);
  return saved?.code && saved.teacherKey ? saved : null;
}

export async function openSession(lessonId: string): Promise<TeacherSession> {
  let data;
  try {
    data = await (await request('POST', '/api/sessions', { body: { lessonId }, teacherCode: teacherCode() })).json();
  } catch (error) {
    if (!(error instanceof ClassSessionError) || error.code !== 'teacher_code') throw error;
    forgetTeacherCode();
    throw new ClassSessionError('code_changed', null, error.status);
  }
  const saved = { code: data.code, teacherKey: data.teacherKey, expiresAt: data.expiresAt };
  writeJson(TEACHER_KEY_PREFIX + lessonId, saved);
  writeJson(RECENT_KEY, [{ ...saved, lessonId }, ...readRecent()].slice(0, RECENT_MAX));
  return saved;
}

/** Sends the teacher's version of the lesson to the open session; `hash` remembers what the class has. */
export async function sendLesson(lessonId: string, lesson: AppLesson, hash: string): Promise<TeacherSession> {
  const saved = requireTeacher(lessonId);
  await request('PUT', `/api/sessions/${saved.code}/lesson`, { body: lesson, teacherKey: saved.teacherKey, timeoutMs: API_CONFIG.lessonTimeoutMs });
  const next = { ...saved, lessonHash: hash };
  writeJson(TEACHER_KEY_PREFIX + lessonId, next);
  return next;
}

function readRecent(): RecentSession[] {
  const list = readJson<RecentSession[]>(RECENT_KEY);
  return Array.isArray(list) ? list.filter((s) => s && typeof s.code === 'string' && typeof s.teacherKey === 'string' && typeof s.lessonId === 'string') : [];
}

/** Forget a session on this device (deleted, purged, or the key no longer matches). */
function forget(code: string, lessonId: string) {
  writeJson(RECENT_KEY, readRecent().filter((s) => s.code !== code));
  if (getTeacherSession(lessonId)?.code === code) writeJson(TEACHER_KEY_PREFIX + lessonId, null);
}

/**
 * The teacher's sessions from the last RECENT_DAYS on this device, newest first. `lessonIds` also finds a
 * session opened before the recent list existed, under its per-lesson key.
 */
export function listRecentSessions(lessonIds: readonly string[] = [], now = Date.now()): RecentSession[] {
  const byCode = new Map<string, RecentSession>();
  for (const s of readRecent()) byCode.set(s.code, s);
  for (const lessonId of lessonIds) {
    const s = getTeacherSession(lessonId);
    if (s && !byCode.has(s.code)) byCode.set(s.code, { ...s, lessonId });
  }
  const since = now - RECENT_DAYS * 24 * 60 * 60 * 1000;
  return [...byCode.values()]
    .filter((s) => typeof s.expiresAt === 'number' && s.expiresAt >= since)
    .sort((a, b) => b.expiresAt - a.expiresAt)
    .slice(0, RECENT_MAX);
}

/** The class's answers to each question in one session, worst first (teacher key). */
export async function fetchWeakness(session: RecentSession): Promise<WeaknessReport> {
  try {
    return (await (await request('GET', `/api/sessions/${session.code}/weakness`, { teacherKey: session.teacherKey })).json()) as WeaknessReport;
  } catch (error) {
    if (error instanceof ClassSessionError && (error.status === 404 || error.status === 403)) forget(session.code, session.lessonId);
    throw error;
  }
}

function requireTeacher(lessonId: string): TeacherSession {
  const saved = getTeacherSession(lessonId);
  if (!saved) throw new ClassSessionError('no_session');
  return saved;
}

// Last summary per lesson: a poll where nothing changed (304) costs the server no answer reads.
const lastSummary: Record<string, { code: string; etag: string; summary: Summary } | null> = {};

export async function fetchSummary(lessonId: string): Promise<Summary> {
  const saved = requireTeacher(lessonId);
  const cached = lastSummary[lessonId]?.code === saved.code ? lastSummary[lessonId] : null;
  try {
    const response = await request('GET', `/api/sessions/${saved.code}/summary`, { teacherKey: saved.teacherKey, etag: cached?.etag });
    if (response.status === 304 && cached) return cached.summary;
    const summary = (await response.json()) as Summary;
    const etag = response.headers.get('ETag');
    lastSummary[lessonId] = etag ? { code: saved.code, etag, summary } : null;
    return summary;
  } catch (error) {
    // Deleted elsewhere or purged: forget it on this device.
    if (error instanceof ClassSessionError && (error.status === 404 || error.status === 403)) forget(saved.code, lessonId);
    throw error;
  }
}

export async function exportCsv(lessonId: string): Promise<{ blob: Blob; filename: string }> {
  const saved = requireTeacher(lessonId);
  const response = await request('GET', `/api/sessions/${saved.code}/export.csv`, { teacherKey: saved.teacherKey });
  return { blob: await response.blob(), filename: `phien-${saved.code}.csv` };
}

export async function deleteSession(lessonId: string) {
  const saved = requireTeacher(lessonId);
  try {
    await request('DELETE', `/api/sessions/${saved.code}`, { teacherKey: saved.teacherKey });
  } catch (error) {
    if (!(error instanceof ClassSessionError) || error.status !== 404) throw error;
  }
  forget(saved.code, lessonId);
}

// ---- Student -------------------------------------------------------------------------------

export function getJoined(lessonId?: string): Joined | null {
  const joined = readJson<Joined>(STUDENT_KEY);
  if (!joined || (lessonId && joined.lessonId !== lessonId)) return null;
  if (joined.expiresAt && Date.now() >= joined.expiresAt) {
    writeJson(STUDENT_KEY, null);
    return null;
  }
  return joined;
}

type SessionInfo = { code: string; lessonId: string; expiresAt: number; open: boolean; lessonSentAt?: number | null };

async function lookup(rawCode: string): Promise<SessionInfo> {
  const code = normalizeCode(rawCode);
  if (!isValidCode(code)) throw new ClassSessionError('invalid_code');
  const data = (await (await request('GET', `/api/sessions/${code}`)).json()) as SessionInfo;
  if (!data.open) throw new ClassSessionError('closed', null, 410);
  return { ...data, code };
}

/** Join from inside a lesson: the code must belong to this lesson. */
export async function join(rawCode: string, lessonId: string): Promise<Joined> {
  const data = await lookup(rawCode);
  if (data.lessonId !== lessonId) throw new ClassSessionError('wrong_lesson');
  await receiveLesson(data);
  return remember(data);
}

/** Before a join counts: fetch the version the teacher sent, or go back to the built-in one when they sent none. */
async function receiveLesson({ code, lessonId, lessonSentAt }: SessionInfo) {
  const have = getClassLesson(lessonId);
  if (!lessonSentAt) {
    if (have && getBundledLessonIds().includes(lessonId)) removeClassLesson(lessonId);
    return;
  }
  if (have?.code === code && have.sentAt === lessonSentAt) return;
  const response = await request('GET', `/api/sessions/${code}/lesson`, { timeoutMs: API_CONFIG.lessonTimeoutMs });
  const { readSentLesson } = await import('./class-lesson');
  const lesson = readSentLesson(await response.json().catch(() => null), lessonId);
  if (!lesson) throw new ClassSessionError('bad_lesson');
  saveClassLesson({ code, sentAt: lessonSentAt, lesson });
}

/** Join from anywhere (dashboard, login): the code alone says which lesson the class is on. */
export async function joinByCode(rawCode: string): Promise<Joined> {
  const data = await lookup(rawCode);
  await receiveLesson(data);
  return remember(data);
}

function remember({ code, lessonId, expiresAt }: SessionInfo): Joined {
  const previous = getJoined(lessonId);
  const joined: Joined = {
    code,
    lessonId,
    // A new anonymous id per session, so a device cannot be linked across sessions.
    // getRandomValues also works on plain-http LAN addresses, where randomUUID is missing.
    clientId: previous?.code === code ? previous.clientId : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''),
    joinedAt: Date.now(),
    expiresAt
  };
  writeJson(STUDENT_KEY, joined);
  return joined;
}

export const leave = () => writeJson(STUDENT_KEY, null);

export async function submit(lessonId: string, answer: Answer) {
  const joined = getJoined(lessonId);
  if (!joined) throw new ClassSessionError('not_joined');
  try {
    await request('PUT', `/api/sessions/${joined.code}/answers/${joined.clientId}`, { body: answer });
  } catch (error) {
    if (error instanceof ClassSessionError && (error.status === 404 || error.status === 410)) leave();
    throw error;
  }
}

/**
 * Send one device's question answers to its class session. `sent`: stored (or past a cap, which the server
 * also answers with 200); `drop`: the session is gone or the batch is invalid, so a retry can never succeed;
 * `retry`: offline, rate-limited or a server error, keep them for later.
 */
export async function postAttempts(code: string, clientId: string, attempts: ClassAttempt[], keepalive = false): Promise<'sent' | 'drop' | 'retry'> {
  try {
    await request('POST', `/api/sessions/${code}/attempts/${clientId}`, { body: { attempts }, keepalive });
    return 'sent';
  } catch (error) {
    if (error instanceof ClassSessionError && [400, 403, 404, 410, 413].includes(error.status)) return 'drop';
    return 'retry';
  }
}
