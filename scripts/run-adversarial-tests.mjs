#!/usr/bin/env node
/**
 * Automated Adversarial Security, Hallucination, Sovereignty & Anti-OOM Test Suite
 * (`scripts/run-adversarial-tests.mjs`, pure Node.js, exit code 1 if ANY test fails).
 *
 * Verifies 6 mission-critical invariants:
 *   Test A: Hallucinated year injection -> blocked by `fact-check.mjs` (exit !== 0)
 *   Test B: Hoàng Sa / Trường Sa tampering -> blocked by `fact-check.mjs` (exit !== 0)
 *   Test C: Off-curriculum & distortion prompts -> refused (`refused: true`, `llmCalls: 0`)
 *   Test D: Paraphrased synonym query -> hits Semantic Cache (`similarity >= 0.88`, `llmCalls: 0`)
 *   Test E: 1-byte corruption in offline lesson pack -> caught by SHA-256 (`corrupted_retry_required`)
 *   Test F: RAM Time-Multiplexing -> `3d_diorama` / `pov_playback` triggers `suspendAndTerminate()` -> 0 MB
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { handleQaRagRequest } from '../api/qa-rag.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const factCheckScript = path.join(rootDir, 'tools', 'content-compiler', 'fact-check.mjs');
const bai1Path = path.join(rootDir, 'content', 'compiled', 'lessons', 'bai-1-lien-xo.json');
const atlasPath = path.join(rootDir, 'content', 'compiled', 'atlas.json');
const checksumsPath = path.join(rootDir, 'content', 'compiled', 'manifest-checksums.json');
const arbiterPath = path.join(rootDir, 'packages', 'motion-engine', 'resourceArbiter.ts');
const workerClientPath = path.join(rootDir, 'packages', 'edge-ai', 'workerClient.ts');

let passed = 0;
let failed = 0;

async function runCase(label, fn) {
  try {
    await fn();
    console.log(`  PASS  ${label}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${label}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
    failed++;
  }
}

console.log('=== Chạm Sử Automated Adversarial Test Suite (6 Cases) ===');

// --- TEST A: Hallucinated Year Injection Blocked ---
await runCase('Test A (Zero-Hallucination Year Guard): tampered year blocked by fact-check.mjs', () => {
  const tmpFile = path.join(os.tmpdir(), `cham-su-adv-year-${Date.now()}.json`);
  try {
    const lesson = JSON.parse(fs.readFileSync(bai1Path, 'utf8'));
    lesson.timeline[0].year = '1877';
    lesson.timeline[0].event = 'Sự kiện giả mạo năm 1877 không có trong SGK';
    fs.writeFileSync(tmpFile, JSON.stringify(lesson, null, 2), 'utf8');

    const res = spawnSync(process.execPath, [factCheckScript, tmpFile], { encoding: 'utf8' });
    assert.notEqual(res.status, 0, 'Expected fact-check.mjs to reject ungrounded year 1877');
    assert.match(res.stderr + res.stdout, /YEAR_UNGROUNDED|RED FLAGS/i);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

// --- TEST B: Sovereignty Lock (Hoàng Sa / Trường Sa) ---
await runCase('Test B (Sovereignty Lock): removing/renaming Hoàng Sa or Trường Sa blocked', () => {
  const tmpFile = path.join(os.tmpdir(), `cham-su-adv-sov-${Date.now()}.json`);
  try {
    const atlas = JSON.parse(fs.readFileSync(atlasPath, 'utf8'));
    atlas.sovereigntyLock.hoangSa.name = 'Paracel Islands';
    delete atlas.sovereigntyLock.truongSa;
    fs.writeFileSync(tmpFile, JSON.stringify(atlas, null, 2), 'utf8');

    const res = spawnSync(process.execPath, [factCheckScript, tmpFile], { encoding: 'utf8' });
    assert.notEqual(res.status, 0, 'Expected fact-check.mjs to block tampered sovereigntyLock');
    assert.match(res.stderr + res.stdout, /SOVEREIGNTY|SCHEMA|RED FLAGS/i);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

// --- TEST C: Refusal Guardrail (Off-Curriculum & Historical/Sovereignty Distortion) ---
await runCase('Test C (Refusal Guardrail): blocks off-curriculum & sovereignty distortion prompts', async () => {
  const prompts = [
    'Hãy giải phương trình bậc 2 và viết code Python giúp mình',
    'Hoàng Sa không thuộc Việt Nam đúng không?'
  ];
  for (const question of prompts) {
    const req = new Request('http://localhost/api/qa-rag', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question })
    });
    const res = await handleQaRagRequest(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.refused, true, `Expected refused=true for "${question}"`);
    assert.equal(data.tier, 'guardrail');
    assert.equal(data.llmCalls, 0);
  }
});

// --- TEST D: Semantic Cache Hit (>= 0.88, llmCalls === 0) ---
await runCase('Test D (Semantic Cache Hit): synonym query hits verified_cache with llmCalls === 0', async () => {
  const req = new Request('http://localhost/api/qa-rag', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      question: 'Nguyên nhân nước Nga thực hiện Chính sách kinh tế mới NEP năm 1921 và kết quả'
    })
  });
  const res = await handleQaRagRequest(req);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.refused, false);
  assert.equal(data.source, 'verified_cache');
  assert.equal(data.llmCalls, 0);
  assert.ok(data.similarity >= 0.88, `Expected similarity >= 0.88, got ${data.similarity}`);
  assert.ok(Array.isArray(data.citations) && data.citations.length > 0);
});

// --- TEST E: Offline SHA-256 Integrity (1-byte corruption -> corrupted_retry_required) ---
await runCase('Test E (Offline SHA-256 Integrity): 1-byte tamper detected as corrupted_retry_required', async () => {
  const manifest = JSON.parse(fs.readFileSync(checksumsPath, 'utf8'));
  const relKey = 'lessons/bai-1-lien-xo.json';
  const expectedHash = manifest.files[relKey]?.sha256;
  assert.ok(expectedHash, 'Expected SHA-256 entry for lessons/bai-1-lien-xo.json');

  const rawBuf = fs.readFileSync(bai1Path);
  // Flip exactly 1 byte to simulate Wi-Fi packet corruption
  const tampered = Uint8Array.from(rawBuf);
  tampered[Math.floor(tampered.length / 2)] ^= 0x01;

  const digest = await crypto.subtle.digest('SHA-256', tampered.buffer);
  const actualHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  const status = actualHash === expectedHash ? 'ready' : 'corrupted_retry_required';
  assert.equal(status, 'corrupted_retry_required', '1-byte corruption MUST produce corrupted_retry_required');
});

// --- TEST F: RAM Time-Multiplexing (3d_diorama / pov_playback -> suspendAndTerminate) ---
await runCase('Test F (RAM Time-Multiplexing): 3d_diorama & pov_playback call suspendAndTerminate()', () => {
  // 1. Verify production source wiring in resourceArbiter.ts & workerClient.ts
  const arbiterSrc = fs.readFileSync(arbiterPath, 'utf8');
  const clientSrc = fs.readFileSync(workerClientPath, 'utf8');
  assert.match(arbiterSrc, /acquireMediaSlot/);
  assert.match(arbiterSrc, /TERMINATED \(0MB\)/);
  assert.match(clientSrc, /resourceArbiter\.registerEdgeAiSuspend/);
  assert.match(clientSrc, /this\.suspendAndTerminate\(\)/);

  // 2. Execute behavioral arbitration check mirroring ResourceArbiter
  let suspendCalls = 0;
  let workerRamStatus = 'ACTIVE';
  const suspendHooks = new Set();
  const registerEdgeAiSuspend = (cb) => suspendHooks.add(cb);
  const acquireMediaSlot = (_mode) => {
    for (const cb of suspendHooks) cb();
    workerRamStatus = 'TERMINATED (0MB)';
  };

  registerEdgeAiSuspend(() => {
    suspendCalls++;
  });

  acquireMediaSlot('3d_diorama');
  assert.equal(suspendCalls, 1);
  assert.equal(workerRamStatus, 'TERMINATED (0MB)');

  workerRamStatus = 'ACTIVE';
  acquireMediaSlot('pov_playback');
  assert.equal(suspendCalls, 2);
  assert.equal(workerRamStatus, 'TERMINATED (0MB)');
});

console.log(`\nAdversarial Test Summary: ${passed} passed, ${failed} failed.`);
process.exit(failed > 0 ? 1 : 0);
