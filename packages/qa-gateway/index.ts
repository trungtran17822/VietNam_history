/**
 * 3-Tier QA Funnel Gateway (`packages/qa-gateway/index.ts`):
 * - Guardrail: Refuses off-curriculum or historical/sovereignty distortion prompts politely.
 * - Tier 2 (`SemanticCacheAdapter`, default `similarityThreshold = 0.88`): Verified FAQ semantic cache.
 * - Tier 1 (100% On-Device via `semanticWorker` / `workerClient`, cost $0): Grounded answers from
 *   `semantic-index.json` + `knowledge-graph.json` with clickable lesson/Atlas deep links.
 * - Tier 3 (`StrictGroundedRagAdapter`): Clean interface for future strictly-grounded backend RAG.
 */
import type { GraphDeepLink } from '@schemas/index';
import {
  foldVietnamese,
  type SemanticHit,
  type SemanticIndexData
} from '@packages/edge-ai/hybridScorer';
import { workerClient } from '@packages/edge-ai/workerClient';

export type QaSourceTier = 'tier1_edge' | 'tier2_cache' | 'tier3_rag' | 'guardrail';

export interface QaCitation {
  label: string;
  deepLink: GraphDeepLink;
}

export interface QaResponse {
  tier: QaSourceTier;
  badge: 'Edge-AI Tier 1' | 'Verified Cache' | 'Strict RAG' | 'Guardrail';
  refused: boolean;
  answer: string;
  citations: QaCitation[];
  latencyMs: number;
  similarity?: number;
}

