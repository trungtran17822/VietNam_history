/**
 * 100% Client-Side FSRS Adaptive Review Engine & Zero-PII Weakness Aggregator.
 * Implements a compact Free Spaced Repetition Scheduler (FSRS):
 *   - `stability` (days until retrievability drops to 90%)
 *   - `difficulty` (1..10)
 *   - `retrievability` (0..1 via power forgetting curve R(t, S) = (1 + t / (9 * S))^-1)
 *   - `nextReviewAt` / `dueAt` & `lapses`
 */
import type {
  ClassAttemptTelemetry,
  CompiledAtlas,
  CompiledLesson,
  GraphDeepLink,
  KnowledgeGraph
} from '@schemas/index';
import { buildGeographyQuestionsFromAtlas } from './geographyQuestions';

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
}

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
  recentWrongNodeIds?: string[];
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
  urgencyScore: number;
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
const INITIAL_STABILITY: Record<FsrsRating, number> = {
  1: 0.25, // ~6 hours relearn
  2: 1.0,
  3: 2.8,
  4: 6.5
};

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

/** FSRS power forgetting curve: R(t, S) = (1 + t / (9 * S))^-1 */
export function computeRetrievability(
  state: Pick<FsrsReviewState, 'stability' | 'lastReviewedAt' | 'reps'>,
  now: Date = new Date()
): number {
  if (state.reps <= 0 || state.stability <= 0) return 0;
  const elapsedDays = Math.max(0, (now.getTime() - Date.parse(state.lastReviewedAt)) / MS_PER_DAY);
  const r = Math.pow(1 + elapsedDays / (9 * Math.max(0.1, state.stability)), -1);
  return Number(clamp(r, 0, 1).toFixed(4));
}

/**
 * Compact FSRS scheduling transition for a card given rating (1=Again, 2=Hard, 3=Good, 4=Easy).
 */
export function reviewCard(
  state: Partial<FsrsReviewState> & { nodeId: string },
  rating: FsrsRating,
  now: Date = new Date()
): FsrsReviewState {
  const base = { ...createInitialCard(state.nodeId, now), ...state };
  const currentR = base.reps > 0 ? computeRetrievability(base, now) : 0.9;

  // Update difficulty in [1, 10] with gentle mean reversion toward 5.0
  const rawDiff = base.difficulty - 0.65 * (rating - 3);
  const nextDifficulty = Number(clamp(0.85 * rawDiff + 0.15 * 5.0, 1.0, 10.0).toFixed(2));

  let nextStability: number;
  let nextLapses = base.lapses;

  if (base.reps === 0) {
    nextStability = INITIAL_STABILITY[rating];
    if (rating === 1) nextLapses += 1;
  } else if (rating === 1) {
    // Lapse: sharply shorten stability so forgotten items resurface quickly
    nextLapses += 1;
    nextStability = Math.max(0.2, Number((base.stability * 0.35).toFixed(2)));
  } else {
    const ratingBonus = rating === 2 ? 0.85 : rating === 3 ? 1.0 : 1.3;
    const difficultyFactor = Math.max(0.3, (11 - nextDifficulty) / 5);
    const recallGain = 1 + 0.55 * difficultyFactor * (1 + (1 - currentR) * 1.4) * ratingBonus;
    nextStability = Number(clamp(base.stability * recallGain, 0.25, 365).toFixed(2));
  }

  // Target 90% desired retention => interval ~= stability days (minimum 10 min on lapse)
  const intervalMs = rating === 1 ? Math.max(10 * 60 * 1000, nextStability * MS_PER_DAY) : Math.max(MS_PER_DAY * 0.5, nextStability * MS_PER_DAY);
  const nextReviewIso = new Date(now.getTime() + intervalMs).toISOString();

  return {
    nodeId: base.nodeId,
    stability: nextStability,
    difficulty: nextDifficulty,
    retrievability: rating === 1 ? 0.35 : 0.98,
    nextReviewAt: nextReviewIso,
    dueAt: nextReviewIso,
    lapses: nextLapses,
    reps: base.reps + 1,
    lastReviewedAt: now.toISOString()
  };
}

