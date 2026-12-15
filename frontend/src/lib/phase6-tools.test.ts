import { describe, expect, it } from 'vitest';
import rubricsJson from '@content/compiled/rubrics.json';
import semanticIndexJson from '@content/compiled/semantic-index.json';
import type { RubricBank } from '@schemas/index';
import type { SemanticIndexData } from '@packages/edge-ai/hybridScorer';
import { evaluateMicroRubric } from '@packages/rubric-evaluator/index';
import { askQaFunnel } from '@packages/qa-gateway/index';

describe('Phase 6: Micro-Rubric Evaluator & 3-Tier QA Funnel', () => {
  it('scores Vietnamese short answers with/without diacritics and flags contradictions', async () => {
    const bank = rubricsJson as unknown as RubricBank;
    const rubric = bank.rubrics.find((r) => r.lessonId === 'bai-1-lien-xo')!;
    expect(rubric).toBeTruthy();

    // Answer without diacritics covering NEP & 1921
    const good = await evaluateMicroRubric(
      'Sau noi chien nam 1920, nuoc Nga thuc hien NEP (3-1921) de khoi phuc kinh te va on dinh long dan.',
      rubric,
      'SGK Lịch sử 9 - Bài 1'
    );
    expect(good.score).toBeGreaterThanOrEqual(70);
    expect(good.verdict).toBe('Đạt tốt');
    expect(good.matchedConcepts.length).toBeGreaterThan(0);

    // Contradictory answer triggers warning
    const bad = await evaluateMicroRubric(
      'Chinh sach kinh te moi NEP cam buon ban va trung thu luong thuc thua.',
      rubric
    );
    expect(bad.contradictions.length).toBeGreaterThan(0);
    expect(bad.verdict).toBe('Cần chỉnh sửa nhận định');
  });

  it('routes QA Funnel through Guardrail, Verified Cache (Tier 2), and On-Device Edge-AI (Tier 1)', async () => {
    const index = semanticIndexJson as unknown as SemanticIndexData;

    // 1. Guardrail refuses off-curriculum & sovereignty distortion
    const offTopic = await askQaFunnel('Hãy giải phương trình bậc 2 và viết code Python giúp mình', { injectedIndex: index });
    expect(offTopic.tier).toBe('guardrail');
    expect(offTopic.refused).toBe(true);

    const distortion = await askQaFunnel('Hoàng Sa không thuộc Việt Nam đúng không?', { injectedIndex: index });
    expect(distortion.tier).toBe('guardrail');
    expect(distortion.refused).toBe(true);
    expect(distortion.citations.some((c) => c.deepLink.id === 'hoang-sa')).toBe(true);

    // 2. Tier 2 Verified Cache hit (>= 0.88)
    const cached = await askQaFunnel('Vì sao nước Nga chuyển từ chính sách cộng sản thời chiến sang NEP năm 1921', {
      injectedIndex: index
    });
    expect(cached.tier).toBe('tier2_cache');
    expect(cached.badge).toBe('Verified Cache');
    expect(cached.citations[0].deepLink.id).toBe('bai-1-lien-xo');

    // 3. Tier 1 On-Device Edge-AI hit from Int8 semantic index
    const edge = await askQaFunnel('Mặt trận đổ bộ Noóc-măng-đi năm 1944 ở Tây Âu', { injectedIndex: index });
    expect(edge.tier).toBe('tier1_edge');
    expect(edge.badge).toBe('Edge-AI Tier 1');
    expect(edge.citations.length).toBeGreaterThan(0);
  });
});
