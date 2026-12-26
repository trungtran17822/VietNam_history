// Lessons live in localStorage (key kept from v1). Bundled lessons are loaded lazily from
// content/compiled/lessons/<id>.json via src/data/contentLoader.ts when seeding or updating.
import {
  compareLessonIds,
  getBundledLessonIds,
  getBundledLessonRevision,
  loadRuntimeLesson,
  getBundledLessonChecksum
} from '../data/contentLoader';
import { nfc, parseJsonNfc, today } from './text';
import type { Lesson, Scene, Status } from './lesson-schema';
import type { SimulationResult } from './engine';
import type { LessonPovConfig } from './pov-script';
import type { WarmUpUses } from './warm-up';

export const STORAGE_KEY = 'history_sim_lessons_db_v2';
const SEEN_KEY = 'history_sim_seed_ids';
// Checksum of each bundled lesson's compiled file as last loaded into the store (`manifest-checksums.json`).
const SHA_KEY = 'history_sim_seed_sha';
const RUNS_KEY = 'history_sim_student_runs';
const V1_SEEDS = ['ngoc-hoi-ha-hoi-1789', 'rach-gam-xoai-mut-1785', 'chi-lang-xuong-giang-1427', 'khang-chien-mong-nguyen-vuon-khong'];

export type SourceReview = {
  sourceRecognition: string;
  recognizedReference: string;
  claimStatus: 'pending' | 'teacher-reviewed';
  claim: string;
  sourceUrl: string;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
};
export type AppLesson = Lesson & {
  sourceReview?: SourceReview;
  aiEditPrompt?: string;
  videoUrl?: string;
  povConfig?: LessonPovConfig;
};

// Plan fields a teacher owns: a newer bundled revision never overwrites them.
const PLAN_FIELDS = ['status', 'date', 'class', 'teacher', 'privateNotes', 'period'] as const;

// File name = lesson id. Revisions are read eagerly (a few bytes), content lazily via contentLoader.
const bundledIds = () => getBundledLessonIds();

async function loadBundled(id: string): Promise<AppLesson> {
  return nfc(await loadRuntimeLesson<AppLesson>(id));
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? parseJsonNfc<T>(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // Storage full or blocked: the session keeps working, nothing persists.
  }
}

export const DEFAULT_SCENE: Scene = { terrain: 'plain', labels: [], features: [], routes: [] };

/** v1 lesson (no schemaVersion) → v2 shape. Fields this app never wrote are left alone. */
export function upgradeV1(old: Record<string, any>): AppLesson {
  const sim = old.simulation ?? {};
  const colors = sim.factionColors ?? {};
  return {
    ...old,
    schemaVersion: 2,
    era: old.era ?? old.year ?? '',
    title: old.title ?? 'Bài học',
    teacher: old.teacher ?? '',
    class: old.class ?? '',
    date: old.date ?? today(),
    subject: old.subject ?? 'Lịch sử',
    grade: old.grade ?? '',
    objectives: old.objectives ?? '',
    focusQuestion: old.focusQuestion ?? '',
    status: old.status ?? 'Nháp',
    sections: old.sections ?? [],
    keyNotes: Array.isArray(old.keyNotes) ? old.keyNotes : [],
    privateNotes: old.privateNotes ?? '',
    questions: old.questions ?? [],
    factions: old.factions ?? {
      a: { name: 'Phe A', color: colors.taySon ?? colors.a ?? '#a8412f' },
      b: { name: 'Phe B', color: colors.qing ?? colors.b ?? '#3e5c76' }
    },
    simulation: { ...sim, scene: sim.scene ?? DEFAULT_SCENE }
  } as AppLesson;
}

function keepPlan(bundled: AppLesson, stored: Record<string, any>): AppLesson {
  const out: Record<string, unknown> = { ...bundled };
  for (const field of PLAN_FIELDS) if (stored[field] !== undefined) out[field] = stored[field];
  return out as AppLesson;
}

/**
 * Seeds, migrates and updates stored lessons. Idempotent: run once at startup.
 * - v1 lessons are upgraded once (a bundled lesson with the same id replaces content, keeps plan fields).
 * - A bundled lesson with a higher `revision`, or whose compiled file changed since this browser loaded it (checksum),
 *   replaces stored content, keeping plan fields. Without the checksum a lesson edited without a revision bump kept its
 *   old text here, and the narrator found no recording for the old wording.
 * - A bundled lesson this browser has never seen is added; one the teacher deleted stays deleted.
 */
