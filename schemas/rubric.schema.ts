import { z } from 'zod';

export const RubricNodeSchema = z.object({
  id: z.string().min(1),
  concept: z.string().min(1),
  requiredKeywords: z.array(z.string().min(1)).min(1),
  synonyms: z.array(z.string().min(1)).default([]),
  weight: z.number().positive().max(1),
  contradictionTriggers: z.array(z.string().min(1)).default([])
});
export type RubricNode = z.infer<typeof RubricNodeSchema>;

export const RubricItemSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  lessonId: z.string().regex(/^[a-z0-9-]+$/),
  sourceQuestionId: z.string().optional(),
  prompt: z.string().min(1),
  rubricNodes: z.array(RubricNodeSchema).min(1),
  verifiedByHitl: z.boolean().default(false),
  status: z.enum(['verified', 'draft_needs_hitl']).default('draft_needs_hitl')
});
export type RubricItem = z.infer<typeof RubricItemSchema>;

export const RubricBankSchema = z.object({
  schemaVersion: z.literal('1.0.0').default('1.0.0'),
  generatedFrom: z.string().min(1),
  rubrics: z.array(RubricItemSchema).min(1)
});

export type RubricBank = z.infer<typeof RubricBankSchema>;
