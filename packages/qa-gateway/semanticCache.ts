/**
 * Tier 2 Semantic Cache Store (`packages/qa-gateway/semanticCache.ts`).
 * Supports 2 backends behind one contract (`SemanticCacheStore`):
 *   1. `LocalJsonCacheStore`: 100% offline/local default preloaded with verified Grade 9 FAQ entries
 *      strictly extracted from `content/compiled/` (4 SGK lessons + Atlas Hoàng Sa & Trường Sa).
 *   2. `EdgeKvCacheStore`: Upstash / Vercel KV REST API adapter (`KV_REST_API_URL`, `KV_REST_API_TOKEN`)
 *      with automatic fallback to `LocalJsonCacheStore` when offline or unconfigured.
 * Computes cosine similarity over L2-normalized synonym-expanded Vietnamese feature vectors;
 * hits >= 0.88 return immediately with `source: 'verified_cache'` and `llmCalls: 0`.
 */
import type { GraphDeepLink } from '@schemas/index';
import { foldVietnamese } from '@packages/edge-ai/hybridScorer';

export interface QaCitation {
  label: string;
  deepLink: GraphDeepLink;
}

export interface CachedQaEntry {
  id: string;
  canonicalQuestion: string;
  paraphrases?: string[];
  keywords: string[];
  answer: string;
  citations: QaCitation[];
}

export interface SemanticCacheLookupResult {
  entry: CachedQaEntry;
  similarity: number;
  source: 'verified_cache';
  llmCalls: 0;
}

export interface SemanticCacheStore {
  readonly similarityThreshold: number;
  lookup(query: string): Promise<SemanticCacheLookupResult | null>;
  set(entry: CachedQaEntry): Promise<void>;
}

const CACHE_SYNONYM_GROUPS: ReadonlyArray<readonly string[]> = [
  ['nep', 'chinh sach kinh te moi', 'kinh te moi'],
  ['le nin', 'lenin', 'v i le nin'],
  ['lien xo', 'lien bang xo viet', 'nga xo viet', 'nuoc nga'],
  ['dai suy thoai', 'khung hoang kinh te', 'suy thoai kinh te'],
  ['chinh sach moi', 'new deal'],
  ['ru do ven', 'roosevelt', 'f ru do ven'],
  ['xta lin grat', 'stalingrad'],
  ['chien tranh the gioi thu hai', 'cttg2', 'the chien 2', 'the chien thu hai'],
  ['hoang sa', 'quan dao hoang sa'],
  ['truong sa', 'quan dao truong sa'],
  ['gan di', 'gandhi', 'm gan di'],
  ['ngu tu', 'phong trao ngu tu'],
  ['truc thuoc', 'thuoc thanh pho', 'thuoc tinh'],
  ['dien bien phu', '7 5 1954'],
  ['chien dich ho chi minh', '30 4 1975', '30 thang 4 nam 1975', 'xuan 1975']
];

const CACHE_STOPWORDS = new Set([
  'la', 'gi', 'nao', 'sao', 'vi', 'tai', 'cua', 'va', 'o', 'co', 'duoc', 'trong', 'cho',
  'voi', 've', 'hay', 'em', 'hoi', 'nhu', 'the', 'khi', 'tu', 'den', 'nam', 'nhung', 'cac', 'mot'
]);

function canonicalizeForCache(text: string): string {
  let folded = foldVietnamese(text);
  for (const group of CACHE_SYNONYM_GROUPS) {
    const canon = group[0];
    for (let i = 1; i < group.length; i++) {
      if (folded.includes(group[i])) {
        folded = folded.replaceAll(group[i], canon);
      }
    }
  }
  return folded;
}

function buildNormalizedSparseVector(text: string): Map<string, number> {
  const canon = canonicalizeForCache(text);
  const tokens = canon.split(' ').filter((t) => t.length >= 2 && !CACHE_STOPWORDS.has(t));
  const vec = new Map<string, number>();

  for (const t of tokens) {
    vec.set(`u:${t}`, (vec.get(`u:${t}`) ?? 0) + 1.0);
  }
  for (let i = 0; i < tokens.length - 1; i++) {
    const bg = `b:${tokens[i]}_${tokens[i + 1]}`;
    vec.set(bg, (vec.get(bg) ?? 0) + 1.25);
  }

  let normSq = 0;
  for (const v of vec.values()) normSq += v * v;
  const norm = Math.sqrt(normSq) || 1;
  for (const [k, v] of vec.entries()) vec.set(k, v / norm);
  return vec;
}

