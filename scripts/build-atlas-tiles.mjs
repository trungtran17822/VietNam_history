/**
 * Offline Multi-Resolution Atlas WebP Tile Pyramid (Z2 -> Z4) & Vector Geometry Generator.
 *
 * - Bakes a 3x relief master (3072x3387) from AWS Terrain Tiles at z=8 (Terrarium; SRTM over Viet Nam,
 *   public domain), downloaded once into the git-ignored `scripts/atlas/.raw/`. Same palette and
 *   hillshade formula as `scripts/atlas/build-relief.mjs`; the hillshade exaggeration is calibrated so the
 *   finer grid keeps the contrast of `terrain.png`. Without network access it falls back to a Lanczos3
 *   upscale of `frontend/public/atlas/terrain.png`.
 * - No coastline glow is baked into the raster any more: the gold shoreline and every border are SVG
 *   (ReliefMap.tsx), and the browser clips all terrain rasters with the vector land outline
 *   (`#atlas-vietnam-full-clip`). The raster alpha mask is therefore dilated past the coast so the clip,
 *   not the raster edge, draws the shoreline at every zoom.
 * - Cuts 256x256px WebP tiles for z=2 (4x4), z=3 (8x8), z=4 (16x16). A tile is kept when land lies inside
 *   it or within TILE_PAD_PX of its edge, so no bay, border or islet is ever cut square.
 * - Emits:
 *     - `frontend/public/atlas/tiles/{z}/{x}/{y}.webp`
 *     - `frontend/public/atlas/tiles/tiles-manifest.json`
 *     - `frontend/src/content/atlas/tiles-manifest.json` (lazy chunk sync manifest)
 *     - `frontend/src/content/atlas/vector-paths.json` (SVG coastline, province borders, islet buffers and
 *       the Sovereignty-Locked Hoàng Sa & Trường Sa archipelago vector points)
 *     - `frontend/src/content/atlas/vector-paths-lite.json` (the same lines simplified for the overview
 *       zooms, scripts/atlas/vector-lod.mjs)
 * Usage: node scripts/build-atlas-tiles.mjs   (first run downloads ~180 z=8 tiles into scripts/atlas/.raw)
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import { merge, mesh } from 'topojson-client';
import { cached } from './atlas/lib.mjs';
import { writeLiteVectors } from './atlas/vector-lod.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ATLAS_PUBLIC = path.join(ROOT, 'frontend', 'public', 'atlas');
const ATLAS_CONTENT = path.join(ROOT, 'frontend', 'src', 'content', 'atlas');
const COMPILED_ATLAS_PATH = path.join(ROOT, 'content', 'compiled', 'atlas.json');
const TILES_DIR = path.join(ATLAS_PUBLIC, 'tiles');

const TILE_SIZE = 256;
const MASTER_SCALE = 3; // 3072 x 3387 relief master (>= 3200 px tall)
const TERRAIN_Z = 8; // ~560 m per master pixel over Viet Nam
const MASK_DILATE_PX = 12; // master px of terrain kept past the coast, trimmed by the vector clip in the browser
const TILE_PAD_PX = 8; // keep a tile when land is this close to its edge
const ISLET_MAX_DIAG = 1.5; // rings smaller than this (1024 grid units) get a visible buffer disc
const ISLET_BUFFER_R = 0.9;
const ARCHIPELAGO_BUFFER_R = 0.75; // Hoàng Sa & Trường Sa island points (no polygon for most of them)
const LEVELS = [
  { z: 2, cols: 4, rows: 4, quality: 80 },
  { z: 3, cols: 8, rows: 8, quality: 76 },
  { z: 4, cols: 16, rows: 16, quality: 70 }
];
const MAX_PACK_BYTES = 3 * 1024 * 1024; // 3 MB ceiling for the whole pyramid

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

// provinces.topo.json is quantized (topology.transform, ~150 m): short runs of axis-aligned steps are
// quantization stairs, not coastline. They are smoothed through segment midpoints; long edges are kept.
const [QX, QY] = topology.transform?.scale ?? [0, 0];
const STAIR_STEPS = 2.5; // a stair segment is axis-aligned and at most this many quanta long

function isStairSegment(a, b) {
  const dx = Math.abs(b[0] - a[0]);
  const dy = Math.abs(b[1] - a[1]);
  if (!QX || !QY) return false;
  return (dx < QX * 0.01 && dy <= QY * STAIR_STEPS) || (dy < QY * 0.01 && dx <= QX * STAIR_STEPS);
}

/** Replaces every vertex flanked by two stair segments with the midpoints of those segments. */
function destair(points, closed) {
  const pts = closed && points.length > 1 &&
    points[0][0] === points[points.length - 1][0] && points[0][1] === points[points.length - 1][1]
    ? points.slice(0, -1)
    : points.slice();
  const n = pts.length;
  if (n < 3) return points;
  const at = (i) => pts[(i + n) % n];
  const stair = pts.map((v, i) =>
    (closed || (i > 0 && i < n - 1)) && isStairSegment(at(i - 1), v) && isStairSegment(v, at(i + 1))
  );
  const out = [];
  const last = closed ? n : n - 1;
  for (let i = 0; i < n; i++) {
    if (!stair[i]) out.push(pts[i]);
    if (i < last && (stair[i] || stair[(i + 1) % n])) {
      const b = at(i + 1);
      out.push([(pts[i][0] + b[0]) / 2, (pts[i][1] + b[1]) / 2]);
    }
  }
  if (closed && out.length) out.push(out[0]);
  return out;
}

