#!/usr/bin/env node
/**
 * Asset Budget & Compression Format Auditor (`tools/content-compiler/asset-budget.mjs`).
 * Scans `frontend/public/` (or custom `--dir=...`) for 3D models, images, and videos,
 * checks modern compression formats (Draco `.glb`, `KTX2`/`.webp`), and flags over-budget assets.
 *
 * Usage:
 *   node tools/content-compiler/asset-budget.mjs [--dir=frontend/public] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dirArg = process.argv.find((a) => a.startsWith('--dir='));
const strict = process.argv.includes('--strict');
const scanDir = dirArg ? path.resolve(process.cwd(), dirArg.slice('--dir='.length)) : path.join(rootDir, 'frontend', 'public');

export const ASSET_BUDGETS_KB = {
  glb: 1500,
  gltf: 500,
  webp: 250,
  atlasPhotoWebp: 80,
  ktx2: 512,
  png: 150,
  jpg: 150,
  mp4: 2048,
  webm: 2048
};

const TRACKED_EXTS = new Set(['.glb', '.gltf', '.png', '.jpg', '.jpeg', '.webp', '.ktx2', '.mp4', '.webm']);

export function scanAssets(baseDir = scanDir) {
  const records = [];
  if (!fs.existsSync(baseDir)) return records;

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!TRACKED_EXTS.has(ext)) continue;
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        const bytes = fs.statSync(full).size;
        const sizeKB = Number((bytes / 1024).toFixed(2));
        const isAtlasPhoto = rel.includes('atlas/photos/');

        let targetKB = ASSET_BUDGETS_KB.webp;
        let formatStatus = 'OK';
        let recommendation = '';

        if (ext === '.glb' || ext === '.gltf') {
          targetKB = ext === '.glb' ? ASSET_BUDGETS_KB.glb : ASSET_BUDGETS_KB.gltf;
          const head = fs.readFileSync(full).subarray(0, 65536).toString('utf8');
          const hasDraco = head.includes('KHR_draco_mesh_compression');
          if (!hasDraco) {
            formatStatus = 'UNCOMPRESSED_3D';
            recommendation = 'Apply Draco mesh compression (.glb)';
          }
        } else if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
          targetKB = ASSET_BUDGETS_KB.png;
          if (sizeKB > targetKB) {
            formatStatus = 'LEGACY_IMAGE_OVER_BUDGET';
            recommendation = 'Convert to WebP / KTX2 or resize';
          }
        } else if (ext === '.webp') {
          targetKB = isAtlasPhoto ? ASSET_BUDGETS_KB.atlasPhotoWebp : ASSET_BUDGETS_KB.webp;
          if (sizeKB > targetKB) {
            formatStatus = 'WEBP_OVER_BUDGET';
            recommendation = `Re-encode WebP (q=78) under ${targetKB} KB`;
          }
        } else if (ext === '.ktx2') {
          targetKB = ASSET_BUDGETS_KB.ktx2;
          if (sizeKB > targetKB) formatStatus = 'KTX2_OVER_BUDGET';
        } else if (ext === '.mp4' || ext === '.webm') {
          targetKB = ASSET_BUDGETS_KB.mp4;
          formatStatus = 'HEAVY_VIDEO';
          recommendation = 'Prefer Procedural POV JSON-to-Media or re-encode <= 2 MB';
        }

        const overBudget = sizeKB > targetKB || formatStatus !== 'OK';
        records.push({ full, rel, ext, bytes, sizeKB, targetKB, formatStatus, overBudget, recommendation });
      }
    }
  }

  walk(baseDir);
  return records.sort((a, b) => b.bytes - a.bytes);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const assets = scanAssets(scanDir);
  const flagged = assets.filter((a) => a.overBudget);
  const totalKB = assets.reduce((s, a) => s + a.sizeKB, 0);

  console.log(`=== Asset Budget Audit (${path.relative(rootDir, scanDir)}) ===`);
  console.log(`Scanned Assets : ${assets.length} (${(totalKB / 1024).toFixed(2)} MB total)`);
  console.log(`Flagged Assets : ${flagged.length}\n`);

  if (flagged.length > 0) {
    console.log(`${'File'.padEnd(62)} ${'Size KB'.padStart(9)} ${'Target'.padStart(8)}  Status`);
    console.log(`${'-'.repeat(62)} ${'-'.repeat(9)} ${'-'.repeat(8)}  ${'-'.repeat(24)}`);
    for (const a of flagged) {
      console.log(
        `${a.rel.slice(0, 62).padEnd(62)} ${a.sizeKB.toFixed(1).padStart(9)} ${String(a.targetKB).padStart(8)}  ${a.formatStatus}`
      );
    }
  } else {
    console.log('All scanned assets are within budget and use compressed formats.');
  }

  if (strict && flagged.length > 0) process.exit(1);
  process.exit(0);
}