export function cosineSparse(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const [k, v] of small.entries()) {
    const bv = big.get(k);
    if (bv !== undefined) dot += v * bv;
  }
  return Math.max(0, Math.min(1, dot));
}

/** Verified Grade 9 FAQ entries strictly grounded in `content/compiled/` (4 SGK lessons + Atlas). */
export const VERIFIED_FAQ_CACHE: CachedQaEntry[] = [
  {
    id: 'faq-nep-1921',
    canonicalQuestion: 'Vì sao nước Nga chuyển từ chính sách cộng sản thời chiến sang Chính sách kinh tế mới NEP năm 1921',
    paraphrases: [
      'Nguyên nhân nước Nga thực hiện NEP năm 1921 và kết quả đạt được',
      'Tại sao V. I. Lênin khởi xướng Chính sách kinh tế mới NEP tháng 3-1921'
    ],
    keywords: ['nep', 'chinh sach kinh te moi', 'cong san thoi chien', '1921', 'le nin'],
    answer:
      'Tháng 3-1921, sau nội chiến nước Nga gặp nhiều khó khăn nên Đảng Bôn-sê-vích do V. I. Lênin khởi xướng đã chuyển sang Chính sách kinh tế mới (NEP): bãi bỏ trưng thu lương thực thừa thay bằng thu thuế, cho phép tư nhân tự do buôn bán và mở nhà máy nhỏ, giúp sản xuất hồi phục và ổn định xã hội.',
    citations: [
      {
        label: 'Bài 1 · Mục 1: Nước Nga Xô viết trước khi Liên Xô thành lập (1918–1922)',
        deepLink: { targetType: 'lesson', id: 'bai-1-lien-xo', sceneId: 'sec-1' }
      }
    ]
  },
  {
    id: 'faq-ussr-1922-1937',
    canonicalQuestion: 'Thành tựu và hạn chế công cuộc xây dựng chủ nghĩa xã hội ở Liên Xô 1922 1945',
    paraphrases: [
      'Liên Xô thành lập năm 1922 đạt thành tựu công nghiệp hoá nào đến năm 1937',
      'Kết quả hai kế hoạch 5 năm và hạn chế của Liên Xô trước năm 1941'
    ],
    keywords: ['lien xo', '1922', '1937', 'cong nghiep hoa', 'ke hoach 5 nam', 'han che'],
    answer:
      'Cuối năm 1922 Liên Xô thành lập; qua hai kế hoạch 5 năm (1928–1932 và 1933–1937), đến năm 1937 Liên Xô vươn lên đứng đầu châu Âu và đứng thứ hai thế giới về sản lượng công nghiệp nặng, xoá nạn mù chữ. Tuy nhiên, tập thể hoá nông nghiệp diễn ra quá nhanh và đầu tư cho công nghiệp nhẹ còn quá thấp.',
    citations: [
      {
        label: 'Bài 1 · Mục 2: Liên Xô từ năm 1922 đến năm 1945',
        deepLink: { targetType: 'lesson', id: 'bai-1-lien-xo', sceneId: 'sec-2' }
      }
    ]
  },
  {
    id: 'faq-new-deal-1933',
    canonicalQuestion: 'Chính sách mới New Deal của Tổng thống Ru-dơ-ven giúp nước Mỹ vượt qua Đại suy thoái 1929 1933 như thế nào',
    paraphrases: [
      'Nội dung Chính sách mới của Ru-dơ-ven ở Mỹ trong Đại suy thoái 1929-1933',
      'Vì sao Mỹ chọn Chính sách mới để thoát khỏi khủng hoảng kinh tế 1929-1933'
    ],
    keywords: ['chinh sach moi', 'new deal', 'ru do ven', 'dai suy thoai', '1929', '1933', 'my'],
    answer:
      'Trước cuộc Đại suy thoái 1929–1933, Tổng thống F. Ru-dơ-ven thực hiện Chính sách mới (New Deal): nhà nước can thiệp điều tiết kinh tế, ban hành đạo luật phục hưng công nghiệp, giải quyết việc làm và cứu trợ xã hội, giúp Mỹ dần phục hồi kinh tế và duy trì thể chế dân chủ tư sản.',
    citations: [
      {
        label: 'Bài 2 · Châu Âu và nước Mỹ (1918–1945)',
        deepLink: { targetType: 'lesson', id: 'bai-2-chau-au-my', sceneId: 'sec-3' }
      }
    ]
  },
  {
    id: 'faq-asia-gandhi-ngutu',
    canonicalQuestion: 'Phong trào Ngũ Tứ ở Trung Quốc và đấu tranh bất bạo động của Gan-đi ở Ấn Độ có nét nổi bật gì',
    paraphrases: [
      'Vai trò của M. Gan-đi và Đảng Quốc đại trong phong trào độc lập ở Ấn Độ',
      'Diễn biến phong trào giải phóng dân tộc châu Á 1918 1945'
    ],
    keywords: ['gan di', 'an do', 'bat bao dong', 'ngu tu', 'trung quoc', 'chau a'],
    answer:
      'Ở Trung Quốc, phong trào Ngũ Tứ (4-5-1919) mở đầu cao trào chống đế quốc và phong kiến, tạo điều kiện thành lập Đảng Cộng sản Trung Quốc (1921). Ở Ấn Độ, Đảng Quốc đại do M. Gan-đi lãnh đạo tiến hành phong trào đấu tranh hoà bình, bất hợp tác, bất bạo động chống thực dân Anh.',
    citations: [
      {
        label: 'Bài 3 · Châu Á từ năm 1918 đến năm 1945',
        deepLink: { targetType: 'lesson', id: 'bai-3-chau-a', sceneId: 'sec-3' }
      }
    ]
  },
  {
    id: 'faq-stalingrad-1942',
    canonicalQuestion: 'Vì sao trận phản công Xta-lin-grát là bước ngoặt của Chiến tranh thế giới thứ hai',
    paraphrases: [
      'Ý nghĩa chiến thắng Xta-lin-grát năm 1942 1943 trong Chiến tranh thế giới thứ hai',
      'Trận Stalingrad tạo bước ngoặt thế chiến 2 như thế nào'
    ],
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
    paraphrases: [
      'Chủ quyền biển đảo Quần đảo Hoàng Sa Đà Nẵng và Quần đảo Trường Sa Khánh Hòa',
      'Hoàng Sa và Trường Sa thuộc thành phố tỉnh nào',
      'Hoàng Sa và Trường Sa trực thuộc Đà Nẵng hay Khánh Hòa'
    ],
    keywords: ['hoang sa', 'truong sa', 'thuoc', 'da nang', 'khanh hoa', 'chu quyen'],
    answer:
      'Quần đảo Hoàng Sa trực thuộc thành phố Đà Nẵng và Quần đảo Trường Sa trực thuộc tỉnh Khánh Hòa. Nhà nước Việt Nam đã xác lập và thực thi chủ quyền liên tục qua các thời kỳ lịch sử từ triều Nguyễn đến nay.',
    citations: [
      { label: 'Atlas: Quần đảo Hoàng Sa (Đà Nẵng)', deepLink: { targetType: 'atlas', id: 'hoang-sa' } },
      { label: 'Atlas: Quần đảo Trường Sa (Khánh Hòa)', deepLink: { targetType: 'atlas', id: 'truong-sa' } }
    ]
  },
  {
    id: 'faq-fascism-europe-1929-1939',
    canonicalQuestion: 'Vì sao Đức và I-ta-li-a chọn con đường phát xít hoá còn Anh và Pháp chọn cải cách sau Đại suy thoái 1929 1933',
    paraphrases: [
      'So sánh con đường thoát khủng hoảng kinh tế 1929 1933 của Anh Pháp với phát xít Đức I-ta-li-a',
      'Quá trình phát xít hoá ở Đức và I-ta-li-a sau Đại suy thoái 1929 1933'
    ],
    keywords: ['phat xit', 'duc', 'i ta li a', 'dai suy thoai', '1929', '1933', 'anh', 'phap'],
    answer:
      'Sau Đại suy thoái 1929–1933, Anh và Pháp có nhiều thuộc địa nên thực hiện cải cách kinh tế – xã hội để vượt qua khủng hoảng; trái lại, Đức và I-ta-li-a thiếu thuộc địa và bị ràng buộc bởi hệ thống Véc-xai nên thiết lập chế độ độc tài phát xít và đẩy mạnh tái vũ trang, đe doạ hoà bình thế giới.',
    citations: [
      {
        label: 'Bài 2 · Châu Âu và nước Mỹ (1918–1945)',
        deepLink: { targetType: 'lesson', id: 'bai-2-chau-au-my', sceneId: 'sec-2' }
      }
    ]
  },
  {
    id: 'faq-ww2-causes-end-1939-1945',
    canonicalQuestion: 'Nguyên nhân bùng nổ và kết cục của Chiến tranh thế giới thứ hai 1939 1945',
    paraphrases: [
      'Vì sao Chiến tranh thế giới thứ hai nổ ra năm 1939 và kết thúc năm 1945',
      'Nguyên nhân và kết cục Thế chiến thứ hai 1939 1945'
    ],
    keywords: ['chien tranh the gioi thu hai', '1939', '1945', 'nguyen nhan', 'ket cuc', 'ket thuc'],
    answer:
      'Chiến tranh thế giới thứ hai (1939–1945) bắt nguồn từ mâu thuẫn giữa các nước đế quốc về thị trường, thuộc địa cùng tham vọng xâm lược của phe phát xít Đức – I-ta-li-a – Nhật Bản. Chiến tranh kết thúc với thắng lợi thuộc về phe Đồng minh chống phát xít (Liên Xô, Mỹ, Anh và nhân dân thế giới), mở ra cục diện quốc tế mới.',
    citations: [
      {
        label: 'Bài 4 · Chiến tranh thế giới thứ hai (1939–1945)',
        deepLink: { targetType: 'lesson', id: 'bai-4-chien-tranh-the-gioi-2', sceneId: 'sec-1' }
      }
    ]
  },
  {
    id: 'faq-dien-bien-phu-1954',
    canonicalQuestion: 'Ý nghĩa lịch sử của chiến thắng Điện Biên Phủ ngày 7 5 1954 trong kháng chiến chống Pháp',
    paraphrases: [
      'Chiến dịch lịch sử Điện Biên Phủ 1954 có ý nghĩa gì đối với kháng chiến chống Pháp',
      'Kết quả chiến thắng Điện Biên Phủ năm 1954'
    ],
    keywords: ['dien bien phu', '1954', 'khang chien chong phap', 'y nghia', 'chien thang'],
    answer:
      'Chiến thắng lịch sử Điện Biên Phủ (7-5-1954) đập tan hoàn toàn tập đoàn cứ điểm mạnh nhất của thực dân Pháp ở Đông Dương, quyết định việc ký Hiệp định Giơ-ne-vơ và cổ vũ mạnh mẽ phong trào giải phóng dân tộc trên thế giới.',
    citations: [
      { label: 'Bài học: Chiến dịch lịch sử Điện Biên Phủ (1954)', deepLink: { targetType: 'lesson', id: 'dien-bien-phu-1954' } },
      { label: 'Atlas: Chiến trường Điện Biên Phủ', deepLink: { targetType: 'atlas', id: 'dien-bien-phu' } }
    ]
  },
  {
    id: 'faq-ho-chi-minh-1975',
    canonicalQuestion: 'Chiến dịch Hồ Chí Minh ngày 30 4 1975 giải phóng miền Nam thống nhất đất nước diễn ra và có ý nghĩa thế nào',
    paraphrases: [
      'Ý nghĩa đại thắng mùa Xuân 1975 và Chiến dịch Hồ Chí Minh 30 4 1975',
      'Chiến dịch Hồ Chí Minh 1975 thống nhất đất nước'
    ],
    keywords: ['chien dich ho chi minh', '1975', 'giai phong mien nam', 'thong nhat', 'y nghia'],
    answer:
      'Chiến dịch Hồ Chí Minh lịch sử (26 đến 30-4-1975) là trận quyết chiến chiến lược kết thúc thắng lợi cuộc Tổng tiến công và nổi dậy mùa Xuân 1975, giải phóng hoàn toàn miền Nam, thống nhất đất nước.',
    citations: [
      { label: 'Bài học: Chiến dịch Hồ Chí Minh (1975)', deepLink: { targetType: 'lesson', id: 'chien-dich-ho-chi-minh-1975' } },
      { label: 'Atlas: Dinh Độc Lập', deepLink: { targetType: 'atlas', id: 'dinh-doc-lap' } }
    ]
  }
];

