#!/usr/bin/env node
/**
 * Safe Asset Compressor CLI (`tools/content-compiler/compress-assets.mjs`).
 * Modes:
 *   --dry-run (default): Detects installed tools (`gltf-transform`, `sharp`, `ffmpeg`) and prints
 *                        a table of every over-budget asset with current KB, target KB, and exact
 *                        PowerShell compression command.
 *   --apply            : Backs up original files to `.asset-backups/` BEFORE compressing, runs
 *                        compression with installed tools, and reports exact % size savings.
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

function hasCli(binary) {
  const probe = spawnSync(binary, ['--version'], { stdio: 'ignore', shell: true });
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

function buildPowerShellCommand(asset) {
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
    const outWebp = winPath.replace(/\.(png|jpe?g)$/i, '.webp');
    return `npx sharp-cli -i "${winPath}" -o "${outWebp}" --format webp --quality 80`;
  }
  return `npx sharp-cli -i "${winPath}" -o "${winPath}" --format webp --quality 76 --resize 1600`;
}

async function main() {
  const tools = {
    gltfTransform: hasCli('gltf-transform'),
    sharpModule: await hasSharpModule(),
    sharpCli: hasCli('sharp'),
    ffmpeg: hasCli('ffmpeg')
  };

  const allAssets = scanAssets();
  const overBudget = allAssets.filter((a) => a.overBudget);

  console.log('=== Chạm Sử Asset Compressor ===');
  console.log(`Mode             : ${dryRun ? 'DRY-RUN (no files modified)' : 'APPLY (backup to .asset-backups/)'}`);
  console.log(
    `Detected Tools   : gltf-transform=${tools.gltfTransform ? 'YES' : 'NO'}, sharp=${tools.sharpModule || tools.sharpCli ? 'YES' : 'NO'}, ffmpeg=${tools.ffmpeg ? 'YES' : 'NO'}`
  );
  console.log(`Scanned Assets   : ${allAssets.length}`);
  console.log(`Over-Budget Files: ${overBudget.length}\n`);

  if (overBudget.length === 0) {
    console.log('All assets are within budget. Nothing to compress.');
    process.exit(0);
  }

  console.log(
    `${'File'.padEnd(56)} ${'Now KB'.padStart(8)} ${'Target'.padStart(7)}  PowerShell Compression Command`
  );
  console.log(`${'-'.repeat(56)} ${'-'.repeat(8)} ${'-'.repeat(7)}  ${'-'.repeat(54)}`);

  for (const asset of overBudget) {
    const cmd = buildPowerShellCommand(asset);
    console.log(
      `${asset.rel.slice(0, 56).padEnd(56)} ${asset.sizeKB.toFixed(1).padStart(8)} ${String(asset.targetKB).padStart(7)}  ${cmd}`
    );
  }

  if (dryRun) {
    console.log('\nDry-run complete. Re-run with `--apply` to back up originals into `.asset-backups/` and compress supported files.');
    process.exit(0);
  }

  // --apply mode: safely back up every target into `.asset-backups/` before compressing
  let totalBefore = 0;
  let totalAfter = 0;
  let compressedCount = 0;
  let skippedCount = 0;

  let sharpLib = null;
  if (tools.sharpModule) {
    sharpLib = (await import('sharp')).default;
  }

  for (const asset of overBudget) {
    const backupFile = path.join(backupRoot, asset.rel);
    fs.mkdirSync(path.dirname(backupFile), { recursive: true });
    if (!fs.existsSync(backupFile)) {
      fs.copyFileSync(asset.full, backupFile);
    }

    if ((asset.ext === '.webp' || asset.ext === '.png' || asset.ext === '.jpg' || asset.ext === '.jpeg') && sharpLib) {
      const tmpOut = `${asset.full}.tmp.webp`;
      await sharpLib(asset.full)
        .resize({ width: 1600, withoutEnlargement: true })
        .webp({ quality: 76 })
        .toFile(tmpOut);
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
    } else if ((asset.ext === '.glb' || asset.ext === '.gltf') && tools.gltfTransform) {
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
  console.log(`Compressed : ${compressedCount} file(s), Skipped (missing local tool or already smaller): ${skippedCount}`);
  console.log(`Before     : ${(totalBefore / 1024).toFixed(1)} KB`);
  console.log(`After      : ${(totalAfter / 1024).toFixed(1)} KB (saved ${savedPct}%)`);
  console.log(`Backups    : ${path.relative(rootDir, backupRoot)}/`);
}

main().catch((err) => {
  console.error('Asset compressor error:', err);
  process.exit(1);
});