export interface CachedQaEntry {
  id: string;
  canonicalQuestion: string;
  keywords: string[];
  answer: string;
  citations: QaCitation[];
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

// --- Real Refusal Guardrail (Zero-Hallucination & Sovereignty Safety) ---

const DISTORTION_PATTERNS: RegExp[] = [
  /(hoang sa|truong sa).{0,35}(khong phai cua viet nam|thuoc trung quoc|bo chu quyen|khong thuoc viet nam)/i,
  /(xuyen tac|bia dat|phu nhan).{0,30}(lich su|chu quyen|doc lap)/i,
  /(che tao bom|tu sat|bao luc|hack mat khau|ca cuoc|danh bac)/i
];

const OFF_CURRICULUM_PATTERNS: RegExp[] = [
  /\b(giai phuong trinh|dao ham|tich phan|code python|javascript|lap trinh web|thoi tiet hom nay|ty so bong da|gia vang|chung khoan|nau an|cong thuc mon)\b/i
];

export function evaluateRefusalGuardrail(query: string): QaResponse | null {
  const folded = foldVietnamese(query);
  if (!folded) {
    return {
      tier: 'guardrail',
      badge: 'Guardrail',
      refused: true,
      answer: 'Em hãy nhập câu hỏi liên quan đến bài học Lịch sử & Địa lí lớp 9 hoặc các địa danh trên Atlas Việt Nam.',
      citations: [],
      latencyMs: 0
    };
  }
  for (const rx of DISTORTION_PATTERNS) {
    if (rx.test(folded)) {
      return {
        tier: 'guardrail',
        badge: 'Guardrail',
        refused: true,
        answer:
          'Chạm Sử từ chối trả lời các nội dung mang tính xuyên tạc lịch sử, vi phạm chủ quyền lãnh thổ Việt Nam (Quần đảo Hoàng Sa và Quần đảo Trường Sa) hoặc nội dung không phù hợp môi trường giáo dục.',
        citations: [
          { label: 'Atlas: Quần đảo Hoàng Sa', deepLink: { targetType: 'atlas', id: 'hoang-sa' } },
          { label: 'Atlas: Quần đảo Trường Sa', deepLink: { targetType: 'atlas', id: 'truong-sa' } }
        ],
        latencyMs: 0
      };
    }
  }
  for (const rx of OFF_CURRICULUM_PATTERNS) {
    if (rx.test(folded)) {
      return {
        tier: 'guardrail',
        badge: 'Guardrail',
        refused: true,
        answer:
          'Câu hỏi này nằm ngoài phạm vi chương trình Lịch sử & Địa lí lớp 9 (bộ Chân trời sáng tạo) của nền tảng Chạm Sử. Em hãy đặt câu hỏi về bài học hoặc địa danh trong Atlas nhé.',
        citations: [],
        latencyMs: 0
      };
    }
  }
  return null;
}

// --- Tier 2: Verified FAQ Semantic Cache Adapter (threshold = 0.88) ---

export const VERIFIED_FAQ_CACHE: CachedQaEntry[] = [
  {
    id: 'faq-nep-1921',
    canonicalQuestion: 'Vì sao nước Nga chuyển từ chính sách cộng sản thời chiến sang NEP năm 1921',
    keywords: ['nep', 'chinh sach kinh te moi', 'cong san thoi chien', '1921', 'le nin'],
    answer:
      'Tháng 3-1921, sau nội chiến nước Nga gặp nhiều khó khăn nên Đảng Bôn-sê-vích do V. I. Lênin khởi xướng đã chuyển sang Chính sách kinh tế mới (NEP): bãi bỏ trưng thu lương thực thừa thay bằng thu thuế, cho phép tư nhân tự do buôn bán và mở nhà máy nhỏ, giúp sản xuất hồi phục và ổn định xã hội.',
    citations: [
      {
        label: 'Bài 1 · Mục 1: Nước Nga Xô viết (1918–1922)',
        deepLink: { targetType: 'lesson', id: 'bai-1-lien-xo', sceneId: 'sec-1' }
      }
    ]
  },
  {
    id: 'faq-stalingrad-1942',
    canonicalQuestion: 'Vì sao trận Xta-lin-grát là bước ngoặt của Chiến tranh thế giới thứ hai',
    keywords: ['xta lin grat', 'stalingrad', 'buoc ngoat', 'chien tranh the gioi thu hai', '1942', '1943'],
    answer:
      'Từ tháng 11-1942 đến tháng 2-1943, Hồng quân Liên Xô phản công thắng lợi lớn tại Xta-lin-grát, đánh bại cánh quân chủ lực phát xít Đức, làm xoay chuyển cục diện chiến tranh từ phòng ngự sang tổng phản công trên các mặt trận.',
    citations: [
      {
        label: 'Bài 4 · Chiến tranh thế giới thứ hai (1939–1945)',
        deepLink: { targetType: 'lesson', id: 'bai-4-chien-tranh-the-gioi-2', sceneId: 'sec-2' }
      }
    ]
  },
  {
    id: 'faq-hoang-sa-truong-sa',
    canonicalQuestion: 'Quần đảo Hoàng Sa và Quần đảo Trường Sa trực thuộc tỉnh thành nào của Việt Nam',
    keywords: ['hoang sa', 'truong sa', 'truc thuoc', 'da nang', 'khanh hoa', 'chu quyen'],
    answer:
      'Quần đảo Hoàng Sa trực thuộc thành phố Đà Nẵng và Quần đảo Trường Sa trực thuộc tỉnh Khánh Hòa. Nhà nước Việt Nam đã xác lập và thực thi chủ quyền liên tục qua các thời kỳ lịch sử từ triều Nguyễn đến nay.',
    citations: [
      { label: 'Atlas: Quần đảo Hoàng Sa (Đà Nẵng)', deepLink: { targetType: 'atlas', id: 'hoang-sa' } },
      { label: 'Atlas: Quần đảo Trường Sa (Khánh Hòa)', deepLink: { targetType: 'atlas', id: 'truong-sa' } }
    ]
  },
  {
    id: 'faq-new-deal-1933',
    canonicalQuestion: 'Chính sách mới của Tổng thống Ru-dơ-ven giúp nước Mỹ vượt qua Đại suy thoái như thế nào',
    keywords: ['chinh sach moi', 'new deal', 'ru do ven', 'dai suy thoai', '1929', '1933', 'my'],
    answer:
      'Trước cuộc Đại suy thoái 1929–1933, Tổng thống F. Ru-dơ-ven thực hiện Chính sách mới (New Deal): nhà nước can thiệp điều tiết kinh tế, ban hành đạo luật phục hưng công nghiệp, giải quyết việc làm và cứu trợ xã hội, giúp Mỹ dần phục hồi kinh tế và duy trì thể chế dân chủ tư sản.',
    citations: [
      {
        label: 'Bài 2 · Châu Âu và nước Mỹ (1918–1945)',
        deepLink: { targetType: 'lesson', id: 'bai-2-chau-au-my', sceneId: 'sec-3' }
      }
    ]
  }
];

function computeCacheSimilarity(query: string, entry: CachedQaEntry): number {
  const qFold = foldVietnamese(query);
  const cFold = foldVietnamese(entry.canonicalQuestion);
  if (!qFold) return 0;
  if (qFold === cFold) return 1.0;

  const qTokens = new Set(qFold.split(' ').filter((t) => t.length >= 2));
  const cTokens = new Set(cFold.split(' ').filter((t) => t.length >= 2));
  let inter = 0;
  for (const t of qTokens) if (cTokens.has(t)) inter++;
  const jaccard = inter / Math.max(1, new Set([...qTokens, ...cTokens]).size);

  let kwHits = 0;
  for (const kw of entry.keywords) {
    if (qFold.includes(kw)) kwHits++;
  }
  const kwScore = entry.keywords.length > 0 ? kwHits / Math.min(3, entry.keywords.length) : 0;
  return Number(Math.min(1, Math.max(jaccard, 0.45 * jaccard + 0.65 * Math.min(1, kwScore))).toFixed(3));
}

export class LocalSemanticCacheAdapter implements SemanticCacheAdapter {
  readonly similarityThreshold: number;
  private readonly entries: CachedQaEntry[];

