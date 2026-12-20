// Table elevation from the lesson's terrain preset, hills, rivers and routes. Pure: no three.js, no DOM.
// The renderer and the layout plan (plan.ts) both read this, so units and props stand on the same ground.
import type { Scene } from '../lib/lesson-schema';

export type Pt = [number, number];
export type TerrainScene = Pick<Scene, 'terrain' | 'features' | 'routes'>;

export const HEIGHT_MIN = -1.2;
export const HEIGHT_MAX = 30;
const RIVER_DEFAULT_WIDTH = 8; // what artwork.ts paints when a river has no size

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Distance from (px, pz) to the segment a-b. */
export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** Distance from (x, z) to a polyline (Infinity for fewer than 2 points). */
export function polyDist(x: number, z: number, poly: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) best = Math.min(best, segDist(x, z, poly[i]![0], poly[i]![1], poly[i + 1]![0], poly[i + 1]![1]));
  return best;
}

/** Smooth 0..1 noise: sines of three scales (the old formula, rescaled). */
const noise = (x: number, z: number) =>
  clamp((Math.sin(x * 0.042 + 0.5) * Math.cos(z * 0.048) * 0.72 + Math.sin(x * 0.088 + 1.4) * Math.sin(z * 0.082 + 0.7) * 0.42 + Math.cos((x - z) * 0.036) * 0.36 + 1.5) / 3, 0, 1);

/** Ridgier 0..1 noise for mountains. */
const ridge = (x: number, z: number) => 0.6 * noise(x, z) + 0.4 * (0.5 + 0.5 * Math.sin(x * 0.11 + z * 0.07) * Math.cos(z * 0.09 - x * 0.04));

const areaOf = (f: TerrainScene['features'][number]): Pt | undefined => {
  if (f.at) return f.at;
  const p = f.points;
  return p && p.length ? [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length] : undefined;
};

/**
 * Builds the elevation function of a scene: `(x, z) => height`, continuous, deterministic, in
 * [HEIGHT_MIN, HEIGHT_MAX]. Hills rise in every preset; rivers are carved to <= 0 with smooth
 * shoulders; the procedural relief fades out near routes and roads so troops can walk.
 */
export function makeTerrain(scene: TerrainScene): (x: number, z: number) => number {
  const rivers = scene.features.filter((f) => f.type === 'river' && (f.points?.length ?? 0) >= 2).map((f) => ({ pts: f.points as Pt[], half: (f.size ?? RIVER_DEFAULT_WIDTH) / 2 }));
  const hills = scene.features.flatMap((f) => (f.type === 'hill' && areaOf(f) ? [{ c: areaOf(f)!, size: f.size ?? 18 }] : []));
  // Camps, forts, villages, airfields and marshes level the ground under them.
  const flats = scene.features.flatMap((f) => (['camp', 'fort', 'village', 'airfield', 'marsh'].includes(f.type) && areaOf(f) ? [{ c: areaOf(f)!, size: f.size ?? 14 }] : []));
  const lanes: Pt[][] = [...scene.routes.map((r) => r.points as Pt[]), ...scene.features.filter((f) => f.type === 'road' && (f.points?.length ?? 0) >= 2).map((f) => f.points as Pt[])];
  const preset = scene.terrain;

  const distLanes = (x: number, z: number) => lanes.reduce((m, l) => Math.min(m, polyDist(x, z, l)), Infinity);

  const base = (x: number, z: number, n: number, lane: number): number => {
    const rad = Math.hypot(x / 118, z / 91);
    switch (preset) {
      case 'plain':
        return n * 2.9;
      case 'river':
        return n * 1.6;
      case 'coast-river':
        return n * 1.6 - 0.9 * smooth(40, 120, x); // sinks a little towards the sea on the east
      case 'urban':
        return n * 0.4;
      case 'basin': // ring of hills around a flat floor
        return n * 0.9 + smooth(0.5, 1.0, rad) * (8 + 13 * ridge(x, z));
      case 'mountain-pass': {
        // ridges on the table edges and on the ground away from every route
        const between = smooth(12, 34, lane) * smooth(0.2, 0.6, rad);
        const m = Math.max(smooth(0.62, 1.05, rad), 0.75 * between);
        return n * 1.0 + (4 + 17 * ridge(x, z)) * m;
      }
      default:
        return n * 2;
    }
  };

  return (x, z) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
    const lane = distLanes(x, z);
    let relief = base(x, z, noise(x, z), lane) * smooth(1.5, 6.5, lane);
    for (const f of flats) relief *= smooth(f.size * 0.5, f.size, Math.hypot(x - f.c[0], z - f.c[1]));
    let h = relief;
    for (const hill of hills) {
      const d = Math.hypot(x - hill.c[0], z - hill.c[1]);
      const reach = hill.size * 1.5;
      if (d < reach) h += clamp(hill.size * 0.95 + 4, 8, 19) * Math.pow((1 + Math.cos((Math.PI * d) / reach)) / 2, 1.6);
    }
    for (const river of rivers) {
      const channel = 1 - smooth(river.half * 0.8, river.half + 3.2, polyDist(x, z, river.pts));
      if (channel > 0) h = h * (1 - channel) - 0.5 * channel;
    }
    return Number.isFinite(h) ? clamp(h, HEIGHT_MIN, HEIGHT_MAX) : 0;
  };
}

/** One-off height at a point. Builds the function each call: use `makeTerrain` for more than a few. */
export const terrainHeight = (scene: TerrainScene, x: number, z: number) => makeTerrain(scene)(x, z);
