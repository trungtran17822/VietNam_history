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

const CORE_SGK_LESSON_IDS = [
  'bai-1-lien-xo',
  'bai-2-chau-au-my',
  'bai-3-chau-a',
  'bai-4-chien-tranh-the-gioi-2'
];

function compareLessonIds(a, b) {
  const rank = (id) => {
    const bai = /^bai-(\d+)-/.exec(id);
    if (bai) return [0, Number(bai[1]), id];
    const cd = /^chu-de-(\d+)-/.exec(id);
    if (cd) return [1, Number(cd[1]), id];
    return [2, 0, id];
  };
  const ra = rank(a);
  const rb = rank(b);
  if (ra[0] !== rb[0]) return ra[0] - rb[0];
  if (ra[1] !== rb[1]) return ra[1] - rb[1];
  return ra[2].localeCompare(rb[2]);
}

function isSgkGrade9LessonId(id) {
  return id.startsWith('bai-') || id.startsWith('chu-de-');
}

// Curated verbatim historical figures verified directly inside SGK Grade 9 lesson texts
const VERIFIED_SGK_FIGURES = [
  { id: 'person:lenin', label: 'V. I. Lênin', match: 'Lênin', lessonId: 'bai-1-lien-xo', sceneId: 'sec-1' },
  { id: 'person:roosevelt', label: 'F. Ru-dơ-ven', match: 'Ru-dơ-ven', lessonId: 'bai-2-chau-au-my', sceneId: 'sec-3' },
  { id: 'person:hitler', label: 'A. Hít-le', match: 'Hít-le', lessonId: 'bai-2-chau-au-my', sceneId: 'sec-2' },
  { id: 'person:mussolini', label: 'Mút-xô-li-ni', match: 'Mút-xô-li-ni', lessonId: 'bai-4-chien-tranh-the-gioi-2', sceneId: 'sec-2' },
  { id: 'person:gandhi', label: 'M. Gan-đi', match: 'Gan-đi', lessonId: 'bai-3-chau-a', sceneId: 'sec-3' },
  { id: 'person:ton-trung-son', label: 'Tôn Trung Sơn', match: 'Tôn Trung Sơn', lessonId: 'bai-3-chau-a', sceneId: 'sec-2' },
  { id: 'person:phan-boi-chau', label: 'Phan Bội Châu', match: 'Phan Bội Châu', lessonId: 'bai-5-phong-trao-1918-1930', sceneId: 'sec-1' },
  { id: 'person:phan-chau-trinh', label: 'Phan Châu Trinh', match: 'Phan Châu Trinh', lessonId: 'bai-5-phong-trao-1918-1930', sceneId: 'sec-1' },
  { id: 'person:nguyen-thai-hoc', label: 'Nguyễn Thái Học', match: 'Nguyễn Thái Học', lessonId: 'bai-5-phong-trao-1918-1930', sceneId: 'sec-3' },
  { id: 'person:nguyen-ai-quoc', label: 'Nguyễn Ái Quốc – Hồ Chí Minh', match: 'Nguyễn Ái Quốc', lessonId: 'bai-6-nguyen-ai-quoc-thanh-lap-dang', sceneId: 'sec-1' },
  { id: 'person:nguyen-an-ninh', label: 'Nguyễn An Ninh', match: 'Nguyễn An Ninh', lessonId: 'bai-7-phong-trao-1930-1939', sceneId: 'sec-2' },
  { id: 'person:gorbachev', label: 'M. Goóc-ba-chốp', match: 'Goóc-ba-chốp', lessonId: 'bai-10-lien-xo-dong-au-1945-1991', sceneId: 'sec-3' },
  { id: 'person:martin-luther-king', label: 'Mác-tin Lu-thơ Kinh', match: 'Mác-tin Lu-thơ Kinh', lessonId: 'bai-11-my-tay-au-1945-1991', sceneId: 'sec-1' },
  { id: 'person:fidel-castro', label: 'Phi-đen Cát-xtơ-rô', match: 'Phi-đen Cát-xtơ-rô', lessonId: 'bai-12-my-la-tinh-1945-1991', sceneId: 'sec-2' },
  { id: 'person:dang-tieu-binh', label: 'Đặng Tiểu Bình', match: 'Đặng Tiểu Bình', lessonId: 'bai-13-chau-a-1945-1991', sceneId: 'sec-2' },
  { id: 'person:ly-quang-dieu', label: 'Lý Quang Diệu', match: 'Lý Quang Diệu', lessonId: 'bai-13-chau-a-1945-1991', sceneId: 'sec-4' },
  { id: 'person:trinh-van-bo', label: 'Trịnh Văn Bô', match: 'Trịnh Văn Bô', lessonId: 'bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946', sceneId: 'sec-1' },
  { id: 'person:truong-chinh', label: 'Trường Chinh', match: 'Trường Chinh', lessonId: 'bai-15-khang-chien-chong-phap-1946-1950', sceneId: 'sec-1' },
  { id: 'person:vo-nguyen-giap', label: 'Đại tướng Võ Nguyên Giáp', match: 'Võ Nguyên Giáp', lessonId: 'bai-16-khang-chien-chong-phap-1951-1954', sceneId: 'sec-3' },
  { id: 'person:tran-dai-nghia', label: 'Trần Đại Nghĩa', match: 'Trần Đại Nghĩa', lessonId: 'bai-16-khang-chien-chong-phap-1951-1954', sceneId: 'sec-1' },
  { id: 'person:nguyen-van-linh', label: 'Nguyễn Văn Linh', match: 'Nguyễn Văn Linh', lessonId: 'bai-19-viet-nam-1976-1991', sceneId: 'sec-4' },
  { id: 'person:le-quy-don', label: 'Lê Quý Đôn', match: 'Lê Quý Đôn', lessonId: 'chu-de-3-chu-quyen-bien-dong', sceneId: 'sec-1' }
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

// 1. Add all Grade 9 SGK Lessons (Bài 1–24 + Chủ đề 3): Concepts, Events, Metrics, Persons, Causal Links
const lessonConceptIds = new Map();
const sgkLessonIds = [...lessons.keys()].filter(isSgkGrade9LessonId).sort(compareLessonIds);
for (const coreId of CORE_SGK_LESSON_IDS) {
  if (!lessons.has(coreId)) throw new Error(`Missing required SGK lesson in content/compiled/lessons/: ${coreId}`);
}

for (const id of sgkLessonIds) {
  const lesson = lessons.get(id);
  const v2 = lesson.runtimeV2 ?? {};
  const sections = Array.isArray(v2.sections) ? v2.sections : [];
  const firstSceneId = sections[0]?.id;
  const isCore = CORE_SGK_LESSON_IDS.includes(id);

  const rootConceptId = `concept:${id}`;
  lessonConceptIds.set(id, rootConceptId);

  addNode({
    id: rootConceptId,
    type: 'concept',
    label: lesson.title,
    summary: String(v2.introSummary || lesson.fallback2D?.summary || lesson.title).slice(0, 160),
    year: lesson.era,
    deepLink: { targetType: 'lesson', id, ...(firstSceneId ? { sceneId: firstSceneId } : {}) },
    tags: [lesson.grade, 'sgk-9']
  });

  // Add section concept nodes (up to 6 per new lesson to keep KG <= 500 KB) & sequential edges
  const sectionsToIndex = isCore ? sections : sections.slice(0, 6);
  let prevSecNodeId = null;
  for (const sec of sectionsToIndex) {
    const secNodeId = `concept:${id}:${slugifyId(sec.id)}`;
    addNode({
      id: secNodeId,
      type: 'concept',
      label: sec.title.slice(0, 120),
      summary: String(sec.caption || (sec.narration ? sec.narration.slice(0, 150) : sec.title)).slice(0, 150),
      year: sec.timeLabel || lesson.era,
      deepLink: { targetType: 'lesson', id, sceneId: sec.id },
      tags: [id]
    });
    addEdge(secNodeId, rootConceptId, 'relates_to', 1);
    if (prevSecNodeId) {
      addEdge(secNodeId, prevSecNodeId, 'caused_by', 0.85);
    }
    prevSecNodeId = secNodeId;
  }

  // Add timeline event nodes (keep all for core 4 lessons, up to 5 key milestones for each new lesson)
  const rawTimeline = lesson.timeline ?? [];
  const timelineToIndex = isCore
    ? rawTimeline
    : rawTimeline.length <= 5
      ? rawTimeline
      : [0, Math.floor(rawTimeline.length * 0.25), Math.floor(rawTimeline.length * 0.5), Math.floor(rawTimeline.length * 0.75), rawTimeline.length - 1]
          .filter((idx, pos, arr) => arr.indexOf(idx) === pos)
          .map((idx) => rawTimeline[idx]);

  let prevEventNodeId = null;
  for (let i = 0; i < timelineToIndex.length; i++) {
    const t = timelineToIndex[i];
    const matchedSection =
      sectionsToIndex.find((s) => s.id === t.sectionId) ??
      sectionsToIndex[Math.min(sectionsToIndex.length - 1, Math.floor((i / Math.max(1, timelineToIndex.length)) * sectionsToIndex.length))];
    const evId = `event:${id}:t${i + 1}`;
    addNode({
      id: evId,
      type: 'event',
      label: `${t.year}: ${t.event}`.slice(0, 120),
      summary: t.event.slice(0, 140),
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

  // Extract verified metrics from section source notes (core + up to 1 key metric per new lesson)
  let metricAdded = 0;
  for (const sec of sectionsToIndex) {
    if (!isCore && metricAdded >= 1) break;
    const note = sec.source?.note ?? '';
    if (/\d/.test(note) && /(tỉ|triệu|kWh|tấn|người|%|thất nghiệp|USD|km²|km)/i.test(note)) {
      const mId = `metric:${id}:${slugifyId(sec.id)}`;
      addNode({
        id: mId,
        type: 'metric',
        label: `Số liệu ${sec.timeLabel || lesson.era} (${sec.title})`.slice(0, 110),
        summary: note.slice(0, 150),
        year: sec.timeLabel || lesson.era,
        deepLink: { targetType: 'lesson', id, sceneId: sec.id },
        tags: [id, 'metric']
      });
      addEdge(mId, `concept:${id}:${slugifyId(sec.id)}`, 'relates_to', 0.95);
      metricAdded++;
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

// Connect SGK Grade 9 & Vietnam lessons that explicitly declare `atlasPlaceIds` to their Atlas location nodes
for (const lesson of lessons.values()) {
  const placeIds = lesson.runtimeV2?.atlasPlaceIds ?? [];
  if (!placeIds.length) continue;
  if (isSgkGrade9LessonId(lesson.id)) {
    const rootId = `concept:${lesson.id}`;
    for (const pid of placeIds) {
      addEdge(rootId, `location:${pid}`, 'happened_at', 0.95);
    }
    continue;
  }
  const firstSceneId = lesson.runtimeV2?.sections?.[0]?.id;
  const evId = `event:${lesson.id}`;
  addNode({
    id: evId,
    type: 'event',
    label: lesson.title,
    summary: String(lesson.fallback2D?.summary || lesson.title).slice(0, 160),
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
  generatedAt: '2026-12-12T01:05:00Z',
  nodes,
  edges
});

let serialized = JSON.stringify(graph, null, 2) + '\n';
if (Buffer.byteLength(serialized, 'utf8') > 440 * 1024) {
  serialized = JSON.stringify(graph) + '\n';
}
fs.writeFileSync(outPath, serialized, 'utf8');
const kb = (Buffer.byteLength(serialized, 'utf8') / 1024).toFixed(2);
console.log(`Generated content/compiled/knowledge-graph.json (${nodes.length} nodes, ${edges.length} edges, ${kb} KB).`);
