import { z } from 'zod';

/**
 * Curriculum map: the Ministry's history programmes (THCS, THPT) and the
 * table of contents of the history textbooks. Catalogue only, never lesson text.
 */

const KebabIdSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const HttpsUrlSchema = z.string().regex(/^https:\/\/\S+$/);
export const SchoolLevelSchema = z.enum(['THCS', 'THPT']);
export const TextbookSeriesSchema = z.enum([
  'Kết nối tri thức với cuộc sống',
  'Chân trời sáng tạo',
  'Cánh diều'
]);
export type TextbookSeries = z.infer<typeof TextbookSeriesSchema>;

export const CurriculumProgramSchema = z.object({
  id: KebabIdSchema,
  title: z.string().min(1),
  subject: z.string().min(1),
  levels: z.array(SchoolLevelSchema).min(1),
  issuedBy: z.string().min(1),
  legalBasis: z.string().min(1),
  url: HttpsUrlSchema,
  /** The files the stored text was actually read from. */
  textSources: z.array(HttpsUrlSchema).min(1),
  accessedDate: IsoDateSchema
});
export type CurriculumProgram = z.infer<typeof CurriculumProgramSchema>;

export const CurriculumTopicSchema = z.object({
  id: KebabIdSchema,
  title: z.string().min(1),
  contents: z.array(z.string().min(1)),
  requirements: z.array(z.string().min(1))
});
export type CurriculumTopic = z.infer<typeof CurriculumTopicSchema>;

export const CurriculumGradeSchema = z.object({
  grade: z.number().int().min(6).max(12),
  level: SchoolLevelSchema,
  subject: z.string().min(1),
  programId: KebabIdSchema,
  topics: z.array(CurriculumTopicSchema).min(1)
});
export type CurriculumGrade = z.infer<typeof CurriculumGradeSchema>;

export const TextbookLessonSchema = z.object({
  id: KebabIdSchema,
  number: z.number().int().positive(),
  title: z.string().min(1),
  chapter: z.string().min(1),
  pages: z.string().min(1).optional(),
  topicIds: z.array(KebabIdSchema).min(1).optional(),
  appLessonIds: z.array(z.string().min(1)).min(1).optional()
});
export type TextbookLesson = z.infer<typeof TextbookLessonSchema>;

export const TextbookSchema = z.object({
  id: KebabIdSchema,
  series: TextbookSeriesSchema,
  grade: z.number().int().min(6).max(12),
  title: z.string().min(1),
  kind: z.enum(['sgk', 'chuyen-de']),
  publisher: z.string().min(1),
  url: HttpsUrlSchema,
  accessedDate: IsoDateSchema,
  verifiedBy: z.enum(['official', 'secondary']),
  /** Where the table of contents was read (URL, or the textbook file in docs/sources). */
  tocSources: z.array(z.string().min(1)).min(1),
  note: z.string().min(1).optional(),
  lessons: z.array(TextbookLessonSchema).min(1)
});
export type Textbook = z.infer<typeof TextbookSchema>;

export const CurriculumMapSchema = z
  .object({
    schemaVersion: z.literal('1.0.0'),
    generatedAt: IsoDateSchema,
    notice: z.string().min(1),
    programs: z.array(CurriculumProgramSchema).min(1),
    grades: z.array(CurriculumGradeSchema).min(1),
    books: z.array(TextbookSchema).min(1)
  })
  .superRefine((map, ctx) => {
    const seen = new Set<string>();
    const unique = (id: string, path: (string | number)[]) => {
      if (seen.has(id)) ctx.addIssue({ code: 'custom', path, message: `Duplicate curriculum id: ${id}` });
      seen.add(id);
    };
    const programIds = new Set(map.programs.map((p) => p.id));
    const topicIds = new Set<string>();
    map.programs.forEach((p, i) => unique(p.id, ['programs', i, 'id']));
    map.grades.forEach((g, i) => {
      if (!programIds.has(g.programId)) {
        ctx.addIssue({ code: 'custom', path: ['grades', i, 'programId'], message: `Unknown program: ${g.programId}` });
      }
      g.topics.forEach((t, j) => {
        unique(t.id, ['grades', i, 'topics', j, 'id']);
        topicIds.add(t.id);
      });
    });
    map.books.forEach((b, i) => {
      unique(b.id, ['books', i, 'id']);
      b.lessons.forEach((l, j) => {
        unique(l.id, ['books', i, 'lessons', j, 'id']);
        for (const topicId of l.topicIds ?? []) {
          if (!topicIds.has(topicId)) {
            ctx.addIssue({ code: 'custom', path: ['books', i, 'lessons', j, 'topicIds'], message: `Unknown topic: ${topicId}` });
          }
        }
      });
    });
  });
export type CurriculumMap = z.infer<typeof CurriculumMapSchema>;
