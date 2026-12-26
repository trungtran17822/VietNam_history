/**
 * 100% Client-Side FSRS Adaptive Review Engine & Zero-PII Weakness Aggregator.
 * The scheduler is FSRS-5 with its published default weights
 * (https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm):
 *   - `stability` (days until retrievability drops to 90%)
 *   - `difficulty` (1..10)
 *   - `retrievability` (0..1, R(t, S) = (1 + 19/81 * t / S)^-0.5)
 *   - `nextReviewAt` / `dueAt` & `lapses`
 * Design and the options we rejected: docs/design/ADAPTIVE_LEARNING.md.
 */
import type {
  ClassAttemptTelemetry,
  CompiledAtlas,
  CompiledLesson,
  GraphDeepLink,
  KnowledgeGraph
} from '@schemas/index';
import { buildGeographyQuestionsFromAtlas } from './geographyQuestions';
import { seedFrom, seededShuffle } from './shuffle';

export { buildGeographyQuestionsFromAtlas, type GeographyQuestionSeed } from './geographyQuestions';
export {
  generateExamVariants,
  type ExamSubjectFilter,
  type GenerateExamParams,
  type GeneratedExamQuestion,
  type GeneratedExamVariant
} from './examGenerator';
export {
  STUDENT_EXAM_PRESETS,
  generateStudentPracticeExam,
  type CompetencyAxis,
  type GenerateStudentExamParams,
  type GeneratedStudentExam,
  type StudentExamMilestone,
  type StudentExamOption,
  type StudentExamPreset,
  type StudentExamQuestion
} from './studentExamGenerator';
export {
  STUDY_HUB_BADGES,
  buildDailyFiveMinMission,
  buildLessonCheatSheet,
  buildMasteryHeatmap,
  buildStudyFlashcards,
  buildTrapRadarCards,
  computeFourAxisCompetency,
  createDefaultRetentionState,
  toIsoWeekKey,
  toLocalDateString,
  updateRetentionStreakWithShield,
  type CheatSheetRow,
  type DailyMissionPlan,
  type ExamGoalConfig,
  type FourAxisCompetency,
  type LessonHeatmapCell,
  type RetentionState,
  type StudyFlashcard,
  type StudyHubBadgeDef,
  type TrapComparisonCard
} from './studyHub';

export type FsrsRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy
export type SubjectFilter = 'all' | 'history' | 'geography';

export interface QuickReviewSessionOptions {
  subject?: SubjectFilter;
  atlas?: CompiledAtlas | null;
  /** Lessons the student has met, the current one first. New history questions come only from these; absent = any lesson. */
  studiedLessonIds?: readonly string[];
}

/** Why a question is in the session: `due` for review, `new` from a studied lesson, `ahead` of its date. */
export type ReviewReason = 'due' | 'new' | 'ahead';

export interface FsrsReviewState {
  nodeId: string;
  stability: number;
  difficulty: number;
  retrievability: number;
  nextReviewAt: string;
  dueAt: string;
  lapses: number;
  reps: number;
  lastReviewedAt: string;
}

export interface ReviewProgressInput {
  fsrsCards: Record<string, Partial<FsrsReviewState>>;
}

export interface QuickReviewOption {
  id: string;
  text: string;
  isCorrect: boolean;
  explanation: string;
}

export interface QuickReviewQuestion {
  nodeId: string;
  lessonId: string;
  lessonTitle: string;
  subject: 'history' | 'geography';
  prompt: string;
  bloomLevel: 'remember' | 'understand' | 'apply';
  options: QuickReviewOption[];
  deepLink: GraphDeepLink;
  atlasLink?: GraphDeepLink;
  retrievability: number;
  lapses: number;
  reason: ReviewReason;
}

export interface ClassWeaknessItem {
  nodeId: string;
  totalAttempts: number;
  wrongCount: number;
  errorRate: number;
  avgLatencyMs: number;
  uniqueStudents: number;
}