const baseProj = makeProjector(width, height);
const diagOf = (ring) => {
  const pts = ring.map(baseProj);
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  return {
    diag: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)),
    cx: (Math.max(...xs) + Math.min(...xs)) / 2,
    cy: (Math.max(...ys) + Math.min(...ys)) / 2
  };
};
// Small rings made mostly of axis-aligned quanta (mangrove and sandbar fringes) keep reading as pixel
// blocks after `destair`; three midpoint-polygon passes round them while keeping their real shape.
const STAIR_HEAVY_SHARE = 0.5;
const STAIR_HEAVY_MAX_DIAG = 5;
const axisShare = (ring) => {
  let aligned = 0;
  for (let i = 1; i < ring.length; i++) if (ring[i][0] === ring[i - 1][0] || ring[i][1] === ring[i - 1][1]) aligned++;
  return aligned / Math.max(1, ring.length - 1);
};
function midpointSmooth(ring, passes) {
  let pts = ring.slice(0, -1);
  for (let k = 0; k < passes; k++) {
    pts = pts.map((a, i) => {
      const b = pts[(i + 1) % pts.length];
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    });
  }
  return [...pts, pts[0]];
}
const smoothRing = (ring) =>
  axisShare(ring) > STAIR_HEAVY_SHARE && diagOf(ring).diag < STAIR_HEAVY_MAX_DIAG
    ? midpointSmooth(ring, 3)
    : destair(ring, true);

const isClosed = (line) =>
  line.length > 2 && line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1];

// Islets a few quanta across are quantized into squares; they become buffer discs instead of rings.
const allLandRings = merge(topology, provinces.geometries).coordinates.flat();
const isletRings = allLandRings.filter((ring) => diagOf(ring).diag < ISLET_MAX_DIAG);
const landRings = allLandRings.filter((ring) => diagOf(ring).diag >= ISLET_MAX_DIAG).map(smoothRing);
const borderLines = mesh(topology, provinces)
  .coordinates.filter((line) => !(isClosed(line) && diagOf(line).diag < ISLET_MAX_DIAG))
  .map((line) => (isClosed(line) ? smoothRing(line) : destair(line, false)));

function buildSvgPaths(w, h, digits = 1) {
  const proj = makeProjector(w, h);
  const coastline = landRings
    .map((ring) => encodeRingCompact(ring, proj, digits, true))
    .filter(Boolean)
    .join('');
  // Full province mesh (matches build-relief.mjs because adjacent polygons use separate arcs in provinces.topo.json)
  const borders = borderLines
    .map((line) => encodeRingCompact(line, proj, digits, false))
    .filter(Boolean)
    .join('');
  return { coastline, borders };
}

