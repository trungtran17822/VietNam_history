#!/usr/bin/env node
/**
 * Safe Asset Compressor CLI (`tools/content-compiler/compress-assets.mjs`).
 * Modes:
 *   --dry-run (default): Detects installed tools (`gltf-transform`, `sharp`, `ffmpeg`) and prints
 *                        a table of every over-budget asset with current KB, target KB, and exact
 *                        PowerShell compression command.
 *   --apply            : Backs up EVERY original file to `.asset-backups/` (gitignored) BEFORE
 *                        compressing:
 *                        - Unreferenced heavy `.png`/`.jpg` (> 250 KB) -> crisp `.webp` (q=84, max 1920px).
 *                        - Hardcoded `.png` data maps (`terrain.png`) -> 100% lossless PNG (bit-exact RGB).
 *                        - Hardcoded visual `.png` (`logo-icon.png`, `logo-full.png`) -> valid optimized PNG.
 *                        - Heavy `.webp` (> 150 KB) -> crisp `.webp` (q=82, preserving map resolution).
 *                        - `.glb`/`.gltf` -> Draco via `gltf-transform` (when installed).
 *                        - `.mp4`/`.webm` -> H.264 via `ffmpeg` (when installed).
 *
 * Usage:
 *   node tools/content-compiler/compress-assets.mjs --dry-run
 *   node tools/content-compiler/compress-assets.mjs --apply
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanAssets } from './asset-budget.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const backupRoot = path.join(rootDir, '.asset-backups');
const applyMode = process.argv.includes('--apply');
const dryRun = !applyMode || process.argv.includes('--dry-run');

// Data/heightmap textures where every RGB value encodes numerical elevation/depth (MUST stay bit-exact lossless)
const LOSSLESS_DATA_PNG_RE = /(?:^|\/)terrain\.png$/i;

function hasCli(binary) {
  const probe = spawnSync(binary, ['--version'], { stdio: 'ignore', shell: false });
  return probe.status === 0;
}

async function hasSharpModule() {
  try {
    await import('sharp');
    return true;
  } catch {
    return false;
  }
}

/** Collect all source/config/test files that might hardcode an asset filename. */
function collectReferenceTexts() {
  const roots = [
    path.join(rootDir, 'frontend', 'src'),
    path.join(rootDir, 'frontend', 'public', 'dioramas'),
    path.join(rootDir, 'tests'),
    path.join(rootDir, 'content', 'compiled')
  ];
  const singleFiles = [
    path.join(rootDir, 'frontend', 'index.html'),
    path.join(rootDir, 'frontend', 'classroom.html'),
    path.join(rootDir, 'frontend', 'public', 'sw.js'),
    path.join(rootDir, 'frontend', 'public', 'manifest.webmanifest')
  ];
  const exts = new Set(['.ts', '.tsx', '.js', '.mjs', '.html', '.css', '.json', '.webmanifest']);
  const texts = [];

  const readIfExists = (p) => {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      texts.push(fs.readFileSync(p, 'utf8'));
    }
  };
  for (const sf of singleFiles) readIfExists(sf);

  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && exts.has(path.extname(entry.name).toLowerCase())) {
        texts.push(fs.readFileSync(full, 'utf8'));
      }
    }
  };
  for (const r of roots) walk(r);
  return texts;
}

function isHardcodedReferenced(relPath, refTexts) {
  const basename = path.basename(relPath);
  for (const text of refTexts) {
    if (text.includes(basename)) return true;
  }
  return false;
}

