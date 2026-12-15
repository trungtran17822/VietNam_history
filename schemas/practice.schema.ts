import { z } from 'zod';
import { BloomLevelSchema, ContentStatusSchema } from './lesson.schema';

export const PracticeChapterIdSchema = z.enum(['c1', 'c2', 'c3', 'c4', 'c5', 'heritage']);
export type PracticeChapterId = z.infer<typeof PracticeChapterIdSchema>;

export const MilestoneTagSchema = z.enum(['15p', '1tiet', 'giuaky', 'cuoiky']);
export type MilestoneTag = z.infer<typeof MilestoneTagSchema>;

export const DifficultyLabelSchema = z.enum(['Nhận biết', 'Thông hiểu', 'Vận dụng']);
export type DifficultyLabel = z.infer<typeof DifficultyLabelSchema>;

export const SummaryCardBlockSchema = z.object({
  points: z.array(z.string().min(1)).min(1),
  sectionId: z.string().min(1),
  sectionIds: z.array(z.string().min(1)).optional(),
  sourceSection: z.string().min(1)
});
export type SummaryCardBlock = z.infer<typeof SummaryCardBlockSchema>;

export const LessonSummarySchema = z.object({
  lessonId: z.string().regex(/^[a-z0-9-]+$/),
  chapterId: PracticeChapterIdSchema,
  badgeCode: z.string().min(1),
  title: z.string().min(1),
  era: z.string().min(1),
  overview: z.string().min(1),
  objectives: z.string().min(1),
  textbookCitation: z.string().min(1),
  status: ContentStatusSchema.default('draft_needs_hitl'),
  cards: z.object({
    context: SummaryCardBlockSchema,
    events: SummaryCardBlockSchema,
    significance: SummaryCardBlockSchema
  }),
  timelineHighlights: z
    .array(
      z.object({
        year: z.string().min(1),
        event: z.string().min(1)
      })
    )
    .default([]),
  questionCount: z.number().int().min(0)
});
export type LessonSummary = z.infer<typeof LessonSummarySchema>;

export const PracticeOptionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  explanation: z.string().min(1)
});
export type PracticeOption = z.infer<typeof PracticeOptionSchema>;

export const PracticeQuestionSchema = z.object({
  id: z.string().min(1),
  lessonId: z.string().regex(/^[a-z0-9-]+$/),
  chapterId: PracticeChapterIdSchema,
  milestoneTag: MilestoneTagSchema,
  bloomLevel: BloomLevelSchema,
  difficultyLabel: DifficultyLabelSchema,
  prompt: z.string().min(1),
  options: z.array(PracticeOptionSchema).min(2),
  correctOptionId: z.string().min(1),
  explanation: z.string().min(1),
  sectionId: z.string().min(1),
  sourceSection: z.string().min(1),
  textbookCitation: z.string().min(1),
  status: ContentStatusSchema.default('draft_needs_hitl')
});
export type PracticeQuestion = z.infer<typeof PracticeQuestionSchema>;

export const PracticeBankSchema = z.object({
  schemaVersion: z.literal('1.0.0').default('1.0.0'),
  generatedAt: z.string().min(1),
  lessonSummaries: z.array(LessonSummarySchema).min(1),
  questions: z.array(PracticeQuestionSchema).min(1)
});
export type PracticeBank = z.infer<typeof PracticeBankSchema>;

// ---------------------------------------------------------------------------
// LocalStorage State Schema (Zero-PII, max 5 saved exam slots)
// ---------------------------------------------------------------------------

export const MAX_SAVED_EXAMS = 5;

export const ReadLessonStateSchema = z
  .object({
    isRead: z.boolean(),
    readAt: z.string().optional(),
    checkedCards: z.array(z.enum(['context', 'events', 'significance'])).default([])
  })
  .strict();
export type ReadLessonState = z.infer<typeof ReadLessonStateSchema>;

export const ExamAttemptSnapshotSchema = z
  .object({
    submittedAt: z.string().min(1),
    score: z.number().min(0).max(10),
    correctCount: z.number().int().min(0),
    totalCount: z.number().int().min(1),
    durationUsedSec: z.number().int().min(0),
    answers: z.record(z.string(), z.string())
  })
  .strict();
export type ExamAttemptSnapshot = z.infer<typeof ExamAttemptSnapshotSchema>;

export const SavedExamSlotSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    milestoneTag: MilestoneTagSchema,
    durationSec: z.number().int().min(60),
    difficultyMix: z.enum(['basic', 'balanced', 'challenge']),
    scopeLessonIds: z.array(z.string().min(1)).min(1),
    questionIds: z.array(z.string().min(1)).min(1).max(30),
    createdAt: z.string().min(1),
    attemptsCount: z.number().int().min(0),
    bestScore: z.number().min(0).max(10).nullable(),
    bestCorrect: z.number().int().min(0).nullable(),
    lastAttempt: ExamAttemptSnapshotSchema.nullable()
  })
  .strict();
export type SavedExamSlot = z.infer<typeof SavedExamSlotSchema>;

export const MistakeEntrySchema = z
  .object({
    questionId: z.string().min(1),
    lessonId: z.string().min(1),
    wrongCount: z.number().int().min(1),
    consecutiveCorrect: z.number().int().min(0),
    lastWrongAt: z.string().min(1),
    lastChosenOptionId: z.string().min(1),
    resolved: z.boolean()
  })
  .strict();
export type MistakeEntry = z.infer<typeof MistakeEntrySchema>;

export const PracticeEngagementSchema = z
  .object({
    streak: z
      .object({
        current: z.number().int().min(0),
        longest: z.number().int().min(0),
        lastActiveDate: z.string().nullable()
      })
      .strict(),
    xp: z.number().int().min(0),
    rankId: z.string().min(1),
    unlockedBadges: z.array(z.string().min(1))
  })
  .strict();
export type PracticeEngagement = z.infer<typeof PracticeEngagementSchema>;

export const PracticeStorageStateSchema = z
  .object({
    schemaVersion: z.literal(1).default(1),
    readLessons: z.record(z.string(), ReadLessonStateSchema),
    savedExams: z.array(SavedExamSlotSchema).max(MAX_SAVED_EXAMS),
    mistakeBank: z.record(z.string(), MistakeEntrySchema),
    engagement: PracticeEngagementSchema
  })
  .strict();
export type PracticeStorageState = z.infer<typeof PracticeStorageStateSchema>;
