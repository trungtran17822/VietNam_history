import {
  MAX_SAVED_EXAMS,
  PracticeStorageStateSchema,
  type LessonSummary,
  type MilestoneTag,
  type PracticeQuestion,
  type PracticeStorageState,
  type SavedExamSlot
} from '@schemas/index';
import { evaluateUnlockedBadges, resolveRankProgress, updateDailyStreak } from './gamification';
import type { DifficultyMix } from './examGenerator';

export const PRACTICE_STORAGE_KEY = 'cham_su_practice_state_v1';
export type SummaryCardKey = 'context' | 'events' | 'significance';

const ALL_CARDS: readonly SummaryCardKey[] = ['context', 'events', 'significance'] as const;

export function createDefaultPracticeState(): PracticeStorageState {
  return {
    schemaVersion: 1,
    readLessons: {},
    savedExams: [],
    mistakeBank: {},
    engagement: {
      streak: {
        current: 0,
        longest: 0,
        lastActiveDate: null
      },
      xp: 0,
      rankId: 'tap_su',
      unlockedBadges: []
    }
  };
}

export function loadPracticeState(): PracticeStorageState {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return createDefaultPracticeState();
  }
  try {
    const raw = window.localStorage.getItem(PRACTICE_STORAGE_KEY);
    if (!raw) return createDefaultPracticeState();
    const parsed = PracticeStorageStateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : createDefaultPracticeState();
  } catch {
    return createDefaultPracticeState();
  }
}

export function savePracticeState(state: PracticeStorageState): PracticeStorageState {
  const validated = PracticeStorageStateSchema.safeParse(state);
  const safeState = validated.success ? validated.data : createDefaultPracticeState();
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      window.localStorage.setItem(PRACTICE_STORAGE_KEY, JSON.stringify(safeState));
    } catch {
      // Storage quota full or private browsing restriction: keep working in memory.
    }
  }
  return safeState;
}

function finalizeEngagement(
  state: PracticeStorageState,
  summaries: readonly LessonSummary[],
  xpDelta: number,
  recordActivity: boolean,
  now: Date
): PracticeStorageState {
  const nextXp = Math.max(0, state.engagement.xp + xpDelta);
  const nextStreak = recordActivity
    ? updateDailyStreak(state.engagement.streak, now)
    : state.engagement.streak;
  const rank = resolveRankProgress(nextXp).current.id;

  const intermediate: PracticeStorageState = {
    ...state,
    engagement: {
      ...state.engagement,
      streak: nextStreak,
      xp: nextXp,
      rankId: rank
    }
  };

  const unlockedBadges = evaluateUnlockedBadges(intermediate, summaries);
  return {
    ...intermediate,
    engagement: {
      ...intermediate.engagement,
      unlockedBadges
    }
  };
}

/**
 * Toggle whether a student has mastered a specific knowledge card (`context` | `events` | `significance`).
 * Automatically marks the lesson as read once all 3 cards are checked.
 */
export function toggleSummaryCardChecked(
  state: PracticeStorageState,
  lessonId: string,
  cardKey: SummaryCardKey,
  summaries: readonly LessonSummary[],
  now: Date = new Date()
): PracticeStorageState {
  const prev = state.readLessons[lessonId] ?? { isRead: false, checkedCards: [] };
  const set = new Set<SummaryCardKey>(prev.checkedCards);
  const wasChecked = set.has(cardKey);

  if (wasChecked) {
    set.delete(cardKey);
  } else {
    set.add(cardKey);
  }

  const nextChecked = ALL_CARDS.filter((k) => set.has(k));
  const nowCompleted = nextChecked.length === 3;
  const becameReadForFirstTime = nowCompleted && !prev.readAt;
  const xpDelta = !wasChecked ? (becameReadForFirstTime ? 20 : 5) : 0;

  const nextState: PracticeStorageState = {
    ...state,
    readLessons: {
      ...state.readLessons,
      [lessonId]: {
        isRead: nowCompleted,
        readAt: nowCompleted ? (prev.readAt ?? now.toISOString()) : prev.readAt,
        checkedCards: nextChecked
      }
    }
  };

  return finalizeEngagement(nextState, summaries, xpDelta, !wasChecked, now);
}

/**
 * Explicitly mark a lesson as read (checks all 3 cards) or unread (clears checked cards).
 */
export function toggleLessonReadStatus(
  state: PracticeStorageState,
  lessonId: string,
  summaries: readonly LessonSummary[],
  now: Date = new Date()
): PracticeStorageState {
  const prev = state.readLessons[lessonId];
  const nextIsRead = !prev?.isRead;
  const firstCompletion = nextIsRead && !prev?.readAt;
  const xpDelta = firstCompletion ? 25 : 0;

  const nextState: PracticeStorageState = {
    ...state,
    readLessons: {
      ...state.readLessons,
      [lessonId]: nextIsRead
        ? {
            isRead: true,
            readAt: prev?.readAt ?? now.toISOString(),
            checkedCards: [...ALL_CARDS]
          }
        : {
            isRead: false,
            readAt: prev?.readAt,
            checkedCards: []
          }
    }
  };

  return finalizeEngagement(nextState, summaries, xpDelta, nextIsRead, now);
}

export interface CreateExamSlotInput {
  name: string;
  milestoneTag: MilestoneTag;
  durationSec: number;
  difficultyMix: DifficultyMix;
  scopeLessonIds: string[];
  questionIds: string[];
}

