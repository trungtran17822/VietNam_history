/**
 * Zero-PII Offline-First Store for Student Study Hub (IndexedDB + localStorage + in-memory fallback).
 * Hard-locks the 5-exam creation quota (`MAX_STUDENT_EXAMS = 5`) at the storage boundary,
 * while supporting unlimited retakes (`attempts[]`) for score progression charts.
 */
import type {
  ExamGoalConfig,
  FourAxisCompetency,
  GeneratedStudentExam,
  RetentionState,
  StudentExamMilestone,
  StudentExamQuestion,
  SubjectFilter
} from '@packages/adaptive-engine/index';
import {
  createDefaultRetentionState,
  updateRetentionStreakWithShield
} from '@packages/adaptive-engine/index';

export const MAX_STUDENT_EXAMS = 5;
export const STUDY_HUB_RECORD_ID = 'student_study_hub_v1';
const STUDY_HUB_LS_KEY = 'cham_su_study_hub_v1';

export interface StudentExamAttemptRecord {
  attemptNumber: number;
  mode: 'full' | 'wrong_only';
  score: number; // 0..10
  correctCount: number;
  totalCount: number;
  durationSec: number;
  axisScores: FourAxisCompetency;
  wrongQuestionIds: string[];
  mcAnswers: Record<string, string>;
  shortAnswers: Record<string, string>;
  shortAnswerScores: Record<string, number>;
  submittedAt: string;
}

export interface SavedStudentExamEnvelope {
  id: string;
  title: string;
  milestone: StudentExamMilestone;
  subjectFilter: SubjectFilter;
  lessonIds: string[];
  durationMinutes: number;
  createdAt: string;
  questions: StudentExamQuestion[];
  attempts: StudentExamAttemptRecord[];
}

export interface StudentStudyHubState {
  id: string;
  schemaVersion: 1;
  savedExams: SavedStudentExamEnvelope[];
  totalExamsCreatedCount: number;
  retention: RetentionState;
  examGoal: ExamGoalConfig | null;
  updatedAt: string;
}

export type CreateStudentExamResult =
  | { ok: true; exam: SavedStudentExamEnvelope; state: StudentStudyHubState }
  | { ok: false; errorCode: 'EXAM_QUOTA_REACHED'; message: string; state: StudentStudyHubState };

export interface StudyHubStorageAdapter {
  read: () => Promise<StudentStudyHubState | null>;
  write: (state: StudentStudyHubState) => Promise<void>;
}

let inMemoryFallback: StudentStudyHubState | null = null;

export function createEmptyStudyHubState(now: Date = new Date()): StudentStudyHubState {
  return {
    id: STUDY_HUB_RECORD_ID,
    schemaVersion: 1,
    savedExams: [],
    totalExamsCreatedCount: 0,
    retention: createDefaultRetentionState(now),
    examGoal: null,
    updatedAt: now.toISOString()
  };
}

function sanitizeStudyHubState(raw: unknown, now: Date = new Date()): StudentStudyHubState {
  if (!raw || typeof raw !== 'object') return createEmptyStudyHubState(now);
  const obj = raw as Partial<StudentStudyHubState>;
  const savedExams = Array.isArray(obj.savedExams) ? obj.savedExams.slice(0, MAX_STUDENT_EXAMS) : [];
  const totalCreated = Math.max(
    savedExams.length,
    typeof obj.totalExamsCreatedCount === 'number' && Number.isFinite(obj.totalExamsCreatedCount)
      ? Math.min(MAX_STUDENT_EXAMS, Math.max(0, Math.floor(obj.totalExamsCreatedCount)))
      : savedExams.length
  );
  const defRet = createDefaultRetentionState(now);
  const retention: RetentionState = obj.retention
    ? {
        streakDays: Number(obj.retention.streakDays ?? 0),
        longestStreak: Number(obj.retention.longestStreak ?? 0),
        lastActiveDate: obj.retention.lastActiveDate ?? null,
        freezeShieldWeek: obj.retention.freezeShieldWeek ?? defRet.freezeShieldWeek,
        freezeShieldAvailable: Boolean(obj.retention.freezeShieldAvailable ?? true),
        shieldsUsedCount: Number(obj.retention.shieldsUsedCount ?? 0),
        badges: Array.isArray(obj.retention.badges) ? obj.retention.badges.filter((b) => typeof b === 'string') : []
      }
    : defRet;

  return {
    id: STUDY_HUB_RECORD_ID,
    schemaVersion: 1,
    savedExams,
    totalExamsCreatedCount: totalCreated,
    retention,
    examGoal:
      obj.examGoal && typeof obj.examGoal.title === 'string' && typeof obj.examGoal.targetDate === 'string'
        ? obj.examGoal
        : null,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now.toISOString()
  };
}