/** Islets thinner than a pixel: a minimum buffer disc (x, y, r in 1024-grid units) keeps them visible. */
function isletBuffers() {
  return isletRings.map((ring) => {
    const { diag, cx, cy } = diagOf(ring);
    return [Number(cx.toFixed(2)), Number(cy.toFixed(2)), Number(Math.max(ISLET_BUFFER_R, diag / 2 + 0.3).toFixed(2))];
  });
}

// 1. Export vector SVG paths (1024 x 1129 coordinate space matching relief.webp & project())
const basePaths = buildSvgPaths(width, height, 2); // 0.01 units: 0.1 is one quantum and re-steps diagonals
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

const islets = isletBuffers();
// Clip / tile buffers: the islets plus every Hoàng Sa / Trường Sa island point, so none can be dropped.
const landBuffers = [
  ...islets,
  ...archipelagoVectors.flatMap((arch) => arch.islands.map(({ xy }) => [xy[0], xy[1], ARCHIPELAGO_BUFFER_R]))
];

const vectorPathsPayload = {
  version: 2,
  width,
  height,
  coastline: basePaths.coastline,
  borders: basePaths.borders,
  islets,
  archipelagoBufferR: ARCHIPELAGO_BUFFER_R,
  archipelagoVectors
};

await writeFile(
  path.join(ATLAS_CONTENT, 'vector-paths.json'),
  JSON.stringify(vectorPathsPayload)
);
const vecKb = (Buffer.byteLength(JSON.stringify(vectorPathsPayload)) / 1024).toFixed(1);
console.log(
  `Generated frontend/src/content/atlas/vector-paths.json (${vecKb} KB, ${islets.length} islet discs).`
);
// The relief map's first chunk ships only the simplified lines (scripts/atlas/vector-lod.mjs).
await writeLiteVectors(ATLAS_CONTENT);

// 2. Relief master: palette + hillshade, identical formula to build-relief.mjs.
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

/** red = sqrt(elevation / MAX_H), blue = hillshade, both 0..255, one byte per pixel. */
function paint(red, blue, count) {
  const rgb = Buffer.alloc(count * 3);
  for (let i = 0; i < count; i++) {
    const elevation = (red[i] / 255) * (palette.length - 1);
    const stop = Math.min(Math.floor(elevation), palette.length - 2);
    const mix = elevation - stop;
    const shade = (blue[i] - 180) * 0.65;
    for (let c = 0; c < 3; c++) {
      const value = palette[stop][c] * (1 - mix) + palette[stop + 1][c] * mix + shade;
      rgb[3 * i + c] = Math.min(255, Math.max(0, Math.round(value)));
    }
  }
  return rgb;
}

const masterW = width * MASTER_SCALE;
const masterH = height * MASTER_SCALE;

// Matches scripts/atlas/build-terrain.mjs (MAX_H, sun azimuth/altitude).
const MAX_H = 3200;
const LAT0 = (north + south) / 2;

