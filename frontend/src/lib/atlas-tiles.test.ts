import { afterEach, describe, expect, it, vi } from 'vitest';
import tilesManifestJson from '../content/atlas/tiles-manifest.json';
import vectorPathsJson from '../content/atlas/vector-paths.json';
import reliefMapSrc from '../features/atlas/ReliefMap.tsx?raw';
import illustrationAtlasSrc from '../features/atlas/IllustrationAtlas.tsx?raw';
import atlasWorkspaceSrc from '../features/atlas/AtlasWorkspace.tsx?raw';
import { readFileSync } from 'node:fs';
import {
  ATLAS_MAX_SCALE_FALLBACK,
  ATLAS_MAX_SCALE_TILED,
  ATLAS_TILE_MIN_SCALE,
  GPU_RASTER_SETTLE_MS,
  applyDampedZoom,
  computeVisibleTiles,
  createInteractionRasterController,
  resolveMaxScale,
  selectTileZoomLevel,
  type AtlasTilesManifest
} from '../features/atlas/atlasTiles';

// Vitest's CSS pipeline turns `?raw` CSS imports into '', so read the stylesheets from disk.
const readCss = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const stylesCssSrc = readCss('../styles.css');
const workspaceCssSrc = readCss('../features/atlas/workspace.css');

const MANIFEST = tilesManifestJson as unknown as AtlasTilesManifest;