export async function initStorage(): Promise<void> {
  const stored = read<Record<string, any>[] | null>(STORAGE_KEY, null);
  const seen = new Set(read<string[]>(SEEN_KEY, []));
  const bundled = bundledIds();
  const checksums = () => Object.fromEntries(bundled.map((id) => [id, getBundledLessonChecksum(id)]));
  if (!stored) {
    write(STORAGE_KEY, await Promise.all(bundled.map(loadBundled)));
    write(SEEN_KEY, bundled);
    write(SHA_KEY, checksums());
    return;
  }
  const loadedSha = read<Record<string, string | null>>(SHA_KEY, {});
  const changed = (id: string) => {
    const sha = getBundledLessonChecksum(id);
    return sha !== null && loadedSha[id] !== sha;
  };
  // A v1 store was seeded with these four without recording it; a missing one was deleted by the teacher.
  if (!localStorage.getItem(SEEN_KEY)) V1_SEEDS.forEach((id) => seen.add(id));
  const revisionOf = (id: string) => getBundledLessonRevision(id);
  const next = await Promise.all(
    stored.map(async (lesson) => {
      const isBundled = bundled.includes(lesson.id);
      if (lesson.schemaVersion !== 2) return isBundled ? keepPlan(await loadBundled(lesson.id), lesson) : upgradeV1(lesson);
      if (isBundled && (revisionOf(lesson.id) > (lesson.revision ?? 1) || changed(lesson.id))) {
        return keepPlan(await loadBundled(lesson.id), lesson);
      }
      return lesson as AppLesson;
    })
  );
  for (const id of bundled) {
    if (!seen.has(id) && !next.some((l) => l.id === id)) next.push(await loadBundled(id));
    seen.add(id);
  }
  write(STORAGE_KEY, next);
  write(SEEN_KEY, [...seen]);
  write(SHA_KEY, checksums());
}

export function getAllLessons(): AppLesson[] {
  const all = read<AppLesson[]>(STORAGE_KEY, []);
  return Array.isArray(all) ? [...all].sort((a, b) => compareLessonIds(a.id, b.id)) : [];
}

export function getLesson(id: string): AppLesson | null {
  return getAllLessons().find((l) => l.id === id) ?? null;
}

export function saveLesson(lesson: AppLesson): AppLesson {
  const all = getAllLessons();
  const clean = nfc(lesson);
  const index = all.findIndex((l) => l.id === clean.id);
  if (index >= 0) all[index] = clean;
  else all.push(clean);
  write(STORAGE_KEY, all);
  return clean;
}

export function deleteLesson(id: string) {
  write(STORAGE_KEY, getAllLessons().filter((l) => l.id !== id));
}

export const newId = (prefix = 'lesson') => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function duplicateLesson(id: string): AppLesson | null {
  const source = getLesson(id);
  if (!source) return null;
  const copy = structuredClone(source);
  copy.id = newId();
  copy.title = `${copy.title} (Bản sao)`;
  copy.status = 'Nháp';
  delete copy.revision;
  return saveLesson(copy);
}

/** FR-020: students see a lesson only when it is published and its date is today or earlier. */
export function isVisibleForStudent(lesson: Pick<Lesson, 'status' | 'date'> | null | undefined): boolean {
  if (!lesson || lesson.status !== ('Đã dạy' satisfies Status) || !lesson.date) return false;
  return String(lesson.date).trim().slice(0, 10) <= today();
}

export function getVisibleForStudent(): AppLesson[] {
  const sent = getClassLessons().map((c) => c.lesson);
  const own = getAllLessons().filter((l) => isVisibleForStudent(l) && !sent.some((s) => s.id === l.id));
  return [...own, ...sent].sort((a, b) => compareLessonIds(a.id, b.id));
}

/**
 * Lessons this device received with a class code (`class-session.ts`), newest first. They are kept apart from the
 * library above: on a machine the teacher and a student share, joining a class must not overwrite the teacher's
 * lesson. Only the student role sees them (`studentLesson`).
 */
export type ClassLesson = { code: string; sentAt: number; lesson: AppLesson };
const CLASS_LESSONS_KEY = 'history_class_lessons';
const CLASS_LESSONS_MAX = 5;
/** The last one received when the storage is full: it still opens, until the page is closed. */
let unsaved: ClassLesson | null = null;

function getClassLessons(): ClassLesson[] {
  const stored = read<ClassLesson[]>(CLASS_LESSONS_KEY, []);
  const list = Array.isArray(stored) ? stored.filter((c) => c?.lesson?.id) : [];
  return unsaved ? [unsaved, ...list.filter((c) => c.lesson.id !== unsaved!.lesson.id)] : list;
}

