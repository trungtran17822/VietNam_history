// The teacher's "Nội dung lớp cần củng cố" card, without the UI: merge the class's answers from the teacher's
// recent sessions (or the LAN relay's summary) and name each question from the teacher's own lessons.
import type { ClassWeaknessSummary } from '@packages/adaptive-engine/index';
import type { WeaknessReport } from './class-session';

/** A question needs this many answers before its share of wrong answers means something. */
export const MIN_ANSWERS = 3;
export const TOP_SPOTS = 3;

export type WeakSpot = {
  nodeId: string;
  lessonId: string;
  questionId: string;
  attempts: number;
  wrong: number;
  /** Percent, one decimal. */
  errorRate: number;
  avgLatencyMs: number;
};

export type ClassWeakness = {
  source: 'class' | 'relay';
  /** Class sessions the numbers come from (the relay counts as one). */
  sessions: number;
  /** Anonymous devices, summed over sessions: a device gets a new id in every session. */
  devices: number;
  attempts: number;
  spots: WeakSpot[];
};

function splitNode(nodeId: string) {
  const at = nodeId.indexOf(':');
  return at > 0 ? { lessonId: nodeId.slice(0, at), questionId: nodeId.slice(at + 1) } : { lessonId: nodeId, questionId: '' };
}

const rate = (wrong: number, attempts: number) => Math.round((wrong / Math.max(1, attempts)) * 1000) / 10;

function rank(spots: WeakSpot[], limit: number, minAnswers: number): WeakSpot[] {
  return spots
    .filter((s) => s.attempts >= minAnswers && s.wrong > 0)
    .sort((a, b) => b.errorRate - a.errorRate || b.wrong - a.wrong || b.avgLatencyMs - a.avgLatencyMs || a.nodeId.localeCompare(b.nodeId))
    .slice(0, limit);
}

/**
 * Merge per-session reports question by question. The API sends each session's 50 worst questions, so a
 * question that is weak only across many sessions can be missed. ponytail: fine for a top-3 card.
 */
export function mergeWeakness(reports: readonly WeaknessReport[], limit = TOP_SPOTS, minAnswers = MIN_ANSWERS): ClassWeakness {
  const byNode = new Map<string, { attempts: number; wrong: number; latency: number }>();
  for (const report of reports) {
    for (const n of report.nodes) {
      const acc = byNode.get(n.nodeId) ?? { attempts: 0, wrong: 0, latency: 0 };
      acc.attempts += n.attempts;
      acc.wrong += n.wrong;
      acc.latency += n.avgLatencyMs * n.attempts;
      byNode.set(n.nodeId, acc);
    }
  }
  const spots = [...byNode].map(([nodeId, n]) => ({
    nodeId,
    ...splitNode(nodeId),
    attempts: n.attempts,
    wrong: n.wrong,
    errorRate: rate(n.wrong, n.attempts),
    avgLatencyMs: Math.round(n.latency / Math.max(1, n.attempts))
  }));
  return {
    source: 'class',
    sessions: reports.filter((r) => r.attempts > 0).length,
    devices: reports.reduce((sum, r) => sum + r.devices, 0),
    attempts: reports.reduce((sum, r) => sum + r.attempts, 0),
    spots: rank(spots, limit, minAnswers)
  };
}

/** The LAN relay's own summary (tools/lan-relay), in the card's shape. */
export function fromRelaySummary(summary: ClassWeaknessSummary, limit = TOP_SPOTS, minAnswers = MIN_ANSWERS): ClassWeakness {
  const spots = summary.topWeaknesses.map((w) => ({
    nodeId: w.nodeId,
    ...splitNode(w.nodeId),
    attempts: w.totalAttempts,
    wrong: w.wrongCount,
    errorRate: rate(w.wrongCount, w.totalAttempts),
    avgLatencyMs: w.avgLatencyMs
  }));
  return { source: 'relay', sessions: 1, devices: summary.uniqueAnonymousStudents, attempts: summary.totalAttempts, spots: rank(spots, limit, minAnswers) };
}

type LessonLike = { id: string; title: string; questions: readonly { id: string; text: string }[] };

/** "Bài title" and "Câu n: question text" from the teacher's lessons; the ids when the lesson is gone. */
export function describeSpot(spot: Pick<WeakSpot, 'lessonId' | 'questionId'>, lessons: readonly LessonLike[]) {
  const lesson = lessons.find((l) => l.id === spot.lessonId);
  const index = lesson ? lesson.questions.findIndex((q) => q.id === spot.questionId) : -1;
  return {
    lessonTitle: lesson?.title ?? spot.lessonId,
    question: index >= 0 ? `Câu ${index + 1}. ${lesson!.questions[index].text}` : spot.questionId ? `Câu hỏi ${spot.questionId}` : '',
    found: Boolean(lesson)
  };
}
