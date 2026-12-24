// A student's answer to a lesson question feeds the same spaced-repetition schedule (FSRS) as the
// "Ôn luyện" page, so a question missed in class comes back first in the quick review. Device only,
// no identity. Loaded lazily by `QuizQuestions` at the first answer, off the click's critical path.
import { checkpointNodeId, reviewCard, type FsrsRating } from '@packages/adaptive-engine/index';
import { getFsrsCard, recordStudyHubActivity, saveFsrsCard, type FsrsCardState } from '@packages/offline-store/index';
import { getBundledLessonIds, loadCompiledLesson } from '../data/contentLoader';

/**
 * Right → Good, wrong → Again. Never Easy: unlike the review page we do not know when the student
 * started reading the question, so a quick answer cannot be told from a slow one.
 */
export function ratingForLessonAnswer(isCorrect: boolean): FsrsRating {
  return isCorrect ? 3 : 1;
}

const reviewable = new Map<string, Promise<Set<string>>>();

/**
 * The questions the review page can bring back: the bundled lesson's multiple-choice checkpoints.
 * A question a teacher added (or a lesson they created) has no review card to show, and a card for
 * it would only inflate the "câu đến hạn" count, so it is not scheduled.
 */
function reviewableQuestionIds(lessonId: string): Promise<Set<string>> {
  let ids = reviewable.get(lessonId);
  if (!ids) {
    ids = getBundledLessonIds().includes(lessonId)
      ? loadCompiledLesson(lessonId).then(
          (lesson) => new Set((lesson.checkpoints ?? []).filter((cp) => cp.type === 'multiple_choice' && (cp.options?.length ?? 0) >= 2).map((cp) => cp.id)),
          () => new Set<string>()
        )
      : Promise.resolve(new Set<string>());
    reviewable.set(lessonId, ids);
  }
  return ids;
}

/** Schedule a lesson answer. Resolves to the stored card, or null when the question is not reviewable. */
export async function recordLessonAnswer(lessonId: string, questionId: string, isCorrect: boolean, now: Date = new Date()): Promise<FsrsCardState | null> {
  if (!(await reviewableQuestionIds(lessonId)).has(questionId)) return null;
  const nodeId = checkpointNodeId(lessonId, questionId);
  const prev = await getFsrsCard(nodeId);
  const next = reviewCard({ ...(prev ?? {}), nodeId }, ratingForLessonAnswer(isCorrect), now);
  const stored: FsrsCardState = {
    nodeId,
    stability: next.stability,
    difficulty: next.difficulty,
    reps: next.reps,
    lapses: next.lapses,
    dueAt: next.dueAt,
    lastReviewedAt: next.lastReviewedAt
  };
  await saveFsrsCard(stored);
  try {
    await recordStudyHubActivity(now); // answering in class counts toward the study streak
  } catch {
    // Private mode / full storage: the card is what matters.
  }
  return stored;
}
