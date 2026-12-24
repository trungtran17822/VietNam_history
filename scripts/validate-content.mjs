#!/usr/bin/env node
/**
 * CI Guardrail Validator (Pure Node.js, zero external dependencies).
 *
 * Check 1: Validate all files in content/compiled/ against the Contract-First schema rules in schemas/.
 * Check 2: Cross-check content/raw-sgk/master-glossary.json and strictly enforce sovereignty lock
 *          for Quần đảo Hoàng Sa & Quần đảo Trường Sa in content/compiled/atlas.json.
 * Check 3: Warn when any lesson pack > 3 MB, FAIL when > 5 MB; FAIL when knowledge-graph.json > 500 KB
 *          (when present); print a formatted post-build bundle size table for frontend/dist/.
 *
 * Usage:
 *   node scripts/validate-content.mjs
 *   node scripts/validate-content.mjs --post-build
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schemasDir = path.join(rootDir, 'schemas');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const lessonsDir = path.join(compiledDir, 'lessons');
const glossaryPath = path.join(rootDir, 'content', 'raw-sgk', 'master-glossary.json');
const publicLessonsDir = path.join(rootDir, 'frontend', 'public', 'lessons');
const distDir = path.join(rootDir, 'frontend', 'dist');

const postBuildOnly = process.argv.includes('--post-build');

const LESSON_WARN_BYTES = 3 * 1024 * 1024; // 3 MB
const LESSON_FAIL_BYTES = 5 * 1024 * 1024; // 5 MB
const GRAPH_FAIL_BYTES = 500 * 1024; // 500 KB
const SEMANTIC_INDEX_FAIL_BYTES = 300 * 1024; // 300 KB
const DIST_WARN_BYTES = 100 * 1024 * 1024; // 100 MB
const DIST_FAIL_BYTES = 110 * 1024 * 1024; // 110 MB (every lesson line narrated with VieNeu-TTS, ~65 MB of OPUS at 12 kbps)

const REQUIRED_SCHEMA_FILES = [
  'lesson.schema.ts',
  'atlas.schema.ts',
  'graph.schema.ts',
  'rubric.schema.ts',
  'telemetry.schema.ts',
  'practice.schema.ts',
  'curriculum.schema.ts',
  'index.ts'
];

const BLOOM_LEVELS = new Set(['remember', 'understand', 'apply']);
const MILESTONE_TAGS = new Set(['15p', '1tiet', 'giuaky', 'cuoiky']);
const PRACTICE_BANK_FAIL_BYTES = 500 * 1024; // 500 KB
const LANDMARK_KINDS = new Set(['chien-truong', 'kinh-do', 'unesco', 'di-tich', 'danh-thang']);
const GRAPH_NODE_TYPES = new Set(['event', 'person', 'location', 'metric', 'concept']);
const GRAPH_EDGE_RELATIONS = new Set(['caused_by', 'happened_at', 'involves', 'relates_to']);

const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}

function warn(msg) {
  warnings.push(msg);
}

function readJson(filePath, label) {
  if (!fs.existsSync(filePath)) {
    fail(`Missing required file: ${label} (${path.relative(rootDir, filePath)})`);
    return null;
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  if (raw !== raw.normalize('NFC')) {
    fail(`Non-NFC Vietnamese text detected in ${path.relative(rootDir, filePath)}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    fail(`Invalid JSON in ${path.relative(rootDir, filePath)}: ${err.message}`);
    return null;
  }
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isLatLon(v) {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    v[0] >= -90 &&
    v[0] <= 90 &&
    v[1] >= -180 &&
    v[1] <= 180
  );
}

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function printBundleTable() {
  if (!fs.existsSync(distDir)) {
    console.log('\n[Bundle Report] frontend/dist/ not found yet (run `npm run build` to inspect bundle sizes).');
    return;
  }

  const allFiles = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else allFiles.push(full);
    }
  }
  walk(distDir);

  let totalBytes = 0;
  let assetsBytes = 0;
  const jsChunks = [];

  for (const file of allFiles) {
    const stat = fs.statSync(file);
    totalBytes += stat.size;
    const rel = path.relative(distDir, file).replace(/\\/g, '/');
    if (rel.startsWith('assets/')) {
      assetsBytes += stat.size;
      if (rel.endsWith('.js')) {
        const gzipBytes = zlib.gzipSync(fs.readFileSync(file)).length;
        jsChunks.push({ rel, rawBytes: stat.size, gzipBytes });
      }
    }
  }

  jsChunks.sort((a, b) => b.rawBytes - a.rawBytes);
  const topChunks = jsChunks.slice(0, 10);

  console.log('\n=== Bundle Size Table (frontend/dist/) ===');
  console.log(`Total dist files : ${allFiles.length}`);
  console.log(`Total dist size  : ${formatKB(totalBytes)} (${formatMB(totalBytes)})`);
  console.log(`Assets dir size  : ${formatKB(assetsBytes)} (${formatMB(assetsBytes)})`);
  console.log('');
  console.log(`${'Chunk'.padEnd(56)} ${'Raw KB'.padStart(10)} ${'Gzip KB'.padStart(10)}`);
  console.log(`${'-'.repeat(56)} ${'-'.repeat(10)} ${'-'.repeat(10)}`);
  for (const c of topChunks) {
    console.log(
      `${c.rel.slice(0, 56).padEnd(56)} ${(c.rawBytes / 1024).toFixed(2).padStart(10)} ${(c.gzipBytes / 1024).toFixed(2).padStart(10)}`
    );
  }
  if (postBuildOnly) {
    if (totalBytes > DIST_FAIL_BYTES) {
      fail(`frontend/dist/ exceeds ${formatMB(DIST_FAIL_BYTES)} total ceiling: ${formatMB(totalBytes)}`);
    } else if (totalBytes > DIST_WARN_BYTES) {
      warn(`frontend/dist/ exceeds ${formatMB(DIST_WARN_BYTES)} warning threshold: ${formatMB(totalBytes)}`);
    }
  }
}

if (postBuildOnly) {
  printBundleTable();
  if (warnings.length > 0) {
    console.warn(`WARNINGS (${warnings.length}):`);
    for (const w of warnings) console.warn(`  - ${w}`);
  }
  if (errors.length > 0) {
    console.error(`POST-BUILD VALIDATION FAILED (${errors.length} error(s)):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  process.exit(0);
}

// =========================================================================
// CHECK 1: Validate schema presence + content/compiled/* structure
// =========================================================================
console.log('[Check 1/3] Validating schemas/ & content/compiled/...');

for (const file of REQUIRED_SCHEMA_FILES) {
  const full = path.join(schemasDir, file);
  if (!fs.existsSync(full)) {
    fail(`Missing required contract schema: schemas/${file}`);
  }
}

// 1A. Validate compiled lessons
const compiledLessons = new Map();
if (!fs.existsSync(lessonsDir)) {
  fail('Missing content/compiled/lessons/ directory');
} else {
  const lessonFiles = fs
    .readdirSync(lessonsDir)
    .filter((f) => f.endsWith('.json'))
    .sort();

  if (lessonFiles.length === 0) {
    fail('No compiled lesson JSON files found in content/compiled/lessons/');
  }

  for (const file of lessonFiles) {
    const filePath = path.join(lessonsDir, file);
    const lesson = readJson(filePath, `compiled lesson ${file}`);
    if (!lesson) continue;
    const expectedId = file.replace(/\.json$/, '');
    const prefix = `lessons/${file}`;

    if (lesson.id !== expectedId) fail(`${prefix}: id "${lesson.id}" does not match filename "${expectedId}"`);
    if (!isNonEmptyString(lesson.title)) fail(`${prefix}: missing title`);
    if (!isNonEmptyString(lesson.grade)) fail(`${prefix}: missing grade`);
    if (!isNonEmptyString(lesson.textbook)) fail(`${prefix}: missing textbook`);
    if (!Array.isArray(lesson.timeline) || lesson.timeline.length === 0) {
      fail(`${prefix}: timeline[] must be a non-empty array`);
    }
    if (!Array.isArray(lesson.scenes3D)) {
      fail(`${prefix}: scenes3D[] must be an array`);
    }
    if (!lesson.fallback2D || !isNonEmptyString(lesson.fallback2D.coverImage) || !isNonEmptyString(lesson.fallback2D.summary)) {
      fail(`${prefix}: invalid fallback2D`);
    }
    const pov = lesson.proceduralPov;
    if (
      !pov ||
      !Array.isArray(pov.scenes) ||
      pov.scenes.length === 0 ||
      !Array.isArray(pov.cameraKeyframes) ||
      pov.cameraKeyframes.length === 0 ||
      !Array.isArray(pov.subtitles) ||
      pov.subtitles.length === 0 ||
      !isNonEmptyString(pov.narrationText)
    ) {
      fail(`${prefix}: invalid proceduralPov (requires scenes[], cameraKeyframes[], subtitles[], narrationText)`);
    }
    if (!Array.isArray(lesson.checkpoints) || lesson.checkpoints.length === 0) {
      fail(`${prefix}: checkpoints[] must be non-empty`);
    } else {
      for (const cp of lesson.checkpoints) {
        if (!isNonEmptyString(cp.id) || !isNonEmptyString(cp.prompt)) {
          fail(`${prefix}: checkpoint missing id/prompt`);
        }
        if (!BLOOM_LEVELS.has(cp.bloomLevel)) {
          fail(`${prefix}: checkpoint "${cp.id}" has invalid bloomLevel "${cp.bloomLevel}"`);
        }
      }
    }
    if (!lesson.textbookSource || !isNonEmptyString(lesson.textbookSource.citation)) {
      fail(`${prefix}: missing textbookSource.citation`);
    }
    if (typeof lesson.verifiedByHitl !== 'boolean') {
      fail(`${prefix}: verifiedByHitl must be boolean`);
    }
    if (!lesson.runtimeV2 || typeof lesson.runtimeV2 !== 'object') {
      fail(`${prefix}: missing runtimeV2 payload`);
    }

    compiledLessons.set(lesson.id, { lesson, filePath });
  }

  // 1A-bis. Enforce 100% unique, existing cover artwork across all compiled lessons
  const seenCoverPaths = new Map();
  const seenCoverHashes = new Map();
  for (const [id, { lesson }] of compiledLessons.entries()) {
    const coverRel = String(lesson.fallback2D?.coverImage ?? '').replace(/^\.\//, '').replace(/^\/+/, '');
    if (!coverRel) {
      fail(`lessons/${id}.json: missing fallback2D.coverImage`);
      continue;
    }
    if (coverRel.includes('default-heritage')) {
      fail(`lessons/${id}.json: coverImage must not use shared default-heritage placeholder ("${coverRel}")`);
      continue;
    }
    if (seenCoverPaths.has(coverRel)) {
      fail(
        `DUPLICATE COVER PATH: lessons/${id}.json shares "${coverRel}" with lessons/${seenCoverPaths.get(coverRel)}.json`
      );
    } else {
      seenCoverPaths.set(coverRel, id);
    }
    const diskPath = path.join(rootDir, 'frontend', 'public', coverRel);
    if (!fs.existsSync(diskPath)) {
      fail(`lessons/${id}.json: coverImage file not found on disk at frontend/public/${coverRel}`);
      continue;
    }
    const coverHash = crypto.createHash('sha256').update(fs.readFileSync(diskPath)).digest('hex');
    if (seenCoverHashes.has(coverHash)) {
      fail(
        `DUPLICATE COVER HASH: lessons/${id}.json (${coverRel}) has identical file bytes to lessons/${seenCoverHashes.get(coverHash)}.json`
      );
    } else {
      seenCoverHashes.set(coverHash, id);
    }
  }
}

// 1B. Validate compiled atlas
const atlasPath = path.join(compiledDir, 'atlas.json');
const atlas = readJson(atlasPath, 'compiled atlas');
if (atlas) {
  if (!Array.isArray(atlas.provinces) || atlas.provinces.length < 34) {
    fail(`atlas.json: expected >= 34 provinces, found ${atlas.provinces?.length ?? 0}`);
  }
  if (!Array.isArray(atlas.landmarks) || atlas.landmarks.length < 70) {
    fail(`atlas.json: expected >= 70 landmarks, found ${atlas.landmarks?.length ?? 0}`);
  } else {
    const lmIds = new Set();
    for (const lm of atlas.landmarks) {
      if (!isNonEmptyString(lm.id) || !isNonEmptyString(lm.name)) {
        fail('atlas.json: landmark missing id/name');
      }
      if (lmIds.has(lm.id)) fail(`atlas.json: duplicate landmark id "${lm.id}"`);
      lmIds.add(lm.id);
      if (!LANDMARK_KINDS.has(lm.kind)) fail(`atlas.json: invalid kind "${lm.kind}" on "${lm.id}"`);
      if (!isLatLon(lm.coords)) fail(`atlas.json: invalid coords on "${lm.id}"`);
      if (typeof lm.priority !== 'number' || lm.priority < 1 || lm.priority > 5) {
        fail(`atlas.json: landmark "${lm.id}" missing valid priority (1..5)`);
      }
      if (!isNonEmptyString(lm.clusterGroup)) {
        fail(`atlas.json: landmark "${lm.id}" missing clusterGroup`);
      }
    }
  }
  if (!Array.isArray(atlas.metricsTables)) {
    fail('atlas.json: metricsTables[] must be an array');
  }
  if (!atlas.attribution || !String(atlas.attribution).includes('OpenStreetMap')) {
    fail('atlas.json: missing OpenStreetMap attribution');
  }
}

// 1C. Validate compiled rubrics
const rubricsPath = path.join(compiledDir, 'rubrics.json');
const rubricBank = readJson(rubricsPath, 'compiled rubrics');
if (rubricBank) {
  if (!Array.isArray(rubricBank.rubrics) || rubricBank.rubrics.length === 0) {
    fail('rubrics.json: rubrics[] must be non-empty');
  } else {
    for (const r of rubricBank.rubrics) {
      if (!isNonEmptyString(r.id) || !isNonEmptyString(r.lessonId) || !isNonEmptyString(r.prompt)) {
        fail(`rubrics.json: rubric missing id/lessonId/prompt`);
      }
      if (!Array.isArray(r.rubricNodes) || r.rubricNodes.length === 0) {
        fail(`rubrics.json: rubric "${r.id}" must have >= 1 rubricNodes`);
      } else {
        for (const node of r.rubricNodes) {
          if (
            !isNonEmptyString(node.concept) ||
            !Array.isArray(node.requiredKeywords) ||
            node.requiredKeywords.length === 0 ||
            !Array.isArray(node.synonyms) ||
            typeof node.weight !== 'number' ||
            node.weight <= 0 ||
            !Array.isArray(node.contradictionTriggers)
          ) {
            fail(`rubrics.json: invalid rubricNode in "${r.id}"`);
          }
        }
      }
    }
  }
}

// 1D. Validate optional knowledge-graph.json if present
const graphPath = path.join(compiledDir, 'knowledge-graph.json');
if (fs.existsSync(graphPath)) {
  const graph = readJson(graphPath, 'compiled knowledge-graph');
  if (graph) {
    const nodeIds = new Set();
    if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
      fail('knowledge-graph.json: nodes[] and edges[] must be arrays');
    } else {
      for (const n of graph.nodes) {
        if (!isNonEmptyString(n.id) || !GRAPH_NODE_TYPES.has(n.type) || !n.deepLink) {
          fail(`knowledge-graph.json: invalid node "${n.id}"`);
        }
        nodeIds.add(n.id);
      }
      for (const e of graph.edges) {
        if (!GRAPH_EDGE_RELATIONS.has(e.relation) || !nodeIds.has(e.source) || !nodeIds.has(e.target)) {
          fail(`knowledge-graph.json: invalid edge "${e.id}"`);
        }
      }
    }
  }
}

// 1E. Validate compiled practice-bank.json if present
const practiceBankPath = path.join(compiledDir, 'practice-bank.json');
if (fs.existsSync(practiceBankPath)) {
  const pbBytes = fs.statSync(practiceBankPath).size;
  if (pbBytes > PRACTICE_BANK_FAIL_BYTES) {
    fail(`practice-bank.json exceeds 500 KB limit: ${formatKB(pbBytes)}`);
  }
  const pb = readJson(practiceBankPath, 'compiled practice-bank');
  if (pb) {
    if (!Array.isArray(pb.lessonSummaries) || pb.lessonSummaries.length === 0) {
      fail('practice-bank.json: lessonSummaries[] must be non-empty');
    } else {
      for (const s of pb.lessonSummaries) {
        if (!compiledLessons.has(s.lessonId)) {
          fail(`practice-bank.json: summary references unknown lessonId "${s.lessonId}"`);
        }
        if (
          !s.cards?.context?.points?.length ||
          !s.cards?.events?.points?.length ||
          !s.cards?.significance?.points?.length
        ) {
          fail(`practice-bank.json: summary "${s.lessonId}" missing context/events/significance points`);
        }
      }
    }
    if (!Array.isArray(pb.questions) || pb.questions.length === 0) {
      fail('practice-bank.json: questions[] must be non-empty');
    } else {
      const seenQ = new Set();
      for (const q of pb.questions) {
        if (!isNonEmptyString(q.id) || seenQ.has(q.id)) {
          fail(`practice-bank.json: invalid or duplicate question id "${q.id}"`);
          continue;
        }
        seenQ.add(q.id);
        if (!compiledLessons.has(q.lessonId)) {
          fail(`practice-bank.json: question "${q.id}" references unknown lessonId "${q.lessonId}"`);
        }
        if (!MILESTONE_TAGS.has(q.milestoneTag)) {
          fail(`practice-bank.json: question "${q.id}" has invalid milestoneTag "${q.milestoneTag}"`);
        }
        if (!BLOOM_LEVELS.has(q.bloomLevel)) {
          fail(`practice-bank.json: question "${q.id}" has invalid bloomLevel "${q.bloomLevel}"`);
        }
        if (!isNonEmptyString(q.explanation) || !isNonEmptyString(q.sourceSection)) {
          fail(`practice-bank.json: question "${q.id}" missing explanation or sourceSection`);
        }
        if (!Array.isArray(q.options) || !q.options.some((o) => o.id === q.correctOptionId)) {
          fail(`practice-bank.json: question "${q.id}" correctOptionId not found in options[]`);
        }
      }
    }
  }
}

// 1F. Validate compiled curriculum.json if present (full shape: frontend/src/lib/curriculum.test.ts)
const curriculumPath = path.join(compiledDir, 'curriculum.json');
if (fs.existsSync(curriculumPath)) {
  const curriculum = readJson(curriculumPath, 'compiled curriculum');
  if (curriculum) {
    const topicIds = new Set((curriculum.grades ?? []).flatMap((g) => (g.topics ?? []).map((t) => t.id)));
    if (!topicIds.size || !curriculum.books?.length) fail('curriculum.json: grades[] topics and books[] must be non-empty');
    for (const lesson of (curriculum.books ?? []).flatMap((b) => b.lessons ?? [])) {
      for (const id of lesson.appLessonIds ?? []) {
        if (!compiledLessons.has(id)) fail(`curriculum.json: "${lesson.id}" references unknown lessonId "${id}"`);
      }
      for (const id of lesson.topicIds ?? []) {
        if (!topicIds.has(id)) fail(`curriculum.json: "${lesson.id}" references unknown topic "${id}"`);
      }
    }
  }
}

// =========================================================================
// CHECK 2: Master Glossary Cross-Check & Sovereignty Lock (Hoàng Sa / Trường Sa)
// =========================================================================
console.log('[Check 2/3] Cross-checking master-glossary.json & Sovereignty Lock...');

const glossary = readJson(glossaryPath, 'master-glossary.json');
if (glossary && atlas) {
  const lock = atlas.sovereigntyLock;
  if (!lock || lock.enforced !== true) {
    fail('SOVEREIGNTY LOCK FAIL: atlas.json missing sovereigntyLock.enforced === true');
  } else {
    const checks = [
      {
        key: 'hoangSa',
        expectedId: 'hoang-sa',
        expectedName: 'Quần đảo Hoàng Sa',
        expectedProvince: 'da-nang',
        glossaryRef: glossary.sovereignty?.hoangSa
      },
      {
        key: 'truongSa',
        expectedId: 'truong-sa',
        expectedName: 'Quần đảo Trường Sa',
        expectedProvince: 'khanh-hoa',
        glossaryRef: glossary.sovereignty?.truongSa
      }
    ];

    for (const c of checks) {
      const actual = lock[c.key];
      if (!actual) {
        fail(`SOVEREIGNTY LOCK FAIL: atlas.json missing sovereigntyLock.${c.key}`);
        continue;
      }
      if (actual.id !== c.expectedId) {
        fail(`SOVEREIGNTY LOCK FAIL: ${c.key}.id must be "${c.expectedId}", got "${actual.id}"`);
      }
      if (actual.name !== c.expectedName) {
        fail(`SOVEREIGNTY LOCK FAIL: ${c.key}.name must be exactly "${c.expectedName}", got "${actual.name}"`);
      }
      if (actual.provinceId !== c.expectedProvince) {
        fail(`SOVEREIGNTY LOCK FAIL: ${c.key}.provinceId must be "${c.expectedProvince}", got "${actual.provinceId}"`);
      }
      if (!isLatLon(actual.coords)) {
        fail(`SOVEREIGNTY LOCK FAIL: ${c.key}.coords invalid`);
      } else if (c.glossaryRef && isLatLon(c.glossaryRef.coords)) {
        const [latA, lonA] = actual.coords;
        const [latG, lonG] = c.glossaryRef.coords;
        if (Math.abs(latA - latG) > 0.001 || Math.abs(lonA - lonG) > 0.001) {
          fail(
            `SOVEREIGNTY LOCK FAIL: ${c.key}.coords [${latA}, ${lonA}] do not match master-glossary.json [${latG}, ${lonG}]`
          );
        }
      } else {
        fail(`SOVEREIGNTY LOCK FAIL: master-glossary.json missing sovereignty.${c.key}.coords`);
      }
      if (!Array.isArray(actual.islands) || actual.islands.length === 0) {
        fail(`SOVEREIGNTY LOCK FAIL: ${c.key}.islands must be non-empty`);
      }
    }
  }

  // Verify all 4 Grade 9 SGK lessons in glossary exist in content/compiled/lessons/
  for (const sgk of glossary.sgkGrade9Lessons ?? []) {
    if (!compiledLessons.has(sgk.id)) {
      fail(`Glossary mismatch: SGK lesson "${sgk.id}" missing in content/compiled/lessons/`);
    }
  }
}

// =========================================================================
// CHECK 3: Payload Budgets (Lesson Pack <= 5MB / warn > 3MB, KG <= 500KB) & Bundle Table
// =========================================================================
console.log('[Check 3/3] Checking payload size budgets...');

for (const [id, { filePath }] of compiledLessons.entries()) {
  let packBytes = fs.statSync(filePath).size;
  if (fs.existsSync(publicLessonsDir)) {
    for (const asset of fs.readdirSync(publicLessonsDir)) {
      if (asset === `${id}.webp` || asset.startsWith(`${id}-step-`)) {
        packBytes += fs.statSync(path.join(publicLessonsDir, asset)).size;
      }
    }
  }
  if (packBytes > LESSON_FAIL_BYTES) {
    fail(`Lesson pack "${id}" exceeds 5 MB limit: ${formatMB(packBytes)}`);
  } else if (packBytes > LESSON_WARN_BYTES) {
    warn(`Lesson pack "${id}" exceeds 3 MB warning threshold: ${formatMB(packBytes)}`);
  }
}

if (fs.existsSync(graphPath)) {
  const graphBytes = fs.statSync(graphPath).size;
  if (graphBytes > GRAPH_FAIL_BYTES) {
    fail(`knowledge-graph.json exceeds 500 KB limit: ${formatKB(graphBytes)}`);
  }
}

// Validate semantic-index.json (must be <= 300 KB and valid Int8 vectors)
const semanticIndexPath = path.join(compiledDir, 'semantic-index.json');
if (fs.existsSync(semanticIndexPath)) {
  const semBytes = fs.statSync(semanticIndexPath).size;
  if (semBytes > SEMANTIC_INDEX_FAIL_BYTES) {
    fail(`semantic-index.json exceeds 300 KB limit: ${formatKB(semBytes)}`);
  }
  const sem = readJson(semanticIndexPath, 'semantic-index.json');
  if (sem) {
    if (sem.quantization !== 'int8' || typeof sem.dim !== 'number' || sem.dim < 16 || !sem.idf || !sem.synonyms || !Array.isArray(sem.docs) || sem.docs.length === 0) {
      fail('semantic-index.json: invalid structure (requires quantization="int8", dim, idf, synonyms, docs[])');
    } else {
      for (const d of sem.docs) {
        if (!Array.isArray(d.vec) || d.vec.length !== sem.dim) {
          fail(`semantic-index.json: doc "${d.id}" vector length mismatch`);
          break;
        }
        if (d.vec.some((v) => typeof v !== 'number' || v < -128 || v > 127)) {
          fail(`semantic-index.json: doc "${d.id}" contains out-of-range Int8 value`);
          break;
        }
      }
    }
  }
}

// Verify SHA-256 manifest integrity for content/compiled/
const checksumManifestPath = path.join(compiledDir, 'manifest-checksums.json');
const checksumManifest = readJson(checksumManifestPath, 'manifest-checksums.json');
if (checksumManifest) {
  if (checksumManifest.algorithm !== 'SHA-256' || !checksumManifest.files || typeof checksumManifest.files !== 'object') {
    fail('manifest-checksums.json: invalid structure (expected algorithm="SHA-256" and files map)');
  } else {
    const manifestEntries = Object.entries(checksumManifest.files);
    if (manifestEntries.length === 0) {
      fail('manifest-checksums.json: files map is empty');
    }
    for (const [rel, meta] of manifestEntries) {
      const target = path.join(compiledDir, rel);
      if (!fs.existsSync(target)) {
        fail(`manifest-checksums.json: listed file missing on disk: ${rel}`);
        continue;
      }
      const actualHash = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
      if (actualHash !== meta.sha256) {
        fail(`manifest-checksums.json: SHA-256 mismatch for ${rel} (run node scripts/generate-checksums.mjs)`);
      }
    }
  }
}

printBundleTable();

// =========================================================================
// Final Verdict
// =========================================================================
console.log('');
if (warnings.length > 0) {
  console.warn(`WARNINGS (${warnings.length}):`);
  for (const w of warnings) console.warn(`  - ${w}`);
}

if (errors.length > 0) {
  console.error(`VALIDATION FAILED (${errors.length} error(s)):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `OK: validate-content passed (${compiledLessons.size} compiled lessons, ` +
    `${atlas?.landmarks?.length ?? 0} landmarks, Hoàng Sa & Trường Sa locked, ` +
    `${rubricBank?.rubrics?.length ?? 0} rubrics).`
);
process.exit(0);
