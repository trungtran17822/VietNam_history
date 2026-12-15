import { z } from 'zod';

export const ContentStatusSchema = z.enum(['verified', 'draft_needs_hitl']);
export type ContentStatus = z.infer<typeof ContentStatusSchema>;

export const BloomLevelSchema = z.enum(['remember', 'understand', 'apply']);
export type BloomLevel = z.infer<typeof BloomLevelSchema>;

export const TimelineItemSchema = z.object({
  year: z.string().min(1),
  event: z.string().min(1),
  sectionId: z.string().optional(),
  timeLabel: z.string().optional()
});
export type TimelineItem = z.infer<typeof TimelineItemSchema>;

export const Scene3DRefSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  terrain: z.string().min(1),
  kit: z.enum(['premodern', 'ww2', 'indochina', 'vietnam']).optional(),
  schematicNotice: z.string().optional(),
  hasRoutes: z.boolean(),
  labelCount: z.number().int().min(0),
  featureCount: z.number().int().min(0)
});
export type Scene3DRef = z.infer<typeof Scene3DRefSchema>;

export const Fallback2DSchema = z.object({
  mode: z.enum(['timeline_documentary', 'interactive_map', 'static_poster']),
  coverImage: z.string().min(1),
  summary: z.string().min(1),
  stepImages: z.array(z.string().min(1)),
  status: ContentStatusSchema.optional()
});
export type Fallback2D = z.infer<typeof Fallback2DSchema>;

export const ChapterCheckpointSchema = z.object({
  prompt: z.string().min(1),
  discussionHint: z.string().min(1),
  sgkCitation: z.string().min(1),
  estimatedMinutes: z.number().positive(),
  linked3DPhaseIndex: z.number().int().min(0).optional()
});
export type ChapterCheckpoint = z.infer<typeof ChapterCheckpointSchema>;

export const ClassPacingSummarySchema = z.object({
  warmupMin: z.number().min(0),
  povNarrationMin: z.number().min(0),
  hotspotExploreMin: z.number().min(0),
  chapterDiscussionsMin: z.number().min(0),
  wrapupPracticeMin: z.number().min(0),
  totalMin: z.number().positive()
});
export type ClassPacingSummary = z.infer<typeof ClassPacingSummarySchema>;

export const ProceduralPovSceneSchema = z.object({
  id: z.string().min(1),
  order: z.number().int().min(0),
  timeLabel: z.string().min(1),
  title: z.string().min(1),
  visualCue: z.string().min(1),
  durationSec: z.number().positive(),
  quickSummaryNarration: z.string().min(1).optional(),
  chapterCheckpoint: ChapterCheckpointSchema.optional(),
  status: ContentStatusSchema.optional()
});
export type ProceduralPovScene = z.infer<typeof ProceduralPovSceneSchema>;

export const ProceduralPovKeyframeSchema = z.object({
  sceneId: z.string().min(1),
  timeSec: z.number().min(0),
  zoom: z.number().positive(),
  panX: z.number().min(-1).max(1),
  panY: z.number().min(-1).max(1),
  easing: z.enum(['linear', 'ease_in_out', 'ken_burns']).default('ken_burns')
});
export type ProceduralPovKeyframe = z.infer<typeof ProceduralPovKeyframeSchema>;

export const ProceduralPovSubtitleSchema = z.object({
  sceneId: z.string().min(1),
  startSec: z.number().min(0),
  endSec: z.number().positive(),
  text: z.string().min(1)
});
export type ProceduralPovSubtitle = z.infer<typeof ProceduralPovSubtitleSchema>;

export const ProceduralPovSchema = z.object({
  scenes: z.array(ProceduralPovSceneSchema).min(1),
  cameraKeyframes: z.array(ProceduralPovKeyframeSchema).min(1),
  subtitles: z.array(ProceduralPovSubtitleSchema).min(1),
  narrationText: z.string().min(1),
  status: ContentStatusSchema.optional()
});
export type ProceduralPov = z.infer<typeof ProceduralPovSchema>;

export const CheckpointOptionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  isCorrect: z.boolean(),
  explanation: z.string()
});

export const LessonCheckpointSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  type: z.enum(['multiple_choice', 'open_discussion']),
  bloomLevel: BloomLevelSchema,
  sectionId: z.string().optional(),
  options: z.array(CheckpointOptionSchema).optional(),
  guide: z.string().optional(),
  status: ContentStatusSchema.optional()
});
export type LessonCheckpoint = z.infer<typeof LessonCheckpointSchema>;

export const TextbookSourceSchema = z.object({
  citation: z.string().min(1),
  sourceFile: z.string().optional(),
  pages: z.string().optional(),
  reviewFlags: z.array(z.string()).default([])
});
export type TextbookSource = z.infer<typeof TextbookSourceSchema>;

/**
 * Contract-First LessonSchema shared across Frontend, Content Compiler, Workers & CI.
 * `runtimeV2` preserves the complete legacy v2 lesson record so existing 3D sand-table,
 * timeline player, 6-stage classroom loop, and editor stay 100% lossless.
 */
export const LessonSchema = z.object({
  schemaVersion: z.literal('1.0.0').default('1.0.0'),
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  grade: z.string().min(1),
  textbook: z.string().min(1),
  era: z.string().min(1),
  revision: z.number().int().min(1).default(1),
  timeline: z.array(TimelineItemSchema).min(1),
  scenes3D: z.array(Scene3DRefSchema),
  fallback2D: Fallback2DSchema,
  proceduralPov: ProceduralPovSchema,
  lessonDurationTargetMin: z.number().int().min(15).max(90).optional(),
  classPacingSummary: ClassPacingSummarySchema.optional(),
  checkpoints: z.array(LessonCheckpointSchema).min(1),
  textbookSource: TextbookSourceSchema,
  verifiedByHitl: z.boolean(),
  status: ContentStatusSchema.default('draft_needs_hitl'),
  runtimeV2: z.record(z.string(), z.unknown())
});

export type CompiledLesson = z.infer<typeof LessonSchema>;