/**
 * Select `limit` (default 5) review questions targeting the weakest / most forgotten
 * knowledge nodes first, attaching valid lesson/atlas deep links for instant remediation.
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
  const fsrsMap: Record<string, Partial<FsrsReviewState>> =
    'fsrsCards' in progress && progress.fsrsCards
      ? (progress as ReviewProgressInput).fsrsCards
      : (progress as Record<string, Partial<FsrsReviewState>>);
  const recentWrong = new Set(
    'recentWrongNodeIds' in progress && Array.isArray((progress as ReviewProgressInput).recentWrongNodeIds)
      ? (progress as ReviewProgressInput).recentWrongNodeIds
      : []
  );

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

  const scoreNode = (nodeId: string, baseBoost: number) => {
    const saved = fsrsMap[nodeId];
    const r =
      saved && (saved.reps ?? 0) > 0
        ? computeRetrievability(
            {
              stability: saved.stability ?? 0.5,
              lastReviewedAt: saved.lastReviewedAt ?? now.toISOString(),
              reps: saved.reps ?? 0
            },
            now
          )
        : 0;
    const lapses = saved?.lapses ?? 0;
    const dueMs = saved?.nextReviewAt || saved?.dueAt ? Date.parse(saved.nextReviewAt ?? saved.dueAt!) : 0;
    const isOverdue = saved && (saved.reps ?? 0) > 0 && dueMs <= now.getTime();
    const isUnseen = !saved || (saved.reps ?? 0) === 0;

    let urgency = baseBoost;
    if (recentWrong.has(nodeId)) urgency += 50;
    urgency += lapses * 25;
    if (isOverdue) urgency += 35 + (1 - r) * 30;
    else if (isUnseen) urgency += 22;
    else urgency += (1 - r) * 20;
    return { r, lapses, urgency: Number(urgency.toFixed(2)) };
  };

  const candidates: QuickReviewQuestion[] = [];

  if (subject === 'all' || subject === 'history') {
    for (const lesson of lessons) {
      for (const cp of lesson.checkpoints ?? []) {
        if (cp.type !== 'multiple_choice' || !cp.options || cp.options.length < 2) continue;
        const nodeId = checkpointNodeId(lesson.id, cp.id);
        const { r, lapses, urgency } = scoreNode(nodeId, lesson.id.startsWith('bai-') ? 6 : 0);
        const sceneId = cp.sectionId || (lesson.runtimeV2?.sections as Array<{ id?: string }> | undefined)?.[0]?.id;

        candidates.push({
          nodeId,
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          subject: 'history',
          prompt: cp.prompt,
          bloomLevel: cp.bloomLevel,
          options: cp.options,
          deepLink: {
            targetType: 'lesson',
            id: lesson.id,
            ...(sceneId ? { sceneId } : {})
          },
          atlasLink: atlasByLesson.get(lesson.id),
          retrievability: r,
          lapses,
          urgencyScore: urgency
        });
      }
    }
  }

  if ((subject === 'all' || subject === 'geography') && options?.atlas) {
    const geoSeeds = buildGeographyQuestionsFromAtlas(options.atlas);
    for (const seed of geoSeeds) {
      const isSovereignty = seed.nodeId.includes('sovereignty');
      const { r, lapses, urgency } = scoreNode(seed.nodeId, isSovereignty ? 7 : 5);
      candidates.push({
        ...seed,
        retrievability: r,
        lapses,
        urgencyScore: urgency
      });
    }
  }

  candidates.sort((a, b) => b.urgencyScore - a.urgencyScore || a.nodeId.localeCompare(b.nodeId));

  // Diversify across lessons/subjects when urgency ties so a 5-question quick review covers multiple topics
  const selected: QuickReviewQuestion[] = [];
  const perLessonCount = new Map<string, number>();

  for (const item of candidates) {
    if (selected.length >= limit) break;
    const used = perLessonCount.get(item.lessonId) ?? 0;
    if (used >= 2 && candidates.length > limit * 2 && item.lapses === 0) continue;
    selected.push(item);
    perLessonCount.set(item.lessonId, used + 1);
  }
  for (const item of candidates) {
    if (selected.length >= limit) break;
    if (!selected.includes(item)) selected.push(item);
  }

  return selected.slice(0, limit);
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
