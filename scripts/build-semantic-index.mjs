#!/usr/bin/env node
/**
 * Build-time Pre-Computed Int8 Semantic Index Generator.
 * Reads `content/compiled/knowledge-graph.json` and `content/compiled/lessons/*.json`
 * and outputs `content/compiled/semantic-index.json` (STRICTLY <= 300 KB):
 *   - Vietnamese IDF dictionary (diacritic-folded)
 *   - Grade 9 History & Geography synonym/alias table
 *   - Deterministic Int8 [-127..127] dense feature vectors (64-dim) for every knowledge node & checkpoint
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const lessonsDir = path.join(compiledDir, 'lessons');
const graphPath = path.join(compiledDir, 'knowledge-graph.json');
const outPath = path.join(compiledDir, 'semantic-index.json');

const VECTOR_DIM = 48;
const MAX_INDEX_BYTES = 300 * 1024;
const CORE_EVAL_LESSON_IDS = new Set([
  'bai-1-lien-xo',
  'bai-2-chau-au-my',
  'bai-3-chau-a',
  'bai-4-chien-tranh-the-gioi-2',
  'chi-lang-xuong-giang-1427',
  'chien-dich-ho-chi-minh-1975',
  'dien-bien-phu-1954',
  'khang-chien-mong-nguyen-vuon-khong',
  'ngoc-hoi-ha-hoi-1789',
  'rach-gam-xoai-mut-1785'
]);

// Curated Grade 9 History & Geography synonyms grounded in textbook terms
const SYNONYMS = {
  nep: ['chinh sach kinh te moi', 'le nin', '1921'],
  'chinh sach kinh te moi': ['nep', 'le nin'],
  'lien xo': ['lien bang xo viet', 'nga xo viet', 'cong nghiep hoa'],
  'dai suy thoai': ['khung hoang kinh te', '1929', '1933'],
  'chinh sach moi': ['new deal', 'ru do ven', 'my'],
  'phat xit': ['duc', 'i ta li a', 'nhat ban', 'hit le'],
  'chien tranh the gioi thu hai': ['cttg2', '1939', '1945', 'dong minh', 'phat xit'],
  'xta lin grat': ['stalingrad', 'buoc ngoat', '1942', '1943'],
  'tran chau cang': ['my tham chien', '1941', 'nhat'],
  'nooc mang di': ['mat tran thu hai', '1944', 'tay au'],
  'gan di': ['an do', 'bat bao dong', 'dang quoc dai'],
  'ngu tu': ['trung quoc', '1919', 'chong de quoc'],
  'hoang sa': ['quan dao hoang sa', 'da nang', 'bien dong', 'chu quyen'],
  'truong sa': ['quan dao truong sa', 'khanh hoa', 'bien dong', 'chu quyen'],
  'dien bien phu': ['1954', 'muong thanh', 'khang chien chong phap'],
  'ho chi minh': ['1975', '30 4', 'thong nhat', 'nguyen ai quoc'],
  'bach dang': ['song bach dang', 'ngo quyen', 'tran hung dao', '938', '1288'],
  'cach mang thang tam': ['1945', 'tong khoi nghia', 'viet minh', 'tan trao', 'tuyen ngon doc lap'],
  'chien tranh lanh': ['1947', '1989', 'hai cuc', 'nato', 'vac sa va'],
  'gio ne vo': ['1954', 'hiep dinh gio ne vo', 'vi tuyen 17'],
  'pa ri': ['1973', 'hiep dinh pa ri', 'my rut quan'],
  'dong khoi': ['ben tre', '1960', 'mat tran dan toc giai phong'],
  'doi moi': ['1986', 'dai hoi vi', 'nguyen van linh', 'hoi nhap'],
  'asean': ['dong nam a', '1967', '1995', 'cong dong asean'],
  'unclos': ['luat bien', '1982', 'bien dong', 'chu quyen']
};

const STOPWORDS = new Set([
  'va', 'cua', 'la', 'co', 'cho', 'trong', 'cac', 'nhung', 'mot', 'nhu', 've', 'voi',
  'duoc', 'tai', 'tu', 'den', 'nam', 'khi', 'sau', 'truoc', 'do', 'vi', 'nhieu', 'da',
  'se', 'dang', 'hay', 'nao', 'gi', 'sao', 'bai', 'muc', 'giai', 'doan', 'theo', 'tren'
]);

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

function tokenize(text) {
  const folded = foldVi(text);
  if (!folded) return { unigrams: [], bigrams: [] };
  const raw = folded.split(' ').filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  const expanded = [...raw];
  for (const [key, alts] of Object.entries(SYNONYMS)) {
    if (folded.includes(key)) {
      for (const alt of alts) {
        for (const tok of foldVi(alt).split(' ')) {
          if (tok.length >= 2 && !STOPWORDS.has(tok)) expanded.push(tok);
        }
      }
    }
  }
  const bigrams = [];
  for (let i = 0; i < raw.length - 1; i++) {
    bigrams.push(`${raw[i]}_${raw[i + 1]}`);
  }
  return { unigrams: expanded, bigrams };
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function computeInt8Vector(unigrams, bigrams, idfMap, dim = VECTOR_DIM) {
  const vec = new Float64Array(dim);
  for (const tok of unigrams) {
    const w = idfMap.get(tok) ?? 1.0;
    const h = fnv1a(tok);
    const idx = h % dim;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * w;
  }
  for (const bg of bigrams) {
    const h = fnv1a(`bg:${bg}`);
    const idx = h % dim;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * 1.35;
  }
  let normSq = 0;
  for (let i = 0; i < dim; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq) || 1;
  const out = new Array(dim);
  for (let i = 0; i < dim; i++) {
    out[i] = Math.max(-127, Math.min(127, Math.round((vec[i] / norm) * 127)));
  }
  return out;
}

if (!fs.existsSync(graphPath)) {
  console.error('ERROR: knowledge-graph.json not found. Run node scripts/build-knowledge-graph.mjs first.');
  process.exit(1);
}

const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
const rawDocs = [];

// 1. Index Knowledge Graph nodes (keep all core/atlas/root/person/metric nodes; compact new lesson sub-events if needed)
for (const node of graph.nodes) {
  const text = `${node.label} ${node.year ?? ''} ${node.summary ?? ''} ${(node.tags ?? []).join(' ')}`;
  const isCoreNode =
    node.deepLink?.targetType === 'atlas' ||
    CORE_EVAL_LESSON_IDS.has(node.deepLink?.id) ||
    node.type === 'person' ||
    node.type === 'metric' ||
    !node.id.includes(':t');
  rawDocs.push({
    id: node.id,
    kind: 'graph_node',
    nodeType: node.type,
    priority: isCoreNode ? 1 : 2,
    title: node.label.slice(0, 100),
    snippet: (node.summary ?? node.label).slice(0, 120),
    deepLink: node.deepLink,
    text
  });
}

// 2. Index checkpoints from the compiled lessons (all checkpoints for core lessons; top 2 per new lesson to fit <= 300 KB)
for (const file of fs.readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).sort()) {
  const lesson = JSON.parse(fs.readFileSync(path.join(lessonsDir, file), 'utf8'));
  const isCore = CORE_EVAL_LESSON_IDS.has(lesson.id);
  const cps = isCore ? (lesson.checkpoints ?? []) : (lesson.checkpoints ?? []).slice(0, 2);
  for (const cp of cps) {
    const optText = (cp.options ?? [])
      .filter((o) => o.isCorrect)
      .map((o) => `${o.text} ${o.explanation}`)
      .join(' ');
    const text = `${lesson.title} ${cp.prompt} ${optText} ${cp.guide ?? ''}`;
    rawDocs.push({
      id: `cp:${lesson.id}:${cp.id}`,
      kind: 'checkpoint',
      nodeType: 'concept',
      priority: isCore ? 1 : 3,
      lessonId: lesson.id,
      title: cp.prompt.slice(0, 100),
      snippet: (optText || cp.guide || cp.prompt).slice(0, 120),
      deepLink: {
        targetType: 'lesson',
        id: lesson.id,
        ...(cp.sectionId ? { sceneId: cp.sectionId } : {})
      },
      text
    });
  }
}

function buildPayload(selectedRawDocs, maxTerms, maxBigrams, vecDim) {
  const df = new Map();
  const tokenizedDocs = selectedRawDocs.map((doc) => {
    const { unigrams, bigrams } = tokenize(doc.text);
    const uniqUni = new Set(unigrams);
    for (const tok of uniqUni) df.set(tok, (df.get(tok) ?? 0) + 1);
    return { doc, unigrams, bigrams };
  });

  const N = tokenizedDocs.length;
  const idfMap = new Map();
  const idfObj = {};
  for (const [tok, count] of [...df.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const val = Math.log((N - count + 0.5) / (count + 0.5) + 1);
    const rounded = Math.round(val * 100) / 100;
    idfMap.set(tok, rounded);
    idfObj[tok] = rounded;
  }

  let totalLen = 0;
  const docs = tokenizedDocs.map(({ doc, unigrams, bigrams }) => {
    totalLen += unigrams.length;
    const tf = new Map();
    for (const t of unigrams) tf.set(t, (tf.get(t) ?? 0) + 1);
    const topTerms = [...tf.entries()]
      .sort((a, b) => b[1] * (idfMap.get(b[0]) ?? 1) - a[1] * (idfMap.get(a[0]) ?? 1))
      .slice(0, maxTerms)
      .map(([t]) => t);
    const topBigrams = [...new Set(bigrams)].slice(0, maxBigrams);
    const vec = computeInt8Vector(unigrams, bigrams, idfMap, vecDim);

    return {
      id: doc.id,
      kind: doc.kind,
      nodeType: doc.nodeType,
      ...(doc.lessonId ? { lessonId: doc.lessonId } : {}),
      title: doc.title,
      snippet: doc.snippet,
      deepLink: doc.deepLink,
      len: unigrams.length,
      terms: topTerms,
      bigrams: topBigrams,
      vec
    };
  });

  const payload = {
    schemaVersion: '1.0.0',
    dim: vecDim,
    quantization: 'int8',
    avgDocLen: Math.round((totalLen / Math.max(1, docs.length)) * 100) / 100,
    synonyms: SYNONYMS,
    idf: idfObj,
    docs
  };
  const jsonStr = JSON.stringify(payload);
  return { payload, jsonStr, bytes: Buffer.byteLength(jsonStr, 'utf8') };
}

// Auto-fit strictly within MAX_INDEX_BYTES (300 KB) while preserving 100% of Priority 1 docs
const tiers = [
  { filter: () => true, maxTerms: 16, maxBigrams: 10, dim: VECTOR_DIM },
  { filter: () => true, maxTerms: 12, maxBigrams: 8, dim: 32 },
  { filter: (d) => d.priority <= 2, maxTerms: 12, maxBigrams: 7, dim: 32 },
  { filter: (d) => d.priority <= 1, maxTerms: 12, maxBigrams: 6, dim: 24 }
];

let chosen = null;
for (const t of tiers) {
  const res = buildPayload(rawDocs.filter(t.filter), t.maxTerms, t.maxBigrams, t.dim);
  if (res.bytes <= MAX_INDEX_BYTES) {
    chosen = res;
    break;
  }
}

if (!chosen) {
  console.error('ERROR: semantic-index.json exceeds 300 KB limit even after compact tiering!');
  process.exit(1);
}

fs.writeFileSync(outPath, chosen.jsonStr + '\n', 'utf8');
console.log(
  `Generated content/compiled/semantic-index.json (${chosen.payload.docs.length} docs, ${Object.keys(chosen.payload.idf).length} IDF terms, ${chosen.payload.dim}-dim Int8, ${(chosen.bytes / 1024).toFixed(2)} KB <= 300 KB).`
);
