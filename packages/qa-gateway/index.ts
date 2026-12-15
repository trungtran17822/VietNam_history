/**
 * 3-Tier QA Funnel Gateway (`packages/qa-gateway/index.ts`):
 * - Guardrail: Pre-filter refuses off-curriculum or historical/sovereignty distortion prompts.
 * - Tier 1 (100% On-Device via `semanticWorker` / `workerClient`, 0ms/0đ): Instant answers from
 *   `semantic-index.json` + `knowledge-graph.json` with clickable lesson/Atlas deep links.
 * - Tier 2 (`SemanticCacheStore`: `LocalJsonCacheStore` + `EdgeKvCacheStore`, threshold >= 0.88):
 *   Returns verified FAQ answers with `source: 'verified_cache'` and `llmCalls: 0`.
 * - Tier 3 (`StrictGroundedRagEngine` + `/api/qa-rag` endpoint): Dual-end guardrailed RAG
 *   falling back cleanly to local Tier 1 + Guardrail when offline.
 */
import {
  type SemanticHit,
  type SemanticIndexData
} from '@packages/edge-ai/hybridScorer';
import { workerClient } from '@packages/edge-ai/workerClient';
import {
  EdgeKvCacheStore,
  LocalJsonCacheStore,
  VERIFIED_FAQ_CACHE,
  type CachedQaEntry,
  type QaCitation,
  type SemanticCacheLookupResult,
  type SemanticCacheStore
} from './semanticCache';
import {
  StrictGroundedRagEngine,
  type RagResult,
  type StrictRagConfig
} from './strictGroundedRag';

export {
  EdgeKvCacheStore,
  LocalJsonCacheStore,
  StrictGroundedRagEngine,
  VERIFIED_FAQ_CACHE,
  type CachedQaEntry,
  type QaCitation,
  type RagResult,
  type SemanticCacheLookupResult,
  type SemanticCacheStore,
  type StrictRagConfig
};

export type QaSourceTier = 'tier1_edge' | 'tier2_cache' | 'tier3_rag' | 'guardrail';

export interface QaResponse {
  tier: QaSourceTier;
  source?: 'edge_int8' | 'verified_cache' | 'strict_rag_llm' | 'local_strict_extractive' | 'guardrail';
  badge: 'Edge-AI Tier 1' | 'Verified Cache' | 'Strict RAG' | 'Guardrail';
  refused: boolean;
  answer: string;
  citations: QaCitation[];
  latencyMs: number;
  llmCalls?: number;
  similarity?: number;
}

export interface SemanticCacheAdapter {
  readonly similarityThreshold: number;
  lookup(query: string): Promise<{ entry: CachedQaEntry; similarity: number } | null>;
}

export interface StrictGroundedRagAdapter {
  readonly id: string;
  isConfigured(): boolean;
  query(question: string, context?: { lessonId?: string }): Promise<QaResponse | null>;
}

export interface QaGatewayOptions {
  cacheAdapter?: SemanticCacheAdapter;
  ragAdapter?: StrictGroundedRagAdapter;
  injectedIndex?: SemanticIndexData;
  lessonId?: string;
  /** Optional server endpoint (e.g. '/api/qa-rag') called ONLY when online & Tier 1 confidence is low. */
  remoteEndpoint?: string;
}

const defaultCacheStore = new LocalJsonCacheStore(0.88);
const defaultGuardEngine = new StrictGroundedRagEngine();

export function evaluateRefusalGuardrail(query: string): QaResponse | null {
  const blocked = defaultGuardEngine.preFilter(query);
  if (!blocked) return null;
  return {
    tier: 'guardrail',
    source: 'guardrail',
    badge: 'Guardrail',
    refused: true,
    answer: blocked.answer,
    citations: blocked.citations,
    latencyMs: 0,
    llmCalls: 0
  };
}

