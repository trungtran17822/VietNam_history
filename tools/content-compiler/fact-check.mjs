#!/usr/bin/env node
/**
 * Real Fact-Check CLI for Chạm Sử Content Compiler.
 * Validates a draft JSON file with Zod + cross-checks `content/raw-sgk/master-glossary.json`,
 * printing a crisp Red-Flag report for any ungrounded years, unknown places, or sovereignty violations.
 *
 * Usage:
 *   node tools/content-compiler/fact-check.mjs <draft.json>
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const glossaryPath = path.join(rootDir, 'content', 'raw-sgk', 'master-glossary.json');

const targetArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!targetArg || process.argv.includes('--help')) {
  console.log('Usage: node tools/content-compiler/fact-check.mjs <path-to-draft.json>');
  process.exit(targetArg ? 0 : 1);
}

const targetPath = path.resolve(process.cwd(), targetArg);
if (!fs.existsSync(targetPath)) {
  console.error(`FAIL: File not found: ${targetPath}`);
  process.exit(1);
}
if (!fs.existsSync(glossaryPath)) {
  console.error(`FAIL: Master glossary missing: ${glossaryPath}`);
  process.exit(1);
}

const rawText = fs.readFileSync(targetPath, 'utf8');
const glossary = JSON.parse(fs.readFileSync(glossaryPath, 'utf8'));

const redFlags = [];
const advisories = [];

if (rawText !== rawText.normalize('NFC')) {
  redFlags.push('[NFC] File contains non-NFC Vietnamese characters.');
}

let draft;
try {
  draft = JSON.parse(rawText);
} catch (err) {
  console.error(`FAIL: Invalid JSON: ${err.message}`);
  process.exit(1);
}

// Detect kind (atlas vs lesson vs rubric bank)
const isAtlas = Boolean(draft.sovereigntyLock || Array.isArray(draft.landmarks));
const isRubricBank = Array.isArray(draft.rubrics);
const isLesson = !isAtlas && !isRubricBank;

// 1. Zod Structural Validation
const BasicLessonZod = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  grade: z.string().min(1),
  textbook: z.string().min(1),
  timeline: z.array(z.object({ year: z.string().min(1), event: z.string().min(1) })).min(1),
  checkpoints: z.array(z.object({ id: z.string().min(1), prompt: z.string().min(1), bloomLevel: z.enum(['remember', 'understand', 'apply']) })).min(1),
  verifiedByHitl: z.boolean()
});

const BasicAtlasZod = z.object({
  attribution: z.string().includes('OpenStreetMap'),
  provinces: z.array(z.object({ id: z.string(), name: z.string() })).min(34),
  landmarks: z.array(z.object({ id: z.string(), name: z.string(), priority: z.number().int().min(1).max(5), clusterGroup: z.string().min(1) })).min(70),
  sovereigntyLock: z.object({
    enforced: z.literal(true),
    hoangSa: z.object({ id: z.literal('hoang-sa'), name: z.literal('Quần đảo Hoàng Sa'), provinceId: z.literal('da-nang'), coords: z.tuple([z.number(), z.number()]) }),
    truongSa: z.object({ id: z.literal('truong-sa'), name: z.literal('Quần đảo Trường Sa'), provinceId: z.literal('khanh-hoa'), coords: z.tuple([z.number(), z.number()]) })
  })
});

const BasicRubricZod = z.object({
  rubrics: z.array(
    z.object({
      id: z.string().min(1),
      lessonId: z.string().min(1),
      prompt: z.string().min(1),
      rubricNodes: z.array(z.object({ concept: z.string().min(1), requiredKeywords: z.array(z.string().min(1)).min(1), weight: z.number().positive() })).min(1)
    })
  ).min(1)
});

const zodRes = isAtlas
  ? BasicAtlasZod.safeParse(draft)
  : isRubricBank
    ? BasicRubricZod.safeParse(draft)
    : BasicLessonZod.safeParse(draft);

if (!zodRes.success) {
  for (const issue of zodRes.error.issues) {
    redFlags.push(`[SCHEMA] ${issue.path.join('.') || '<root>'}: ${issue.message}`);
  }
}

// 2. Cross-Check against Master Glossary (Years, Places & Sovereignty Lock)
const knownAtlasIds = new Set([
  ...(glossary.atlas?.provinces ?? []).map((p) => p.id),
  ...(glossary.atlas?.landmarks ?? []).map((l) => l.id),
  'hoang-sa',
  'truong-sa'
]);

if (isAtlas) {
  const hs = draft.sovereigntyLock?.hoangSa;
  const ts = draft.sovereigntyLock?.truongSa;
  const refHs = glossary.sovereignty?.hoangSa;
  const refTs = glossary.sovereignty?.truongSa;
  if (!hs || hs.name !== 'Quần đảo Hoàng Sa' || hs.provinceId !== 'da-nang') {
    redFlags.push('[SOVEREIGNTY] Quần đảo Hoàng Sa bị thiếu hoặc sai tên/đơn vị hành chính (da-nang).');
  } else if (refHs && (Math.abs(hs.coords[0] - refHs.coords[0]) > 0.01 || Math.abs(hs.coords[1] - refHs.coords[1]) > 0.01)) {
    redFlags.push(`[SOVEREIGNTY] Tọa độ Quần đảo Hoàng Sa lệch khỏi master-glossary.json.`);
  }
  if (!ts || ts.name !== 'Quần đảo Trường Sa' || ts.provinceId !== 'khanh-hoa') {
    redFlags.push('[SOVEREIGNTY] Quần đảo Trường Sa bị thiếu hoặc sai tên/đơn vị hành chính (khanh-hoa).');
  } else if (refTs && (Math.abs(ts.coords[0] - refTs.coords[0]) > 0.01 || Math.abs(ts.coords[1] - refTs.coords[1]) > 0.01)) {
    redFlags.push(`[SOVEREIGNTY] Tọa độ Quần đảo Trường Sa lệch khỏi master-glossary.json.`);
  }
}

if (isLesson) {
  const sgkEntry = (glossary.sgkGrade9Lessons ?? []).find((l) => l.id === draft.id);
  const vnEntry = (glossary.vietnamHistoryLessons ?? []).find((l) => l.id === draft.id);
  const allowedYears = new Set([
    ...(sgkEntry?.years ?? []),
    ...(vnEntry?.years ?? [])
  ]);

  if (allowedYears.size > 0) {
    // Check timeline years against glossary
    const timelineBlob = (draft.timeline ?? []).map((t) => `${t.year} ${t.event}`).join(' ');
    const foundYears = [...new Set(timelineBlob.match(/\b(1[0-9]{3}|20[0-9]{2})\b/g) ?? [])];
    for (const yr of foundYears) {
      if (!allowedYears.has(yr)) {
        redFlags.push(`[YEAR_UNGROUNDED] Năm "${yr}" trong timeline không tồn tại trong master-glossary cho bài "${draft.id}".`);
      }
    }
  } else {
    advisories.push(`[GLOSSARY] Bài "${draft.id}" chưa có mục đối chiếu trong master-glossary.json (cần HITL duyệt nguồn).`);
  }

  // Check atlasPlaceIds if present
  const placeIds = draft.runtimeV2?.atlasPlaceIds ?? draft.atlasPlaceIds ?? [];
  for (const pid of placeIds) {
    if (!knownAtlasIds.has(pid)) {
      redFlags.push(`[PLACE_UNKNOWN] atlasPlaceId "${pid}" không tồn tại trong Atlas chuẩn.`);
    }
  }

  // Check sovereignty spelling if Hoàng Sa / Trường Sa mentioned
  const fullText = JSON.stringify(draft);
  if (/hoang sa|paracel/i.test(fullText) && !fullText.includes('Hoàng Sa')) {
    redFlags.push('[SOVEREIGNTY] Nhắc tới Hoàng Sa nhưng không dùng đúng chính tả tiếng Việt "Hoàng Sa".');
  }
  if (/truong sa|spratly/i.test(fullText) && !fullText.includes('Trường Sa')) {
    redFlags.push('[SOVEREIGNTY] Nhắc tới Trường Sa nhưng không dùng đúng chính tả tiếng Việt "Trường Sa".');
  }
  if (draft.verifiedByHitl === false) {
    advisories.push('[HITL] Bản ghi đang gắn verifiedByHitl=false (chờ chuyên gia duyệt).');
  }
}

console.log(`=== Fact-Check Report: ${path.relative(rootDir, targetPath)} ===`);
console.log(`Detected Type : ${isAtlas ? 'Atlas' : isRubricBank ? 'RubricBank' : 'Lesson'}`);
console.log(`Red Flags     : ${redFlags.length}`);
console.log(`Advisories    : ${advisories.length}`);

if (advisories.length > 0) {
  console.log('\nAdvisories:');
  for (const a of advisories) console.log(`  - ${a}`);
}

if (redFlags.length > 0) {
  console.error('\nRED FLAGS (MUST FIX BEFORE COMPILE):');
  for (const r of redFlags) console.error(`  ! ${r}`);
  process.exit(1);
}

console.log('\nPASS: No fact-check red flags detected.');
process.exit(0);
