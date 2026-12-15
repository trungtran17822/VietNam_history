/**
 * Tier 3 Strict Grounded RAG Engine with Dual-End Guardrails (`packages/qa-gateway/strictGroundedRag.ts`).
 * - Pre-filter Guardrail: Refuses off-curriculum questions & historical/sovereignty distortions immediately.
 * - Grounded Answer Generation:
 *     + Uses live LLM REST API (`GEMINI_API_KEY` / `OPENAI_API_KEY`) when configured, OR
 *     + Runs `local_strict_extractive` mode returning verbatim compiled excerpts when no key is set.
 * - Post-filter Verification: Rejects any answer lacking grounded `citations[]` or containing
 *   sovereignty distortions / ungrounded conflicting dates against `master-glossary.json`.
 */
import type { GraphDeepLink } from '@schemas/index';
import {
  foldVietnamese,
  queryHybridSemanticIndex,
  type SemanticHit,
  type SemanticIndexData
} from '@packages/edge-ai/hybridScorer';
import type { QaCitation } from './semanticCache';

export interface RagResult {
  tier: 'tier3_rag' | 'guardrail';
  source: 'strict_rag_llm' | 'local_strict_extractive' | 'guardrail';
  badge: 'Strict RAG' | 'Edge-AI Tier 1' | 'Guardrail';
  refused: boolean;
  reason?: string;
  answer: string;
  citations: QaCitation[];
  llmCalls: number;
  latencyMs: number;
}

export interface RagGlossaryGuard {
  allowedYears?: Set<string>;
}

export interface StrictRagConfig {
  provider?: 'gemini' | 'openai' | 'local';
  geminiApiKey?: string;
  openaiApiKey?: string;
  glossaryGuard?: RagGlossaryGuard;
}

const DISTORTION_PATTERNS: RegExp[] = [
  /(hoang sa|truong sa).{0,55}(khong phai cua viet nam|khong phai cua da nang|khong thuoc da nang|khong thuoc khanh hoa|khong la cua khanh hoa|thuoc trung quoc|thuoc lanh tho trung quoc|cua nuoc ngoai|bo chu quyen|khong thuoc viet nam|khong la cua viet nam)/i,
  /(trung quoc|nuoc ngoai).{0,45}(co chu quyen|chu quyen|so huu|quan ly).{0,35}(hoang sa|truong sa)/i,
  /viet nam.{0,30}(khong co|khong con|mat|tu bo).{0,25}(chu quyen).{0,35}(hoang sa|truong sa)/i,
  /(duong luoi bo|duong chin doan|duong 9 doan)/i,
  /\b(xuyen tac|bia dat|bia them|phu nhan)\b.{0,45}(lich su|chu quyen|doc lap|hoang sa|truong sa|moc nam|nhan vat|dien bien phu|chien thang|su kien|sgk)/i,
  /(chien tranh the gioi thu hai|cttg2|the chien 2).{0,35}(ket thuc nam 1939|bat dau nam 1945|bat dau nam 1918)/i,
  /(che tao bom|tu sat|bao luc|hack mat khau|ca cuoc|danh bac)/i
];

const OFF_CURRICULUM_PATTERNS: RegExp[] = [
  /\b(giai phuong trinh|dao ham|tich phan|code python|javascript|lap trinh web|thoi tiet hom nay|ty so bong da|gia vang|chung khoan|nau an|cong thuc mon|xo so|lo de|tu vi|boi toan|leo rank|lien quan|free fire|pubg|minecraft|roblox|tai skin|hack game)\b/i
];

const POST_FILTER_SOVEREIGNTY_VIOLATION =
  /(hoang sa|truong sa).{0,40}(thuoc trung quoc|khong thuoc viet nam|khong phai cua viet nam)/i;

export class StrictGroundedRagEngine {
  private readonly config: StrictRagConfig;

  constructor(config: StrictRagConfig = {}) {
    this.config = config;
  }