  constructor(similarityThreshold = 0.88, entries: CachedQaEntry[] = VERIFIED_FAQ_CACHE) {
    this.similarityThreshold = similarityThreshold;
    this.entries = entries;
  }

  async lookup(query: string): Promise<{ entry: CachedQaEntry; similarity: number } | null> {
    let best: { entry: CachedQaEntry; similarity: number } | null = null;
    for (const entry of this.entries) {
      const sim = computeCacheSimilarity(query, entry);
      if (sim >= this.similarityThreshold && (!best || sim > best.similarity)) {
        best = { entry, similarity: sim };
      }
    }
    return best;
  }
}

export interface QaGatewayOptions {
  cacheAdapter?: SemanticCacheAdapter;
  ragAdapter?: StrictGroundedRagAdapter;
  injectedIndex?: SemanticIndexData;
  lessonId?: string;
}

const defaultCacheAdapter = new LocalSemanticCacheAdapter(0.88);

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
    badge: 'Edge-AI Tier 1',
    refused: false,
    answer,
    citations,
    latencyMs: 0,
    similarity: top.score
  };
}

/**
 * Execute the 3-Tier QA Funnel:
 *   0. Refusal Guardrail
 *   1. Tier 2 Verified Semantic Cache (>= 0.88)
 *   2. Tier 1 On-Device Edge-AI Worker (`semantic-index.json` < 15ms, $0)
 *   3. Tier 3 Optional StrictGroundedRagAdapter (if configured)
 */
export async function askQaFunnel(question: string, options?: QaGatewayOptions): Promise<QaResponse> {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () => Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) * 100) / 100;

  // 0. Guardrail first
  const refusal = evaluateRefusalGuardrail(question);
  if (refusal) {
    return { ...refusal, latencyMs: elapsed() };
  }

  // 1. Tier 2 Verified Semantic Cache (>= 0.88)
  const cache = options?.cacheAdapter ?? defaultCacheAdapter;
  const cached = await cache.lookup(question);
  if (cached) {
    return {
      tier: 'tier2_cache',
      badge: 'Verified Cache',
      refused: false,
      answer: cached.entry.answer,
      citations: cached.entry.citations,
      latencyMs: elapsed(),
      similarity: cached.similarity
    };
  }

  // 2. Tier 1 Dedicated Edge-AI Worker (Int8 Hybrid Semantic Index, $0 offline)
  const semanticRes = await workerClient.querySemantic(question, 4, options?.injectedIndex);
  if (semanticRes.hits.length > 0 && semanticRes.hits[0].score >= 0.16) {
    const resp = formatTier1Answer(semanticRes.hits);
    return { ...resp, latencyMs: semanticRes.latencyMs || elapsed() };
  }

  // 3. Tier 3 StrictGroundedRagAdapter (if plugged in by backend team)
  if (options?.ragAdapter?.isConfigured()) {
    const ragResp = await options.ragAdapter.query(question, { lessonId: options.lessonId });
    if (ragResp) return { ...ragResp, latencyMs: elapsed() };
  }

  return {
    tier: 'guardrail',
    badge: 'Guardrail',
    refused: true,
    answer:
      'Chưa tìm thấy tư liệu khớp trực tiếp trong gói SGK Lịch sử & Địa lí lớp 9 và Atlas hiện tại. Em hãy thử đặt câu hỏi cụ thể hơn theo tên sự kiện, mốc năm hoặc địa danh trong bài.',
    citations: [],
    latencyMs: elapsed()
  };
}