function computeEntrySimilarity(query: string, entry: CachedQaEntry): number {
  const qVec = buildNormalizedSparseVector(query);
  const candidates = [entry.canonicalQuestion, ...(entry.paraphrases ?? [])];
  let bestCos = 0;
  for (const cand of candidates) {
    const cos = cosineSparse(qVec, buildNormalizedSparseVector(cand));
    if (cos > bestCos) bestCos = cos;
  }

  const qCanon = canonicalizeForCache(query);
  let kwHits = 0;
  for (const kw of entry.keywords) {
    if (qCanon.includes(canonicalizeForCache(kw))) kwHits++;
  }
  const kwCoverage = entry.keywords.length > 0 ? kwHits / Math.min(3, entry.keywords.length) : 0;

  // Normalized hybrid similarity: high cosine OR strong canonical keyword alignment (>= 3 key terms + topical overlap)
  const combined =
    kwHits >= 3 && bestCos >= 0.28
      ? Math.min(1, Math.max(bestCos, 0.45 * bestCos + 0.72 * Math.min(1, kwCoverage)))
      : Math.min(1, Math.max(bestCos, 0.55 * bestCos + 0.52 * Math.min(1, kwCoverage)));
  return Number(combined.toFixed(4));
}

export class LocalJsonCacheStore implements SemanticCacheStore {
  readonly similarityThreshold: number;
  private entries: CachedQaEntry[];

