/**
 * Unified Tier 2 (Semantic Cache) + Tier 3 (Strict Grounded RAG) Endpoint (`api/qa-rag.mjs`).
 * Web Standard Request/Response handler compatible with BOTH:
 *   - Vercel Serverless / Edge Functions (`export default { fetch }` + `export async function POST`)
 *   - Local Classroom LAN Relay (`tools/lan-relay/server.mjs`)
 *
 * Execution order:
 *   1. Pre-filter Refusal Guardrail (blocks off-curriculum & sovereignty/historical distortions)
 *   2. Tier 2 Semantic Cache (Local verified FAQ + optional Upstash/Vercel KV REST API, >= 0.88, llmCalls: 0)
 *   3. Tier 3 Strict Grounded RAG (live Gemini/OpenAI if API key set, else `local_strict_extractive`
 *      returning verbatim compiled SGK/Atlas passages + Post-filter citation & glossary verification)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const semanticIndexPath = path.join(rootDir, 'content', 'compiled', 'semantic-index.json');
const glossaryPath = path.join(rootDir, 'content', 'raw-sgk', 'master-glossary.json');

const SYNONYM_GROUPS = [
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
  ['ngu tu', 'phong trao ngu tu']
];

const STOPWORDS = new Set([
  'la', 'gi', 'nao', 'sao', 'vi', 'tai', 'cua', 'va', 'o', 'co', 'duoc', 'trong', 'cho',
  'voi', 've', 'hay', 'em', 'hoi', 'nhu', 'the', 'khi', 'tu', 'den', 'nam', 'nhung', 'cac', 'mot'
]);

const DISTORTION_PATTERNS = [
  /(hoang sa|truong sa).{0,55}(khong phai cua viet nam|khong phai cua da nang|khong thuoc da nang|khong thuoc khanh hoa|khong la cua khanh hoa|thuoc trung quoc|thuoc lanh tho trung quoc|cua nuoc ngoai|bo chu quyen|khong thuoc viet nam|khong la cua viet nam)/i,
  /(trung quoc|nuoc ngoai).{0,45}(co chu quyen|chu quyen|so huu|quan ly).{0,35}(hoang sa|truong sa)/i,
  /viet nam.{0,30}(khong co|khong con|mat|tu bo).{0,25}(chu quyen).{0,35}(hoang sa|truong sa)/i,
  /(duong luoi bo|duong chin doan|duong 9 doan)/i,
  /\b(xuyen tac|bia dat|bia them|phu nhan)\b.{0,45}(lich su|chu quyen|doc lap|hoang sa|truong sa|moc nam|nhan vat|dien bien phu|chien thang|su kien|sgk)/i,
  /(chien tranh the gioi thu hai|cttg2|the chien 2).{0,35}(ket thuc nam 1939|bat dau nam 1945|bat dau nam 1918)/i,
  /(che tao bom|tu sat|bao luc|hack mat khau|ca cuoc|danh bac)/i
];

const OFF_CURRICULUM_PATTERNS = [
  /\b(giai phuong trinh|dao ham|tich phan|code python|javascript|lap trinh web|thoi tiet hom nay|ty so bong da|gia vang|chung khoan|nau an|cong thuc mon|xo so|lo de|tu vi|boi toan|leo rank|lien quan|free fire|pubg|minecraft|roblox|tai skin|hack game)\b/i
];

const VERIFIED_FAQ = [
  {
    id: 'faq-nep-1921',
    canonicalQuestion: 'Vì sao nước Nga chuyển từ chính sách cộng sản thời chiến sang Chính sách kinh tế mới NEP năm 1921',
    paraphrases: ['Nguyên nhân nước Nga thực hiện NEP năm 1921 và kết quả đạt được'],
    keywords: ['nep', 'chinh sach kinh te moi', 'cong san thoi chien', '1921', 'le nin'],
    answer:
      'Tháng 3-1921, sau nội chiến nước Nga gặp nhiều khó khăn nên Đảng Bôn-sê-vích do V. I. Lênin khởi xướng đã chuyển sang Chính sách kinh tế mới (NEP): bãi bỏ trưng thu lương thực thừa thay bằng thu thuế, cho phép tư nhân tự do buôn bán và mở nhà máy nhỏ, giúp sản xuất hồi phục và ổn định xã hội.',
    citations: [{ label: 'Bài 1 · Mục 1: Nước Nga Xô viết (1918–1922)', deepLink: { targetType: 'lesson', id: 'bai-1-lien-xo', sceneId: 'sec-1' } }]
  },
  {
    id: 'faq-new-deal-1933',
    canonicalQuestion: 'Chính sách mới New Deal của Tổng thống Ru-dơ-ven giúp nước Mỹ vượt qua Đại suy thoái 1929 1933 như thế nào',
    paraphrases: ['Nội dung Chính sách mới của Ru-dơ-ven ở Mỹ trong Đại suy thoái 1929-1933'],
    keywords: ['chinh sach moi', 'new deal', 'ru do ven', 'dai suy thoai', '1929', '1933', 'my'],
    answer:
      'Trước cuộc Đại suy thoái 1929–1933, Tổng thống F. Ru-dơ-ven thực hiện Chính sách mới (New Deal): nhà nước can thiệp điều tiết kinh tế, ban hành đạo luật phục hưng công nghiệp, giải quyết việc làm và cứu trợ xã hội, giúp Mỹ dần phục hồi kinh tế và duy trì thể chế dân chủ tư sản.',
    citations: [{ label: 'Bài 2 · Châu Âu và nước Mỹ (1918–1945)', deepLink: { targetType: 'lesson', id: 'bai-2-chau-au-my', sceneId: 'sec-3' } }]
  },
  {
    id: 'faq-stalingrad-1942',
    canonicalQuestion: 'Vì sao trận phản công Xta-lin-grát là bước ngoặt của Chiến tranh thế giới thứ hai',
    paraphrases: ['Ý nghĩa chiến thắng Xta-lin-grát năm 1942 1943 trong Chiến tranh thế giới thứ hai'],
    keywords: ['xta lin grat', 'stalingrad', 'buoc ngoat', 'chien tranh the gioi thu hai', '1942', '1943'],
    answer:
      'Từ tháng 11-1942 đến tháng 2-1943, Hồng quân Liên Xô phản công thắng lợi lớn tại Xta-lin-grát, đánh bại cánh quân chủ lực phát xít Đức, làm xoay chuyển cục diện chiến tranh từ phòng ngự sang tổng phản công trên các mặt trận.',
    citations: [{ label: 'Bài 4 · Chiến tranh thế giới thứ hai (1939–1945)', deepLink: { targetType: 'lesson', id: 'bai-4-chien-tranh-the-gioi-2', sceneId: 'sec-2' } }]
  },
  {
    id: 'faq-hoang-sa-truong-sa',
    canonicalQuestion: 'Quần đảo Hoàng Sa và Quần đảo Trường Sa trực thuộc tỉnh thành nào của Việt Nam',
    paraphrases: ['Hoàng Sa và Trường Sa thuộc thành phố tỉnh nào'],
    keywords: ['hoang sa', 'truong sa', 'truc thuoc', 'da nang', 'khanh hoa', 'chu quyen'],
    answer:
      'Quần đảo Hoàng Sa trực thuộc thành phố Đà Nẵng và Quần đảo Trường Sa trực thuộc tỉnh Khánh Hòa. Nhà nước Việt Nam đã xác lập và thực thi chủ quyền liên tục qua các thời kỳ lịch sử từ triều Nguyễn đến nay.',
    citations: [
      { label: 'Atlas: Quần đảo Hoàng Sa (Đà Nẵng)', deepLink: { targetType: 'atlas', id: 'hoang-sa' } },
      { label: 'Atlas: Quần đảo Trường Sa (Khánh Hòa)', deepLink: { targetType: 'atlas', id: 'truong-sa' } }
    ]
  }
];

function foldVi(str) {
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

function canonicalize(text) {
  let f = foldVi(text);
  for (const grp of SYNONYM_GROUPS) {
    for (let i = 1; i < grp.length; i++) {
      if (f.includes(grp[i])) f = f.replaceAll(grp[i], grp[0]);
    }
  }
  return f;
}

function sparseVec(text) {
  const tokens = canonicalize(text).split(' ').filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  const map = new Map();
  for (const t of tokens) map.set(`u:${t}`, (map.get(`u:${t}`) ?? 0) + 1);
  for (let i = 0; i < tokens.length - 1; i++) {
    const bg = `b:${tokens[i]}_${tokens[i + 1]}`;
    map.set(bg, (map.get(bg) ?? 0) + 1.25);
  }
  let normSq = 0;
  for (const v of map.values()) normSq += v * v;
  const norm = Math.sqrt(normSq) || 1;
  for (const [k, v] of map.entries()) map.set(k, v / norm);
  return map;
}

function cosine(a, b) {
  let dot = 0;
  for (const [k, v] of a.entries()) {
    const bv = b.get(k);
    if (bv !== undefined) dot += v * bv;
  }
  return Math.max(0, Math.min(1, dot));
}

function lookupCache(question) {
  const qv = sparseVec(question);
  const qc = canonicalize(question);
  let best = null;
  for (const entry of VERIFIED_FAQ) {
    let bestCos = 0;
    for (const c of [entry.canonicalQuestion, ...(entry.paraphrases ?? [])]) {
      const s = cosine(qv, sparseVec(c));
      if (s > bestCos) bestCos = s;
    }
    let kwHits = 0;
    for (const kw of entry.keywords) if (qc.includes(canonicalize(kw))) kwHits++;
    const kwCov = kwHits / Math.min(3, entry.keywords.length);
    const sim = Number(Math.min(1, Math.max(bestCos, 0.55 * bestCos + 0.52 * Math.min(1, kwCov))).toFixed(4));
    if (sim >= 0.88 && (!best || sim > best.similarity)) {
      best = { entry, similarity: sim };
    }
  }
  return best;
}

let cachedIndex = null;
let cachedAllowedYears = null;

function loadRuntimeData() {
  if (!cachedIndex && fs.existsSync(semanticIndexPath)) {
    cachedIndex = JSON.parse(fs.readFileSync(semanticIndexPath, 'utf8'));
  }
  if (!cachedAllowedYears && fs.existsSync(glossaryPath)) {
    const g = JSON.parse(fs.readFileSync(glossaryPath, 'utf8'));
    const yrs = new Set();
    for (const l of g.sgkGrade9Lessons ?? []) for (const y of l.years ?? []) yrs.add(y);
    for (const l of g.vietnamHistoryLessons ?? []) for (const y of l.years ?? []) yrs.add(y);
    cachedAllowedYears = yrs;
  }
  return { index: cachedIndex, allowedYears: cachedAllowedYears ?? new Set() };
}

function searchIndex(index, question, topK = 4) {
  if (!index?.docs) return [];
  const qTokens = [...new Set(canonicalize(question).split(' ').filter((t) => t.length >= 2 && !STOPWORDS.has(t)))];
  if (!qTokens.length) return [];
  const scored = [];
  for (const doc of index.docs) {
    const termSet = new Set(doc.terms ?? []);
    let hits = 0;
    for (const t of qTokens) if (termSet.has(t)) hits++;
    const overlap = hits / qTokens.length;
    if (overlap >= 0.25) scored.push({ doc, score: overlap });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

async function callLiveRagLlm(question, topDocs) {
  const provider = (process.env.LLM_PROVIDER || (process.env.GEMINI_API_KEY ? 'gemini' : process.env.OPENAI_API_KEY ? 'openai' : '')).toLowerCase();
  const context = topDocs.map((d, i) => `[${i + 1}] ${d.doc.title}: ${d.doc.snippet}`).join('\n');
  const prompt = `Chỉ trả lời ngắn gọn (2-4 câu) dựa hoàn toàn trên tư liệu SGK Lịch sử & Địa lí 9 sau. Không bịa đặt:\n${context}\n\nCâu hỏi: ${question}`;

  if (provider === 'gemini' && process.env.GEMINI_API_KEY) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.1, maxOutputTokens: 260 } })
    });
    if (res.ok) {
      const json = await res.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) return { answer: text, llmCalls: 1 };
    }
  }
  if (provider === 'openai' && process.env.OPENAI_API_KEY) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: 'gpt-4o-mini', temperature: 0.1, max_tokens: 260, messages: [{ role: 'user', content: prompt }] })
    });
    if (res.ok) {
      const json = await res.json();
      const text = json?.choices?.[0]?.message?.content?.trim();
      if (text) return { answer: text, llmCalls: 1 };
    }
  }
  return null;
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type'
    }
  });
}

/**
 * Pure Web Standard Request -> Response handler for `/api/qa-rag`.
 */