/** Builds the red/blue channels at master resolution from z=8 Terrarium tiles. Throws when offline. */
async function hiResChannels() {
  const n = 2 ** TERRAIN_Z;
  const tileX = (lng) => ((lng + 180) / 360) * n;
  const tileY = (lat) => {
    const r = (lat * Math.PI) / 180;
    return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  };
  const tx0 = Math.floor(tileX(west));
  const tx1 = Math.floor(tileX(east));
  const ty0 = Math.floor(tileY(north));
  const ty1 = Math.floor(tileY(south));
  const mosaicW = (tx1 - tx0 + 1) * 256;
  const mosaicH = (ty1 - ty0 + 1) * 256;
  const mosaic = new Float32Array(mosaicW * mosaicH);
  for (let tx = tx0; tx <= tx1; tx++) {
    for (let ty = ty0; ty <= ty1; ty++) {
      const buf = await cached(
        `terrarium-${TERRAIN_Z}-${tx}-${ty}.png`,
        `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${TERRAIN_Z}/${tx}/${ty}.png`
      );
      const png = PNG.sync.read(buf);
      const ox = (tx - tx0) * 256;
      const oy = (ty - ty0) * 256;
      for (let y = 0; y < 256; y++) {
        for (let x = 0; x < 256; x++) {
          const i = (y * 256 + x) * 4;
          mosaic[(oy + y) * mosaicW + ox + x] =
            png.data[i] * 256 + png.data[i + 1] + png.data[i + 2] / 256 - 32768;
        }
      }
    }
  }

  // Equirectangular grid: column ↔ longitude and row ↔ latitude are separable, so precompute both.
  const gx = new Float32Array(masterW);
  const gy = new Float32Array(masterH);
  for (let i = 0; i < masterW; i++) {
    gx[i] = (tileX(west + ((i + 0.5) / masterW) * (east - west)) - tx0) * 256 - 0.5;
  }
  for (let j = 0; j < masterH; j++) {
    gy[j] = (tileY(north - ((j + 0.5) / masterH) * (north - south)) - ty0) * 256 - 0.5;
  }
  const elev = new Float32Array(masterW * masterH);
  for (let j = 0; j < masterH; j++) {
    const y = Math.max(0, Math.min(mosaicH - 1.001, gy[j]));
    const y0 = Math.floor(y);
    const fy = y - y0;
    for (let i = 0; i < masterW; i++) {
      const x = Math.max(0, Math.min(mosaicW - 1.001, gx[i]));
      const x0 = Math.floor(x);
      const fx = x - x0;
      const a = y0 * mosaicW + x0;
      const top = mosaic[a] * (1 - fx) + mosaic[a + 1] * fx;
      const bottom = mosaic[a + mosaicW] * (1 - fx) + mosaic[a + mosaicW + 1] * fx;
      elev[j * masterW + i] = top * (1 - fy) + bottom * fy;
    }
  }

  const cell = ((east - west) / masterW) * 111320 * Math.cos((LAT0 * Math.PI) / 180);
  const az = (315 * Math.PI) / 180;
  const alt = (45 * Math.PI) / 180;
  const at = (i, j) =>
    Math.max(0, elev[Math.min(masterH - 1, Math.max(0, j)) * masterW + Math.min(masterW - 1, Math.max(0, i))]);
  const shadeAt = (i, j, exag) => {
    const dzdx = ((at(i + 1, j) - at(i - 1, j)) * exag) / (2 * cell);
    const dzdy = ((at(i, j + 1) - at(i, j - 1)) * exag) / (2 * cell);
    const slope = Math.atan(Math.hypot(dzdx, dzdy));
    const aspect = Math.atan2(dzdy, -dzdx);
    const s = Math.sin(alt) * Math.cos(slope) + Math.cos(alt) * Math.sin(slope) * Math.cos(az - aspect);
    return Math.max(0, Math.min(1, s)) * 255;
  };

  // A finer grid sees steeper local slopes; calibrate the exaggeration so the land hillshade keeps the
  // spread (standard deviation) of terrain.png, which the base relief.webp and zoom 1 are built from.
  const spread = (values) => {
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    return Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
  };
  const baseSamples = [];
  for (let i = 0; i < width * height; i += 7) if (data[i * 4] > 0) baseSamples.push(data[i * 4 + 2]);
  const target = spread(baseSamples);
  const probe = [];
  for (let k = 0; k < masterW * masterH; k += 61) if (elev[k] > 0) probe.push(k);
  let lo = 0.3;
  let hi = 3;
  for (let step = 0; step < 18; step++) {
    const mid = (lo + hi) / 2;
    const s = spread(probe.map((k) => shadeAt(k % masterW, Math.floor(k / masterW), mid)));
    if (s > target) hi = mid;
    else lo = mid;
  }
  const exag = (lo + hi) / 2;

  const red = new Uint8Array(masterW * masterH);
  const blue = new Uint8Array(masterW * masterH);
  for (let j = 0; j < masterH; j++) {
    for (let i = 0; i < masterW; i++) {
      const k = j * masterW + i;
      red[k] = Math.round(Math.sqrt(Math.min(1, Math.max(0, elev[k]) / MAX_H)) * 255);
      blue[k] = Math.round(shadeAt(i, j, exag));
    }
  }
  return { red, blue, exag };
}

