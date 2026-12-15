#!/usr/bin/env node
/**
 * Read-Only HITL Pending Review Auditor (`tools/content-compiler/hitl-review.mjs`).
 * Lists every compiled rubric and lesson currently flagged `verifiedByHitl: false`
 * or `status: "draft_needs_hitl"` for subject-matter teacher review.
 *
 * Usage:
 *   node tools/content-compiler/hitl-review.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const rubricsPath = path.join(compiledDir, 'rubrics.json');
const lessonsDir = path.join(compiledDir, 'lessons');

function scanPendingHitl() {
  const pendingRubrics = [];
  const pendingLessons = [];

  if (fs.existsSync(rubricsPath)) {
    const bank = JSON.parse(fs.readFileSync(rubricsPath, 'utf8'));
    for (const r of bank.rubrics ?? []) {
      if (r.verifiedByHitl === false || r.status === 'draft_needs_hitl') {
        pendingRubrics.push({ id: r.id, lessonId: r.lessonId, prompt: r.prompt });
      }
    }
  }

  if (fs.existsSync(lessonsDir)) {
    for (const file of fs.readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).sort()) {
      const lesson = JSON.parse(fs.readFileSync(path.join(lessonsDir, file), 'utf8'));
      if (lesson.verifiedByHitl === false) {
        pendingLessons.push({ id: lesson.id, title: lesson.title });
      }
    }
  }

  return { pendingRubrics, pendingLessons };
}

const { pendingRubrics, pendingLessons } = scanPendingHitl();
console.log('=== Chạm Sử HITL Pending Review Queue ===');
console.log(`Pending Micro-Rubrics : ${pendingRubrics.length}`);
console.log(`Pending Lessons       : ${pendingLessons.length}\n`);

for (const r of pendingRubrics) {
  console.log(`  [RUBRIC] ${r.id} (${r.lessonId}) — ${r.prompt}`);
}
for (const l of pendingLessons) {
  console.log(`  [LESSON] ${l.id} — ${l.title}`);
}

console.log(
  '\nĐể duyệt: mở Teacher Co-Pilot (#/copilot -> tab Kiểm duyệt học liệu HITL), xuất `hitl-approval-patch.json`,\n' +
    'rồi chạy: node tools/content-compiler/apply-hitl-approval.mjs --patch=hitl-approval-patch.json'
);