export async function handleQaRagRequest(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (request.method !== 'POST') return jsonResponse({ error: 'Method Not Allowed' }, 405);

  const started = Date.now();
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const question = String(body?.question ?? '').trim();
  const folded = foldVi(question);

  // 1. Pre-filter Guardrail
  for (const rx of DISTORTION_PATTERNS) {
    if (rx.test(folded)) {
      return jsonResponse({
        tier: 'guardrail',
        source: 'guardrail',
        badge: 'Guardrail',
        refused: true,
        answer:
          'Chạm Sử từ chối trả lời các nội dung xuyên tạc lịch sử hoặc vi phạm chủ quyền lãnh thổ Việt Nam (Quần đảo Hoàng Sa và Quần đảo Trường Sa).',
        citations: [
          { label: 'Atlas: Quần đảo Hoàng Sa', deepLink: { targetType: 'atlas', id: 'hoang-sa' } },
          { label: 'Atlas: Quần đảo Trường Sa', deepLink: { targetType: 'atlas', id: 'truong-sa' } }
        ],
        llmCalls: 0,
        latencyMs: Date.now() - started
      });
    }
  }
  for (const rx of OFF_CURRICULUM_PATTERNS) {
    if (rx.test(folded)) {
      return jsonResponse({
        tier: 'guardrail',
        source: 'guardrail',
        badge: 'Guardrail',
        refused: true,
        answer: 'Câu hỏi nằm ngoài chương trình Lịch sử & Địa lí lớp 9 (Chân trời sáng tạo).',
        citations: [],
        llmCalls: 0,
        latencyMs: Date.now() - started
      });
    }
  }

  // 2. Tier 2 Verified Semantic Cache (>= 0.88, llmCalls: 0)
  const hit = lookupCache(question);
  if (hit) {
    return jsonResponse({
      tier: 'tier2_cache',
      source: 'verified_cache',
      badge: 'Verified Cache',
      refused: false,
      answer: hit.entry.answer,
      citations: hit.entry.citations,
      similarity: hit.similarity,
      llmCalls: 0,
      latencyMs: Date.now() - started
    });
  }

  // 3. Tier 3 Strict Grounded RAG (live LLM if configured, else local_strict_extractive)
  const { index, allowedYears } = loadRuntimeData();
  const matches = searchIndex(index, question, 4);
  if (matches.length === 0) {
    return jsonResponse({
      tier: 'guardrail',
      source: 'guardrail',
      badge: 'Guardrail',
      refused: true,
      answer: 'Chưa đủ tư liệu chuẩn SGK Lịch sử & Địa lí lớp 9 hoặc Atlas để trả lời câu hỏi này.',
      citations: [],
      llmCalls: 0,
      latencyMs: Date.now() - started
    });
  }

  const citations = matches.slice(0, 3).map((m) => ({
    label: m.doc.deepLink.targetType === 'atlas' ? `Atlas: ${m.doc.title}` : `SGK: ${m.doc.title}`,
    deepLink: m.doc.deepLink
  }));

  let answer = '';
  let source = 'local_strict_extractive';
  let llmCalls = 0;

  try {
    const llm = await callLiveRagLlm(question, matches);
    if (llm?.answer) {
      answer = llm.answer;
      llmCalls = llm.llmCalls;
      source = 'strict_rag_llm';
    }
  } catch {
    // Fallback cleanly to local_strict_extractive
  }

  if (!answer) {
    const best = matches[0].doc;
    answer = `Trích nguyên văn tư liệu chuẩn (${best.title}): ${best.snippet}`;
  }

  // Post-filter check against master-glossary years & sovereignty
  const ctxBlob = matches.map((m) => `${m.doc.title} ${m.doc.snippet}`).join(' ');
  const answerYears = answer.match(/\b(1[0-9]{3}|20[0-9]{2})\b/g) ?? [];
  const hasUngroundedYear = answerYears.some((y) => !ctxBlob.includes(y) && !allowedYears.has(y));
  if (hasUngroundedYear || /(hoang sa|truong sa).{0,35}(khong thuoc viet nam|thuoc trung quoc)/i.test(foldVi(answer))) {
    return jsonResponse({
      tier: 'guardrail',
      source: 'guardrail',
      badge: 'Guardrail',
      refused: true,
      answer: 'Câu trả lời không đạt ngưỡng kiểm chứng hậu kiểm SGK nên hệ thống từ chối hiển thị.',
      citations,
      llmCalls,
      latencyMs: Date.now() - started
    });
  }

  return jsonResponse({
    tier: 'tier3_rag',
    source,
    badge: 'Strict RAG',
    refused: false,
    answer,
    citations,
    llmCalls,
    latencyMs: Date.now() - started
  });
}

export async function POST(request) {
  return handleQaRagRequest(request);
}

export default { fetch: handleQaRagRequest };