let masterRgb;
let terrainSource;
try {
  const { red, blue, exag } = await hiResChannels();
  masterRgb = paint(red, blue, masterW * masterH);
  terrainSource = `SRTM/Terrarium z=${TERRAIN_Z} → ${masterW}x${masterH} (hillshade exaggeration ${exag.toFixed(2)})`;
} catch (error) {
  // Offline fallback: Lanczos3 upscale of the 1024 grid with gentle sharpening (no blocky pixels).
  const red = new Uint8Array(width * height);
  const blue = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    red[i] = data[i * 4];
    blue[i] = data[i * 4 + 2];
  }
  masterRgb = await sharp(paint(red, blue, width * height), { raw: { width, height, channels: 3 } })
    .resize(masterW, masterH, { kernel: sharp.kernel.lanczos3 })
    .sharpen({ sigma: 0.9, m1: 0.5, m2: 1.3 })
    .raw()
    .toBuffer();
  terrainSource = `terrain.png ${width}x${height} → Lanczos3 ${masterW}x${masterH} (offline fallback: ${error.message})`;
}
console.log(`Relief master: ${terrainSource}`);

// Alpha: land dilated by MASK_DILATE_PX so the browser's vector clip, not the raster edge, is the coast.
const hiPaths = buildSvgPaths(masterW, masterH, 2);
const maskSvg = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${masterW}" height="${masterH}">` +
    `<path d="${hiPaths.coastline}" fill="#000" fill-rule="evenodd" stroke="#000" stroke-width="${MASK_DILATE_PX * 2}" stroke-linejoin="round"/>` +
    landBuffers
      .map(([x, y, r]) => `<circle cx="${x * MASTER_SCALE}" cy="${y * MASTER_SCALE}" r="${r * MASTER_SCALE + MASK_DILATE_PX}"/>`)
      .join('') +
    '</svg>'
);
const masterReliefBuffer = await sharp(masterRgb, { raw: { width: masterW, height: masterH, channels: 3 } })
  .ensureAlpha()
  .composite([{ input: maskSvg, blend: 'dest-in' }])
  .png()
  .toBuffer();

// 3. Generate sparse Z2 -> Z4 256x256px WebP tiles (skip tiles with no land within TILE_PAD_PX)
await rm(TILES_DIR, { recursive: true, force: true });
await mkdir(TILES_DIR, { recursive: true });

const manifestLevels = {};
let totalTiles = 0;
let totalBytes = 0;

for (const { z, cols, rows, quality } of LEVELS) {
  const gridW = cols * TILE_SIZE;
  const gridH = rows * TILE_SIZE;

  // Stretch master onto the exact (cols*256) x (rows*256) grid so every tile maps 1:1 to percentage
  // coordinates [x/cols, (x+1)/cols] x [y/rows, (y+1)/rows] of the relief rect.
  const levelCanvas = await sharp(masterReliefBuffer)
    .resize(gridW, gridH, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const hasLandNear = (x, y) => {
    const x0 = Math.max(0, x * TILE_SIZE - TILE_PAD_PX);
    const x1 = Math.min(gridW, (x + 1) * TILE_SIZE + TILE_PAD_PX);
    const y0 = Math.max(0, y * TILE_SIZE - TILE_PAD_PX);
    const y1 = Math.min(gridH, (y + 1) * TILE_SIZE + TILE_PAD_PX);
    for (let py = y0; py < y1; py++) {
      const row = py * gridW;
      for (let px = x0; px < x1; px++) if (levelCanvas[(row + px) * 4 + 3] > 8) return true;
    }
    return false;
  };

  const keptKeys = [];
  for (let x = 0; x < cols; x++) {
    const colDir = path.join(TILES_DIR, String(z), String(x));
    let dirCreated = false;
    for (let y = 0; y < rows; y++) {
      if (!hasLandNear(x, y)) continue;
      const startX = x * TILE_SIZE;
      const startY = y * TILE_SIZE;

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

      // Lossless alpha: lossy alpha planes are what used to step the coast into blocks.
      const webpBuf = await sharp(tileRaw, {
        raw: { width: TILE_SIZE, height: TILE_SIZE, channels: 4 }
      })
        .webp({ quality, alphaQuality: 100, effort: 6, smartSubsample: true })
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
  version: 2,
  tileSize: TILE_SIZE,
  sourceSize: [width, height],
  masterSize: [masterW, masterH],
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
  console.error(`FAIL: Atlas tile pyramid (${totalKb} KB) exceeds ${(MAX_PACK_BYTES / 1048576).toFixed(1)} MB budget!`);
  process.exit(1);
}