  constructor(similarityThreshold = 0.88, initialEntries: CachedQaEntry[] = VERIFIED_FAQ_CACHE) {
    this.similarityThreshold = similarityThreshold;
    this.entries = [...initialEntries];
  }

  async lookup(query: string): Promise<SemanticCacheLookupResult | null> {
    let best: { entry: CachedQaEntry; similarity: number } | null = null;
    for (const entry of this.entries) {
      const similarity = computeEntrySimilarity(query, entry);
      if (similarity >= this.similarityThreshold && (!best || similarity > best.similarity)) {
        best = { entry, similarity };
      }
    }
    if (!best) return null;
    return {
      entry: best.entry,
      similarity: best.similarity,
      source: 'verified_cache',
      llmCalls: 0
    };
  }

  async set(entry: CachedQaEntry): Promise<void> {
    const idx = this.entries.findIndex((e) => e.id === entry.id);
    if (idx >= 0) this.entries[idx] = entry;
    else this.entries.push(entry);
  }
}

export interface EdgeKvConfig {
  restUrl?: string;
  restToken?: string;
  keyPrefix?: string;
  similarityThreshold?: number;
}

/**
 * Upstash / Vercel KV REST API Semantic Cache Store with automatic local fallback.
 */
export class EdgeKvCacheStore implements SemanticCacheStore {
  readonly similarityThreshold: number;
  private readonly restUrl: string;
  private readonly restToken: string;
  private readonly keyPrefix: string;
  private readonly localFallback: LocalJsonCacheStore;