function readLocalFallback(now: Date = new Date()): StudentStudyHubState | null {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STUDY_HUB_LS_KEY);
      if (raw) return sanitizeStudyHubState(JSON.parse(raw), now);
    } catch {
      // Incognito or restricted storage -> fall back to inMemoryFallback
    }
  }
  return inMemoryFallback ? sanitizeStudyHubState(inMemoryFallback, now) : null;
}

function writeLocalFallback(state: StudentStudyHubState): void {
  inMemoryFallback = state;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STUDY_HUB_LS_KEY, JSON.stringify(state));
    } catch {
      // Quota or private mode: keep working cleanly in memory
    }
  }
}

export async function loadStudyHubStateWithAdapter(
  adapter: StudyHubStorageAdapter,
  now: Date = new Date()
): Promise<StudentStudyHubState> {
  try {
    const fromIdb = await adapter.read();
    if (fromIdb) {
      const clean = sanitizeStudyHubState(fromIdb, now);
      inMemoryFallback = clean;
      return clean;
    }
  } catch {
    // Fallback below
  }
  return readLocalFallback(now) ?? createEmptyStudyHubState(now);
}

export async function saveStudyHubStateWithAdapter(
  adapter: StudyHubStorageAdapter,
  state: StudentStudyHubState
): Promise<StudentStudyHubState> {
  const clean = sanitizeStudyHubState(state);
  writeLocalFallback(clean);
  try {
    await adapter.write(clean);
  } catch {
    // Already persisted in fallback
  }
  return clean;
}

export async function createAndSaveStudentExamWithAdapter(
  adapter: StudyHubStorageAdapter,
  generated: GeneratedStudentExam,
  now: Date = new Date()
): Promise<CreateStudentExamResult> {
  const current = await loadStudyHubStateWithAdapter(adapter, now);

  if (
    current.savedExams.length >= MAX_STUDENT_EXAMS ||
    current.totalExamsCreatedCount >= MAX_STUDENT_EXAMS
  ) {
    return {
      ok: false,
      errorCode: 'EXAM_QUOTA_REACHED',
      message: `Bạn đã mở đủ ${MAX_STUDENT_EXAMS}/${MAX_STUDENT_EXAMS} phong bì đề mẫu. Hãy thi lại hoặc chữa câu sai trên 5 phong bì hiện có!`,
      state: current
    };
  }

  const envelope: SavedStudentExamEnvelope = {
    id: generated.id,
    title: generated.title,
    milestone: generated.milestone,
    subjectFilter: generated.subjectFilter,
    lessonIds: generated.lessonIds,
    durationMinutes: generated.durationMinutes,
    createdAt: generated.createdAt || now.toISOString(),
    questions: generated.questions,
    attempts: []
  };

  const streakRes = updateRetentionStreakWithShield(current.retention, now);
  const badges = new Set(streakRes.state.badges);
  badges.add('first_envelope');

  const nextState: StudentStudyHubState = {
    ...current,
    savedExams: [envelope, ...current.savedExams],
    totalExamsCreatedCount: Math.min(MAX_STUDENT_EXAMS, current.totalExamsCreatedCount + 1),
    retention: {
      ...streakRes.state,
      badges: Array.from(badges)
    },
    updatedAt: now.toISOString()
  };

  const saved = await saveStudyHubStateWithAdapter(adapter, nextState);
  return { ok: true, exam: envelope, state: saved };
}