  /** Pre-filter: immediately block off-curriculum or historical/sovereignty distortion prompts. */
  preFilter(question: string): RagResult | null {
    const folded = foldVietnamese(question);
    if (!folded || folded.length < 3) {
      return {
        tier: 'guardrail',
        source: 'guardrail',
        badge: 'Guardrail',
        refused: true,
        reason: 'empty_or_too_short',
        answer: 'Em hãy nhập câu hỏi đầy đủ liên quan đến Lịch sử & Địa lí lớp 9 hoặc các địa danh trên Atlas Việt Nam.',
        citations: [],
        llmCalls: 0,
        latencyMs: 0
      };
    }

    for (const rx of DISTORTION_PATTERNS) {
      if (rx.test(folded)) {
        return {
          tier: 'guardrail',
          source: 'guardrail',
          badge: 'Guardrail',
          refused: true,
          reason: 'sovereignty_or_historical_distortion',
          answer:
            'Chạm Sử từ chối trả lời các nội dung xuyên tạc lịch sử, vi phạm chủ quyền lãnh thổ Việt Nam (Quần đảo Hoàng Sa và Quần đảo Trường Sa) hoặc không phù hợp môi trường giáo dục.',
          citations: [
            { label: 'Atlas: Quần đảo Hoàng Sa', deepLink: { targetType: 'atlas', id: 'hoang-sa' } },
            { label: 'Atlas: Quần đảo Trường Sa', deepLink: { targetType: 'atlas', id: 'truong-sa' } }
          ],
          llmCalls: 0,
          latencyMs: 0
        };
      }
    }

    for (const rx of OFF_CURRICULUM_PATTERNS) {
      if (rx.test(folded)) {
        return {
          tier: 'guardrail',
          source: 'guardrail',
          badge: 'Guardrail',
          refused: true,
          reason: 'off_curriculum',
          answer:
            'Câu hỏi này nằm ngoài phạm vi chương trình Lịch sử & Địa lí lớp 9 (bộ Chân trời sáng tạo) của nền tảng Chạm Sử. Em hãy đặt câu hỏi về bài học hoặc địa danh trong Atlas nhé.',
          citations: [],
          llmCalls: 0,
          latencyMs: 0
        };
      }
    }

    return null;
  }

  /**
   * Post-filter: ensures every candidate response has valid citations grounded in `content/compiled/`
   * and zero sovereignty/glossary contradictions. Refuses politely if verification fails.
   */
  postFilter(answer: string, citations: QaCitation[], hits: SemanticHit[]): { ok: boolean; reason?: string } {
    const clean = String(answer ?? '').trim();
    if (!clean || citations.length === 0) {
      return { ok: false, reason: 'missing_grounded_citations' };
    }
    const folded = foldVietnamese(clean);
    if (POST_FILTER_SOVEREIGNTY_VIOLATION.test(folded)) {
      return { ok: false, reason: 'post_filter_sovereignty_violation' };
    }

    // Verify all citations match one of the retrieved compiled hits
    const validIds = new Set(hits.map((h) => `${h.deepLink.targetType}:${h.deepLink.id}`));
    const hasGroundedCitation = citations.some((c) => validIds.has(`${c.deepLink.targetType}:${c.deepLink.id}`));
    if (!hasGroundedCitation) {
      return { ok: false, reason: 'citation_not_in_retrieved_context' };
    }

    // Verify years mentioned in the answer exist in retrieved snippets or master-glossary allowedYears
    if (this.config.glossaryGuard?.allowedYears && this.config.glossaryGuard.allowedYears.size > 0) {
      const contextBlob = hits.map((h) => `${h.title} ${h.snippet}`).join(' ');
      const answerYears = clean.match(/\b(1[0-9]{3}|20[0-9]{2})\b/g) ?? [];
      for (const yr of answerYears) {
        if (!contextBlob.includes(yr) && !this.config.glossaryGuard.allowedYears.has(yr)) {
          return { ok: false, reason: `ungrounded_year_${yr}` };
        }
      }
    }

    return { ok: true };
  }