  constructor(config?: EdgeKvConfig) {
    this.similarityThreshold = config?.similarityThreshold ?? 0.88;
    this.restUrl = (config?.restUrl ?? '').replace(/\/+$/, '');
    this.restToken = config?.restToken ?? '';
    this.keyPrefix = config?.keyPrefix ?? 'cham-su:qa-cache:v1:';
    this.localFallback = new LocalJsonCacheStore(this.similarityThreshold);
  }

  isConfigured(): boolean {
    return Boolean(this.restUrl && this.restToken);
  }

  async lookup(query: string): Promise<SemanticCacheLookupResult | null> {
    // Always check fast in-memory verified FAQ cache first (0 network latency)
    const localHit = await this.localFallback.lookup(query);
    if (localHit) return localHit;
    if (!this.isConfigured()) return null;

    try {
      const key = `${this.keyPrefix}${canonicalizeForCache(query).slice(0, 96)}`;
      const res = await fetch(`${this.restUrl}/get/${encodeURIComponent(key)}`, {
        headers: { authorization: `Bearer ${this.restToken}` }
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as { result?: string | null };
      if (!payload?.result) return null;
      const entry = JSON.parse(payload.result) as CachedQaEntry;
      const similarity = computeEntrySimilarity(query, entry);
      if (similarity < this.similarityThreshold) return null;
      return { entry, similarity, source: 'verified_cache', llmCalls: 0 };
    } catch {
      return null;
    }
  }

  async set(entry: CachedQaEntry): Promise<void> {
    await this.localFallback.set(entry);
    if (!this.isConfigured()) return;
    try {
      const key = `${this.keyPrefix}${canonicalizeForCache(entry.canonicalQuestion).slice(0, 96)}`;
      await fetch(`${this.restUrl}/set/${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.restToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify(entry)
      });
    } catch {
      // Non-fatal KV write error; local fallback already updated
    }
  }
}
