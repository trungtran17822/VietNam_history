/**
 * Pure, Zero-Dependency Vietnamese Hybrid Scorer (0 MB extra download, 100% offline, < 15ms).
 * Combines:
 *   1. BM25 term weighting against pre-computed Vietnamese IDF dictionary
 *   2. Normalized Vietnamese bi-gram overlap
 *   3. Cosine similarity over Int8 [-127..127] quantized dense vectors
 * Runs inside Dedicated Web Worker (`semanticWorker.ts`) off the Main Thread.
 */
import type { RubricItem } from '@schemas/index';

export interface SemanticIndexDoc {
  id: string;
  kind: 'graph_node' | 'checkpoint';
  nodeType: string;
  lessonId?: string;
  title: string;
  snippet: string;
  deepLink: { targetType: 'lesson' | 'atlas'; id: string; sceneId?: string };
  len: number;
  terms: string[];
  bigrams: string[];
  vec: number[];
}

export interface SemanticIndexData {
  schemaVersion: string;
  dim: number;
  quantization: 'int8';
  avgDocLen: number;
  synonyms: Record<string, string[]>;
  idf: Record<string, number>;
  docs: SemanticIndexDoc[];
}

export interface SemanticHit {
  id: string;
  kind: 'graph_node' | 'checkpoint';
  nodeType: string;
  lessonId?: string;
  title: string;
  snippet: string;
  deepLink: { targetType: 'lesson' | 'atlas'; id: string; sceneId?: string };
  score: number;
  bm25: number;
  bigram: number;
  cosine: number;
}

export interface SemanticQueryResult {
  query: string;
  mode: 'hybrid-int8' | 'webgpu-onnx';
  latencyMs: number;
  hits: SemanticHit[];
}

export interface RubricNodeBreakdown {
  nodeId: string;
  concept: string;
  weight: number;
  covered: boolean;
  matchedKeywords: string[];
  triggeredContradictions: string[];
}

export interface RubricScoreResult {
  rubricId: string;
  score: number; // 0..100
  matchedConcepts: string[];
  missingConcepts: string[];
  contradictions: string[];
  nodeResults: RubricNodeBreakdown[];
  latencyMs: number;
}

const STOPWORDS = new Set([
  'va', 'cua', 'la', 'co', 'cho', 'trong', 'cac', 'nhung', 'mot', 'nhu', 've', 'voi',
  'duoc', 'tai', 'tu', 'den', 'nam', 'khi', 'sau', 'truoc', 'do', 'vi', 'nhieu', 'da',
  'se', 'dang', 'hay', 'nao', 'gi', 'sao', 'bai', 'muc', 'giai', 'doan', 'theo', 'tren'
]);

