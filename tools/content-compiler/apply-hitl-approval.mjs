#!/usr/bin/env node
/**
 * Official Teacher HITL Approval Patch Applier (`tools/content-compiler/apply-hitl-approval.mjs`).
 *
 * Strictly enforces Human-in-the-Loop governance:
 * - Requires a valid `hitl-approval-patch.json` exported by a subject teacher from Teacher Co-Pilot.
 * - Verifies `reviewerName` (>= 2 chars) and valid ISO `reviewedAt` timestamp.
 * - Applies `verifiedByHitl: true` ONLY to items explicitly marked `decision: "approved"`.
 * - Items marked `needs_revision` remain `verifiedByHitl: false` and `status: "draft_needs_hitl"`.
 * - Automatically regenerates `semantic-index.json`, `manifest-checksums.json`, and runs `validate-content.mjs`.
 *
 * Usage:
 *   node tools/content-compiler/apply-hitl-approval.mjs --patch=./hitl-approval-patch.json [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const rubricsPath = path.join(compiledDir, 'rubrics.json');
const lessonsDir = path.join(compiledDir, 'lessons');

function parseArgs(argv) {
  let patchPath = '';
  let dryRun = false;
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') help = true;
    else if (a === '--dry-run') dryRun = true;
    else if (a.startsWith('--patch=')) patchPath = a.slice('--patch='.length);
    else if (a === '--patch' && argv[i + 1]) patchPath = argv[++i];
  }
  return { patchPath, dryRun, help };
}

export function validateHitlPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return 'Patch must be a JSON object';
  }
  if (typeof patch.reviewerName !== 'string' || patch.reviewerName.trim().length < 2) {
    return 'Missing or invalid reviewerName (minimum 2 characters required)';
  }
  if (typeof patch.reviewedAt !== 'string' || Number.isNaN(Date.parse(patch.reviewedAt))) {
    return 'Missing or invalid ISO reviewedAt timestamp';
  }
  if (!Array.isArray(patch.approvals) || patch.approvals.length === 0) {
    return 'approvals[] must be a non-empty array';
  }
  for (let i = 0; i < patch.approvals.length; i++) {
    const item = patch.approvals[i];
    if (!item || typeof item !== 'object') return `approvals[${i}] must be an object`;
    if (item.targetType !== 'rubric' && item.targetType !== 'lesson') {
      return `approvals[${i}].targetType must be "rubric" or "lesson"`;
    }
    if (typeof item.id !== 'string' || item.id.trim().length === 0) {
      return `approvals[${i}].id is required`;
    }
    if (item.decision !== 'approved' && item.decision !== 'needs_revision') {
      return `approvals[${i}].decision must be "approved" or "needs_revision"`;
    }
  }
  return null;
}

function runStep(label, scriptRel) {
  console.log(`\n[Post-Apply] ${label}...`);
  const res = spawnSync(process.execPath, [path.join(rootDir, scriptRel)], {
    cwd: rootDir,
    stdio: 'inherit'
  });
  if (res.status !== 0) {
    console.error(`ERROR: ${scriptRel} exited with status ${res.status}`);
    process.exit(res.status ?? 1);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.patchPath) {
    console.log(
      'Usage: node tools/content-compiler/apply-hitl-approval.mjs --patch=<path/to/hitl-approval-patch.json> [--dry-run]'
    );
    process.exit(opts.help ? 0 : 1);
  }

  const resolvedPatch = path.resolve(process.cwd(), opts.patchPath);
  if (!fs.existsSync(resolvedPatch)) {
    console.error(`ERROR: Patch file not found: ${resolvedPatch}`);
    process.exit(1);
  }

  const patch = JSON.parse(fs.readFileSync(resolvedPatch, 'utf8'));
  const err = validateHitlPatch(patch);
  if (err) {
    console.error(`ERROR: Invalid HITL patch — ${err}`);
    process.exit(1);
  }

  const reviewer = patch.reviewerName.trim().normalize('NFC');
  const reviewedAt = patch.reviewedAt;

  let rubricsUpdated = 0;
  let lessonsUpdated = 0;
  let flaggedRevision = 0;
  let notFound = 0;

  // 1. Apply rubric approvals
  const rubricApprovals = patch.approvals.filter((a) => a.targetType === 'rubric');
  if (rubricApprovals.length > 0 && fs.existsSync(rubricsPath)) {
    const bank = JSON.parse(fs.readFileSync(rubricsPath, 'utf8'));
    const byId = new Map((bank.rubrics ?? []).map((r) => [r.id, r]));

    for (const item of rubricApprovals) {
      const target = byId.get(item.id);
      if (!target) {
        console.warn(`  WARN: Rubric "${item.id}" not found in rubrics.json`);
        notFound++;
        continue;
      }
      if (item.decision === 'approved') {
        target.verifiedByHitl = true;
        target.status = 'verified';
        rubricsUpdated++;
      } else {
        target.verifiedByHitl = false;
        target.status = 'draft_needs_hitl';
        flaggedRevision++;
      }
    }

    if (!opts.dryRun && rubricsUpdated > 0) {
      fs.writeFileSync(rubricsPath, JSON.stringify(bank, null, 2).normalize('NFC') + '\n', 'utf8');
    }
  }

  // 2. Apply lesson approvals
  const lessonApprovals = patch.approvals.filter((a) => a.targetType === 'lesson');
  for (const item of lessonApprovals) {
    const lessonPath = path.join(lessonsDir, `${item.id}.json`);
    if (!fs.existsSync(lessonPath)) {
      console.warn(`  WARN: Lesson "${item.id}" not found in content/compiled/lessons/`);
      notFound++;
      continue;
    }
    if (item.decision === 'approved') {
      const lesson = JSON.parse(fs.readFileSync(lessonPath, 'utf8'));
      lesson.verifiedByHitl = true;
      lessonsUpdated++;
      if (!opts.dryRun) {
        fs.writeFileSync(lessonPath, JSON.stringify(lesson, null, 2).normalize('NFC') + '\n', 'utf8');
      }
    } else {
      flaggedRevision++;
    }
  }

  console.log('=== HITL Approval Patch Summary ===');
  console.log(`Mode             : ${opts.dryRun ? 'DRY-RUN (no files modified)' : 'APPLIED'}`);
  console.log(`Reviewer         : ${reviewer}`);
  console.log(`Reviewed At      : ${reviewedAt}`);
  console.log(`Rubrics Approved : ${rubricsUpdated}`);
  console.log(`Lessons Approved : ${lessonsUpdated}`);
  console.log(`Needs Revision   : ${flaggedRevision}`);
  if (notFound > 0) console.log(`Not Found        : ${notFound}`);

  if (opts.dryRun) {
    console.log('\nDry-run complete. Re-run without --dry-run to apply and rebuild indexes/checksums.');
    process.exit(0);
  }

  // 3. Automatically rebuild semantic index, SHA-256 checksums, and validate content
  runStep('Rebuilding Int8 Semantic Index', 'scripts/build-semantic-index.mjs');
  runStep('Regenerating SHA-256 Checksum Manifest', 'scripts/generate-checksums.mjs');
  runStep('Running CI Content Validator (Zod + Sovereignty Lock)', 'scripts/validate-content.mjs');

  console.log('\nOK: HITL approval patch applied and fully verified.');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