function buildPowerShellCommand(asset, hardcodedRef) {
  const winPath = asset.rel.replace(/\//g, '\\');
  if (asset.ext === '.glb' || asset.ext === '.gltf') {
    const outPath = winPath.replace(/\.gltf$/i, '.glb');
    return `npx @gltf-transform/cli optimize "${winPath}" "${outPath}" --compress draco --texture-compress webp`;
  }
  if (asset.ext === '.mp4' || asset.ext === '.webm') {
    const outPath = winPath.replace(/\.(mp4|webm)$/i, '.compressed.mp4');
    return `ffmpeg -y -i "${winPath}" -c:v libx264 -crf 28 -preset medium -movflags +faststart -an "${outPath}"`;
  }
  if (asset.ext === '.png' || asset.ext === '.jpg' || asset.ext === '.jpeg') {
    if (hardcodedRef) {
      return `node tools/content-compiler/compress-assets.mjs --apply  # lossless/optimized PNG in-place`;
    }
    const outWebp = winPath.replace(/\.(png|jpe?g)$/i, '.webp');
    return `npx sharp-cli -i "${winPath}" -o "${outWebp}" --format webp --quality 84`;
  }
  return `npx sharp-cli -i "${winPath}" -o "${winPath}" --format webp --quality 82`;
}

function ensureBackup(asset) {
  const backupFile = path.join(backupRoot, asset.rel);
  fs.mkdirSync(path.dirname(backupFile), { recursive: true });
  if (!fs.existsSync(backupFile)) {
    fs.copyFileSync(asset.full, backupFile);
  }
  return backupFile;
}

async function main() {
  const tools = {
    gltfTransform: hasCli('gltf-transform'),
    sharpModule: await hasSharpModule(),
    sharpCli: hasCli('sharp'),
    ffmpeg: hasCli('ffmpeg')
  };

  const allAssets = scanAssets();
  const refTexts = collectReferenceTexts();

  // Include all over-budget assets PLUS heavy non-photo WebP files (>= 150 KB) eligible for crisp re-encoding
  const candidates = allAssets.filter(
    (a) => a.overBudget || (a.ext === '.webp' && !a.rel.includes('atlas/photos/') && a.bytes >= 150 * 1024)
  );

  console.log('=== Chạm Sử Asset Compressor (Phase 11) ===');
  console.log(`Mode             : ${dryRun ? 'DRY-RUN (no files modified)' : 'APPLY (backup to .asset-backups/)'}`);
  console.log(
    `Detected Tools   : gltf-transform=${tools.gltfTransform ? 'YES' : 'NO'}, sharp=${tools.sharpModule || tools.sharpCli ? 'YES' : 'NO'}, ffmpeg=${tools.ffmpeg ? 'YES' : 'NO'}`
  );
  console.log(`Scanned Assets   : ${allAssets.length}`);
  console.log(`Target Candidates: ${candidates.length}\n`);

  if (candidates.length === 0) {
    console.log('All assets are within budget. Nothing to compress.');
    process.exit(0);
  }

  console.log(
    `${'File'.padEnd(56)} ${'Now KB'.padStart(8)} ${'Target'.padStart(7)}  Strategy / Command`
  );
  console.log(`${'-'.repeat(56)} ${'-'.repeat(8)} ${'-'.repeat(7)}  ${'-'.repeat(54)}`);

  for (const asset of candidates) {
    const hardcoded = isHardcodedReferenced(asset.rel, refTexts);
    const cmd = buildPowerShellCommand(asset, hardcoded);
    console.log(
      `${asset.rel.slice(0, 56).padEnd(56)} ${asset.sizeKB.toFixed(1).padStart(8)} ${String(asset.targetKB).padStart(7)}  ${cmd}`
    );
  }

  if (dryRun) {
    console.log('\nDry-run complete. Re-run with `--apply` to back up originals into `.asset-backups/` and compress supported files.');
    process.exit(0);
  }

  let totalBefore = 0;
  let totalAfter = 0;
  let compressedCount = 0;
  let skippedCount = 0;

  let sharpLib = null;
  if (tools.sharpModule) {
    sharpLib = (await import('sharp')).default;
    sharpLib.cache(false);
  }

  for (const asset of candidates) {
    const hardcoded = isHardcodedReferenced(asset.rel, refTexts);
    const isDataPng = LOSSLESS_DATA_PNG_RE.test(asset.rel);

    if ((asset.ext === '.png' || asset.ext === '.jpg' || asset.ext === '.jpeg') && sharpLib) {
      const backupFile = ensureBackup(asset);
      const inputBuf = fs.readFileSync(asset.full);

      if (hardcoded || asset.bytes <= 250 * 1024) {
        // Keep exact .png/.jpg extension when hardcoded in code/tests
        let outBuf;
        if (asset.ext === '.png') {
          const pngOpts = isDataPng
            ? { compressionLevel: 9, effort: 10, adaptiveFiltering: true, palette: false }
            : { compressionLevel: 9, effort: 10, adaptiveFiltering: true, palette: true, quality: 92 };
          outBuf = await sharpLib(inputBuf).png(pngOpts).toBuffer();
        } else {
          outBuf = await sharpLib(inputBuf).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
        }
        const afterBytes = outBuf.byteLength;
        if (afterBytes < asset.bytes * 0.97) {
          fs.writeFileSync(asset.full, outBuf);
          totalBefore += asset.bytes;
          totalAfter += afterBytes;
          compressedCount++;
          const pct = (((asset.bytes - afterBytes) / asset.bytes) * 100).toFixed(1);
          console.log(
            `  [COMPRESSED ${isDataPng ? 'LOSSLESS PNG' : 'OPT PNG'}] ${asset.rel}: ${(asset.bytes / 1024).toFixed(1)} KB -> ${(afterBytes / 1024).toFixed(1)} KB (-${pct}%)`
          );
        } else {
          skippedCount++;
        }
      } else {
        // Unreferenced heavy > 250 KB legacy image: convert cleanly to crisp WebP (q=84)
        const webpPath = asset.full.replace(/\.(png|jpe?g)$/i, '.webp');
        const outBuf = await sharpLib(inputBuf)
          .resize({ width: 1920, withoutEnlargement: true })
          .webp({ quality: 84, effort: 6 })
          .toBuffer();
        const afterBytes = outBuf.byteLength;
        if (afterBytes < asset.bytes && fs.existsSync(backupFile)) {
          fs.writeFileSync(webpPath, outBuf);
          fs.unlinkSync(asset.full);
          totalBefore += asset.bytes;
          totalAfter += afterBytes;
          compressedCount++;
          const pct = (((asset.bytes - afterBytes) / asset.bytes) * 100).toFixed(1);
          console.log(
            `  [CONVERTED WEBP] ${asset.rel} -> ${path.basename(webpPath)}: ${(asset.bytes / 1024).toFixed(1)} KB -> ${(afterBytes / 1024).toFixed(1)} KB (-${pct}%)`
          );
        } else {
          skippedCount++;
        }
      }
    } else if (asset.ext === '.webp' && sharpLib) {
      const inputBuf = fs.readFileSync(asset.full);
      const outBuf = await sharpLib(inputBuf).webp({ quality: 82, effort: 6 }).toBuffer();
      const afterBytes = outBuf.byteLength;
      if (afterBytes < asset.bytes * 0.94) {
        ensureBackup(asset);
        fs.writeFileSync(asset.full, outBuf);
        totalBefore += asset.bytes;
        totalAfter += afterBytes;
        compressedCount++;
        const pct = (((asset.bytes - afterBytes) / asset.bytes) * 100).toFixed(1);
        console.log(
          `  [OPTIMIZED WEBP] ${asset.rel}: ${(asset.bytes / 1024).toFixed(1)} KB -> ${(afterBytes / 1024).toFixed(1)} KB (-${pct}%)`
        );
      } else {
        skippedCount++;
      }
    } else if ((asset.ext === '.glb' || asset.ext === '.gltf') && tools.gltfTransform) {
      ensureBackup(asset);
      const tmpOut = `${asset.full}.tmp.glb`;
      const res = spawnSync('gltf-transform', ['optimize', asset.full, tmpOut, '--compress', 'draco'], {
        stdio: 'ignore',
        shell: true
      });
      if (res.status === 0 && fs.existsSync(tmpOut)) {
        const afterBytes = fs.statSync(tmpOut).size;
        if (afterBytes < asset.bytes) {
          fs.renameSync(tmpOut, asset.full);
          totalBefore += asset.bytes;
          totalAfter += afterBytes;
          compressedCount++;
        } else {
          fs.unlinkSync(tmpOut);
          skippedCount++;
        }
      } else {
        skippedCount++;
      }
    } else if ((asset.ext === '.mp4' || asset.ext === '.webm') && tools.ffmpeg) {
      ensureBackup(asset);
      const tmpOut = `${asset.full}.tmp.mp4`;
      const res = spawnSync(
        'ffmpeg',
        ['-y', '-i', asset.full, '-c:v', 'libx264', '-crf', '28', '-movflags', '+faststart', '-an', tmpOut],
        { stdio: 'ignore', shell: true }
      );
      if (res.status === 0 && fs.existsSync(tmpOut)) {
        const afterBytes = fs.statSync(tmpOut).size;
        if (afterBytes < asset.bytes) {
          fs.renameSync(tmpOut, asset.full);
          totalBefore += asset.bytes;
          totalAfter += afterBytes;
          compressedCount++;
        } else {
          fs.unlinkSync(tmpOut);
          skippedCount++;
        }
      } else {
        skippedCount++;
      }
    } else {
      skippedCount++;
    }
  }

  const savedPct = totalBefore > 0 ? (((totalBefore - totalAfter) / totalBefore) * 100).toFixed(1) : '0.0';
  console.log('\n=== Apply Compression Summary ===');
  console.log(`Compressed : ${compressedCount} file(s), Skipped: ${skippedCount}`);
  console.log(`Before     : ${(totalBefore / 1024).toFixed(1)} KB (${(totalBefore / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`After      : ${(totalAfter / 1024).toFixed(1)} KB (${(totalAfter / 1024 / 1024).toFixed(2)} MB) — saved ${savedPct}%`);
  console.log(`Backups    : ${path.relative(rootDir, backupRoot)}/`);
}

main().catch((err) => {
  console.error('Asset compressor error:', err);
  process.exit(1);
});