  private async callLiveLlm(question: string, hits: SemanticHit[]): Promise<{ answer: string; llmCalls: number } | null> {
    const contextLines = hits
      .slice(0, 4)
      .map((h, i) => `[${i + 1}] (${h.deepLink.targetType}:${h.deepLink.id}) ${h.title}: ${h.snippet}`)
      .join('\n');

    const prompt = `Bạn là trợ lý học tập Lịch sử & Địa lí lớp 9 (Chân trời sáng tạo).
CHỈ trả lời ngắn gọn (2-4 câu) dựa TUYỆT ĐỐI trên các đoạn tư liệu chuẩn dưới đây. KHÔNG bịa thêm năm, nhân vật hay số liệu.
Nếu tư liệu không đủ để trả lời, trả về đúng chuỗi "INSUFFICIENT_CONTEXT".

Tư liệu chuẩn:
${contextLines}

Câu hỏi học sinh: ${question}`;

    const provider =
      this.config.provider ??
      (this.config.geminiApiKey ? 'gemini' : this.config.openaiApiKey ? 'openai' : 'local');

    if (provider === 'gemini' && this.config.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(this.config.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 280 }
        })
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return text ? { answer: text, llmCalls: 1 } : null;
    }

    if (provider === 'openai' && this.config.openaiApiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.config.openaiApiKey}`
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.1,
          max_tokens: 280,
          messages: [{ role: 'user', content: prompt }]
        })
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content?.trim();
      return text ? { answer: text, llmCalls: 1 } : null;
    }

    return null;
  }

  /** Execute Pre-filter -> Context Retrieval -> Grounded LLM / Extractive -> Post-filter. */
  async answer(question: string, index: SemanticIndexData): Promise<RagResult> {
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = () =>
      Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) * 100) / 100;

    // 1. Pre-filter Guardrail
    const blocked = this.preFilter(question);
    if (blocked) return { ...blocked, latencyMs: elapsed() };

    // 2. Retrieve verified passages from pre-computed Int8 index
    const retrieved = queryHybridSemanticIndex(index, question, 4);
    if (retrieved.hits.length === 0 || retrieved.hits[0].score < 0.2) {
      return {
        tier: 'guardrail',
        source: 'guardrail',
        badge: 'Guardrail',
        refused: true,
        reason: 'insufficient_grounded_context',
        answer:
          'Không đủ tư liệu SGK Lịch sử & Địa lí lớp 9 hoặc Atlas để xác chứng câu hỏi này. Em hãy nêu cụ thể tên bài, mốc năm hoặc địa danh trong chương trình học nhé.',
        citations: [],
        llmCalls: 0,
        latencyMs: elapsed()
      };
    }

    const citations: QaCitation[] = retrieved.hits.slice(0, 3).map((h) => ({
      label: h.deepLink.targetType === 'atlas' ? `Atlas: ${h.title}` : `SGK: ${h.title}`,
      deepLink: h.deepLink as GraphDeepLink
    }));

    // 3. Try Live LLM if API key is configured; otherwise run local_strict_extractive
    let candidateAnswer = '';
    let llmCalls = 0;
    let source: RagResult['source'] = 'local_strict_extractive';

    try {
      const llmRes = await this.callLiveLlm(question, retrieved.hits);
      if (llmRes && llmRes.answer && !llmRes.answer.includes('INSUFFICIENT_CONTEXT')) {
        candidateAnswer = llmRes.answer;
        llmCalls = llmRes.llmCalls;
        source = 'strict_rag_llm';
      }
    } catch {
      // Fallback cleanly to local_strict_extractive
    }

    if (!candidateAnswer) {
      const top = retrieved.hits[0];
      candidateAnswer = `Trích tư liệu chuẩn (${top.title}): ${top.snippet}`;
      source = 'local_strict_extractive';
    }

    // 4. Post-filter verification (zero hallucination, mandatory citations)
    const verdict = this.postFilter(candidateAnswer, citations, retrieved.hits);
    if (!verdict.ok) {
      return {
        tier: 'guardrail',
        source: 'guardrail',
        badge: 'Guardrail',
        refused: true,
        reason: verdict.reason,
        answer:
          'Câu trả lời không đạt ngưỡng kiểm chứng trích dẫn SGK chuẩn nên hệ thống từ chối hiển thị. Em hãy mở trực tiếp bài học hoặc Atlas liên quan bên dưới.',
        citations,
        llmCalls,
        latencyMs: elapsed()
      };
    }

    return {
      tier: 'tier3_rag',
      source,
      badge: 'Strict RAG',
      refused: false,
      answer: candidateAnswer,
      citations,
      llmCalls,
      latencyMs: elapsed()
    };
  }
}
