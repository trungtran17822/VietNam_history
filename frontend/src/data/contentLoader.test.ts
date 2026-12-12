import { describe, expect, it } from 'vitest';
import {
  AtlasSchema,
  ClassAttemptTelemetrySchema,
  KnowledgeGraphSchema,
  LessonSchema,
  RubricBankSchema
} from '@schemas/index';
import {
  getBundledLessonIds,
  loadCompiledAtlas,
  loadCompiledLesson,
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
});
