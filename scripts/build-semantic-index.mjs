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

const VECTOR_DIM = 64;
const MAX_INDEX_BYTES = 300 * 1024;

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
  'ho chi minh': ['1975', '30 4', 'thong nhat'],
  'bach dang': ['song bach dang', 'ngo quyen', 'tran hung dao', '938', '1288']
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

function computeInt8Vector(unigrams, bigrams, idfMap) {
  const vec = new Float64Array(VECTOR_DIM);
  for (const tok of unigrams) {
    const w = idfMap.get(tok) ?? 1.0;
    const h = fnv1a(tok);
    const idx = h % VECTOR_DIM;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * w;
  }
  for (const bg of bigrams) {
    const h = fnv1a(`bg:${bg}`);
    const idx = h % VECTOR_DIM;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * 1.35;
  }
  let normSq = 0;
  for (let i = 0; i < VECTOR_DIM; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq) || 1;
  const out = new Array(VECTOR_DIM);
  for (let i = 0; i < VECTOR_DIM; i++) {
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

// 1. Index all Knowledge Graph nodes
for (const node of graph.nodes) {
  const text = `${node.label} ${node.year ?? ''} ${node.summary ?? ''} ${(node.tags ?? []).join(' ')}`;
  rawDocs.push({
    id: node.id,
    kind: 'graph_node',
    nodeType: node.type,
    title: node.label,
    snippet: (node.summary ?? node.label).slice(0, 160),
    deepLink: node.deepLink,
    text
  });
}

// 2. Index all checkpoints from the compiled lessons (for fast QA & Quick Review semantic lookup)
for (const file of fs.readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).sort()) {
  const lesson = JSON.parse(fs.readFileSync(path.join(lessonsDir, file), 'utf8'));
  for (const cp of lesson.checkpoints ?? []) {
    const optText = (cp.options ?? [])
      .filter((o) => o.isCorrect)
      .map((o) => `${o.text} ${o.explanation}`)
      .join(' ');
    const text = `${lesson.title} ${cp.prompt} ${optText} ${cp.guide ?? ''}`;
    rawDocs.push({
      id: `cp:${lesson.id}:${cp.id}`,
      kind: 'checkpoint',
      nodeType: 'concept',
      lessonId: lesson.id,
      title: cp.prompt.slice(0, 140),
      snippet: (optText || cp.guide || cp.prompt).slice(0, 160),
      deepLink: {
        targetType: 'lesson',
        id: lesson.id,
        ...(cp.sectionId ? { sceneId: cp.sectionId } : {})
      },
      text
    });
  }
}

// 3. Compute Document Frequency & Vietnamese IDF dictionary
const df = new Map();
const tokenizedDocs = rawDocs.map((doc) => {
  const { unigrams, bigrams } = tokenize(doc.text);
  const uniqUni = new Set(unigrams);
  for (const tok of uniqUni) df.set(tok, (df.get(tok) ?? 0) + 1);
  return { doc, unigrams, bigrams };
});

const N = tokenizedDocs.length;
const idfMap = new Map();
const idfObj = {};
// Keep IDF entries for tokens appearing in >= 1 doc, sorted cleanly; trim extreme rare noise if needed
for (const [tok, count] of [...df.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const val = Math.log((N - count + 0.5) / (count + 0.5) + 1);
  const rounded = Math.round(val * 1000) / 1000;
  idfMap.set(tok, rounded);
  idfObj[tok] = rounded;
}

// 4. Build compact Int8 vectors & top terms per doc
let totalLen = 0;
const docs = tokenizedDocs.map(({ doc, unigrams, bigrams }) => {
  totalLen += unigrams.length;
  const tf = new Map();
  for (const t of unigrams) tf.set(t, (tf.get(t) ?? 0) + 1);
  // Keep top 20 weighted terms per doc for fast BM25 inside worker while keeping JSON <= 300 KB
  const topTerms = [...tf.entries()]
    .sort((a, b) => b[1] * (idfMap.get(b[0]) ?? 1) - a[1] * (idfMap.get(a[0]) ?? 1))
    .slice(0, 20)
    .map(([t]) => t);
  const topBigrams = [...new Set(bigrams)].slice(0, 14);
  const vec = computeInt8Vector(unigrams, bigrams, idfMap);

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

const indexPayload = {
  schemaVersion: '1.0.0',
  dim: VECTOR_DIM,
  quantization: 'int8',
  avgDocLen: Math.round((totalLen / Math.max(1, docs.length)) * 100) / 100,
  synonyms: SYNONYMS,
  idf: idfObj,
  docs
};

const jsonStr = JSON.stringify(indexPayload);
const bytes = Buffer.byteLength(jsonStr, 'utf8');
if (bytes > MAX_INDEX_BYTES) {
  console.error(`ERROR: semantic-index.json (${(bytes / 1024).toFixed(2)} KB) exceeds 300 KB limit!`);
  process.exit(1);
}

fs.writeFileSync(outPath, jsonStr + '\n', 'utf8');
console.log(
  `Generated content/compiled/semantic-index.json (${docs.length} docs, ${Object.keys(idfObj).length} IDF terms, ${VECTOR_DIM}-dim Int8, ${(bytes / 1024).toFixed(2)} KB <= 300 KB).`
);
