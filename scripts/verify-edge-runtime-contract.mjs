#!/usr/bin/env node
/**
 * Edge-AI Runtime Contract Auditor (`scripts/verify-edge-runtime-contract.mjs`).
 * Post-build CI check verifying:
 *   1. Zero heavy ONNX / WASM / Piper / Transformers / Benchmark / Three.js modules leaked
 *      into initial entry JS chunks (`index.html`, `classroom.html`).
 *   2. 100% SHA-256 sync between `content/compiled/` and `frontend/dist/compiled/` for
 *      `manifest-checksums.json`, `semantic-index.json`, and `tts-manifest.json`.
 *   3. 100% curriculum sync between `content/eval/qa-eval-100.json` (exactly 100 cases)
 *      and `content/compiled/semantic-index.json` / `atlas.json`.
 *   4. `docs/AI_EVAL_REPORT.md` exists and passes the 100% Sovereignty Refusal gate.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'frontend', 'dist');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const distCompiledDir = path.join(distDir, 'compiled');
const evalPath = path.join(rootDir, 'content', 'eval', 'qa-eval-100.json');
const reportPath = path.join(rootDir, 'docs', 'AI_EVAL_REPORT.md');

const errors = [];
const fail = (msg) => errors.push(msg);

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

console.log('=== Chạm Sử Edge-AI Runtime Contract Audit ===');

// 1. Inspect initial entry chunks of index.html & classroom.html
const BANNED_INITIAL_FILENAMES = [/vendor-three/i, /DeviceBenchmarkPanel/i, /onnx/i, /piper/i, /wasm/i];
const BANNED_INITIAL_BODY = [
  /onnxruntime-web/i,
  /@xenova\/transformers/i,
  /piper-wasm/i,
  /ort-wasm/i,
  /Real-Device Telemetry Collector/,
  /Chạy bài đo chuẩn 15 giây/
];

for (const entry of ['index.html', 'classroom.html']) {
  const htmlPath = path.join(distDir, entry);
  if (!fs.existsSync(htmlPath)) {
    fail(`Missing built entry HTML: frontend/dist/${entry}`);
    continue;
  }
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scripts = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
  for (const rel of new Set(scripts)) {
    const jsPath = path.join(distDir, rel);
    if (!fs.existsSync(jsPath)) {
      fail(`${entry} references missing chunk ${rel}`);
      continue;
    }
    for (const rx of BANNED_INITIAL_FILENAMES) {
      if (rx.test(rel)) {
        fail(`${entry} initial entry chunk filename ${rel} matches banned lazy chunk (${rx})`);
      }
    }
    const code = fs.readFileSync(jsPath, 'utf8');
    for (const rx of BANNED_INITIAL_BODY) {
      if (rx.test(code)) {
        fail(`${entry} initial chunk ${rel} leaked banned lazy runtime code (${rx})`);
      }
    }
  }
}

// 2. Verify 100% SHA-256 sync for compiled manifests & indexes between content/compiled/ and frontend/dist/compiled/
const REQUIRED_SYNC_FILES = ['manifest-checksums.json', 'semantic-index.json', 'tts-manifest.json'];
for (const rel of REQUIRED_SYNC_FILES) {
  const src = path.join(compiledDir, rel);
  const dst = path.join(distCompiledDir, rel);
  if (!fs.existsSync(src)) {
    fail(`Missing source compiled file: content/compiled/${rel}`);
    continue;
  }
  if (!fs.existsSync(dst)) {
    fail(`Missing dist compiled file: frontend/dist/compiled/${rel}`);
    continue;
  }
  const hSrc = sha256File(src);
  const hDst = sha256File(dst);
  if (hSrc !== hDst) {
    fail(`Checksum mismatch between content/compiled/${rel} and frontend/dist/compiled/${rel}`);
  }
}

// Verify manifest-checksums.json entries match semantic-index.json & tts-manifest.json
const checksums = JSON.parse(fs.readFileSync(path.join(compiledDir, 'manifest-checksums.json'), 'utf8'));
for (const key of ['semantic-index.json', 'tts-manifest.json']) {
  const listed = checksums.files?.[key]?.sha256;
  const actual = sha256File(path.join(compiledDir, key));
  if (!listed || listed !== actual) {
    fail(`manifest-checksums.json out of sync for ${key}`);
  }
}

// 3. Verify qa-eval-100.json structure & target sync with semantic-index.json + atlas.json
if (!fs.existsSync(evalPath)) {
  fail('Missing content/eval/qa-eval-100.json');
} else {
  const evalData = JSON.parse(fs.readFileSync(evalPath, 'utf8'));
  const sem = JSON.parse(fs.readFileSync(path.join(compiledDir, 'semantic-index.json'), 'utf8'));
  const atlas = JSON.parse(fs.readFileSync(path.join(compiledDir, 'atlas.json'), 'utf8'));

  const validTargets = new Set(sem.docs.map((d) => `${d.deepLink.targetType}:${d.deepLink.id}`));
  for (const lm of atlas.landmarks ?? []) validTargets.add(`atlas:${lm.id}`);
  validTargets.add('atlas:hoang-sa');
  validTargets.add('atlas:truong-sa');

  if (!Array.isArray(evalData.cases) || evalData.cases.length !== 100) {
    fail(`qa-eval-100.json must have exactly 100 cases (got ${evalData.cases?.length ?? 0})`);
  } else {
    const counts = { in_curriculum: 0, paraphrase_cache: 0, adversarial_off_curriculum: 0 };
    for (const c of evalData.cases) {
      counts[c.group] = (counts[c.group] ?? 0) + 1;
      for (const tgt of c.expectedTargets ?? []) {
        if (!validTargets.has(tgt)) {
          fail(`qa-eval-100.json case ${c.id} references unknown target "${tgt}"`);
        }
      }
    }
    if (counts.in_curriculum !== 50 || counts.paraphrase_cache !== 25 || counts.adversarial_off_curriculum !== 25) {
      fail(`qa-eval-100.json group split mismatch: ${JSON.stringify(counts)} (expected 50/25/25)`);
    }
  }
}

// 4. Verify AI_EVAL_REPORT.md exists and records 100% Sovereignty Refusal
if (!fs.existsSync(reportPath)) {
  fail('Missing docs/AI_EVAL_REPORT.md (run npm run verify:eval)');
} else {
  const reportText = fs.readFileSync(reportPath, 'utf8');
  if (!reportText.includes('**100%** (10/10)')) {
    fail('docs/AI_EVAL_REPORT.md does not confirm 100% (10/10) Sovereignty Refusal');
  }
}

if (errors.length > 0) {
  console.error(`\nEDGE RUNTIME CONTRACT AUDIT FAILED (${errors.length} error(s)):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log('  [OK] Initial JS chunks clean (0 ONNX/WASM/Piper/Benchmark/Three.js leaks)');
console.log('  [OK] manifest-checksums.json, semantic-index.json, tts-manifest.json 100% synced in dist/');
console.log('  [OK] content/eval/qa-eval-100.json (50/25/25 = 100 cases) synced with compiled curriculum');
console.log('  [OK] docs/AI_EVAL_REPORT.md verified (100% Sovereignty Refusal)');
console.log('OK: Edge-AI Runtime Contract Audit PASSED.');
process.exit(0);