export interface RecordStudentExamAttemptInput {
  mode: 'full' | 'wrong_only';
  score: number;
  correctCount: number;
  totalCount: number;
  durationSec: number;
  axisScores: FourAxisCompetency;
  wrongQuestionIds: string[];
  mcAnswers: Record<string, string>;
  shortAnswers: Record<string, string>;
  shortAnswerScores: Record<string, number>;
  answeredSovereigntyCorrectly?: boolean;
}

export async function recordStudentExamAttemptWithAdapter(
  adapter: StudyHubStorageAdapter,
  examId: string,
  input: RecordStudentExamAttemptInput,
  now: Date = new Date()
): Promise<StudentStudyHubState> {
  const current = await loadStudyHubStateWithAdapter(adapter, now);
  const streakRes = updateRetentionStreakWithShield(current.retention, now);
  const badges = new Set(streakRes.state.badges);

  let improvedOnRetake = false;
  const nextExams = current.savedExams.map((exam) => {
    if (exam.id !== examId) return exam;
    const prevBest = exam.attempts.reduce((best, a) => Math.max(best, a.score), -1);
    if (exam.attempts.length > 0 && input.score > prevBest) {
      improvedOnRetake = true;
    }
    const nextAttempt: StudentExamAttemptRecord = {
      attemptNumber: exam.attempts.length + 1,
      mode: input.mode,
      score: Math.round(input.score * 10) / 10,
      correctCount: input.correctCount,
      totalCount: Math.max(1, input.totalCount),
      durationSec: Math.max(0, Math.round(input.durationSec)),
      axisScores: input.axisScores,
      wrongQuestionIds: [...new Set(input.wrongQuestionIds)],
      mcAnswers: { ...input.mcAnswers },
      shortAnswers: { ...input.shortAnswers },
      shortAnswerScores: { ...input.shortAnswerScores },
      submittedAt: now.toISOString()
    };
    return {
      ...exam,
      attempts: [...exam.attempts, nextAttempt]
    };
  });

  if (input.score >= 8) badges.add('score_8_plus');
  if (improvedOnRetake) badges.add('full_retake_gain');
  if (input.answeredSovereigntyCorrectly) badges.add('sovereignty_guardian');

  const nextState: StudentStudyHubState = {
    ...current,
    savedExams: nextExams,
    retention: {
      ...streakRes.state,
      badges: Array.from(badges)
    },
    updatedAt: now.toISOString()
  };

  return saveStudyHubStateWithAdapter(adapter, nextState);
}

export async function recordStudyHubActivityWithAdapter(
  adapter: StudyHubStorageAdapter,
  now: Date = new Date()
): Promise<{ state: StudentStudyHubState; shieldConsumed: boolean }> {
  const current = await loadStudyHubStateWithAdapter(adapter, now);
  const { state: nextRet, shieldConsumed } = updateRetentionStreakWithShield(current.retention, now);
  const saved = await saveStudyHubStateWithAdapter(adapter, {
    ...current,
    retention: nextRet,
    updatedAt: now.toISOString()
  });
  return { state: saved, shieldConsumed };
}

export async function saveStudyHubExamGoalWithAdapter(
  adapter: StudyHubStorageAdapter,
  goal: ExamGoalConfig | null,
  now: Date = new Date()
): Promise<StudentStudyHubState> {
  const current = await loadStudyHubStateWithAdapter(adapter, now);
  return saveStudyHubStateWithAdapter(adapter, {
    ...current,
    examGoal: goal,
    updatedAt: now.toISOString()
  });
}

export function resetInMemoryStudyHubCache(): void {
  inMemoryFallback = null;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(STUDY_HUB_LS_KEY);
    } catch {
      // ignore
    }
  }
}