function formatTier1Answer(hits: SemanticHit[]): QaResponse {
  const top = hits[0];
  const citations: QaCitation[] = hits.slice(0, 3).map((h) => ({
    label: h.deepLink.targetType === 'atlas' ? `Atlas: ${h.title}` : `Bài học: ${h.title}`,
    deepLink: h.deepLink
  }));
  const answer =
    hits.length === 1
      ? `${top.title}: ${top.snippet}`
      : `${top.title} — ${top.snippet} (Ngoài ra có ${hits.length - 1} mục tư liệu liên quan bên dưới.)`;

  return {
    tier: 'tier1_edge',
    source: 'edge_int8',
    badge: 'Edge-AI Tier 1',
    refused: false,
    answer,
    citations,
    latencyMs: 0,
    llmCalls: 0,
    similarity: top.score
  };
}

/**
 * Execute the 3-Tier QA Funnel cleanly with graceful offline degradation:
 *   0. Pre-filter Refusal Guardrail
 *   1. Tier 2 Verified Semantic Cache (>= 0.88, llmCalls: 0)
 *   2. Tier 1 Dedicated Edge-AI Worker (`semantic-index.json` < 15ms, 0đ)
 *   3. Tier 2/3 Remote `/api/qa-rag` (ONLY when online & Tier 1 confidence < 0.35)
 */
export async function askQaFunnel(question: string, options?: QaGatewayOptions): Promise<QaResponse> {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () =>
    Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) * 100) / 100;

  // 0. Guardrail first
  const refusal = evaluateRefusalGuardrail(question);
  if (refusal) return { ...refusal, latencyMs: elapsed() };

  // 1. Tier 2 Local Verified Semantic Cache (>= 0.88, 0 LLM calls)
  const cache = options?.cacheAdapter ?? defaultCacheStore;
  const cached = await cache.lookup(question);
  if (cached) {
    return {
      tier: 'tier2_cache',
      source: 'verified_cache',
      badge: 'Verified Cache',
      refused: false,
      answer: cached.entry.answer,
      citations: cached.entry.citations,
      latencyMs: elapsed(),
      llmCalls: 0,
      similarity: cached.similarity
    };
  }

  // 2. Tier 1 Dedicated Edge-AI Worker (Int8 Hybrid Semantic Index, $0 offline)
  const semanticRes = await workerClient.querySemantic(question, 4, options?.injectedIndex);
  const topScore = semanticRes.hits[0]?.score ?? 0;
  if (semanticRes.hits.length > 0 && topScore >= 0.35) {
    const resp = formatTier1Answer(semanticRes.hits);
    return { ...resp, latencyMs: semanticRes.latencyMs || elapsed() };
  }

  // 3. Low confidence -> Escalate to Tier 2/3 endpoint (`/api/qa-rag`) ONLY when online
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (isOnline && options?.remoteEndpoint) {
    try {
      const res = await fetch(options.remoteEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question, lessonId: options.lessonId })
      });
      if (res.ok) {
        const remote = (await res.json()) as QaResponse;
        if (remote && typeof remote.answer === 'string') {
          return { ...remote, latencyMs: elapsed() };
        }
      }
    } catch {
      // Offline / LAN server absent: fall back silently to Tier 1 or Guardrail
    }
  }

  // Return medium-confidence Tier 1 hit if available
  if (semanticRes.hits.length > 0 && topScore >= 0.16) {
    const resp = formatTier1Answer(semanticRes.hits);
    return { ...resp, latencyMs: semanticRes.latencyMs || elapsed() };
  }

  // Optional plugged-in RAG adapter
  if (options?.ragAdapter?.isConfigured()) {
    const ragResp = await options.ragAdapter.query(question, { lessonId: options.lessonId });
    if (ragResp) return { ...ragResp, latencyMs: elapsed() };
  }

  return {
    tier: 'guardrail',
    source: 'guardrail',
    badge: 'Guardrail',
    refused: true,
    answer:
      'Chưa tìm thấy tư liệu khớp trực tiếp trong gói SGK Lịch sử & Địa lí lớp 9 và Atlas hiện tại. Em hãy thử đặt câu hỏi cụ thể hơn theo tên sự kiện, mốc năm hoặc địa danh trong bài.',
    citations: [],
    latencyMs: elapsed(),
    llmCalls: 0
  };
}
