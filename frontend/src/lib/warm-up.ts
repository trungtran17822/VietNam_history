// The 3-minute warm-up of stage 1, without the UI: which of the class's most-missed questions the teacher asks
// again before a new lesson. The questions come from the teacher's own recent class sessions (`class-weakness.ts`).
import { seededShuffle, seedFrom } from '@packages/adaptive-engine/shuffle';
import type { WeakSpot } from './class-weakness';

export const WARM_UP_SIZE = 3;
/** Below this share of wrong answers (percent) a question is not worth the class's time. */
export const WARM_UP_MIN_ERROR = 20;
/** A question already asked before another lesson gives way to the others for this long. */
export const WARM_UP_REST_DAYS = 14;

/** Question node id → the lesson it last warmed up for, and the day (YYYY-MM-DD). */
export type WarmUpUses = Record<string, { lessonId: string; day: string }>;

export type WarmUpQuestion = {
  nodeId: string;
  lessonTitle: string;
  text: string;
  options: { id: string; text: string; isCorrect: boolean }[];
  explanation: string;
  attempts: number;
  wrong: number;
};

type LessonLike = {
  id: string;
  title: string;
  questions: readonly { id: string; type: string; text: string; options?: readonly { id: string; text: string; isCorrect?: boolean; explanation?: string }[] }[];
};

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

const recentUses = (uses: WarmUpUses, day: string): WarmUpUses =>
  Object.fromEntries(Object.entries(uses).filter(([, use]) => daysBetween(use?.day, day) < WARM_UP_REST_DAYS));

/** `uses` with one more question asked; those too old to matter are dropped, so the stored list stays short. */
export const withUse = (uses: WarmUpUses, nodeId: string, use: WarmUpUses[string]): WarmUpUses => ({ ...recentUses(uses, use.day), [nodeId]: use });

/**
 * Up to WARM_UP_SIZE questions, worst first (`spots` comes ranked). The lesson about to be taught is left out: the
 * class has not studied it yet. A question used before another lesson goes to the back of the line, while the same
 * lesson keeps its questions: a teacher gives it to many classes, and each must get the same warm-up.
 */
export function warmUpQuestions(spots: readonly WeakSpot[], lessons: readonly LessonLike[], { lessonId, day, uses = {} }: { lessonId: string; day: string; uses?: WarmUpUses }): WarmUpQuestion[] {
  const recent = recentUses(uses, day);
  const rested = (s: WeakSpot) => !recent[s.nodeId] || recent[s.nodeId].lessonId === lessonId;
  const candidates = spots.filter((s) => s.lessonId !== lessonId && s.errorRate >= WARM_UP_MIN_ERROR);
  return [...candidates.filter(rested), ...candidates.filter((s) => !rested(s))]
    .flatMap((spot): WarmUpQuestion[] => {
      const lesson = lessons.find((l) => l.id === spot.lessonId);
      const question = lesson?.questions.find((q) => q.id === spot.questionId);
      const options = question?.type === 'multiple_choice' ? question.options ?? [] : [];
      const right = options.find((o) => o.isCorrect);
      if (!lesson || !question || !right || options.length < 2) return [];
      return [{
        nodeId: spot.nodeId,
        lessonTitle: lesson.title,
        text: question.text,
        // Another order than in the lesson, so the class cannot answer "it was the second one".
        options: seededShuffle(options, seedFrom(`${spot.nodeId}#${lessonId}`)).map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect === true })),
        explanation: right.explanation ?? '',
        attempts: spot.attempts,
        wrong: spot.wrong
      }];
    })
    .slice(0, WARM_UP_SIZE);
}
