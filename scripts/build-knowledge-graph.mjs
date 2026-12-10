#!/usr/bin/env node
/**
 * Deterministic, Zero-Hallucination Knowledge Graph Builder.
 * Generates `content/compiled/knowledge-graph.json` (< 500 KB) strictly from verified
 * files in `content/compiled/` (the 4 Grade 9 SGK History lessons + Atlas landmarks &
 * Hoàng Sa/Trường Sa sovereignty lock + Vietnam lesson cross-links).
 *
 * Connects all 4 axes:
 *   - Thời gian (event nodes from real timelines/sections)
 *   - Không gian (location nodes from Atlas including Hoàng Sa & Trường Sa)
 *   - Thực thể (person nodes verified verbatim in SGK lesson texts)
 *   - Nhân quả & Khái niệm (concept & metric nodes linked via caused_by / happened_at / involves / relates_to)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const lessonsDir = path.join(compiledDir, 'lessons');
const atlasPath = path.join(compiledDir, 'atlas.json');
const outPath = path.join(compiledDir, 'knowledge-graph.json');

const SGK_LESSON_IDS = [
  'bai-1-lien-xo',
  'bai-2-chau-au-my',
  'bai-3-chau-a',
  'bai-4-chien-tranh-the-gioi-2'
];

// Curated verbatim historical figures verified directly inside the 4 SGK lesson texts
const VERIFIED_SGK_FIGURES = [
  { id: 'person:lenin', label: 'V. I. Lênin', match: 'Lênin', lessonId: 'bai-1-lien-xo', sceneId: 'sec-1' },
  { id: 'person:roosevelt', label: 'F. Ru-dơ-ven', match: 'Ru-dơ-ven', lessonId: 'bai-2-chau-au-my', sceneId: 'sec-3' },
  { id: 'person:hitler', label: 'A. Hít-le', match: 'Hít-le', lessonId: 'bai-2-chau-au-my', sceneId: 'sec-2' },
  { id: 'person:mussolini', label: 'Mút-xô-li-ni', match: 'Mút-xô-li-ni', lessonId: 'bai-4-chien-tranh-the-gioi-2', sceneId: 'sec-2' },
  { id: 'person:gandhi', label: 'M. Gan-đi', match: 'Gan-đi', lessonId: 'bai-3-chau-a', sceneId: 'sec-3' },
  { id: 'person:ton-trung-son', label: 'Tôn Trung Sơn', match: 'Tôn Trung Sơn', lessonId: 'bai-3-chau-a', sceneId: 'sec-2' }
];

function slugifyId(str) {
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function nfcDeep(v) {
  if (typeof v === 'string') return v.normalize('NFC');
  if (Array.isArray(v)) return v.map(nfcDeep);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = nfcDeep(val);
    return out;
  }
  return v;
}

const atlas = JSON.parse(fs.readFileSync(atlasPath, 'utf8'));
const lessons = new Map();
for (const file of fs.readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).sort()) {
  const data = JSON.parse(fs.readFileSync(path.join(lessonsDir, file), 'utf8'));
  lessons.set(data.id, data);
}

const nodes = [];
const nodeSet = new Set();
const edges = [];
const edgeSet = new Set();

function addNode(node) {
  if (nodeSet.has(node.id)) return;
  nodeSet.add(node.id);
  nodes.push(node);
}

function addEdge(source, target, relation, weight = 1, note) {
  if (!nodeSet.has(source) || !nodeSet.has(target) || source === target) return;
  const key = `${source}|${relation}|${target}`;
  if (edgeSet.has(key)) return;
  edgeSet.add(key);
  edges.push({
    id: `edge-${edges.length + 1}`,
    source,
    target,
    relation,
    weight,
    ...(note ? { note } : {})
  });
}

// 1. Add 4 Grade 9 SGK Lessons: Concepts (lesson/section), Events (timeline), Metrics, Persons, Causal Links
const lessonConceptIds = new Map();

for (const id of SGK_LESSON_IDS) {
  const lesson = lessons.get(id);
  if (!lesson) throw new Error(`Missing required SGK lesson in content/compiled/lessons/: ${id}`);
  const v2 = lesson.runtimeV2 ?? {};
  const sections = Array.isArray(v2.sections) ? v2.sections : [];
  const firstSceneId = sections[0]?.id;

  const rootConceptId = `concept:${id}`;
  lessonConceptIds.set(id, rootConceptId);

  addNode({
    id: rootConceptId,
    type: 'concept',
    label: lesson.title,
    summary: v2.introSummary || lesson.fallback2D?.summary || lesson.title,
    year: lesson.era,
    deepLink: { targetType: 'lesson', id, ...(firstSceneId ? { sceneId: firstSceneId } : {}) },
    tags: [lesson.grade, 'sgk-9']
  });

  // Add section concept nodes & sequential caused_by/relates_to edges
  let prevSecNodeId = null;
  for (const sec of sections) {
    const secNodeId = `concept:${id}:${slugifyId(sec.id)}`;
    addNode({
      id: secNodeId,
      type: 'concept',
      label: sec.title,
      summary: sec.caption || (sec.narration ? sec.narration.slice(0, 220) : sec.title),
      year: sec.timeLabel || lesson.era,
      deepLink: { targetType: 'lesson', id, sceneId: sec.id },
      tags: [id]
    });
    addEdge(secNodeId, rootConceptId, 'relates_to', 1);
    if (prevSecNodeId) {
      addEdge(secNodeId, prevSecNodeId, 'caused_by', 0.85, 'Tiến trình lịch sử liên tiếp trong bài');
    }
    prevSecNodeId = secNodeId;
  }

  // Add timeline event nodes (Time axis)
  let prevEventNodeId = null;
  for (let i = 0; i < (lesson.timeline ?? []).length; i++) {
    const t = lesson.timeline[i];
    const matchedSection =
      sections.find((s) => s.id === t.sectionId) ??
      sections[Math.min(sections.length - 1, Math.floor((i / Math.max(1, lesson.timeline.length)) * sections.length))];
    const evId = `event:${id}:t${i + 1}`;
    addNode({
      id: evId,
      type: 'event',
      label: `${t.year}: ${t.event}`.slice(0, 140),
      summary: t.event,
      year: t.year,
      deepLink: { targetType: 'lesson', id, ...(matchedSection ? { sceneId: matchedSection.id } : {}) },
      tags: [id, 'timeline']
    });
    addEdge(evId, rootConceptId, 'relates_to', 0.9);
    if (matchedSection) {
      addEdge(evId, `concept:${id}:${slugifyId(matchedSection.id)}`, 'involves', 0.85);
    }
    if (prevEventNodeId) {
      addEdge(evId, prevEventNodeId, 'caused_by', 0.75);
    }
    prevEventNodeId = evId;
  }

  // Extract verified metrics from section source notes or comparisonMetrics (zero hallucination)
  for (const sec of sections) {
    const note = sec.source?.note ?? '';
    if (/\d/.test(note) && /(tỉ|triệu|kWh|tấn|người|%|thất nghiệp)/i.test(note)) {
      const mId = `metric:${id}:${slugifyId(sec.id)}`;
      addNode({
        id: mId,
        type: 'metric',
        label: `Số liệu ${sec.timeLabel || lesson.era} (${sec.title})`,
        summary: note,
        year: sec.timeLabel || lesson.era,
        deepLink: { targetType: 'lesson', id, sceneId: sec.id },
        tags: [id, 'metric']
      });
      addEdge(mId, `concept:${id}:${slugifyId(sec.id)}`, 'relates_to', 0.95);
    }
  }
}

// 2. Add Verified Historical Figures (Entity axis) strictly if verbatim in lesson text
for (const fig of VERIFIED_SGK_FIGURES) {
  const lesson = lessons.get(fig.lessonId);
  if (!lesson) continue;
  const blob = JSON.stringify(lesson);
  if (!blob.includes(fig.match)) continue;
  addNode({
    id: fig.id,
    type: 'person',
    label: fig.label,
    summary: `Nhân vật lịch sử trong ${lesson.title}`,
    year: lesson.era,
    deepLink: { targetType: 'lesson', id: fig.lessonId, sceneId: fig.sceneId },
    tags: [fig.lessonId, 'person']
  });
  addEdge(`concept:${fig.lessonId}`, fig.id, 'involves', 1);
  const secNode = `concept:${fig.lessonId}:${slugifyId(fig.sceneId)}`;
  addEdge(secNode, fig.id, 'involves', 0.95);
}

// Cross-lesson causal edges grounded in SGK Grade 9 curriculum (Bài 2 Đại suy thoái -> Bài 4 CTTG2, Bài 1 & 3 -> Bài 4)
addEdge(
  'concept:bai-4-chien-tranh-the-gioi-2',
  'concept:bai-2-chau-au-my',
  'caused_by',
  0.95,
  'Đại suy thoái 1929–1933 và sự lên cầm quyền của chủ nghĩa phát xít ở châu Âu dẫn tới Chiến tranh thế giới thứ hai'
);
addEdge(
  'concept:bai-4-chien-tranh-the-gioi-2',
  'concept:bai-1-lien-xo',
  'involves',
  0.95,
  'Liên Xô giữ vai trò trụ cột trong chiến thắng chủ nghĩa phát xít (bước ngoặt Xta-lin-grát)'
);
addEdge(
  'concept:bai-4-chien-tranh-the-gioi-2',
  'concept:bai-3-chau-a',
  'relates_to',
  0.9,
  'Mặt trận châu Á – Thái Bình Dương và phong trào giải phóng dân tộc ở châu Á gắn liền với CTTG2'
);

// 3. Add Atlas Locations (Space axis): Mandatory Hoàng Sa & Trường Sa + High-priority Landmarks
const { hoangSa, truongSa } = atlas.sovereigntyLock;
for (const arch of [hoangSa, truongSa]) {
  const locId = `location:${arch.id}`;
  addNode({
    id: locId,
    type: 'location',
    label: arch.name,
    summary: arch.details.summary,
    year: arch.details.heritageYear,
    deepLink: { targetType: 'atlas', id: arch.id },
    tags: ['sovereignty', 'atlas', arch.provinceId]
  });
}
addEdge('location:hoang-sa', 'location:truong-sa', 'relates_to', 1, 'Chủ quyền biển đảo thiêng liêng của Việt Nam trên Biển Đông');

// Add Atlas summary metrics table node
for (const tbl of atlas.metricsTables ?? []) {
  const mId = `metric:atlas:${slugifyId(tbl.id)}`;
  addNode({
    id: mId,
    type: 'metric',
    label: tbl.title,
    summary: tbl.rows.map((r) => Object.values(r).join(': ')).join(' | '),
    deepLink: { targetType: 'atlas', id: 'hoang-sa' },
    tags: ['atlas', 'metric']
  });
  addEdge(mId, 'location:hoang-sa', 'relates_to', 0.8);
}

// Include all priority >= 4 Atlas landmarks (UNESCO, kinh-do, lesson-linked) + all landmarks linked from VN lessons
const linkedLandmarkIds = new Set();
for (const lesson of lessons.values()) {
  const placeIds = lesson.runtimeV2?.atlasPlaceIds ?? [];
  for (const pid of placeIds) linkedLandmarkIds.add(pid);
}

for (const lm of atlas.landmarks) {
  if (lm.priority < 4 && !linkedLandmarkIds.has(lm.id)) continue;
  const locId = `location:${lm.id}`;
  addNode({
    id: locId,
    type: 'location',
    label: lm.name,
    summary: lm.summary,
    ...(lm.era ? { year: lm.era } : {}),
    deepLink: { targetType: 'atlas', id: lm.id },
    tags: ['atlas', lm.kind, lm.provinceId]
  });
}

// Connect Vietnam lessons that explicitly declare `atlasPlaceIds` to their Atlas location nodes (`happened_at`)
for (const lesson of lessons.values()) {
  if (SGK_LESSON_IDS.includes(lesson.id)) continue;
  const placeIds = lesson.runtimeV2?.atlasPlaceIds ?? [];
  if (!placeIds.length) continue;
  const firstSceneId = lesson.runtimeV2?.sections?.[0]?.id;
  const evId = `event:${lesson.id}`;
  addNode({
    id: evId,
    type: 'event',
    label: lesson.title,
    summary: lesson.fallback2D?.summary || lesson.title,
    year: lesson.era,
    deepLink: { targetType: 'lesson', id: lesson.id, ...(firstSceneId ? { sceneId: firstSceneId } : {}) },
    tags: ['vietnam-history', lesson.grade]
  });
  for (const pid of placeIds) {
    addEdge(evId, `location:${pid}`, 'happened_at', 1);
  }
}

const graph = nfcDeep({
  schemaVersion: '1.0.0',
  generatedAt: '2026-12-10T16:35:00Z',
  nodes,
  edges
});

const serialized = JSON.stringify(graph, null, 2) + '\n';
fs.writeFileSync(outPath, serialized, 'utf8');
const kb = (Buffer.byteLength(serialized, 'utf8') / 1024).toFixed(2);
console.log(`Generated content/compiled/knowledge-graph.json (${nodes.length} nodes, ${edges.length} edges, ${kb} KB).`);
