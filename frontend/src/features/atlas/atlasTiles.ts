import { useCallback, useEffect, useRef, useState } from 'react';

export interface AtlasTileLevelManifest {
  cols: number;
  rows: number;
  tiles: string[];
}

export interface AtlasTilesManifest {
  version: number;
  tileSize: number;
  sourceSize: [number, number];
  /** Pixel size of the relief master the pyramid was cut from (absent in v1 manifests). */
  masterSize?: [number, number];
  basePath: string;
  levels: Record<string, AtlasTileLevelManifest>;
}

export interface TileViewport {
  width: number;
  height: number;
}

export interface TileMapRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface VisibleAtlasTile {
  key: string;
  z: number;
  x: number;
  y: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  relativePath: string;
}

/** Minimum zoom scale at which the multi-resolution WebP tile pyramid activates. */
export const ATLAS_TILE_MIN_SCALE = 1.8;

/** Resolution-aware zoom ceilings: 4.0x with Z4 WebP tiles + vector SVG, 3.0x in fallback mode. */
export const ATLAS_MAX_SCALE_TILED = 4.0;
export const ATLAS_MAX_SCALE_FALLBACK = 3.0;

/**
 * Seam overlap in source-grid units (1024 x 1129 relief grid): each tile grows by this much and shifts
 * back by half, so two neighbours always overlap and no sub-pixel crack opens between them.
 */
export const TILE_SEAM_OVERLAP = 0.6;

/** Default debounce delay (ms) after pan/zoom ends before releasing `will-change: transform`. */
export const GPU_RASTER_SETTLE_MS = 120;

export function resolveMaxScale(hasHighResTiles: boolean): number {
  return hasHighResTiles ? ATLAS_MAX_SCALE_TILED : ATLAS_MAX_SCALE_FALLBACK;
}

/**
 * Smooth boundary deceleration when zooming near `maxScale` so students never slam past
 * the physical resolution limit of the map tiles & base raster.
 */
export function applyDampedZoom(currentScale: number, factor: number, maxScale: number): number {
  if (!Number.isFinite(currentScale) || !Number.isFinite(factor)) return 1;
  if (factor <= 0) return 1;

  let effectiveFactor = factor;
  const softStart = maxScale * 0.82;
  if (factor > 1 && currentScale > softStart) {
    const remainingRatio = Math.max(0, (maxScale - currentScale) / Math.max(0.01, maxScale - softStart));
    // Progressively damp zoom-in increments near the ceiling (retaining smooth feel)
    const damp = 0.25 + 0.75 * remainingRatio;
    effectiveFactor = 1 + (factor - 1) * damp;
  }

  const next = currentScale * effectiveFactor;
  if (next <= 1.02) return 1;
  return Math.max(1, Math.min(maxScale, Number(next.toFixed(4))));
}

/**
 * Select the optimal offline tile pyramid zoom level (Z2 -> Z4) for the current scale.
 * Returns `null` when `scale < ATLAS_TILE_MIN_SCALE` so the crisp base raster is used directly.
 */