export interface ClassWeaknessSummary {
  classCode: string;
  zeroPii: true;
  totalAttempts: number;
  uniqueAnonymousStudents: number;
  topWeaknesses: ClassWeaknessItem[];
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** FSRS-5 default weights w0..w18 (w17, w18 are the same-day term, which we leave out: see `reviewCard`). */
const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605,
  2.2698, 0.2315, 2.9898, 0.51655, 0.6621
] as const;
const FORGETTING_FACTOR = 19 / 81;
const MAX_STABILITY_DAYS = 365;
/** The shortest interval, about 10 hours: a question missed twice in a row waits for the next study day, not for tonight. */
const MIN_STABILITY_DAYS = W[0];

/**
 * A question counts as held in long-term memory from this stability on. One right answer gives about 3 days,
 * so a student only gets here by recalling it again on a later day.
 */
export const FIRM_STABILITY_DAYS = 7;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The FSRS node of a lesson question: shared by the review page and the lesson's own questions. */
export function checkpointNodeId(lessonId: string, checkpointId: string): string {
  return `${lessonId}:${checkpointId}`;
}

export function createInitialCard(nodeId: string, now: Date = new Date()): FsrsReviewState {
  const iso = now.toISOString();
  return {
    nodeId,
    stability: 0.5,
    difficulty: 5.0,
    retrievability: 0.0,
    nextReviewAt: iso,
    dueAt: iso,
    lapses: 0,
    reps: 0,
    lastReviewedAt: iso
  };
}

export function computeRetrievability(
  state: Pick<FsrsReviewState, 'stability' | 'lastReviewedAt' | 'reps'>,
  now: Date = new Date()
): number {
  if (state.reps <= 0 || state.stability <= 0) return 0;
  const elapsedDays = Math.max(0, (now.getTime() - Date.parse(state.lastReviewedAt)) / MS_PER_DAY);
  const r = Math.pow(1 + (FORGETTING_FACTOR * elapsedDays) / Math.max(0.1, state.stability), -0.5);
  return Number(clamp(r, 0, 1).toFixed(4));
}

const initialDifficulty = (rating: FsrsRating) => clamp(W[4] - Math.exp(W[5] * (rating - 1)) + 1, 1, 10);

/**
 * FSRS-5 transition for a card given rating (1=Again, 2=Hard, 3=Good, 4=Easy).
 * No same-day bonus (w17, w18): the gain after a right answer grows with how much was forgotten (1 - R), so
 * answering the same question again minutes later leaves the schedule almost where it was.
 */
export function reviewCard(
  state: Partial<FsrsReviewState> & { nodeId: string },
  rating: FsrsRating,
  now: Date = new Date()
): FsrsReviewState {
  const base = { ...createInitialCard(state.nodeId, now), ...state };
  const first = base.reps <= 0;

  let stability: number;
  let difficulty: number;
  if (first) {
    stability = W[rating - 1];
    difficulty = initialDifficulty(rating);
  } else {
    const r = computeRetrievability(base, now);
    const s = clamp(base.stability, MIN_STABILITY_DAYS, MAX_STABILITY_DAYS);
    const d = clamp(base.difficulty, 1, 10);
    if (rating === 1) {
      const forgotten = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r));
      stability = Math.min(s, forgotten);
    } else {
      const bonus = rating === 2 ? W[15] : rating === 4 ? W[16] : 1;
      stability = s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * bonus);
    }
    const damped = d - (W[6] * (rating - 3) * (10 - d)) / 9;
    difficulty = W[7] * initialDifficulty(4) + (1 - W[7]) * damped;
  }
  stability = Number(clamp(stability, MIN_STABILITY_DAYS, MAX_STABILITY_DAYS).toFixed(2));

  // Asked again when recall is expected to have dropped to 90%, which is `stability` days by definition.
  const dueAt = new Date(now.getTime() + stability * MS_PER_DAY).toISOString();
  return {
    nodeId: base.nodeId,
    stability,
    difficulty: Number(clamp(difficulty, 1, 10).toFixed(2)),
    retrievability: 1,
    nextReviewAt: dueAt,
    dueAt,
    lapses: base.lapses + (rating === 1 ? 1 : 0),
    reps: base.reps + 1,
    lastReviewedAt: now.toISOString()
  };
}

/** A question reviewed this recently is not brought back early: the student still has the answer in mind. */
const AHEAD_COOLDOWN_MS = MS_PER_DAY / 2;
const MAX_PER_LESSON = 2;

