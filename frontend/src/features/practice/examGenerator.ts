import type { MilestoneTag, PracticeQuestion, PracticeStorageState } from '@schemas/index';

export type DifficultyMix = 'basic' | 'balanced' | 'challenge';

export interface MilestonePreset {
  tag: MilestoneTag;
  label: string;
  shortLabel: string;
  targetCount: number;
  durationSec: number;
  durationLabel: string;
  description: string;
}

export const MILESTONE_PRESETS: readonly MilestonePreset[] = [
  {
    tag: '15p',
    label: 'Kiểm tra 15 phút',
    shortLabel: '15 phút',
    targetCount: 10,
    durationSec: 15 * 60,
    durationLabel: '15 phút',
    description: '10 câu nhanh theo 1–2 bài trọng tâm'
  },
  {
    tag: '1tiet',
    label: 'Kiểm tra 1 tiết',
    shortLabel: '1 tiết',
    targetCount: 20,
    durationSec: 45 * 60,
    durationLabel: '45 phút',
    description: '20 câu tổng hợp theo chương SGK'
  },
  {
    tag: 'giuaky',
    label: 'Đề Giữa kỳ',
    shortLabel: 'Giữa kỳ',
    targetCount: 30,
    durationSec: 45 * 60,
    durationLabel: '45 phút',
    description: '30 câu kết nối mạch sự kiện nhiều chương'
  },
  {
    tag: 'cuoiky',
    label: 'Đề Cuối kỳ',
    shortLabel: 'Cuối kỳ',
    targetCount: 30,
    durationSec: 45 * 60,
    durationLabel: '45 phút',
    description: '30 câu tổng hợp toàn chương trình & vận dụng'
  }
] as const;

export const MAX_EXAM_QUESTIONS = 30;

export function getMilestonePreset(tag: MilestoneTag): MilestonePreset {
  return MILESTONE_PRESETS.find((p) => p.tag === tag) ?? MILESTONE_PRESETS[0];
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function bloomWeight(bloom: PracticeQuestion['bloomLevel'], mix: DifficultyMix): number {
  if (mix === 'basic') {
    if (bloom === 'remember') return 3;
    if (bloom === 'understand') return 2;
    return 1;
  }
  if (mix === 'challenge') {
    if (bloom === 'apply') return 3;
    if (bloom === 'understand') return 2;
    return 1;
  }
  // balanced
  if (bloom === 'understand') return 2.2;
  if (bloom === 'remember') return 2.0;
  return 1.8;
}

export interface GenerateExamConfig {
  milestoneTag: MilestoneTag;
  scopeLessonIds: readonly string[];
  difficultyMix: DifficultyMix;
  mistakeBank?: PracticeStorageState['mistakeBank'];
  rng?: () => number;
}

export interface GeneratedExamPlan {
  questionIds: string[];
  requestedCount: number;
  availableCount: number;
  matchedMilestoneCount: number;
  durationSec: number;
}

/**
 * Deterministically (or randomly via `rng`) select up to `preset.targetCount` (<= 30)
 * unique questions strictly from `allQuestions` within `scopeLessonIds`.
 * Prioritizes questions matching `milestoneTag`, then supplements from the remaining
 * in-scope pool weighted by `difficultyMix` (and unresolved mistakes for `challenge`).
 */
export function generateExamQuestions(
  allQuestions: readonly PracticeQuestion[],
  config: GenerateExamConfig
): GeneratedExamPlan {
  const rng = config.rng ?? Math.random;
  const preset = getMilestonePreset(config.milestoneTag);
  const requestedCount = Math.min(MAX_EXAM_QUESTIONS, preset.targetCount);
  const scopeSet = new Set(config.scopeLessonIds);

  const inScope = allQuestions.filter((q) => scopeSet.has(q.lessonId));
  if (inScope.length === 0) {
    return {
      questionIds: [],
      requestedCount,
      availableCount: 0,
      matchedMilestoneCount: 0,
      durationSec: preset.durationSec
    };
  }

  const mistakes = config.mistakeBank ?? {};
  const scoreForSort = (q: PracticeQuestion): number => {
    const milestoneBonus = q.milestoneTag === config.milestoneTag ? 4 : 0;
    const mistakeBonus =
      config.difficultyMix === 'challenge' && mistakes[q.id] && !mistakes[q.id].resolved ? 2.5 : 0;
    const levelScore = bloomWeight(q.bloomLevel, config.difficultyMix);
    // Random jitter keeps each generated set fresh while preserving priority tiers
    return milestoneBonus + mistakeBonus + levelScore + rng() * 1.6;
  };

  // Pre-shuffle so ties break randomly, then rank by priority score
  const ranked = shuffle(inScope, rng)
    .map((q) => ({ q, score: scoreForSort(q) }))
    .sort((a, b) => b.score - a.score);

  const picked: PracticeQuestion[] = [];
  const seen = new Set<string>();
  for (const entry of ranked) {
    if (picked.length >= requestedCount) break;
    if (seen.has(entry.q.id)) continue;
    seen.add(entry.q.id);
    picked.push(entry.q);
  }

  // Final shuffle so difficulty levels & chapters appear in natural exam order
  const finalOrder = shuffle(picked, rng);
  const matchedMilestoneCount = finalOrder.filter((q) => q.milestoneTag === config.milestoneTag).length;

  return {
    questionIds: finalOrder.map((q) => q.id),
    requestedCount,
    availableCount: inScope.length,
    matchedMilestoneCount,
    durationSec: preset.durationSec
  };
}

export interface GradedQuestionResult {
  question: PracticeQuestion;
  chosenOptionId: string | null;
  isCorrect: boolean;
}

export interface GradedExamSummary {
  score: number;
  correctCount: number;
  totalCount: number;
  results: GradedQuestionResult[];
  wrongQuestionIds: string[];
}

/** Grade an exam attempt on a 10-point scale rounded to 1 decimal place. */
export function gradeExamAttempt(
  questions: readonly PracticeQuestion[],
  answers: Record<string, string>
): GradedExamSummary {
  const totalCount = questions.length;
  let correctCount = 0;
  const wrongQuestionIds: string[] = [];

  const results: GradedQuestionResult[] = questions.map((question) => {
    const chosenOptionId = answers[question.id] ?? null;
    const isCorrect = chosenOptionId === question.correctOptionId;
    if (isCorrect) correctCount++;
    else wrongQuestionIds.push(question.id);
    return { question, chosenOptionId, isCorrect };
  });

  const score = totalCount > 0 ? Math.round(((correctCount / totalCount) * 10) * 10) / 10 : 0;

  return {
    score,
    correctCount,
    totalCount,
    results,
    wrongQuestionIds
  };
}

/** Format seconds into mm:ss string for exam timer & attempt summaries. */
export function formatSecondsClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
