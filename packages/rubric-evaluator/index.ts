/**
 * Micro-Rubric Evaluator (`packages/rubric-evaluator/index.ts`).
 * Executes short-answer Vietnamese evaluation OFF the Main Thread via `packages/edge-ai/workerClient.ts`,
 * returning per-rubricNode concept coverage, contradiction alerts, and textbook citation metadata.
 */
import type { RubricItem } from '@schemas/index';
import { workerClient } from '@packages/edge-ai/workerClient';
import type { RubricNodeBreakdown, RubricScoreResult } from '@packages/edge-ai/hybridScorer';

export type { RubricNodeBreakdown, RubricScoreResult };

export interface MicroRubricEvaluation extends RubricScoreResult {
  verdict: 'Đạt tốt' | 'Cần bổ sung ý' | 'Cần chỉnh sửa nhận định';
  citation?: string;
}

/**
 * Evaluate a student's short essay answer against a compiled RubricItem via Dedicated Web Worker.
 */
export async function evaluateMicroRubric(
  answerText: string,
  rubric: RubricItem,
  citation?: string
): Promise<MicroRubricEvaluation> {
  const clean = String(answerText ?? '').trim();
  if (!clean) {
    return {
      rubricId: rubric.id,
      score: 0,
      matchedConcepts: [],
      missingConcepts: rubric.rubricNodes.map((n) => n.concept),
      contradictions: [],
      nodeResults: rubric.rubricNodes.map((n) => ({
        nodeId: n.id,
        concept: n.concept,
        weight: n.weight,
        covered: false,
        matchedKeywords: [],
        triggeredContradictions: []
      })),
      latencyMs: 0,
      verdict: 'Cần bổ sung ý',
      citation
    };
  }

  const raw = await workerClient.scoreRubric(clean, rubric);
  const verdict: MicroRubricEvaluation['verdict'] =
    raw.contradictions.length > 0
      ? 'Cần chỉnh sửa nhận định'
      : raw.score >= 70
        ? 'Đạt tốt'
        : 'Cần bổ sung ý';

  return {
    ...raw,
    verdict,
    citation
  };
}