/**
 * Build a review session of up to `limit` questions, in strict order of use to the student:
 *   1. due questions, the most forgotten first;
 *   2. new questions from the lessons they have studied (one Atlas question at most when both subjects are on);
 *   3. questions ahead of their date, unless answered in the last 12 hours.
 * Within each group at most two per lesson while others are available, so topics are interleaved.
 * Returns fewer than `limit`, or none, when nothing is worth asking today.
 */
export function generateQuickReviewSession(
  progress: ReviewProgressInput | Record<string, Partial<FsrsReviewState>>,
  graph: KnowledgeGraph,
  limit = 5,
  lessons: CompiledLesson[] = [],
  now: Date = new Date(),
  options?: QuickReviewSessionOptions
): QuickReviewQuestion[] {
  const subject: SubjectFilter = options?.subject ?? 'all';
  const cards: Record<string, Partial<FsrsReviewState>> =
    'fsrsCards' in progress && progress.fsrsCards
      ? (progress as ReviewProgressInput).fsrsCards
      : (progress as Record<string, Partial<FsrsReviewState>>);

  // Map lessonId -> optional related atlas location node from the Knowledge Graph
  const atlasByLesson = new Map<string, GraphDeepLink>();
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const edge of graph.edges) {
    const src = nodeById.get(edge.source);
    const tgt = nodeById.get(edge.target);
    if (src?.deepLink.targetType === 'lesson' && tgt?.deepLink.targetType === 'atlas') {
      atlasByLesson.set(src.deepLink.id, tgt.deepLink);
    }
  }

  const due: QuickReviewQuestion[] = [];
  const ahead: QuickReviewQuestion[] = [];
  const freshHistory: QuickReviewQuestion[] = [];
  const freshGeography: QuickReviewQuestion[] = [];

  const consider = (
    seed: Omit<QuickReviewQuestion, 'retrievability' | 'lapses' | 'reason'>,
    fresh: QuickReviewQuestion[] | null
  ) => {
    const card = cards[seed.nodeId];
    const reps = card?.reps ?? 0;
    const lastReviewedAt = card?.lastReviewedAt ?? now.toISOString();
    const retrievability = computeRetrievability({ stability: card?.stability ?? 0.5, lastReviewedAt, reps }, now);
    const question = (reason: ReviewReason): QuickReviewQuestion => ({
      ...seed,
      // A new order each time, so the student recalls the answer and not its position.
      options: seededShuffle(seed.options, seedFrom(`${seed.nodeId}#${reps}`)),
      retrievability,
      lapses: card?.lapses ?? 0,
      reason
    });
    if (reps <= 0) fresh?.push(question('new'));
    else if (Date.parse(card?.dueAt ?? card?.nextReviewAt ?? lastReviewedAt) <= now.getTime()) due.push(question('due'));
    else if (now.getTime() - Date.parse(lastReviewedAt) >= AHEAD_COOLDOWN_MS) ahead.push(question('ahead'));
  };

  if (subject !== 'geography') {
    const studied = options?.studiedLessonIds;
    const rank = new Map((studied ?? lessons.map((l) => l.id)).map((id, i) => [id, i]));
    const ordered = [...lessons].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0);
    for (const lesson of ordered) {
      for (const cp of lesson.checkpoints ?? []) {
        if (cp.type !== 'multiple_choice' || !cp.options || cp.options.length < 2) continue;
        const sceneId = cp.sectionId || (lesson.runtimeV2?.sections as Array<{ id?: string }> | undefined)?.[0]?.id;
        consider(
          {
            nodeId: checkpointNodeId(lesson.id, cp.id),
            lessonId: lesson.id,
            lessonTitle: lesson.title,
            subject: 'history',
            prompt: cp.prompt,
            bloomLevel: cp.bloomLevel,
            options: cp.options,
            deepLink: { targetType: 'lesson', id: lesson.id, ...(sceneId ? { sceneId } : {}) },
            atlasLink: atlasByLesson.get(lesson.id)
          },
          rank.has(lesson.id) ? freshHistory : null
        );
      }
    }
  }
  if (subject !== 'history' && options?.atlas) {
    for (const seed of buildGeographyQuestionsFromAtlas(options.atlas)) consider(seed, freshGeography);
    // Hoàng Sa and Trường Sa lead the Atlas questions.
    freshGeography.sort((a, b) => Number(b.nodeId.includes('sovereignty')) - Number(a.nodeId.includes('sovereignty')));
  }

  const byForgotten = (a: QuickReviewQuestion, b: QuickReviewQuestion) =>
    a.retrievability - b.retrievability || a.nodeId.localeCompare(b.nodeId);
  due.sort(byForgotten);
  ahead.sort(byForgotten);

  const session: QuickReviewQuestion[] = [];
  const perLesson = new Map<string, number>();
  const take = (pool: readonly QuickReviewQuestion[], upTo: number) => {
    for (const cap of [MAX_PER_LESSON, Infinity]) {
      for (const q of pool) {
        if (session.length >= upTo) return;
        const used = perLesson.get(q.lessonId) ?? 0;
        if (used >= cap || session.includes(q)) continue;
        session.push(q);
        perLesson.set(q.lessonId, used + 1);
      }
    }
  };

  take(due, limit);
  if (freshHistory.length && freshGeography.length && limit - session.length > 1) {
    take(freshHistory, limit - 1);
    take(freshGeography, session.length + 1);
  }
  take(freshHistory, limit);
  if (subject === 'geography') take(freshGeography, limit);
  take(ahead, limit);
  return session;
}