export const getClassLesson = (id: string): ClassLesson | null => getClassLessons().find((c) => c.lesson.id === id) ?? null;

export function saveClassLesson(entry: ClassLesson) {
  const list = [entry, ...getClassLessons().filter((c) => c.lesson.id !== entry.lesson.id)].slice(0, CLASS_LESSONS_MAX);
  while (list.length && !write(CLASS_LESSONS_KEY, list)) list.pop();
  unsaved = list.length ? null : entry;
}

export function removeClassLesson(id: string) {
  const list = getClassLessons().filter((c) => c.lesson.id !== id);
  unsaved = null;
  write(CLASS_LESSONS_KEY, list);
}

/** The version a student opens: the one their class was sent, else the one in the library. */
export const studentLesson = (id: string): AppLesson | null => getClassLesson(id)?.lesson ?? getLesson(id);

export async function resetToDefaults(): Promise<void> {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(SEEN_KEY);
  await initStorage();
}

/** Where the lesson page's player was left, per lesson (resume on next visit). */
export type LessonProgress = { progress: number; chapter: number };
export const getLessonProgress = (lessonId: string) => read<LessonProgress>(`history_lesson_progress_${lessonId}`, { progress: 0, chapter: 0 });
export const saveLessonProgress = (lessonId: string, value: LessonProgress): void => void write(`history_lesson_progress_${lessonId}`, value);

// The lesson this device opened last: the dashboards offer it as "Học tiếp" / "Tiết tiếp theo".
const LAST_LESSON_KEY = 'history_last_lesson';
export const rememberLastLesson = (lessonId: string): void => void write(LAST_LESSON_KEY, lessonId);
export const getLastLessonId = () => read<string | null>(LAST_LESSON_KEY, null);

/** Questions the teacher already asked in a warm-up (`warm-up.ts`), so the next lesson brings other ones. */
const WARM_UP_KEY = 'history_warm_up_uses';
export const getWarmUpUses = (): WarmUpUses => {
  const uses = read<WarmUpUses | null>(WARM_UP_KEY, null);
  return uses && typeof uses === 'object' && !Array.isArray(uses) ? uses : {};
};
export const saveWarmUpUses = (uses: WarmUpUses): void => void write(WARM_UP_KEY, uses);

export type StudentRun = SimulationResult & { timestamp: string };

export function saveStudentRun(lessonId: string, run: SimulationResult) {
  const runs = read<Record<string, StudentRun>>(RUNS_KEY, {});
  runs[lessonId] = { ...run, timestamp: new Date().toISOString() };
  write(RUNS_KEY, runs);
}

export function getStudentRun(lessonId: string): StudentRun | null {
  return read<Record<string, StudentRun>>(RUNS_KEY, {})[lessonId] ?? null;
}

/**
 * Multiple-choice answers this device gave (question id -> option id), no names. A lesson without
 * a simulation asks them in stage 3 and shows them again in the opinion summary. Class-wide counts
 * come from the class session (the teacher's screen), never from this device.
 */
export type QuizAnswers = Record<string, string>;
const QUIZ_KEY = 'history_sim_quiz_answers';

export function saveQuizAnswer(lessonId: string, questionId: string, optionId: string) {
  if (!lessonId || !questionId || !optionId) return;
  const all = read<Record<string, QuizAnswers>>(QUIZ_KEY, {});
  all[lessonId] = { ...getQuizAnswers(lessonId), [questionId]: optionId };
  write(QUIZ_KEY, all);
}

/** Also reads the first format ({ mine, tally }) that an earlier build stored. */
export function getQuizAnswers(lessonId: string): QuizAnswers {
  const stored = read<Record<string, any>>(QUIZ_KEY, {})[lessonId];
  const map = stored && typeof stored.mine === 'object' && stored.mine ? stored.mine : stored;
  return map && typeof map === 'object' ? { ...map } : {};
}

/** What a student sends to the class: the answers to this lesson's multiple-choice questions (the API takes at most 10). */
export function quizChoicesPayload(lesson: Pick<Lesson, 'questions'>, answers: QuizAnswers): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of lesson.questions) {
    if (Object.keys(out).length >= 10) break;
    if (q.type !== 'multiple_choice' || !q.options?.length) continue;
    const picked = answers[q.id];
    if (picked && q.options.some((o) => o.id === picked)) out[q.id] = picked;
  }
  return out;
}
