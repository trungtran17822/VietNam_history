// Full-territory vector clip for the relief atlas: every terrain raster sits inside
// #atlas-vietnam-full-clip, and the clip plus the tile pyramid cover check points in all four
// regions, from the northern border to Hoàng Sa and Trường Sa.
import { describe, expect, it } from 'vitest';
import tilesManifestJson from '../content/atlas/tiles-manifest.json';
import vectorPathsJson from '../content/atlas/vector-paths.json';
import viewport from '../content/atlas/viewport.json';
import reliefMapSrc from '../features/atlas/ReliefMap.tsx?raw';
import { readFileSync } from 'node:fs';
import { NEIGHBOURS, TERRAIN_CLIP_ID } from '../features/atlas/ReliefMap';
import { TILE_SEAM_OVERLAP, computeVisibleTiles, type AtlasTilesManifest } from '../features/atlas/atlasTiles';

// Vitest's CSS pipeline turns `?raw` CSS imports into '', so read the stylesheets from disk.
const readCss = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const workspaceCssSrc = readCss('../features/atlas/workspace.css');
const stylesCssSrc = readCss('../styles.css');

const MANIFEST = tilesManifestJson as unknown as AtlasTilesManifest;
const VECTORS = vectorPathsJson as unknown as {
  width: number;
  height: number;
  coastline: string;
  islets: Array<[number, number, number]>;
  archipelagoBufferR: number;
  archipelagoVectors: Array<{ id: string; islands: Array<{ name: string; xy: [number, number] }> }>;
};
const { west, east, north, south } = viewport;

/** The compact path is `M x,y l dx,dy dx,dy … Z` per ring (build-atlas-tiles.mjs). */
function parseRings(d: string): Array<Array<[number, number]>> {
  return d
    .split('Z')
    .filter((part) => part.trim())
    .map((part) => {
      const [head, tail = ''] = part.replace(/^M/, '').split('l');
      const [x0, y0] = head.split(',').map(Number);
      const ring: Array<[number, number]> = [[x0, y0]];
      for (const step of tail.trim().split(/\s+/).filter(Boolean)) {
        const [dx, dy] = step.split(',').map(Number);
        const [px, py] = ring[ring.length - 1];
        ring.push([px + dx, py + dy]);
      }
      return ring;
    });
}

const RINGS = parseRings(VECTORS.coastline);