export function selectTileZoomLevel(
  scale: number,
  availableLevels: readonly number[] = [2, 3, 4]
): number | null {
  if (!Number.isFinite(scale) || scale < ATLAS_TILE_MIN_SCALE || availableLevels.length === 0) {
    return null;
  }
  const desired = scale >= 3.1 ? 4 : scale >= 2.35 ? 3 : 2;
  const sorted = [...availableLevels].sort((a, b) => a - b);
  let chosen = sorted[0];
  for (const level of sorted) {
    if (level <= desired) chosen = level;
  }
  return chosen;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Viewport Culling: compute ONLY the tiles from `manifest` that intersect the current viewport.
 * Eliminates off-screen decoding and guarantees zero 404 requests on empty sea tiles.
 */
export function computeVisibleTiles(
  viewport: TileViewport,
  mapRect: TileMapRect,
  scale: number,
  manifest: AtlasTilesManifest | null | undefined,
  marginPx = 32
): VisibleAtlasTile[] {
  if (!manifest || viewport.width <= 0 || viewport.height <= 0 || mapRect.width <= 0 || mapRect.height <= 0) {
    return [];
  }

  const available = Object.keys(manifest.levels)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n));
  const z = selectTileZoomLevel(scale, available);
  if (z === null) return [];

  const level = manifest.levels[String(z)];
  if (!level || level.cols <= 0 || level.rows <= 0 || level.tiles.length === 0) {
    return [];
  }

  const u0 = clamp01((-marginPx - mapRect.left) / mapRect.width);
  const u1 = clamp01((viewport.width + marginPx - mapRect.left) / mapRect.width);
  const v0 = clamp01((-marginPx - mapRect.top) / mapRect.height);
  const v1 = clamp01((viewport.height + marginPx - mapRect.top) / mapRect.height);

  if (u1 <= u0 || v1 <= v0) return [];

  const minCol = Math.max(0, Math.floor(u0 * level.cols));
  const maxCol = Math.min(level.cols - 1, Math.ceil(u1 * level.cols) - 1);
  const minRow = Math.max(0, Math.floor(v0 * level.rows));
  const maxRow = Math.min(level.rows - 1, Math.ceil(v1 * level.rows) - 1);

  const presentSet = new Set(level.tiles);
  const widthPct = 100 / level.cols;
  const heightPct = 100 / level.rows;
  const [sourceW, sourceH] = manifest.sourceSize ?? [1024, 1129];
  const overlapX = (TILE_SEAM_OVERLAP / Math.max(1, sourceW)) * 100;
  const overlapY = (TILE_SEAM_OVERLAP / Math.max(1, sourceH)) * 100;
  const basePath = manifest.basePath.replace(/\/+$/, '');
  const visible: VisibleAtlasTile[] = [];

  for (let x = minCol; x <= maxCol; x++) {
    for (let y = minRow; y <= maxRow; y++) {
      const coordKey = `${x}/${y}`;
      if (!presentSet.has(coordKey)) continue;
      visible.push({
        key: `${z}/${coordKey}`,
        z,
        x,
        y,
        leftPct: x * widthPct - overlapX / 2,
        topPct: y * heightPct - overlapY / 2,
        widthPct: widthPct + overlapX,
        heightPct: heightPct + overlapY,
        relativePath: `${basePath}/${z}/${x}/${y}.webp`
      });
    }
  }

  return visible;
}

/**
 * Pure controller for Dynamic Layer Re-rasterization:
 * keeps `will-change: transform` active ONLY while dragging/zooming, then resets to `auto`
 * after `settleDelayMs` (120ms) so the browser re-rasterizes vector/SVG layers at true physical DPR.
 */
export interface InteractionRasterController {
  begin: () => void;
  pulse: () => void;
  end: () => void;
  dispose: () => void;
  isInteracting: () => boolean;
}

export function createInteractionRasterController(
  onChange: (interacting: boolean) => void,
  settleDelayMs: number = GPU_RASTER_SETTLE_MS
): InteractionRasterController {
  let active = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const setActive = (next: boolean) => {
    if (active === next) return;
    active = next;
    onChange(next);
  };

  const scheduleSettle = () => {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      setActive(false);
    }, settleDelayMs);
  };

  return {
    begin() {
      clearTimer();
      setActive(true);
    },
    pulse() {
      setActive(true);
      scheduleSettle();
    },
    end() {
      if (!active) return;
      scheduleSettle();
    },
    dispose() {
      clearTimer();
      active = false;
    },
    isInteracting() {
      return active;
    }
  };
}

/**
 * React hook wrapping `createInteractionRasterController` for smooth pan/zoom + crisp DPR settle.
 */
export function useDynamicRasterHint(settleDelayMs: number = GPU_RASTER_SETTLE_MS) {
  const [isInteracting, setIsInteracting] = useState(false);
  const controllerRef = useRef<InteractionRasterController | null>(null);

  if (!controllerRef.current) {
    controllerRef.current = createInteractionRasterController(setIsInteracting, settleDelayMs);
  }

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose();
    };
  }, []);

  const beginInteraction = useCallback(() => controllerRef.current?.begin(), []);
  const pulseInteraction = useCallback(() => controllerRef.current?.pulse(), []);
  const endInteraction = useCallback(() => controllerRef.current?.end(), []);

  return {
    isInteracting,
    willChange: (isInteracting ? 'transform' : 'auto') as 'transform' | 'auto',
    beginInteraction,
    pulseInteraction,
    endInteraction
  };
}
