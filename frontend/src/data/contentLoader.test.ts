import { describe, expect, it } from 'vitest';
import {
  AtlasSchema,
  ClassAttemptTelemetrySchema,
  KnowledgeGraphSchema,
  LessonSchema,
  MAX_SAVED_EXAMS,
  PracticeBankSchema,
  PracticeStorageStateSchema,
  RubricBankSchema
} from '@schemas/index';
import {
  getBundledLessonIds,
  loadCompiledAtlas,
  loadCompiledLesson,
  loadCompiledPracticeBank,
  loadCompiledRubrics,
  loadLessonRubrics
} from './contentLoader';
import { buildUniqueFallbackSvgDataUri, getLessonCoverUrl } from '../lib/illustration';

describe('contentLoader & Contract-First Zod schemas', () => {
  it('loads and validates all compiled lessons against LessonSchema', async () => {
    const ids = getBundledLessonIds();
    expect(ids).toEqual(
      expect.arrayContaining([
        'bai-1-lien-xo',
        'bai-2-chau-au-my',
        'bai-3-chau-a',
        'bai-4-chien-tranh-the-gioi-2'
      ])
    );
    expect(ids.length).toBeGreaterThanOrEqual(10);

    const seenCovers = new Set<string>();
    const seenFallbacks = new Set<string>();
    for (const id of ids) {
      const lesson = await loadCompiledLesson(id);
      const parsed = LessonSchema.safeParse(lesson);
      expect(parsed.success, id).toBe(true);
      expect(lesson.fallback2D.coverImage, `${id} must not use default-heritage`).not.toContain('default-heritage');
      expect(seenCovers.has(lesson.fallback2D.coverImage), `${id} duplicate coverImage`).toBe(false);
      seenCovers.add(lesson.fallback2D.coverImage);
      expect(getLessonCoverUrl(lesson), `${id} cover url`).toContain(lesson.id);
      const svgFallback = buildUniqueFallbackSvgDataUri(lesson);
      expect(seenFallbacks.has(svgFallback), `${id} duplicate svg fallback`).toBe(false);
      seenFallbacks.add(svgFallback);
    }
  });

  it('loads and validates compiled Atlas with Hoàng Sa & Trường Sa sovereigntyLock', async () => {
    const atlas = await loadCompiledAtlas();
    const parsed = AtlasSchema.safeParse(atlas);
    expect(parsed.success).toBe(true);
    expect(atlas.sovereigntyLock.enforced).toBe(true);
    expect(atlas.sovereigntyLock.hoangSa.name).toBe('Quần đảo Hoàng Sa');
    expect(atlas.sovereigntyLock.truongSa.name).toBe('Quần đảo Trường Sa');
    expect(atlas.landmarks.length).toBeGreaterThanOrEqual(120);
    expect(atlas.provinces.length).toBe(34);
  });

  it('loads and validates compiled RubricBank against RubricBankSchema', async () => {
    const bank = await loadCompiledRubrics();
    const parsed = RubricBankSchema.safeParse(bank);
    expect(parsed.success).toBe(true);
    const bai1Rubrics = await loadLessonRubrics('bai-1-lien-xo');
    expect(bai1Rubrics.length).toBeGreaterThan(0);
  });

  it('enforces Zero-PII strict validation on ClassAttemptTelemetrySchema', () => {
    const valid = ClassAttemptTelemetrySchema.safeParse({
      classCode: '9A1-2026',
      anonymousSessionHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      nodeId: 'bai-1-lien-xo:b1-q1',
      isCorrect: true,
      latencyMs: 1420,
      timestamp: '2026-12-10T16:00:00Z'
    });
    expect(valid.success).toBe(true);

    const withPii = ClassAttemptTelemetrySchema.safeParse({
      classCode: '9A1-2026',
      anonymousSessionHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      nodeId: 'bai-1-lien-xo:b1-q1',
      isCorrect: true,
      latencyMs: 1420,
      timestamp: '2026-12-10T16:00:00Z',
      studentName: 'Nguyen Van A'
    });
    expect(withPii.success).toBe(false);
  });

  it('validates KnowledgeGraphSchema deep links and edge integrity', () => {
    const validGraph = KnowledgeGraphSchema.safeParse({
      schemaVersion: '1.0.0',
      generatedAt: '2026-12-10T16:00:00Z',
      nodes: [
        {
          id: 'event:nep-1921',
          type: 'event',
          label: 'Chính sách kinh tế mới (NEP)',
          year: '1921',
          deepLink: { targetType: 'lesson', id: 'bai-1-lien-xo', sceneId: 'sec-1' }
        },
        {
          id: 'location:hoang-sa',
          type: 'location',
          label: 'Quần đảo Hoàng Sa',
          deepLink: { targetType: 'atlas', id: 'hoang-sa' }
        }
      ],
      edges: [
        {
          id: 'edge-1',
          source: 'event:nep-1921',
          target: 'location:hoang-sa',
          relation: 'relates_to',
          weight: 0.5
        }
      ]
    });
    expect(validGraph.success).toBe(true);
  });

  it('loads and validates compiled PracticeBank against PracticeBankSchema with 100% repo grounding', async () => {
    const bank = await loadCompiledPracticeBank();
    const parsed = PracticeBankSchema.safeParse(bank);
    expect(parsed.success).toBe(true);

    const bundledIds = new Set(getBundledLessonIds());
    expect(bank.lessonSummaries.length).toBe(bundledIds.size);
    expect(bank.questions.length).toBeGreaterThanOrEqual(35);
    expect(bank.questions.length).toBeLessThanOrEqual(40);

    const milestones = new Set<string>();
    const blooms = new Set<string>();
    for (const q of bank.questions) {
      expect(bundledIds.has(q.lessonId), `Unknown lessonId ${q.lessonId}`).toBe(true);
      expect(q.options.some((o) => o.id === q.correctOptionId), `Missing correct option for ${q.id}`).toBe(true);
      expect(q.explanation.trim().length).toBeGreaterThan(0);
      expect(q.sourceSection.trim().length).toBeGreaterThan(0);
      milestones.add(q.milestoneTag);
      blooms.add(q.bloomLevel);
    }
    expect(milestones).toEqual(new Set(['15p', '1tiet', 'giuaky', 'cuoiky']));
    expect(blooms).toEqual(new Set(['remember', 'understand', 'apply']));

    // Verify localStorage contract enforces max 5 exam slots & Zero-PII
    const tooManySlots = Array.from({ length: MAX_SAVED_EXAMS + 1 }, (_, idx) => ({
      id: `exam-${idx}`,
      name: `Đề ${idx + 1}`,
      milestoneTag: '15p' as const,
      durationSec: 900,
      difficultyMix: 'balanced' as const,
      scopeLessonIds: ['bai-1-lien-xo'],
      questionIds: ['bai-1-lien-xo:b1-q2'],
      createdAt: '2026-12-14T00:00:00Z',
      attemptsCount: 0,
      bestScore: null,
      bestCorrect: null,
      lastAttempt: null
    }));
    const invalidStorage = PracticeStorageStateSchema.safeParse({
      schemaVersion: 1,
      readLessons: {},
      savedExams: tooManySlots,
      mistakeBank: {},
      engagement: {
        streak: { current: 0, longest: 0, lastActiveDate: null },
        xp: 0,
        rankId: 'tap_su',
        unlockedBadges: []
      }
    });
    expect(invalidStorage.success).toBe(false);
  });
});