export function createSavedExamSlot(
  state: PracticeStorageState,
  input: CreateExamSlotInput,
  now: Date = new Date()
): { state: PracticeStorageState; slot: SavedExamSlot | null; error?: string } {
  if (state.savedExams.length >= MAX_SAVED_EXAMS) {
    return {
      state,
      slot: null,
      error: `Đã đạt giới hạn tối đa ${MAX_SAVED_EXAMS}/${MAX_SAVED_EXAMS} bộ đề lưu trữ. Hãy xoá bớt một bộ đề cũ trước khi lưu đề mới.`
    };
  }
  if (input.questionIds.length === 0) {
    return {
      state,
      slot: null,
      error: 'Không có câu hỏi phù hợp trong phạm vi bài học đã chọn.'
    };
  }

  const slot: SavedExamSlot = {
    id: `exam-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim() || 'Bộ đề luyện tập',
    milestoneTag: input.milestoneTag,
    durationSec: Math.max(60, Math.round(input.durationSec)),
    difficultyMix: input.difficultyMix,
    scopeLessonIds: [...new Set(input.scopeLessonIds)],
    questionIds: [...new Set(input.questionIds)].slice(0, 30),
    createdAt: now.toISOString(),
    attemptsCount: 0,
    bestScore: null,
    bestCorrect: null,
    lastAttempt: null
  };

  return {
    state: {
      ...state,
      savedExams: [slot, ...state.savedExams]
    },
    slot
  };
}

export function deleteSavedExamSlot(
  state: PracticeStorageState,
  examId: string
): PracticeStorageState {
  return {
    ...state,
    savedExams: state.savedExams.filter((exam) => exam.id !== examId)
  };
}

export interface RecordAttemptInput {
  examId: string | null; // null for temporary exam or mistake-review session
  questions: readonly PracticeQuestion[];
  answers: Record<string, string>;
  durationUsedSec: number;
  isMistakeReview?: boolean;
}

export interface RecordAttemptOutcome {
  state: PracticeStorageState;
  score: number;
  correctCount: number;
  totalCount: number;
  isNewRecord: boolean;
  xpEarned: number;
  newlyUnlockedBadges: string[];
  resolvedMistakeIds: string[];
}

/**
 * Persist a submitted exam or mistake-review attempt:
 * - Updates SavedExamSlot (`bestScore`, `bestCorrect`, `attemptsCount`, `lastAttempt`) when `examId` matches.
 * - Updates `mistakeBank`: wrong answers are added/incremented (`resolved = false`);
 *   correct answers on previously missed questions increment `consecutiveCorrect` and resolve at >= 2
 *   (or immediately on 1 correct answer inside dedicated Mistake Review mode when already at 1).
 * - Awards XP, updates daily streak, recalculates rank & unlocked badges.
 */
export function recordExamAttempt(
  state: PracticeStorageState,
  input: RecordAttemptInput,
  summaries: readonly LessonSummary[],
  now: Date = new Date()
): RecordAttemptOutcome {
  const totalCount = Math.max(1, input.questions.length);
  let correctCount = 0;
  const nextMistakes = { ...state.mistakeBank };
  const resolvedMistakeIds: string[] = [];
  const isoNow = now.toISOString();

  for (const q of input.questions) {
    const chosen = input.answers[q.id];
    const isCorrect = chosen === q.correctOptionId;
    if (isCorrect) {
      correctCount++;
      const existing = nextMistakes[q.id];
      if (existing && !existing.resolved) {
        const nextConsecutive = existing.consecutiveCorrect + 1;
        const resolved = nextConsecutive >= 2;
        nextMistakes[q.id] = {
          ...existing,
          consecutiveCorrect: nextConsecutive,
          resolved
        };
        if (resolved) resolvedMistakeIds.push(q.id);
      }
    } else {
      const existing = nextMistakes[q.id];
      nextMistakes[q.id] = {
        questionId: q.id,
        lessonId: q.lessonId,
        wrongCount: (existing?.wrongCount ?? 0) + 1,
        consecutiveCorrect: 0,
        lastWrongAt: isoNow,
        lastChosenOptionId: chosen || 'unanswered',
        resolved: false
      };
    }
  }

  const score = Math.round(((correctCount / totalCount) * 10) * 10) / 10;
  let isNewRecord = false;

  const nextSavedExams = state.savedExams.map((exam) => {
    if (exam.id !== input.examId) return exam;
    const prevBest = exam.bestScore;
    if (prevBest === null || score > prevBest) {
      isNewRecord = prevBest !== null;
    }
    const bestScore = prevBest === null ? score : Math.max(prevBest, score);
    const bestCorrect = exam.bestCorrect === null ? correctCount : Math.max(exam.bestCorrect, correctCount);

    return {
      ...exam,
      attemptsCount: exam.attemptsCount + 1,
      bestScore,
      bestCorrect,
      lastAttempt: {
        submittedAt: isoNow,
        score,
        correctCount,
        totalCount,
        durationUsedSec: Math.max(0, Math.round(input.durationUsedSec)),
        answers: { ...input.answers }
      }
    };
  });

  const xpEarned = Math.max(10, correctCount * 5 + (score >= 10 ? 25 : score >= 8 ? 10 : 0));
  const prevBadges = new Set(state.engagement.unlockedBadges);

  const nextState = finalizeEngagement(
    {
      ...state,
      savedExams: nextSavedExams,
      mistakeBank: nextMistakes
    },
    summaries,
    xpEarned,
    true,
    now
  );

  const newlyUnlockedBadges = nextState.engagement.unlockedBadges.filter((id) => !prevBadges.has(id));

  return {
    state: nextState,
    score,
    correctCount,
    totalCount,
    isNewRecord,
    xpEarned,
    newlyUnlockedBadges,
    resolvedMistakeIds
  };
}

/** Manually clear a resolved mistake entry from the mistake vault. */
export function removeResolvedMistake(
  state: PracticeStorageState,
  questionId: string
): PracticeStorageState {
  const next = { ...state.mistakeBank };
  delete next[questionId];
  return {
    ...state,
    mistakeBank: next
  };
}
