/**
 * Deterministic Constraint-Based Exam Generator (5–15 min) supporting History, Geography & Combined modes.
 * Pulls strictly from compiled `CompiledLesson[]` checkpoints and `CompiledAtlas` (`atlas.json`) —
 * 0% hallucination, 100% Hoàng Sa & Trường Sa sovereignty lock preserved.
 */
import type { CompiledAtlas, CompiledLesson } from '@schemas/index';
import { buildGeographyQuestionsFromAtlas } from './geographyQuestions';

export type ExamSubjectFilter = 'all' | 'history' | 'geography';

export interface GeneratedExamQuestion {
  lessonTitle: string;
  subject: 'history' | 'geography';
  bloomLevel: 'remember' | 'understand' | 'apply';
  prompt: string;
  options: Array<{ label: string; text: string; isCorrect: boolean }>;
  correctLabel: string;
}

export interface GeneratedExamVariant {
  code: string;
  subject: ExamSubjectFilter;
  questions: GeneratedExamQuestion[];
}

export interface GenerateExamParams {
  lessons: readonly CompiledLesson[];
  selectedLessonIds: readonly string[];
  atlas?: CompiledAtlas | null;
  subject?: ExamSubjectFilter;
  questionCount: number;
  ratioRemember: number;
  ratioUnderstand: number;
  ratioApply: number;
  variantCount: number;
}

function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  let s = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface PoolItem {
  key: string;
  lessonTitle: string;
  subject: 'history' | 'geography';
  bloomLevel: 'remember' | 'understand' | 'apply';
  prompt: string;
  options: Array<{ text: string; isCorrect: boolean }>;
}

export function generateExamVariants(params: GenerateExamParams): GeneratedExamVariant[] {
  const subject: ExamSubjectFilter = params.subject ?? 'all';
  const pool: PoolItem[] = [];

  if (subject === 'all' || subject === 'history') {
    for (const l of params.lessons) {
      if (params.selectedLessonIds.length > 0 && !params.selectedLessonIds.includes(l.id)) continue;
      for (const cp of l.checkpoints) {
        if (cp.type === 'multiple_choice' && cp.options && cp.options.length >= 2) {
          pool.push({
            key: `history:${l.id}:${cp.id}`,
            lessonTitle: l.title,
            subject: 'history',
            bloomLevel: cp.bloomLevel,
            prompt: cp.prompt,
            options: cp.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect }))
          });
        }
      }
    }
  }

  if ((subject === 'all' || subject === 'geography') && params.atlas) {
    const geoSeeds = buildGeographyQuestionsFromAtlas(params.atlas);
    for (const g of geoSeeds) {
      pool.push({
        key: `geo:${g.nodeId}`,
        lessonTitle: g.lessonTitle,
        subject: 'geography',
        bloomLevel: g.bloomLevel,
        prompt: g.prompt,
        options: g.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect }))
      });
    }
  }

  if (pool.length === 0) return [];

  const totalRatio = Math.max(1, params.ratioRemember + params.ratioUnderstand + params.ratioApply);
  const targetRemember = Math.round((params.questionCount * params.ratioRemember) / totalRatio);
  const targetUnderstand = Math.round((params.questionCount * params.ratioUnderstand) / totalRatio);
  const targetApply = Math.max(0, params.questionCount - targetRemember - targetUnderstand);

  const byBloom = {
    remember: pool.filter((p) => p.bloomLevel === 'remember'),
    understand: pool.filter((p) => p.bloomLevel === 'understand'),
    apply: pool.filter((p) => p.bloomLevel === 'apply')
  };

  const LETTERS = ['A', 'B', 'C', 'D', 'E'];
  const variants: GeneratedExamVariant[] = [];

  for (let v = 0; v < params.variantCount; v++) {
    const seed = 101 + v * 37 + params.questionCount * 13;
    const picked: PoolItem[] = [];
    const seen = new Set<string>();

    const take = (source: readonly PoolItem[], count: number, offset: number) => {
      for (const item of seededShuffle(source, seed + offset)) {
        if (picked.length >= params.questionCount || count <= 0) break;
        if (seen.has(item.key)) continue;
        seen.add(item.key);
        picked.push(item);
        count--;
      }
    };

    // Always ensure at least 1 Geography question when subject === 'all' and atlas is loaded
    if (subject === 'all' && params.atlas) {
      const geoOnly = pool.filter((p) => p.subject === 'geography');
      take(geoOnly, Math.min(2, Math.max(1, Math.floor(params.questionCount / 3))), 7);
    }

    take(byBloom.remember, Math.max(0, targetRemember - picked.filter((p) => p.bloomLevel === 'remember').length), 1);
    take(byBloom.understand, Math.max(0, targetUnderstand - picked.filter((p) => p.bloomLevel === 'understand').length), 2);
    take(byBloom.apply, Math.max(0, targetApply - picked.filter((p) => p.bloomLevel === 'apply').length), 3);
    take(pool, params.questionCount - picked.length, 4);

    const shuffledQuestions = seededShuffle(picked, seed + 99).map((item, qi) => {
      const opts = seededShuffle(item.options, seed + qi * 17).map((o, oi) => ({
        label: LETTERS[oi] ?? String(oi + 1),
        text: o.text,
        isCorrect: o.isCorrect
      }));
      const correct = opts.find((o) => o.isCorrect)?.label ?? 'A';
      return {
        lessonTitle: item.lessonTitle,
        subject: item.subject,
        bloomLevel: item.bloomLevel,
        prompt: item.prompt,
        options: opts,
        correctLabel: correct
      };
    });

    variants.push({
      code: String(101 + v),
      subject,
      questions: shuffledQuestions
    });
  }

  return variants;
}
