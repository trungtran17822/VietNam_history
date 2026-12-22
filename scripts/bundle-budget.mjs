// The public homepage and classroom each get a 200 KB gzip initial JS budget.
// Three.js and atlas data stay in lazy chunks.
// Phase 11: Also audits total `frontend/dist/` size (Raw MB & Est. Gzip MB),
// prints the Top 10 heaviest files in `dist/`, and flags over-budget media assets.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const distUrl = new URL('../frontend/dist/', import.meta.url);
const distDir = fileURLToPath(distUrl);
const limit = 200 * 1024;
// Every lesson line is narrated with VieNeu-TTS (1,418 OPUS tracks at 12 kbps, ~65 MB); the rest of dist/ is ~29 MB.
const DIST_WARN_MB = 100;
const DIST_FAIL_MB = 110;

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.webmanifest', '.gltf', '.glb']);

let failed = false;

for (const entry of ['index.html', 'classroom.html']) {
  const html = readFileSync(new URL(entry, distUrl), 'utf8');
  const files = new Set([...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map((match) => match[1]));
  let total = 0;

  console.log(entry);
  if (!files.size) {
    console.error(`FAIL: no initial JavaScript found in ${entry}`);
    failed = true;
  }

  for (const file of files) {
    const code = readFileSync(new URL(file, distUrl));
    const bytes = gzipSync(code).length;
    total += bytes;
    console.log(`${(bytes / 1024).toFixed(1).padStart(7)} KB gzip  ${file}`);
    if (/vendor-three|three\.module|atlas-geo-data|terrain\.png|provinces/.test(file) || code.includes('THREE.WebGLRenderer')) {
      console.error(`FAIL: ${file} pulls three.js or atlas data into the initial visit`);
      failed = true;
    }
  }

  console.log(`${(total / 1024).toFixed(1).padStart(7)} KB gzip  initial JS (budget ${limit / 1024} KB)`);
  if (total > limit) {
    console.error(`FAIL: ${entry} is over its initial JavaScript budget`);
    failed = true;
  }
}

// --- Phase 11: Total dist/ Audit, Top 10 Heaviest Files & Media Budget Warnings ---
const allFiles = [];
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile()) {
      const rel = path.relative(distDir, full).replace(/\\/g, '/');
      const ext = path.extname(entry.name).toLowerCase();
      const rawBytes = statSync(full).size;
      const gzipBytes = COMPRESSIBLE_EXTS.has(ext) ? gzipSync(readFileSync(full)).length : rawBytes;
      allFiles.push({ rel, ext, rawBytes, gzipBytes });
    }
  }
}
walk(distDir);

const totalRawBytes = allFiles.reduce((sum, f) => sum + f.rawBytes, 0);
const totalGzipBytes = allFiles.reduce((sum, f) => sum + f.gzipBytes, 0);
const totalRawMB = totalRawBytes / (1024 * 1024);
const totalGzipMB = totalGzipBytes / (1024 * 1024);

console.log('\n=== Total frontend/dist/ Budget Audit ===');
console.log(`Total Files      : ${allFiles.length}`);
console.log(`Total Raw Size   : ${totalRawMB.toFixed(2)} MB (warn > ${DIST_WARN_MB} MB, fail > ${DIST_FAIL_MB} MB)`);
console.log(`Est. Gzip Size   : ${totalGzipMB.toFixed(2)} MB`);

console.log('\nTop 10 Heaviest Files in frontend/dist/:');
console.log(`${'#'.padStart(2)}  ${'File'.padEnd(54)} ${'Raw KB'.padStart(9)} ${'Gzip KB'.padStart(9)}`);
console.log(`${'--'}  ${'-'.repeat(54)} ${'-'.repeat(9)} ${'-'.repeat(9)}`);
for (const [idx, f] of [...allFiles].sort((a, b) => b.rawBytes - a.rawBytes).slice(0, 10).entries()) {
  console.log(
    `${String(idx + 1).padStart(2)}  ${f.rel.slice(0, 54).padEnd(54)} ${(f.rawBytes / 1024).toFixed(1).padStart(9)} ${(f.gzipBytes / 1024).toFixed(1).padStart(9)}`
  );
}

const mediaWarnings = [];
for (const f of allFiles) {
  const kb = f.rawBytes / 1024;
  if ((f.ext === '.png' || f.ext === '.jpg' || f.ext === '.jpeg') && !f.rel.endsWith('atlas/terrain.png') && kb > 250) {
    mediaWarnings.push(`${f.rel} (${kb.toFixed(1)} KB > 250 KB legacy image budget — run compress-assets.mjs --apply)`);
  } else if (f.rel.endsWith('atlas/terrain.png') && kb > 1100) {
    mediaWarnings.push(`${f.rel} (${kb.toFixed(1)} KB > 1100 KB heightmap PNG ceiling)`);
  } else if (f.ext === '.webp' && kb > 400) {
    mediaWarnings.push(`${f.rel} (${kb.toFixed(1)} KB > 400 KB WebP budget)`);
  } else if (f.ext === '.glb' && kb > 1500) {
    mediaWarnings.push(`${f.rel} (${kb.toFixed(1)} KB > 1500 KB Draco GLB budget)`);
  } else if ((f.ext === '.mp4' || f.ext === '.webm') && kb > 2048) {
    mediaWarnings.push(`${f.rel} (${kb.toFixed(1)} KB > 2048 KB video budget)`);
  }
}

if (mediaWarnings.length > 0) {
  console.warn(`\nMEDIA BUDGET WARNINGS (${mediaWarnings.length}):`);
  for (const w of mediaWarnings) console.warn(`  - ${w}`);
} else {
  console.log('\nMedia Budget     : OK (0 over-budget media files)');
}

if (totalRawMB > DIST_FAIL_MB) {
  console.error(`FAIL: frontend/dist/ raw size (${totalRawMB.toFixed(2)} MB) exceeds ${DIST_FAIL_MB} MB ceiling`);
  failed = true;
} else if (totalRawMB > DIST_WARN_MB) {
  console.warn(`WARN: frontend/dist/ raw size (${totalRawMB.toFixed(2)} MB) exceeds ${DIST_WARN_MB} MB warning threshold`);
}

process.exit(failed ? 1 : 0);
