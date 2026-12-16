/**
 * Offline Multi-Resolution Atlas WebP Tile Pyramid (Z2 -> Z4) & Vector Geometry Generator.
 *
 * - Renders a 2x-resolution relief master (2048x2258) directly from `frontend/public/atlas/terrain.png`
 *   using the exact palette & hillshade formula as `scripts/atlas/build-relief.mjs`, masked by crisp
 *   high-resolution SVG land geometry from `frontend/src/content/atlas/provinces.topo.json`.
 * - Cuts 256x256px WebP tiles for z=2 (4x4), z=3 (8x8), z=4 (16x16), pruning fully transparent sea tiles
 *   to keep the entire offline tile pack compact (<= 1.5 MB).
 * - Emits:
 *     - `frontend/public/atlas/tiles/{z}/{x}/{y}.webp`
 *     - `frontend/public/atlas/tiles/tiles-manifest.json`
 *     - `frontend/src/content/atlas/tiles-manifest.json` (lazy chunk sync manifest)
 *     - `frontend/src/content/atlas/vector-paths.json` (infinite-sharpness SVG coastline, province borders,
 *       and Sovereignty-Locked Hoàng Sa & Trường Sa archipelago vector points)
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import { merge, mesh } from 'topojson-client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ATLAS_PUBLIC = path.join(ROOT, 'frontend', 'public', 'atlas');
const ATLAS_CONTENT = path.join(ROOT, 'frontend', 'src', 'content', 'atlas');
const COMPILED_ATLAS_PATH = path.join(ROOT, 'content', 'compiled', 'atlas.json');
const TILES_DIR = path.join(ATLAS_PUBLIC, 'tiles');

const TILE_SIZE = 256;
const MASTER_SCALE = 2; // 2048 x 2258 high-resolution relief master
const LEVELS = [
  { z: 2, cols: 4, rows: 4, quality: 78 },
  { z: 3, cols: 8, rows: 8, quality: 76 },
  { z: 4, cols: 16, rows: 16, quality: 72 }
];
const MAX_PACK_BYTES = 1.5 * 1024 * 1024; // 1.5 MB ceiling

const bounds = JSON.parse(await readFile(path.join(ATLAS_CONTENT, 'viewport.json'), 'utf8'));
const topology = JSON.parse(await readFile(path.join(ATLAS_CONTENT, 'provinces.topo.json'), 'utf8'));
const compiledAtlas = JSON.parse(await readFile(COMPILED_ATLAS_PATH, 'utf8'));
const { west, east, north, south } = bounds;
const { provinces } = topology.objects;

const { width, height, data } = PNG.sync.read(await readFile(path.join(ATLAS_PUBLIC, 'terrain.png')));

function fmtNum(n, digits = 1) {
  const s = n.toFixed(digits);
  if (!digits) return s === '-0' ? '0' : s;
  const trimmed = s.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  return trimmed === '-0' ? '0' : trimmed;
}

function makeProjector(w, h) {
  return ([lng, lat]) => [
    ((lng - west) * w) / (east - west),
    ((north - lat) * h) / (north - south)
  ];
}

function encodeRingCompact(ring, proj, digits = 1, close = false) {
  const step = Math.pow(10, digits);
  const round = (v) => Math.round(v * step) / step;
  let px = 0;
  let py = 0;
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const [rx, ry] = proj(ring[i]);
    const x = round(rx);
    const y = round(ry);
    if (i === 0) {
      out.push(`M${fmtNum(x, digits)},${fmtNum(y, digits)}`);
      px = x;
      py = y;
      continue;
    }
    const dx = round(x - px);
    const dy = round(y - py);
    if (dx === 0 && dy === 0) continue;
    out.push(`${out.length === 1 ? 'l' : ' '}${fmtNum(dx, digits)},${fmtNum(dy, digits)}`);
    px = x;
    py = y;
  }
  if (out.length < 2) return '';
  return close ? `${out.join('')}Z` : out.join('');
}

function buildSvgPaths(w, h, digits = 1) {
  const proj = makeProjector(w, h);
  const coastline = merge(topology, provinces.geometries)
    .coordinates.flat()
    .map((ring) => encodeRingCompact(ring, proj, digits, true))
    .filter(Boolean)
    .join('');
  // Full province mesh (matches build-relief.mjs because adjacent polygons use separate arcs in provinces.topo.json)
  const borders = mesh(topology, provinces)
    .coordinates.map((ring) => encodeRingCompact(ring, proj, digits, false))
    .filter(Boolean)
    .join('');
  return { coastline, borders };
}

// 1. Export vector SVG paths (1024 x 1129 coordinate space matching relief.webp & project())
const basePaths = buildSvgPaths(width, height, 1);
const projectBaseLatLng = ([lat, lng]) => [
  Number((((lng - west) * width) / (east - west)).toFixed(2)),
  Number((((north - lat) * height) / (north - south)).toFixed(2))
];

const { hoangSa, truongSa } = compiledAtlas.sovereigntyLock;
const archipelagoVectors = [hoangSa, truongSa].map((arch) => ({
  id: arch.id,
  name: arch.name,
  provinceId: arch.provinceId,
  center: projectBaseLatLng(arch.coords),
  coords: arch.coords,
  islands: (arch.islands ?? []).map((island) => ({
    name: island.name,
    coords: island.coords,
    xy: projectBaseLatLng(island.coords)
  }))
}));

const vectorPathsPayload = {
  version: 1,
  width,
  height,
  coastline: basePaths.coastline,
  borders: basePaths.borders,
  archipelagoVectors
};

await writeFile(
  path.join(ATLAS_CONTENT, 'vector-paths.json'),
  JSON.stringify(vectorPathsPayload)
);
const vecKb = (Buffer.byteLength(JSON.stringify(vectorPathsPayload)) / 1024).toFixed(1);
console.log(`Generated frontend/src/content/atlas/vector-paths.json (${vecKb} KB).`);

// 2. Build 2x high-resolution shaded relief master (exact palette parity with build-relief.mjs)
const palette = [
  '6cae96',
  '478877',
  '266b62',
  '29605a',
  '837e4c',
  'd4a354',
  'efc673',
  'ffe9a0'
].map((hex) => Buffer.from(hex, 'hex'));

const baseRgb = Buffer.alloc(width * height * 3);
for (let i = 0; i < width * height; i++) {
  const elevation = (data[i * 4] / 255) * (palette.length - 1);
  const stop = Math.min(Math.floor(elevation), palette.length - 2);
  const mix = elevation - stop;
  const shade = (data[i * 4 + 2] - 180) * 0.65;
  for (let c = 0; c < 3; c++) {
    const value = palette[stop][c] * (1 - mix) + palette[stop + 1][c] * mix + shade;
    baseRgb[3 * i + c] = Math.min(255, Math.max(0, Math.round(value)));
  }
}

const masterW = width * MASTER_SCALE;
const masterH = height * MASTER_SCALE;
const hiPaths = buildSvgPaths(masterW, masterH, 2);
const hiSvg = (content) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${masterW}" height="${masterH}">${content}</svg>`
  );

// Upscale shaded elevation cleanly with Lanczos3 + subtle sharpening, then clip with 2x vector mask
const hiTerrainMasked = await sharp(baseRgb, { raw: { width, height, channels: 3 } })
  .resize(masterW, masterH, { kernel: sharp.kernel.lanczos3 })
  .sharpen({ sigma: 0.9, m1: 0.5, m2: 1.3 })
  .ensureAlpha()
  .composite([
    {
      input: hiSvg(`<path d="${hiPaths.coastline}" fill-rule="evenodd" stroke="black" stroke-width="2.2"/>`),
      blend: 'dest-in'
    }
  ])
  .png()
  .toBuffer();

// Composite subtle golden shoreline under high-res terrain (matches relief.webp aesthetic seamlessly)
const masterReliefBuffer = await sharp({
  create: { width: masterW, height: masterH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
})
  .composite([
    {
      input: hiSvg(
        `<path d="${hiPaths.coastline}" fill="none" stroke="#ffd88c" stroke-width="5.5" stroke-linejoin="round"/>`
      )
    },
    { input: hiTerrainMasked }
  ])
  .png()
  .toBuffer();

// 3. Generate sparse Z2 -> Z4 256x256px WebP tiles (skip 100% transparent sea tiles)
await rm(TILES_DIR, { recursive: true, force: true });
await mkdir(TILES_DIR, { recursive: true });

const manifestLevels = {};
let totalTiles = 0;
let totalBytes = 0;

for (const { z, cols, rows, quality } of LEVELS) {
  const gridW = cols * TILE_SIZE;
  const gridH = rows * TILE_SIZE;

  // Stretch master cleanly onto exact (cols*256) x (rows*256) tile pyramid grid so every tile maps
  // 1:1 to percentage coordinates [x/cols, (x+1)/cols] x [y/rows, (y+1)/rows] of the relief rect.
  const levelCanvas = await sharp(masterReliefBuffer)
    .resize(gridW, gridH, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const keptKeys = [];
  for (let x = 0; x < cols; x++) {
    const colDir = path.join(TILES_DIR, String(z), String(x));
    let dirCreated = false;
    for (let y = 0; y < rows; y++) {
      // Check if tile has any visible non-transparent pixels
      let maxAlpha = 0;
      const startX = x * TILE_SIZE;
      const startY = y * TILE_SIZE;
      outer: for (let py = 0; py < TILE_SIZE; py++) {
        const rowOffset = ((startY + py) * gridW + startX) * 4;
        for (let px = 0; px < TILE_SIZE; px++) {
          const alpha = levelCanvas[rowOffset + px * 4 + 3];
          if (alpha > maxAlpha) {
            maxAlpha = alpha;
            if (maxAlpha > 16) break outer;
          }
        }
      }

      if (maxAlpha <= 8) continue;

      // Extract raw 256x256 RGBA buffer for this tile
      const tileRaw = Buffer.allocUnsafe(TILE_SIZE * TILE_SIZE * 4);
      for (let py = 0; py < TILE_SIZE; py++) {
        const srcStart = ((startY + py) * gridW + startX) * 4;
        levelCanvas.copy(tileRaw, py * TILE_SIZE * 4, srcStart, srcStart + TILE_SIZE * 4);
      }

      if (!dirCreated) {
        await mkdir(colDir, { recursive: true });
        dirCreated = true;
      }

      const webpBuf = await sharp(tileRaw, {
        raw: { width: TILE_SIZE, height: TILE_SIZE, channels: 4 }
      })
        .webp({ quality, alphaQuality: 80, effort: 5 })
        .toBuffer();

      await writeFile(path.join(colDir, `${y}.webp`), webpBuf);
      keptKeys.push(`${x}/${y}`);
      totalTiles++;
      totalBytes += webpBuf.length;
    }
  }

  manifestLevels[String(z)] = { cols, rows, tiles: keptKeys };
  console.log(`  z=${z} (${cols}x${rows}): ${keptKeys.length} land tiles emitted.`);
}

const manifest = {
  version: 1,
  tileSize: TILE_SIZE,
  sourceSize: [width, height],
  basePath: 'atlas/tiles',
  levels: manifestLevels
};

const manifestJson = JSON.stringify(manifest);
await writeFile(path.join(TILES_DIR, 'tiles-manifest.json'), manifestJson);
await writeFile(path.join(ATLAS_CONTENT, 'tiles-manifest.json'), manifestJson);
totalBytes += Buffer.byteLength(manifestJson);

const totalKb = (totalBytes / 1024).toFixed(1);
console.log(
  `Atlas tile pyramid ready: ${totalTiles} WebP tiles, ${totalKb} KB total (budget <= ${(MAX_PACK_BYTES / 1024).toFixed(0)} KB).`
);

if (totalBytes > MAX_PACK_BYTES) {
  console.error(`FAIL: Atlas tile pyramid (${totalKb} KB) exceeds 1.5 MB budget!`);
  process.exit(1);
}