describe('Atlas Anti-Pixelation: Offline WebP Tiles, Viewport Culling, Non-Scaling SVG & Dynamic GPU Rasterization', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('selects tile zoom levels cleanly by scale and enforces resolution-aware damped max zoom', () => {
    expect(selectTileZoomLevel(1.0)).toBeNull();
    expect(selectTileZoomLevel(ATLAS_TILE_MIN_SCALE - 0.01)).toBeNull();
    expect(selectTileZoomLevel(ATLAS_TILE_MIN_SCALE)).toBe(2);
    expect(selectTileZoomLevel(2.1)).toBe(2);
    expect(selectTileZoomLevel(2.5)).toBe(3);
    expect(selectTileZoomLevel(3.2)).toBe(4);
    expect(selectTileZoomLevel(4.0)).toBe(4);

    expect(resolveMaxScale(true)).toBe(ATLAS_MAX_SCALE_TILED);
    expect(resolveMaxScale(false)).toBe(ATLAS_MAX_SCALE_FALLBACK);

    // Smooth boundary deceleration approaches maxScale without exceeding it
    const maxScale = resolveMaxScale(true);
    const nearCeiling = applyDampedZoom(3.6, 1.4, maxScale);
    expect(nearCeiling).toBeGreaterThan(3.6);
    expect(nearCeiling).toBeLessThanOrEqual(maxScale);
    expect(applyDampedZoom(3.98, 2.0, maxScale)).toBe(maxScale);
    expect(applyDampedZoom(1.01, 0.8, maxScale)).toBe(1);
  });

  it('culls off-screen tiles and empty sea tiles strictly inside the current viewport', () => {
    const viewport = { width: 900, height: 700 };

    // Below 1.8x, zero tile requests are emitted
    const baseRect = { left: 160, top: 20, width: 580, height: 640 };
    expect(computeVisibleTiles(viewport, baseRect, 1.0, MANIFEST)).toEqual([]);
    expect(computeVisibleTiles(viewport, baseRect, 1.75, MANIFEST)).toEqual([]);

    // At 3.4x focused on northern Vietnam, only intersecting Z4 land tiles are returned
    const zoomedNorthRect = { left: -240, top: -60, width: 2000, height: 2200 };
    const visibleZ4 = computeVisibleTiles(viewport, zoomedNorthRect, 3.4, MANIFEST);
    const allZ4Count = MANIFEST.levels['4'].tiles.length;

    expect(allZ4Count).toBeGreaterThan(20);
    expect(visibleZ4.length).toBeGreaterThan(0);
    expect(visibleZ4.length).toBeLessThan(allZ4Count);

    const z4Set = new Set(MANIFEST.levels['4'].tiles);
    for (const tile of visibleZ4) {
      expect(tile.z).toBe(4);
      expect(z4Set.has(`${tile.x}/${tile.y}`)).toBe(true);
      expect(tile.relativePath).toMatch(/^atlas\/tiles\/4\/\d+\/\d+\.webp$/);
      // Seam overlap: each tile starts half an overlap before its grid cell.
      expect(tile.leftPct).toBeGreaterThanOrEqual(-0.1);
      expect(tile.topPct).toBeGreaterThanOrEqual(-0.1);
    }

    // Completely off-screen map returns 0 tiles
    const offscreenRect = { left: 2500, top: 2500, width: 2000, height: 2200 };
    expect(computeVisibleTiles(viewport, offscreenRect, 3.4, MANIFEST)).toEqual([]);
  });

  it('toggles GPU will-change dynamically and releases it 120ms after interaction ends', () => {
    vi.useFakeTimers();
    const states: boolean[] = [];
    const ctrl = createInteractionRasterController((interacting) => states.push(interacting), GPU_RASTER_SETTLE_MS);

    expect(ctrl.isInteracting()).toBe(false);

    // Drag start -> immediately active
    ctrl.begin();
    expect(ctrl.isInteracting()).toBe(true);
    expect(states).toEqual([true]);

    // Drag end -> remains active for < 120ms, then settles back to false
    ctrl.end();
    vi.advanceTimersByTime(GPU_RASTER_SETTLE_MS - 1);
    expect(ctrl.isInteracting()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(ctrl.isInteracting()).toBe(false);
    expect(states).toEqual([true, false]);

    // Rapid wheel pulses keep active until 120ms after the final pulse
    ctrl.pulse();
    vi.advanceTimersByTime(80);
    ctrl.pulse();
    vi.advanceTimersByTime(80);
    expect(ctrl.isInteracting()).toBe(true);
    vi.advanceTimersByTime(40);
    expect(ctrl.isInteracting()).toBe(false);

    ctrl.dispose();
  });

  it('preserves Hoàng Sa & Trường Sa vector sovereignty lock, non-scaling SVG borders, zero backdrop-blur, and all E2E selectors', () => {
    expect(vectorPathsJson.coastline.length).toBeGreaterThan(1000);
    expect(vectorPathsJson.borders.length).toBeGreaterThan(1000);
    expect(vectorPathsJson.archipelagoVectors.map((a) => ({ id: a.id, name: a.name, provinceId: a.provinceId, coords: a.coords }))).toEqual([
      { id: 'hoang-sa', name: 'Quần đảo Hoàng Sa', provinceId: 'da-nang', coords: [16.575, 111.731] },
      { id: 'truong-sa', name: 'Quần đảo Trường Sa', provinceId: 'khanh-hoa', coords: [10.167, 114.038] }
    ]);
    expect(vectorPathsJson.archipelagoVectors[0].islands.length).toBeGreaterThanOrEqual(8);
    expect(vectorPathsJson.archipelagoVectors[1].islands.length).toBeGreaterThanOrEqual(12);

    // Non-scaling vector strokes, micro-relief pattern & zero static will-change trap
    expect(reliefMapSrc).toContain('vectorEffect="non-scaling-stroke"');
    expect(reliefMapSrc).toContain('aw-micro-relief');
    // The relief map moves composited layers during a gesture and commits the camera once.
    expect(reliefMapSrc).toContain('applyGesture');
    expect(reliefMapSrc).toContain('cameraAfter');
    expect(workspaceCssSrc).toMatch(/\.aw-world\s*\{[^}]*will-change:\s*transform/);
    expect(illustrationAtlasSrc).toContain('useDynamicRasterHint(120)');
    expect(illustrationAtlasSrc).toContain('atlas-illu-grain');

    // Static will-change trap must be removed from .atlas-picture & .atlas-disc in styles.css
    expect(stylesCssSrc).not.toMatch(/\.atlas-(?:picture|disc)\s*\{[^}]*will-change:\s*transform/);

    // Zero backdrop-blur / backdrop-filter & zero 3D/canvas in Atlas views
    const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const src of [reliefMapSrc, illustrationAtlasSrc, workspaceCssSrc]) {
      expect(stripComments(src)).not.toMatch(/backdrop-blur|backdrop-filter/i);
    }
    expect(reliefMapSrc).not.toMatch(/<canvas|three/i);
    expect(illustrationAtlasSrc).not.toMatch(/<canvas|three/i);

    // Required E2E selectors from tests/e2e/atlas.spec.js stay intact
    for (const token of [
      'aw-land',
      'aw-pin',
      'aw-arch',
      'Ranh giới tỉnh',
      'Phóng to bản đồ',
      'Thu nhỏ bản đồ',
      'Về toàn cảnh'
    ]) {
      expect(reliefMapSrc).toContain(token);
    }
    for (const token of [
      'id="view-atlas"',
      'atlas-picture',
      'atlas-hot',
      'id="atlas-q"',
      'id="atlas-results"',
      'Số liệu Địa lí 9',
      'Thông tin bản đồ và bản quyền'
    ]) {
      expect(illustrationAtlasSrc).toContain(token);
    }

    // Zero "Toàn đồ" / "Toàn đồ Việt Nam" button or modal across Atlas UI while preserving offline geo-search
    for (const src of [atlasWorkspaceSrc, illustrationAtlasSrc, reliefMapSrc]) {
      expect(src).not.toMatch(/Toàn đồ/i);
    }
    expect(atlasWorkspaceSrc).toContain('id="atlas-q"');
    expect(atlasWorkspaceSrc).toContain('Số liệu Địa lí 9');
    expect(atlasWorkspaceSrc).toContain('<ReliefMap');
    expect(atlasWorkspaceSrc).toContain('<Attribution');
  });
});