/** When the next review falls due, or null when nothing is scheduled ahead. Flashcards have their own deck. */
export function nextReviewAt(cards: Record<string, Partial<FsrsReviewState>>, now: Date = new Date()): Date | null {
  let next = Infinity;
  for (const [nodeId, card] of Object.entries(cards)) {
    if ((card.reps ?? 0) <= 0 || nodeId.startsWith('flash:')) continue;
    const at = Date.parse(card.dueAt ?? card.nextReviewAt ?? '');
    if (at > now.getTime() && at < next) next = at;
  }
  return Number.isFinite(next) ? new Date(next) : null;
}

/**
 * Aggregate anonymous Zero-PII ClassAttemptTelemetry[] into Top 3 class weaknesses.
 */
export function getClassWeaknessSummary(
  attempts: readonly ClassAttemptTelemetry[],
  classCode?: string
): ClassWeaknessSummary {
  const filtered = classCode
    ? attempts.filter((a) => a.classCode.toUpperCase() === classCode.toUpperCase())
    : attempts;

  const byNode = new Map<
    string,
    { nodeId: string; totalAttempts: number; wrongCount: number; latencySum: number; students: Set<string> }
  >();
  const students = new Set<string>();

  for (const attempt of filtered) {
    students.add(attempt.anonymousSessionHash);
    let stat = byNode.get(attempt.nodeId);
    if (!stat) {
      stat = {
        nodeId: attempt.nodeId,
        totalAttempts: 0,
        wrongCount: 0,
        latencySum: 0,
        students: new Set<string>()
      };
      byNode.set(attempt.nodeId, stat);
    }
    stat.totalAttempts += 1;
    if (!attempt.isCorrect) stat.wrongCount += 1;
    stat.latencySum += attempt.latencyMs;
    stat.students.add(attempt.anonymousSessionHash);
  }

  const ranked: ClassWeaknessItem[] = [...byNode.values()]
    .map((s) => ({
      nodeId: s.nodeId,
      totalAttempts: s.totalAttempts,
      wrongCount: s.wrongCount,
      errorRate: Number(((s.wrongCount / Math.max(1, s.totalAttempts)) * 100).toFixed(1)),
      avgLatencyMs: Math.round(s.latencySum / Math.max(1, s.totalAttempts)),
      uniqueStudents: s.students.size
    }))
    .sort((a, b) => b.errorRate - a.errorRate || b.wrongCount - a.wrongCount || b.avgLatencyMs - a.avgLatencyMs);

  return {
    classCode: classCode ? classCode.toUpperCase() : 'ALL',
    zeroPii: true,
    totalAttempts: filtered.length,
    uniqueAnonymousStudents: students.size,
    topWeaknesses: ranked.slice(0, 3)
  };
}
