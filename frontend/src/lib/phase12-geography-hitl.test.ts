import { describe, expect, it } from 'vitest';
import {
  buildGeographyQuestionsFromAtlas,
  generateExamVariants,
  generateQuickReviewSession
} from '@packages/adaptive-engine/index';
import {
  getBundledLessonIds,
  loadCompiledAtlas,
  loadCompiledKnowledgeGraph,
  loadCompiledLesson,
  loadCompiledRubrics
} from '../data/contentLoader';

describe('Phase 12: Geography Grade 9 depth, subject filters & HITL guardrails', () => {
  it('builds non-empty grounded Geography MCQs from atlas.json preserving Hoàng Sa & Trường Sa sovereignty lock', async () => {
    const atlas = await loadCompiledAtlas();
    const geoQuestions = buildGeographyQuestionsFromAtlas(atlas);

    expect(geoQuestions.length).toBeGreaterThanOrEqual(6);

    const hs = geoQuestions.find((q) => q.nodeId === 'geo:sovereignty:hoang-sa');
    const ts = geoQuestions.find((q) => q.nodeId === 'geo:sovereignty:truong-sa');
    expect(hs).toBeDefined();
    expect(ts).toBeDefined();
    expect(hs?.prompt).toContain('Quần đảo Hoàng Sa');
    expect(hs?.options.find((o) => o.isCorrect)?.text).toContain('Đà Nẵng');
    expect(ts?.prompt).toContain('Quần đảo Trường Sa');
    expect(ts?.options.find((o) => o.isCorrect)?.text).toContain('Khánh Hòa');

    for (const q of geoQuestions) {
      expect(q.subject).toBe('geography');
      expect(q.options.length).toBeGreaterThanOrEqual(3);
      expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
      expect(q.deepLink.targetType).toBe('atlas');
    }
  });

  it('supports all | history | geography subject filters in adaptive-engine without empty results', async () => {
    const [atlas, graph, lessons] = await Promise.all([
      loadCompiledAtlas(),
      loadCompiledKnowledgeGraph(),
      Promise.all(getBundledLessonIds().slice(0, 4).map((id) => loadCompiledLesson(id)))
    ]);

    const historySession = generateQuickReviewSession({ fsrsCards: {} }, graph, 5, lessons, new Date(), {
      subject: 'history',
      atlas
    });
    expect(historySession.length).toBe(5);
    expect(historySession.every((q) => q.subject === 'history')).toBe(true);

    const geoSession = generateQuickReviewSession({ fsrsCards: {} }, graph, 5, lessons, new Date(), {
      subject: 'geography',
      atlas
    });
    expect(geoSession.length).toBe(5);
    expect(geoSession.every((q) => q.subject === 'geography')).toBe(true);
    expect(geoSession.some((q) => q.prompt.includes('Quần đảo Hoàng Sa'))).toBe(true);
    expect(geoSession.some((q) => q.prompt.includes('Quần đảo Trường Sa'))).toBe(true);

    const combinedSession = generateQuickReviewSession({ fsrsCards: {} }, graph, 6, lessons, new Date(), {
      subject: 'all',
      atlas
    });
    expect(combinedSession.length).toBe(6);
    expect(combinedSession.some((q) => q.subject === 'history')).toBe(true);
    expect(combinedSession.some((q) => q.subject === 'geography')).toBe(true);
  });

  it('supports all | history | geography subject filters in Exam Generator without empty pools', async () => {
    const [atlas, lessons] = await Promise.all([
      loadCompiledAtlas(),
      Promise.all(getBundledLessonIds().slice(0, 4).map((id) => loadCompiledLesson(id)))
    ]);
    const selectedIds = lessons.map((l) => l.id);

    const historyVariants = generateExamVariants({
      lessons,
      selectedLessonIds: selectedIds,
      atlas,
      subject: 'history',
      questionCount: 5,
      ratioRemember: 40,
      ratioUnderstand: 40,
      ratioApply: 20,
      variantCount: 2
    });
    expect(historyVariants).toHaveLength(2);
    expect(historyVariants[0].questions.length).toBe(5);
    expect(historyVariants[0].questions.every((q) => q.subject === 'history')).toBe(true);

    const geoVariants = generateExamVariants({
      lessons,
      selectedLessonIds: [],
      atlas,
      subject: 'geography',
      questionCount: 5,
      ratioRemember: 40,
      ratioUnderstand: 40,
      ratioApply: 20,
      variantCount: 2
    });
    expect(geoVariants).toHaveLength(2);
    expect(geoVariants[0].questions.length).toBe(5);
    expect(geoVariants[0].questions.every((q) => q.subject === 'geography')).toBe(true);

    const combinedVariants = generateExamVariants({
      lessons,
      selectedLessonIds: selectedIds,
      atlas,
      subject: 'all',
      questionCount: 6,
      ratioRemember: 40,
      ratioUnderstand: 40,
      ratioApply: 20,
      variantCount: 2
    });
    expect(combinedVariants).toHaveLength(2);
    expect(combinedVariants[0].questions.some((q) => q.subject === 'history')).toBe(true);
    expect(combinedVariants[0].questions.some((q) => q.subject === 'geography')).toBe(true);
  });

  it('preserves strict HITL governance (draft rubrics are NOT auto-approved without teacher review)', async () => {
    const bank = await loadCompiledRubrics();
    expect(bank.rubrics.length).toBeGreaterThanOrEqual(19);
    const pendingCount = bank.rubrics.filter(
      (r) => r.verifiedByHitl === false || r.status === 'draft_needs_hitl'
    ).length;
    expect(pendingCount).toBeGreaterThan(0);
  });
});