function insideEvenOdd([x, y]: [number, number]): boolean {
  let inside = false;
  for (const ring of RINGS) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

const toGrid = ([lat, lng]: [number, number]): [number, number] => [
  ((lng - west) / (east - west)) * VECTORS.width,
  ((north - lat) / (north - south)) * VECTORS.height
];

/** Inside the clip: land polygon (even-odd) or one of the islet / archipelago buffer discs. */
const BUFFERS: Array<[number, number, number]> = [
  ...VECTORS.islets,
  ...VECTORS.archipelagoVectors.flatMap((a) => a.islands.map(({ xy }) => [xy[0], xy[1], VECTORS.archipelagoBufferR] as [number, number, number]))
];
const clipped = (p: [number, number]) =>
  insideEvenOdd(p) || BUFFERS.some(([cx, cy, r]) => Math.hypot(p[0] - cx, p[1] - cy) <= r);

/** The z=4 tile holding this grid point exists in the manifest. */
function hasZ4Tile([x, y]: [number, number]): boolean {
  const level = MANIFEST.levels['4'];
  const col = Math.floor((x / VECTORS.width) * level.cols);
  const row = Math.floor((y / VECTORS.height) * level.rows);
  return level.tiles.includes(`${col}/${row}`);
}

// Check points on land or on islands, one set per region ([lat, lng]).
const CHECKPOINTS: Record<string, Record<string, [number, number]>> = {
  'Bắc Bộ': {
    'Hà Nội': [21.03, 105.85],
    'Lũng Cú': [23.36, 105.32],
    'Vịnh Hạ Long – Cát Bà': [20.79, 107.0],
    'Cô Tô': [20.98, 107.77],
    'Bạch Long Vĩ': [20.13, 107.73]
  },
  'Trung Bộ': {
    'Cồn Cỏ': [17.16, 107.34],
    'Đảo Lý Sơn': [15.38, 109.12],
    'Sa Huỳnh': [14.67, 108.86],
    'Tây Sơn': [13.95, 108.9],
    'Phú Quý': [10.52, 108.94]
  },
  'Nam Bộ': {
    'Đảo Phú Quốc': [10.23, 103.96],
    'Thổ Chu': [9.3, 103.47],
    'Côn Đảo': [8.69, 106.61],
    'Mũi Cà Mau': [8.58, 104.86]
  }
};

describe('Atlas full-territory vector clip', () => {
  it('clips every terrain raster (relief, borders, all tiles) with #atlas-vietnam-full-clip', () => {
    expect(TERRAIN_CLIP_ID).toBe('atlas-vietnam-full-clip');
    expect(reliefMapSrc).toContain('clipPathUnits="objectBoundingBox"');
    expect(reliefMapSrc).toContain('<TerrainClipDefs coastline=');
    // The underfill is the first child of .aw-land, under the raster images.
    expect(reliefMapSrc).toMatch(/className="aw-land"[^>]*>\s*<LandUnderfill [^>]*\/>\s*<img/);
    expect(workspaceCssSrc).toMatch(/\.aw-land img,\s*\.aw-tiles\s*\{\s*clip-path:\s*url\(#atlas-vietnam-full-clip\)/);
    // No CSS filter on any terrain layer: the shadow is vector, so nothing is rasterised at low resolution.
    expect(workspaceCssSrc).not.toMatch(/\.aw-(?:land|tiles|tile)\b[^{]*\{[^}]*\bfilter\s*:/);
    expect(reliefMapSrc).toContain('aw-shadow-near');
  });

  it('drops the clip mask and the shadow copies on low graphics, keeping the coast stroke', () => {
    // Without GPU raster the clip and shadows cost seconds per frame (CI runs 49725268952, 49763151877).
    expect(reliefMapSrc).toContain('const lite = useDeviceProfile().quality === "low"');
    expect(reliefMapSrc).toContain('data-quality={lite ? "low" : "high"}');
    expect(reliefMapSrc).toContain('{!lite && <TerrainClipDefs coastline={lines.coastline} />}');
    expect(reliefMapSrc).toMatch(/\{!lite && \(\s*<>\s*<g className="aw-shadow-far"/);
    expect(workspaceCssSrc).toMatch(
      /\.aw-map\[data-quality='low'\] \.aw-land img,\s*\.aw-map\[data-quality='low'\] \.aw-tiles\s*\{\s*clip-path:\s*none;/,
    );
  });

  it('draws coast and borders as non-scaling vector lines with round joins and caps', () => {
    const strokes = reliefMapSrc.match(/vectorEffect="non-scaling-stroke"/g) ?? [];
    expect(strokes.length).toBeGreaterThanOrEqual(3);
    expect((reliefMapSrc.match(/strokeLinecap="round"/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('never pixelates terrain on purpose', () => {
    for (const src of [reliefMapSrc, workspaceCssSrc, stylesCssSrc]) {
      expect(src).not.toMatch(/image-rendering\s*:\s*(pixelated|crisp-edges)|imageRendering/);
    }
  });

  for (const [region, points] of Object.entries(CHECKPOINTS)) {
    it(`covers ${region} in both the clip and the z=4 tiles`, () => {
      for (const [name, coords] of Object.entries(points)) {
        const p = toGrid(coords);
        expect(clipped(p), `${name} inside the clip`).toBe(true);
        expect(hasZ4Tile(p), `${name} has a z=4 tile`).toBe(true);
      }
    });
  }

  it('covers every island of Quần đảo Hoàng Sa and Quần đảo Trường Sa in the clip and the tiles', () => {
    const ids = VECTORS.archipelagoVectors.map((a) => a.id);
    expect(ids).toEqual(['hoang-sa', 'truong-sa']);
    for (const arch of VECTORS.archipelagoVectors) {
      expect(arch.islands.length).toBeGreaterThan(0);
      for (const island of arch.islands) {
        expect(clipped(island.xy), `${arch.id}: ${island.name}`).toBe(true);
        expect(hasZ4Tile(island.xy), `${arch.id}: ${island.name} tile`).toBe(true);
      }
    }
  });

  it('draws islets as visible discs instead of quantized squares', () => {
    expect(VECTORS.islets.length).toBeGreaterThanOrEqual(20);
    for (const [, , r] of VECTORS.islets) expect(r).toBeGreaterThanOrEqual(0.7);
    expect(VECTORS.archipelagoBufferR).toBeGreaterThanOrEqual(0.7);
    // Rings under 1.5 units became discs; midpoint smoothing may shrink a kept ring a little, never to a speck.
    for (const ring of RINGS) {
      const xs = ring.map((p) => p[0]);
      const ys = ring.map((p) => p[1]);
      expect(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))).toBeGreaterThanOrEqual(1.4);
    }
  });

  it('smooths quantization stairs out of the coastline', () => {
    let pairs = 0;
    let segments = 0;
    for (const ring of RINGS) {
      let previous = false;
      for (let i = 1; i < ring.length; i++) {
        const dx = Math.abs(ring[i][0] - ring[i - 1][0]);
        const dy = Math.abs(ring[i][1] - ring[i - 1][1]);
        const step = (dx < 0.005 && dy <= 0.25) || (dy < 0.005 && dx <= 0.25);
        if (step && previous) pairs++;
        previous = step;
        segments++;
      }
    }
    // Before smoothing ~10% of all segments were consecutive one-quantum stair steps.
    expect(pairs / segments).toBeLessThan(0.03);
  });

  it('overlaps neighbouring tiles so no seam opens between them', () => {
    const rect = { left: -400, top: -300, width: 2400, height: 2646 };
    const tiles = computeVisibleTiles({ width: 1280, height: 720 }, rect, 3.4, MANIFEST);
    expect(tiles.length).toBeGreaterThan(1);
    const cellW = 100 / MANIFEST.levels['4'].cols;
    for (const tile of tiles) {
      expect(tile.widthPct).toBeCloseTo(cellW + (TILE_SEAM_OVERLAP / MANIFEST.sourceSize[0]) * 100, 6);
      expect(tile.leftPct + tile.widthPct).toBeGreaterThan((tile.x + 1) * cellW);
    }
  });

  it('labels the neighbouring countries on their own side of the border', () => {
    expect(NEIGHBOURS.map((n) => n.name)).toEqual(['Trung Quốc', 'Lào', 'Thái Lan', 'Campuchia']);
    for (const country of NEIGHBOURS) {
      expect(insideEvenOdd(toGrid(country.coords)), `${country.name} anchor outside Viet Nam`).toBe(false);
    }
  });
});