export function foldVietnamese(str: string): string {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeWithSynonyms(
  query: string,
  synonyms: Record<string, string[]>
): { unigrams: string[]; bigrams: string[] } {
  const folded = foldVietnamese(query);
  if (!folded) return { unigrams: [], bigrams: [] };
  const raw = folded.split(' ').filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  const expanded = [...raw];
  for (const [key, alts] of Object.entries(synonyms)) {
    if (folded.includes(key)) {
      for (const alt of alts) {
        for (const tok of foldVietnamese(alt).split(' ')) {
          if (tok.length >= 2 && !STOPWORDS.has(tok)) expanded.push(tok);
        }
      }
    }
  }
  const bigrams: string[] = [];
  for (let i = 0; i < raw.length - 1; i++) {
    bigrams.push(`${raw[i]}_${raw[i + 1]}`);
  }
  return { unigrams: [...new Set(expanded)], bigrams: [...new Set(bigrams)] };
}

function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function encodeQueryInt8(
  unigrams: string[],
  bigrams: string[],
  idf: Record<string, number>,
  dim: number
): Int8Array {
  const vec = new Float64Array(dim);
  for (const tok of unigrams) {
    const w = idf[tok] ?? 1.0;
    const h = fnv1a(tok);
    vec[h % dim] += ((h & 1) === 0 ? 1 : -1) * w;
  }
  for (const bg of bigrams) {
    const h = fnv1a(`bg:${bg}`);
    vec[h % dim] += ((h & 1) === 0 ? 1 : -1) * 1.35;
  }
  let normSq = 0;
  for (let i = 0; i < dim; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq) || 1;
  const out = new Int8Array(dim);
  for (let i = 0; i < dim; i++) {
    out[i] = Math.max(-127, Math.min(127, Math.round((vec[i] / norm) * 127)));
  }
  return out;
}

function cosineInt8(a: Int8Array, b: readonly number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const av = a[i];
    const bv = b[i] ?? 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Hybrid Vietnamese semantic search (BM25 + Bi-gram + Int8 Cosine), < 15ms offline.
 */
export function queryHybridSemanticIndex(
  index: SemanticIndexData,
  query: string,
  topK = 5
): SemanticQueryResult {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { unigrams, bigrams } = tokenizeWithSynonyms(query, index.synonyms);

  if (unigrams.length === 0) {
    return {
      query,
      mode: 'hybrid-int8',
      latencyMs: 0,
      hits: []
    };
  }

  const qVec = encodeQueryInt8(unigrams, bigrams, index.idf, index.dim);
  const k1 = 1.2;
  const b = 0.75;
  const avgLen = Math.max(1, index.avgDocLen);

  const foldedQuery = foldVietnamese(query);
  const scored: SemanticHit[] = [];

  for (const doc of index.docs) {
    const termSet = new Set(doc.terms);
    let bm25Raw = 0;
    let maxBm25 = 0;
    for (const tok of unigrams) {
      const idf = index.idf[tok] ?? 1.0;
      maxBm25 += idf;
      if (termSet.has(tok)) {
        const tfNorm = (1 * (k1 + 1)) / (1 + k1 * (1 - b + b * (doc.len / avgLen)));
        bm25Raw += idf * tfNorm;
      }
    }
    const bm25 = maxBm25 > 0 ? Math.min(1, bm25Raw / maxBm25) : 0;

    let bigramOverlap = 0;
    if (bigrams.length > 0 && doc.bigrams.length > 0) {
      const bgSet = new Set(doc.bigrams);
      let hits = 0;
      for (const bg of bigrams) {
        if (bgSet.has(bg)) hits++;
      }
      bigramOverlap = hits / bigrams.length;
    }

    const cosine = Math.max(0, cosineInt8(qVec, doc.vec));
    const foldedTitle = foldVietnamese(doc.title);
    const titleBoost = foldedTitle.length >= 6 && foldedQuery.includes(foldedTitle) ? 0.14 : 0;
    const score = Number(Math.min(1, 0.48 * bm25 + 0.27 * bigramOverlap + 0.25 * cosine + titleBoost).toFixed(4));
    if (score > 0.08) {
      scored.push({
        id: doc.id,
        kind: doc.kind,
        nodeType: doc.nodeType,
        lessonId: doc.lessonId,
        title: doc.title,
        snippet: doc.snippet,
        deepLink: doc.deepLink,
        score,
        bm25: Number(bm25.toFixed(3)),
        bigram: Number(bigramOverlap.toFixed(3)),
        cosine: Number(cosine.toFixed(3))
      });
    }
  }

  scored.sort((a, bHit) => bHit.score - a.score);
  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;

  return {
    query,
    mode: 'hybrid-int8',
    latencyMs: Math.round(elapsed * 100) / 100,
    hits: scored.slice(0, topK)
  };
}

const GLOBAL_CONTRADICTION_PATTERNS: Array<{ pattern: RegExp; warning: string }> = [
  {
    pattern: /(hoang sa|truong sa).{0,30}(khong thuoc|khong phai cua viet nam|thuoc trung quoc)/i,
    warning: 'Nhận định sai lệch về chủ quyền: Quần đảo Hoàng Sa (TP. Đà Nẵng) và Quần đảo Trường Sa (tỉnh Khánh Hòa) thuộc chủ quyền của Việt Nam.'
  },
  {
    pattern: /(chien tranh the gioi thu hai|cttg2).{0,25}(ket thuc nam 1939|bat dau nam 1945|bat dau nam 1918)/i,
    warning: 'Sai lệch mốc thời gian: Chiến tranh thế giới thứ hai diễn ra từ năm 1939 đến năm 1945.'
  },
  {
    pattern: /(chinh sach kinh te moi|nep).{0,30}(cam buon ban|trung thu luong thuc thua|nam 1945)/i,
    warning: 'Sai lệch nội dung lịch sử: NEP (3-1921) bãi bỏ trưng thu lương thực thừa, thay bằng thuế lương thực và cho phép tư nhân tự do buôn bán.'
  }
];

/** Off-main-thread Micro-Rubric deterministic concept scoring (Zero-API cost). */
export function scoreRubricAnswer(answerText: string, rubric: RubricItem): RubricScoreResult {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const normalizedNfc = String(answerText ?? '').normalize('NFC').toLowerCase();
  const folded = foldVietnamese(answerText);
  let totalWeight = 0;
  let earnedWeight = 0;
  const matchedConcepts: string[] = [];
  const missingConcepts: string[] = [];
  const contradictions: string[] = [];
  const nodeResults: RubricNodeBreakdown[] = [];

  for (const rule of GLOBAL_CONTRADICTION_PATTERNS) {
    if (rule.pattern.test(folded)) {
      contradictions.push(rule.warning);
    }
  }

  for (const node of rubric.rubricNodes) {
    totalWeight += node.weight;
    const triggers = node.contradictionTriggers.filter((tr) => {
      const f = foldVietnamese(tr);
      return f.length >= 2 && (folded.includes(f) || normalizedNfc.includes(tr.normalize('NFC').toLowerCase()));
    });
    if (triggers.length > 0) {
      contradictions.push(...triggers.map((t) => `Phát hiện nhận định mâu thuẫn: "${t}"`));
    }

    const rawCandidates = [...node.requiredKeywords, ...node.synonyms];
    const matchedKeywords: string[] = [];
    for (const kw of rawCandidates) {
      const kwNfc = kw.normalize('NFC').toLowerCase().trim();
      const kwFolded = foldVietnamese(kw);
      if (kwFolded.length < 2) continue;
      if (normalizedNfc.includes(kwNfc) || folded.includes(kwFolded)) {
        matchedKeywords.push(kw);
      } else {
        // Check phrase token coverage for longer textbook clauses (>= 3 words)
        const kwTokens = kwFolded.split(' ').filter((t) => t.length >= 2 && !STOPWORDS.has(t));
        if (kwTokens.length >= 3) {
          const hitCount = kwTokens.filter((t) => folded.includes(t)).length;
          if (hitCount / kwTokens.length >= 0.65) {
            matchedKeywords.push(kw);
          }
        }
      }
    }

    const covered = matchedKeywords.length > 0 && triggers.length === 0;
    if (covered) {
      earnedWeight += node.weight;
      matchedConcepts.push(node.concept);
    } else {
      missingConcepts.push(node.concept);
    }

    nodeResults.push({
      nodeId: node.id,
      concept: node.concept,
      weight: node.weight,
      covered,
      matchedKeywords: [...new Set(matchedKeywords)],
      triggeredContradictions: triggers
    });
  }

  const penalty = Math.min(0.5, contradictions.length * 0.25);
  const ratio = totalWeight > 0 ? Math.max(0, earnedWeight / totalWeight - penalty) : 0;
  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;

  return {
    rubricId: rubric.id,
    score: Math.round(ratio * 100),
    matchedConcepts,
    missingConcepts,
    contradictions: [...new Set(contradictions)],
    nodeResults,
    latencyMs: Math.round(elapsed * 100) / 100
  };
}
