// A student's answer to a lesson question feeds the same spaced-repetition schedule (FSRS) as the
// "Ôn luyện" page, so a question missed in class comes back first in the quick review. Device only,
// no identity. Loaded lazily by `QuizQuestions` at the first answer, off the click's critical path.
import { checkpointNodeId, reviewCard, type FsrsRating } from '@packages/adaptive-engine/index';
import { getFsrsCard, recordStudyHubActivity, saveFsrsCard, type FsrsCardState } from '@packages/offline-store/index';
import { getBundledLessonIds, loadCompiledLesson } from '../data/contentLoader';
import { continueLesson } from './home';
import { getAllLessons, getLastLessonId, getLessonProgress, getQuizAnswers, getVisibleForStudent } from './storage';

/**
 * Right → Good, wrong → Again. Never Easy: a quick right answer to a multiple-choice question may be a guess,
 * and Easy would hide it for two weeks. A student who says they guessed gets Hard (`routes/review.tsx`).
 */
export function ratingForAnswer(isCorrect: boolean): FsrsRating {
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

/** Apply one answer to a question's card and store it. `prev` defaults to the stored card. */
export async function saveReview(nodeId: string, rating: FsrsRating, now: Date = new Date(), prev?: FsrsCardState | null): Promise<FsrsCardState> {
  const base = prev === undefined ? await getFsrsCard(nodeId) : prev;
  const { stability, difficulty, reps, lapses, dueAt, lastReviewedAt } = reviewCard({ ...(base ?? {}), nodeId }, rating, now);
  const stored: FsrsCardState = { nodeId, stability, difficulty, reps, lapses, dueAt, lastReviewedAt };
  await saveFsrsCard(stored);
  return stored;
}

/** Schedule a lesson answer. Resolves to the stored card, or null when the question is not reviewable. */
export async function recordLessonAnswer(lessonId: string, questionId: string, isCorrect: boolean, now: Date = new Date()): Promise<FsrsCardState | null> {
  if (!(await reviewableQuestionIds(lessonId)).has(questionId)) return null;
  const stored = await saveReview(checkpointNodeId(lessonId, questionId), ratingForAnswer(isCorrect), now);
  try {
    await recordStudyHubActivity(now); // answering in class counts toward the study streak
  } catch {
    // Private mode / full storage: the card is what matters.
  }
  return stored;
}

/**
 * A finished practice exam is recall too: each multiple-choice question the student answered updates its card.
 * Skipped questions say nothing about memory (the clock may have run out), and the questions the exam derives
 * from a timeline (`tl:`) or grades by rubric have no card the review page could show.
 */
export async function recordExamAnswers(
  questions: readonly { id: string; kind: string; fsrsNodeId: string; correctOptionId?: string }[],
  answers: Record<string, string>,
  now: Date = new Date()
): Promise<FsrsCardState[]> {
  const answered = questions.filter((q) => q.kind === 'multiple_choice' && answers[q.id] && !q.fsrsNodeId.startsWith('tl:'));
  return Promise.all(answered.map((q) => saveReview(q.fsrsNodeId, ratingForAnswer(answers[q.id] === q.correctOptionId), now)));
}

/**
 * The lessons this device has studied, the current one first: watched past the opening, answered a question of,
 * or reviewed. New review questions come only from these, so nobody is asked about a lesson they have not met.
 * A student who has studied nothing yet gets the lesson the dashboard offers first.
 */
export function studiedLessonIds(cards: Record<string, unknown>): string[] {
  const reviewed = new Set(Object.keys(cards).map((nodeId) => nodeId.split(':')[0]));
  const last = getLastLessonId();
  const studied = getAllLessons()
    .map((l) => l.id)
    .filter((id) => reviewed.has(id) || getLessonProgress(id).progress > 0.02 || Object.keys(getQuizAnswers(id)).length > 0)
    .sort((a, b) => Number(b === last) - Number(a === last));
  if (studied.length) return studied;
  const first = continueLesson(getVisibleForStudent(), last)?.lesson.id;
  return first ? [first] : [];
}
