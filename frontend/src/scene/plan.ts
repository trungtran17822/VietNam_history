// Layout of every unit and prop on the sand table, from the lesson data alone. Pure and
// deterministic (seeded from the lesson id): no three.js, no DOM. The renderer (silk-map.ts) puts
// each slot on `terrainHeight`, draws one InstancedMesh per model, and moves units along `path`.
//
// Conventions:
//  - x/z are world units (table 240 x 186). Props: `rot` is the angle in the x-z plane of the
//    model's local +X axis (long side of walls, rows); set `object.rotation.y = -rot`. At rot 0 the
//    model's front (-Z) faces -z. Segments (kit.ts, scale 1) are SEGMENT_LEN long on X: palisade 6,
//    citadel wall 8, trench 8, sandbags 5. Rings and walls are laid so these close exactly.
//  - Units: u = (t - from) / (to - from), clamped to 0..1 (t = timeline progress). The unit stands at
//    path point u * (n - 1), interpolated by point index, not by arc length, plus `offset`. Each unit
//    has its own path (its route smoothed, shifted sideways and back, sampled at the same stretches
//    as its rank mates), so by-index reading keeps ranks tidy on bends. `phase` is 0..1 (walk cycle).
import type { Scene } from '../lib/lesson-schema';
import { normalizeCounts } from './counts';
import { eraKit, lessonYear, type EraKit } from './era';
import { makeTerrain, polyDist, segDist, type Pt } from './terrain';

export type ModelKind =
  | 'infantry' | 'musketeer' | 'rifleman' | 'elephant' | 'boat' | 'cannon' | 'howitzer' | 'tank' | 'banner'
  | 'tent' | 'palisade' | 'watchtower' | 'stake' | 'torch' | 'hut' | 'tileHouse' | 'citadelGate' | 'citadelWall'
  | 'townHouse' | 'factory' | 'bunker' | 'sandbags' | 'hedgehog' | 'trench' | 'airstrip' | 'rubble'
  | 'bamboo' | 'broadleaf' | 'palm' | 'pine' | 'rock' | 'reed' | 'grass';
export type PropSlot = { model: ModelKind; x: number; z: number; rot: number; scale: number; group: string };
/** `lane` is the formation a unit marches in (units of one lane share a mean the renderer spreads around); garrisons have none. */
export type UnitSlot = { model: ModelKind; side: 'a' | 'b'; group: string; offset: Pt; path: Pt[]; from: number; to: number; phase: number; lane?: number };
/** `sites`: where each camp/fort (by index in `scene.features`) was really laid out: its centre and radius (it may be moved or shrunk to clear a river). */
export type Site = { c: Pt; R: number };
export type ScenePlan = { kit: EraKit; props: PropSlot[]; units: UnitSlot[]; sites: Record<number, Site>; bridges: Bridge[] };
export type SceneLesson = { id?: string | undefined; year?: string | undefined; era?: string | undefined; simulation?: { scene: Scene; unitCounts?: Record<string, number> | undefined } | undefined };

/** Editor `propsConfig` switches -> the plan groups they hide. */
export const PROP_SWITCHES: Record<string, string[]> = {
  elephants: ['aSpecial', 'bSpecial'],
  banners: ['bannersA', 'bannersB'],
  tents: ['tents'],
  palisade: ['palisade'],
  fire: ['torches'],
  village: ['village'],
  bamboo: ['bamboo']
};

/** Models a kit never draws (a lesson that asks for a special kind, e.g. boats, still gets it). */
export const KIT_FORBIDS: Record<EraKit, ModelKind[]> = {
  premodern: ['tank', 'howitzer', 'rifleman', 'bunker', 'hedgehog', 'factory', 'pine', 'townHouse', 'sandbags', 'trench', 'airstrip', 'rubble'],
  ww2: ['elephant', 'boat', 'musketeer', 'citadelWall', 'citadelGate', 'palisade', 'watchtower', 'tileHouse', 'hut', 'bamboo', 'palm'],
  indochina: ['elephant', 'boat', 'musketeer', 'citadelWall', 'citadelGate', 'palisade', 'watchtower', 'hedgehog', 'factory', 'townHouse', 'pine', 'rubble'],
  vietnam: ['elephant', 'boat', 'musketeer', 'citadelWall', 'citadelGate', 'palisade', 'watchtower', 'hedgehog', 'factory', 'pine', 'rubble']
};

/** Length on X of the wall-like models at scale 1 (kit.ts). Rings and walls are spaced by these. */
export const SEGMENT_LEN = { palisade: 6, citadelWall: 8, trench: 8, sandbags: 5 } as const;
const WALL_LEN: Partial<Record<ModelKind, number>> = { ...SEGMENT_LEN, citadelGate: 8 };
export const PROP_CAP = 420;
const X_MAX = 114; // props stay inside |x| <= 114, |z| <= 87
const Z_MAX = 87;
const TAU = Math.PI * 2;
const round2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Seeded PRNG in [0, 1) (mulberry32 over an FNV hash of the text). */
function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- paths

type Track = { pts: Pt[]; cum: number[]; len: number };

/** Catmull-Rom through the points, sampled about every `step` units. */
function smoothPoly(poly: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [poly[0]!];
  for (let i = 0; i + 1 < poly.length; i++) {
    const p0 = poly[Math.max(0, i - 1)]!;
    const p1 = poly[i]!;
    const p2 = poly[i + 1]!;
    const p3 = poly[Math.min(poly.length - 1, i + 2)]!;
    const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const f = (j: 0 | 1) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t * t * t);
      out.push([f(0), f(1)]);
    }
  }
  return out;
}

function makeTrack(raw: readonly Pt[]): Track {
  const pts: Pt[] = [];
  for (const p of raw) if (!pts.length || Math.hypot(p[0] - pts[pts.length - 1]![0], p[1] - pts[pts.length - 1]![1]) > 0.05) pts.push(p);
  if (pts.length < 2) pts.push([pts[0]![0] + 0.5, pts[0]![1]]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  return { pts, cum, len: cum[cum.length - 1]! };
}

function pointAt(t: Track, s: number): Pt {
  s = clamp(s, 0, t.len);
  let i = 1;
  while (i < t.cum.length - 1 && t.cum[i]! < s) i++;
  const span = t.cum[i]! - t.cum[i - 1]! || 1;
  const u = (s - t.cum[i - 1]!) / span;
  return [t.pts[i - 1]![0] + (t.pts[i]![0] - t.pts[i - 1]![0]) * u, t.pts[i - 1]![1] + (t.pts[i]![1] - t.pts[i - 1]![1]) * u];
}

/**
 * `n` points of a track between arc lengths a and b, each moved sideways (positive = right of travel)
 * and kept on the table. Units of one lane share a, b - a and n, so point i of every path is the
 * same stretch of road: ranks stay tidy on bends only if the renderer reads path[i] by index.
 */
function samplePath(t: Track, a: number, b: number, lateral: number, n: number): Pt[] {
  return Array.from({ length: n }, (_, i) => {
    const s = a + ((b - a) * i) / (n - 1);
    const p = pointAt(t, s);
    const f = pointAt(t, s + 0.6);
    const g = pointAt(t, s - 0.6);
    const len = Math.hypot(f[0] - g[0], f[1] - g[1]) || 1;
    return [round2(clamp(p[0] - ((f[1] - g[1]) / len) * lateral, -119, 119)), round2(clamp(p[1] + ((f[0] - g[0]) / len) * lateral, -92, 92))] as Pt;
  });
}

// ---------------------------------------------------------------- scene helpers

type River = { pts: Pt[]; half: number };
const riversOf = (scene: Scene): River[] =>
  scene.features.filter((f) => f.type === 'river' && (f.points?.length ?? 0) >= 2).map((f) => ({ pts: f.points as Pt[], half: (f.size ?? 8) / 2 }));

/** Nearest river centreline point to p: its distance, the point, the unit normal of that segment. */
function nearestRiver(p: Pt, rivers: readonly River[]) {
  let best: { d: number; q: Pt; n: Pt; half: number } | undefined;
  for (const r of rivers) {
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i]!;
      const b = r.pts[i + 1]!;
      const d = segDist(p[0], p[1], a[0], a[1], b[0], b[1]);
      if (best && d >= best.d) continue;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz || 1;
      const u = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2, 0, 1);
      const len = Math.sqrt(len2);
      best = { d, q: [a[0] + dx * u, a[1] + dz * u], n: [-dz / len, dx / len], half: r.half };
    }
  }
  return best;
}

/** Spreads `n` over weights (largest remainder), so the parts add up to n. */
function distribute(n: number, weights: readonly number[]): number[] {
  const total = weights.reduce((s, w) => s + w, 0) || 1;
  const raw = weights.map((w) => (n * w) / total);
  const out = raw.map(Math.floor);
  let left = n - out.reduce((s, v) => s + v, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
  for (const [, i] of order) if (left-- > 0) out[i]!++;
  return out;
}

// ---------------------------------------------------------------- units

type Lane = { track: Track; from: number; to: number; latMax?: number; id?: number };
type Row = { model: ModelKind; group: string; n: number; maxCols: number; lat: number; lag: number; pick?: (k: number) => ModelKind };

/** Models drawn for a head count: one per `per`, at least 1 when the count is above 0, capped. */
const modelCount = (n: number, per: number, cap: number) => (n > 0 ? Math.min(cap, Math.max(1, Math.round(n / per))) : 0);

/**
 * Land route. A route that runs along a river (without crossing it) is moved to the bank, so troops
 * do not wade; one that crosses it, or never meets it, is left as drawn.
 */
function landTrack(points: readonly Pt[], rivers: readonly River[], parity: number): Track {
  const pts = smoothPoly(points, 5);
  let best: { river: River; inside: number } | undefined;
  for (const river of rivers) {
    const inside = pts.filter((p) => polyDist(p[0], p[1], river.pts) < river.half + 1.5).length;
    if (inside > (best?.inside ?? 0)) best = { river, inside };
  }
  if (!best || best.inside / pts.length < 0.3) return makeTrack(pts);
  const near = pts.map((p) => nearestRiver(p, [best!.river])!);
  const side = near.map((n, i) => n.n[0] * (pts[i]![0] - n.q[0]) + n.n[1] * (pts[i]![1] - n.q[1]));
  if (Math.max(...side) > 3 && Math.min(...side) < -3) return makeTrack(pts);
  const sum = side.reduce((acc, v) => acc + clamp(v, -12, 12), 0);
  return makeTrack(
    pts.map((p, i) => {
      const n = near[i]!;
      if (n.d >= n.half + 7) return p;
      const s = Math.abs(sum) >= 1 ? Math.sign(sum) : (n.n[1] >= 0 ? 1 : -1) * (parity % 2 ? -1 : 1);
      return [n.q[0] + s * n.n[0] * (n.half + 7), n.q[1] + s * n.n[1] * (n.half + 7)] as Pt;
    })
  );
}

/** Water route: the points snapped onto the river centreline and lightly smoothed. */
function waterTrack(points: readonly Pt[], rivers: readonly River[]): { track: Track; latMax: number } | undefined {
  const snapped = smoothPoly(points, 5).map((p) => nearestRiver(p, rivers));
  const pts = snapped.map((n) => n!.q);
  const soft = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : ([(pts[i - 1]![0] + p[0] + pts[i + 1]![0]) / 3, (pts[i - 1]![1] + p[1] + pts[i + 1]![1]) / 3] as Pt)));
  const track = makeTrack(soft);
  const half = Math.min(...snapped.map((n) => n!.half));
  return track.len < 12 ? undefined : { track, latMax: Math.max(0, half - 1.8) };
}

/** Lays rows of units on a lane: specials in front, then infantry, then artillery; each unit gets its own path. */
function layoutLane(lane: Lane, rows: Row[], side: 'a' | 'b', rand: () => number, jitter: boolean, banner?: string): UnitSlot[] {
  const rowsOf = (cols: number[]) => rows.map((r, i) => Math.ceil(r.n / cols[i]!));
  const cols = rows.map((r) => clamp(Math.ceil(Math.sqrt(r.n * 1.2)), 1, r.maxCols));
  const PAD = 3; // keeps the rear rank off the table edge
  const total = () => rowsOf(cols).reduce((s, n, i) => s + n * rows[i]!.lag, 0) - (rows.at(-1)?.lag ?? 0);
  let track = lane.track;
  if (lane.latMax === undefined && total() > track.len - 6 - PAD) {
    // a short land route: let the rear ranks start behind its first point
    const [p0, p1] = track.pts as [Pt, Pt];
    const d = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) || 1;
    const back = Math.min(total() - (track.len - 6 - PAD), 30);
    track = makeTrack([[clamp(p0[0] + ((p0[0] - p1[0]) / d) * back, -116, 116), clamp(p0[1] + ((p0[1] - p1[1]) / d) * back, -90, 90)], ...track.pts]);
  }
  const avail = Math.max(2, track.len - 6 - PAD);
  while (total() > avail) {
    // widen the group with the most rows that still can
    const grow = rowsOf(cols).map((n, i) => [n, i] as const).filter(([, i]) => cols[i]! < rows[i]!.maxCols).sort((x, y) => y[0] - x[0])[0];
    if (!grow) break;
    cols[grow[1]]!++;
  }
  const slots: UnitSlot[] = [];
  const T = Math.min(total(), avail);
  const shrink = total() > T ? T / total() : 1;
  const steps = clamp(Math.round((track.len - T - PAD) / 4) + 1, 3, 40);
  const emit = (model: ModelKind, group: string, lag: number, lateral: number, jit: boolean) => {
    const a = PAD + T - lag * shrink;
    const b = track.len - lag * shrink;
    slots.push({
      model,
      side,
      group,
      offset: jit ? [round2((rand() - 0.5) * 0.3), round2((rand() - 0.5) * 0.3)] : [0, 0],
      path: samplePath(track, Math.max(0, a), Math.max(0.5, b), lateral, steps),
      from: lane.from,
      to: lane.to,
      phase: round2(rand()),
      ...(lane.id !== undefined ? { lane: lane.id } : {})
    });
  };
  let cursor = 0;
  let bannerAt: { lag: number; lateral: number } | undefined;
  rows.forEach((row, ri) => {
    let left = row.n;
    let seen = 0;
    const c = cols[ri]!;
    if (row.group.startsWith('side') && banner) bannerAt = { lag: cursor, lateral: -(((Math.min(c, left) - 1) / 2) * row.lat + 3.4) };
    while (left > 0) {
      const inRow = Math.min(c, left);
      for (let k = 0; k < inRow; k++) emit(row.pick ? row.pick(seen++) : row.model, row.group, cursor, (k - (inRow - 1) / 2) * row.lat, jitter && row.group.startsWith('side'));
      left -= inRow;
      cursor += row.lag;
    }
  });
  if (banner && bannerAt) emit('banner', banner, bannerAt.lag, bannerAt.lateral, false);
  return slots;
}

/** Half-width of what a prop occupies on the ground, for placing a garrison between the tents and walls. */
const FOOTPRINT: Partial<Record<ModelKind, number>> = { tent: 2.7, hut: 2.6, tileHouse: 3.6, townHouse: 3.2, factory: 5, bunker: 2.2, watchtower: 2.4, bamboo: 1.2, broadleaf: 1.5, palm: 1.2, pine: 1.4, rock: 1.3, torch: 0.8, hedgehog: 1.3, rubble: 1 };

/** True where a unit may stand: off tents, houses and wall pieces, out of the water. */
function standable(props: readonly PropSlot[], rivers: readonly River[]) {
  return (x: number, z: number) => {
    if (rivers.some((r) => polyDist(x, z, r.pts) < r.half + 1)) return false;
    return !props.some((p) => {
      const len = WALL_LEN[p.model];
      if (len) {
        const dx = (Math.cos(p.rot) * len) / 2;
        const dz = (Math.sin(p.rot) * len) / 2;
        return segDist(x, z, p.x - dx, p.z - dz, p.x + dx, p.z + dz) < 1.7;
      }
      const r = FOOTPRINT[p.model];
      return r !== undefined && Math.hypot(p.x - x, p.z - z) < r * p.scale;
    });
  };
}

/**
 * Units that stand at a camp or fort, facing the enemy: they take the nearest free spots to the centre
 * (spiralling outwards, 3.4 apart, off tents and walls, off the paths of marching units); the banner first.
 */
function garrison(site: Site, rows: Row[], side: 'a' | 'b', toward: Pt, rand: () => number, free: (x: number, z: number) => boolean, banner?: string): UnitSlot[] {
  const items = rows.flatMap((r) => Array.from({ length: r.n }, (_, k) => ({ model: r.pick ? r.pick(k) : r.model, group: r.group })));
  if (banner && items.length) items.unshift({ model: 'banner', group: banner });
  const [cx, cz] = site.c;
  const a0 = rand() * TAU;
  const chosen: Pt[] = [];
  const reach = site.R * 1.1 + 4;
  for (const pass of [0, 1, 2]) {
    for (let ring = 0; chosen.length < items.length && 2.4 + 3.3 * ring <= reach + pass * 12; ring++) {
      const r = 2.4 + 3.3 * ring;
      const n = ring === 0 ? 1 : Math.max(1, Math.floor((TAU * r) / 3.4));
      for (let k = 0; k < n && chosen.length < items.length; k++) {
        const ang = a0 + (TAU * k) / n + ring * 0.5;
        const q: Pt = [clamp(cx + Math.cos(ang) * r * (ring ? 1 : 0), -117, 117), clamp(cz + Math.sin(ang) * r * (ring ? 1 : 0), -90, 90)];
        if ((pass < 2 && !free(q[0], q[1])) || chosen.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 3.4)) continue;
        chosen.push(q);
      }
    }
  }
  while (chosen.length < items.length) chosen.push([clamp(cx + 3.4 * chosen.length, -117, 117), clamp(cz + 20, -90, 90)]); // never reached on a sane table
  return items.map((row, i) => {
    const p = chosen[i]!;
    const dx = toward[0] - p[0];
    const dz = toward[1] - p[1];
    const len = Math.hypot(dx, dz) || 1;
    return { model: row.model, side, group: row.group, offset: [0, 0] as Pt, path: [[round2(p[0]), round2(p[1])], [round2(p[0] + (dx / len) * 0.6), round2(p[1] + (dz / len) * 0.6)]] as Pt[], from: 0, to: 1, phase: row.model === 'banner' ? 0 : round2(rand()) };
  });
}

/** The part of a side's infantry (and half its guns) that stays at its camps and forts when the side also marches. */
const GARRISON_SHARE = 0.4;

const DEFAULT_FORMATIONS = { a: { from: [-2, 52] as Pt, to: [0, -2] as Pt }, b: { from: [0, -19] as Pt, to: [0, -48] as Pt } };

function planUnits(id: string, scene: Scene, kit: EraKit, year: number | undefined, unitCounts: Record<string, number> | undefined, props: readonly PropSlot[], sites: Record<number, Site>): UnitSlot[] {
  const rand = seeded(`${id}|units|sand-table-v1`);
  const counts = normalizeCounts(unitCounts);
  const modern = kit !== 'premodern';
  const rivers = riversOf(scene);
  const musket = !modern && (year ?? 0) >= 1700;
  const standOff = standable(props, rivers);
  const out: UnitSlot[] = [];

  for (const side of ['a', 'b'] as const) {
    const other = side === 'a' ? 'b' : 'a';
    const kind = side === 'a' ? scene.aSpecialKind : scene.bSpecialKind;
    const artilleryCount = counts[`${side}Artillery`] ?? 0;
    const infantry = modelCount(counts[`${side}Infantry`] ?? 36, 3, 24);
    // a cannon-kind special beside an artillery count would double the guns: the artillery count wins
    const specialDefault = kind && !(kind === 'cannon' && artilleryCount > 0) ? 4 : 0;
    const special = modelCount(counts[`${side}Special`] ?? specialDefault, 1, 8);
    const artillery = modelCount(artilleryCount, 1, 6);
    const gun: ModelKind = modern ? 'howitzer' : 'cannon';
    const specialModel: ModelKind = kind === 'elephant' ? 'elephant' : kind === 'boat' ? 'boat' : kind === 'tank' ? (modern ? 'tank' : 'cannon') : gun;
    const infModel = (i: number): ModelKind => (modern ? 'rifleman' : musket && i % 4 === 3 ? 'musketeer' : 'infantry');
    const sideGroup = side === 'a' ? 'sideA' : 'sideB';
    const bannerGroup = side === 'a' ? 'bannersA' : 'bannersB';
    const specialGroup = `${side}Special`;
    const artilleryGroup = `${side}Artillery`;
    const boats = specialModel === 'boat' && special > 0;
    const laneBase = side === 'a' ? 0 : 100;

    const routes = scene.routes.filter((r) => r.faction === side);
    // ---- water lanes for boats
    const waterLanes: Lane[] = [];
    if (boats && rivers.length) {
      const nearWater = (r: (typeof routes)[number]) => {
        const pts = smoothPoly(r.points as Pt[], 5);
        return pts.filter((p) => { const n = nearestRiver(p, rivers)!; return n.d < n.half + 8; }).length >= pts.length / 3;
      };
      const near = routes.filter(nearWater);
      for (const r of near.length ? near : routes) {
        const w = waterTrack(r.points as Pt[], rivers);
        if (w) waterLanes.push({ track: w.track, from: r.from, to: Math.max(r.to, r.from + 0.15), latMax: w.latMax });
      }
      if (!waterLanes.length) {
        const r = rivers[0]!;
        const w = waterTrack([r.pts[0]!, r.pts[r.pts.length - 1]!], rivers);
        if (w) waterLanes.push({ track: w.track, from: 0, to: 1, latMax: w.latMax });
      }
      waterLanes.forEach((l, i) => { l.id = laneBase + 50 + i; });
    }
    // ---- land lanes
    const landLanes: Lane[] = routes.map((r, i) => ({ track: landTrack(r.points as Pt[], rivers, i), from: r.from, to: Math.max(r.to, r.from + 0.15), id: laneBase + i }));
    // ---- bases that keep a garrison: those no real march (25+ units long) starts from
    const bases = scene.features.flatMap((f, i) => ((f.type === 'camp' || f.type === 'fort') && f.faction === side && f.at ? [{ f, i, at: f.at as Pt }] : []));
    const leftFrom = (b: (typeof bases)[number]) => routes.some((r) => makeTrack(r.points as Pt[]).len >= 25 && Math.hypot(r.points[0]![0] - b.at[0], r.points[0]![1] - b.at[1]) < (b.f.size ?? 14) * 0.9 + 6);
    const garBases = landLanes.length ? bases.filter((b) => !leftFrom(b)) : bases;
    const allGarrison = !landLanes.length && garBases.length > 0; // a side with no route stays where it is
    const split = !allGarrison && garBases.length > 0 && infantry > 1;
    const gInf = allGarrison ? infantry : split ? Math.min(infantry - 1, Math.round(infantry * GARRISON_SHARE)) : 0;
    const gArt = allGarrison ? artillery : split ? Math.floor(artillery / 2) : 0;
    const enemyBase = scene.features.find((f) => (f.type === 'camp' || f.type === 'fort') && f.faction === other && f.at)?.at ?? scene.formations?.[other]?.from ?? DEFAULT_FORMATIONS[other].from;
    if (!landLanes.length && !garBases.length) {
      const f = scene.formations?.[side] ?? DEFAULT_FORMATIONS[side];
      landLanes.push({ track: makeTrack(smoothPoly([f.from, f.to], 5)), from: 0, to: 1, id: laneBase });
    }

    const infRow = (n: number, offset: number): Row => ({ model: infModel(offset), pick: (k) => infModel(offset + k), group: sideGroup, n, maxCols: 6, lat: 3.1, lag: 3.2 });
    const spread = (lanes: Lane[], n: number) => distribute(n, lanes.map((l) => Math.max(8, l.track.len)));
    const infPer = !allGarrison ? spread(landLanes, infantry - gInf) : [];
    const spcLand = !boats && !allGarrison ? spread(landLanes, special) : [];
    const artPer = !allGarrison ? spread(landLanes, artillery - gArt) : [];
    const spcWater = boats ? spread(waterLanes.length ? waterLanes : landLanes, special) : [];
    let infSeen = 0;
    let banners = 0;
    const boatLanes = () => waterLanes.forEach((lane, i) => {
      if (!spcWater[i]) return;
      const maxCols = lane.latMax! >= 2 ? Math.min(3, Math.floor((2 * lane.latMax!) / 4) + 1) : 1;
      const lat = maxCols > 1 ? Math.min(4.4, (2 * lane.latMax!) / (maxCols - 1)) : 0;
      out.push(...layoutLane(lane, [{ model: 'boat', group: specialGroup, n: spcWater[i]!, maxCols, lat, lag: 3.8 }], side, rand, false));
    });

    if (!allGarrison) {
      landLanes.forEach((lane, i) => {
        const rows: Row[] = [];
        if (spcLand[i]) rows.push({ model: specialModel, group: specialGroup, n: spcLand[i]!, maxCols: 3, lat: 4.6, lag: 5 });
        if (infPer[i]) rows.push(infRow(infPer[i]!, infSeen));
        if (artPer[i]) rows.push({ model: gun, group: artilleryGroup, n: artPer[i]!, maxCols: 3, lat: 4.6, lag: 5 });
        const flag = infPer[i]! >= 3 && banners < 3 ? bannerGroup : undefined;
        if (flag) banners++;
        infSeen += infPer[i] ?? 0;
        out.push(...layoutLane(lane, rows, side, rand, true, flag));
      });
      if (boats && !waterLanes.length) out.push(...layoutLane(landLanes[0]!, [{ model: 'boat', group: specialGroup, n: special, maxCols: 3, lat: 4.6, lag: 5 }], side, rand, false));
    }
    boatLanes();

    // ---- the garrison: shared out over the bases by size (the biggest keeps the most)
    const gSpc = allGarrison && !boats ? special : 0;
    if (garBases.length && gInf + gArt + gSpc > 0) {
      const weights = garBases.map((b) => b.f.size ?? 14);
      const [pInf, pArt, pSpc] = [gInf, gArt, gSpc].map((n) => distribute(n, weights));
      const lanePaths = out.filter((u) => u.side === side && u.path[0]![0] !== u.path[1]![0]).map((u) => u.path);
      const free = (x: number, z: number) => standOff(x, z) && lanePaths.every((path) => polyDist(x, z, path) >= 3.4);
      garBases.forEach((b, k) => {
        const rows: Row[] = [];
        if (pSpc![k]) rows.push({ model: specialModel, group: specialGroup, n: pSpc![k]!, maxCols: 3, lat: 4.6, lag: 5 });
        if (pArt![k]) rows.push({ model: gun, group: artilleryGroup, n: pArt![k]!, maxCols: 3, lat: 4.6, lag: 5 });
        if (pInf![k]) rows.push(infRow(pInf![k]!, infSeen));
        infSeen += pInf![k] ?? 0;
        const site = sites[b.i] ?? { c: b.at, R: clamp((b.f.size ?? 14) * 0.55, 6, 26) };
        out.push(...garrison(site, rows, side, enemyBase as Pt, rand, free, pInf![k]! >= 2 ? bannerGroup : undefined));
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- props

type Feature = Scene['features'][number];

function planProps(id: string, scene: Scene, kit: EraKit): { props: PropSlot[]; sites: Record<number, Site> } {
  const rivers = riversOf(scene);
  const routes = scene.routes.map((r) => r.points as Pt[]);
  const roads = scene.features.filter((f) => f.type === 'road' && (f.points?.length ?? 0) >= 2).map((f) => f.points as Pt[]);
  const props: PropSlot[] = [];
  const sites: Record<number, Site> = {};
  const modern = kit !== 'premodern';
  const riverLand = scene.terrain === 'river' || scene.terrain === 'coast-river';
  const TREES: ModelKind[] = kit === 'ww2' ? ['pine'] : ['broadleaf'];
  const isTree = (m: ModelKind) => m === 'broadleaf' || m === 'pine' || m === 'palm' || m === 'bamboo' || m === 'rock' || m === 'reed' || m === 'grass';

  const clear = (x: number, z: number, model: ModelKind, group: string) => {
    if (Math.abs(x) > X_MAX || Math.abs(z) > Z_MAX) return false;
    if (group !== 'stakes' && routes.some((r) => polyDist(x, z, r) < 4)) return false;
    if (model !== 'reed' && model !== 'stake' && rivers.some((r) => polyDist(x, z, r.pts) < r.half + 1.5)) return false;
    if (isTree(model) && roads.some((r) => polyDist(x, z, r) < 2.5)) return false;
    return true;
  };
  const spaced = (x: number, z: number, model: ModelKind) => !isTree(model) || !props.some((p) => isTree(p.model) && Math.hypot(p.x - x, p.z - z) < 2.4);
  const slot = (model: ModelKind, x: number, z: number, rot: number, scale: number, group: string): PropSlot => ({ model, x: round2(x), z: round2(z), rot: round2(rot), scale: round2(scale), group });
  // a wall piece must not have its ends in the water either: a river never runs through a wall
  const dry = (p: PropSlot) => {
    if (Math.abs(p.x) > X_MAX || Math.abs(p.z) > Z_MAX) return false;
    if (p.model !== 'reed' && p.model !== 'stake' && rivers.some((r) => polyDist(p.x, p.z, r.pts) < r.half + 1.5)) return false;
    const len = WALL_LEN[p.model];
    return !len || [-1, 1].every((e) => rivers.every((r) => polyDist(p.x + Math.cos(p.rot) * (len / 2) * e, p.z + Math.sin(p.rot) * (len / 2) * e, r.pts) >= r.half + 0.8));
  };
  const valid = (p: PropSlot) => dry(p) && clear(p.x, p.z, p.model, p.group);
  const place = (list: PropSlot[]) => {
    for (const p of list) if (valid(p) && spaced(p.x, p.z, p.model) && props.length < PROP_CAP) props.push(p);
  };
  /** The cluster centre (the feature's own, else the nearest where most of the cluster fits). */
  const bestCentre = (c: Pt, gen: (c: Pt) => PropSlot[]): Pt => {
    const score = (q: Pt) => gen(q).filter(valid).length;
    const here = gen(c);
    const want = here.filter(valid).length;
    if (want >= here.length * 0.85) return c;
    let best = c;
    let bestScore = want - 0.01;
    for (const r of [5, 10, 15, 20, 26]) {
      for (let k = 0; k < 12; k++) {
        const q: Pt = [c[0] + Math.cos((TAU * k) / 12) * r, c[1] + Math.sin((TAU * k) / 12) * r];
        const s = score(q) - r * 0.02;
        if (s > bestScore) [best, bestScore] = [q, s];
      }
    }
    return best;
  };

  /**
   * Where a camp or fort goes: its own point when it fits; otherwise the cheapest of "slide it" and "shrink it"
   * (a shrink costs 8 per whole radius, a slide 1 per unit: shrinking wins), as long as 95% of its pieces stand on dry land (routes cut a few more, by design).
   */
  const fit = (c: Pt, R0: number, gen: (c: Pt, R: number) => PropSlot[]): Site => {
    let best: { site: Site; cost: number; frac: number } | undefined;
    for (const k of [1, 0.85, 0.72, 0.6]) {
      const R = Math.max(Math.min(R0, 8), R0 * k);
      for (const r of [0, 3, 6, 9, 12, 16, 20, 24, 28]) {
        for (let n = 0; n < (r ? 12 : 1); n++) {
          const q: Pt = [c[0] + Math.cos((TAU * n) / 12) * r, c[1] + Math.sin((TAU * n) / 12) * r];
          const list = gen(q, R);
          const frac = list.length ? list.filter(dry).length / list.length : 1;
          const cost = r + (1 - k) * 8;
          const better = !best || (frac >= 0.95 ? best.frac < 0.95 || cost < best.cost : best.frac < 0.95 && frac - cost * 0.01 > best.frac - best.cost * 0.01);
          if (better) best = { site: { c: q, R }, cost, frac };
        }
      }
    }
    return best!.site;
  };
  const ringOf = (c: Pt, r: number, n: number, a0: number, make: (x: number, z: number, ang: number, i: number) => PropSlot | undefined) => {
    const list: PropSlot[] = [];
    for (let i = 0; i < n; i++) {
      const ang = a0 + (TAU * i) / n;
      const p = make(c[0] + Math.cos(ang) * r, c[1] + Math.sin(ang) * r, ang, i);
      if (p) list.push(p);
    }
    return list;
  };
  /**
   * A closed ring of wall-like segments: n segments of the model's own length stand on a regular
   * polygon (apothem placement, tangent rotation), so neighbours meet end to end. The radius is
   * rounded to the nearest that closes exactly (within a few percent of `r`).
   */
  const closedRing = (c: Pt, r: number, model: keyof typeof SEGMENT_LEN, group: string, a0: number): PropSlot[] => {
    const len = SEGMENT_LEN[model];
    const n = Math.max(5, Math.round((TAU * r) / len));
    const apothem = (len / (2 * Math.tan(Math.PI / n)));
    return Array.from({ length: n }, (_, i) => {
      const ang = a0 + (TAU * i) / n;
      return slot(model, c[0] + Math.cos(ang) * apothem, c[1] + Math.sin(ang) * apothem, ang + Math.PI / 2, 1, group);
    });
  };
  const toward = (c: Pt) => Math.atan2(-c[1], -c[0] || 0.001); // direction to the table centre
  const radius = (f: Feature, lo: number, hi: number) => clamp((f.size ?? 14) * 0.55, lo, hi);

  scene.features.forEach((f, fi) => {
    const rand = seeded(`${id}|${f.type}${fi}`);
    const at = f.at ?? (f.points?.length ? f.points[0]! : undefined);
    if (f.type === 'camp' && at) {
      const R = radius(f, 6, 26);
      const gen = (c: Pt, R: number): PropSlot[] => {
        const r = seeded(`${id}|camp${fi}|${Math.round(c[0])}|${Math.round(c[1])}|${Math.round(R)}`);
        const list: PropSlot[] = [];
        const n = Math.ceil(R / 5);
        const tents: PropSlot[] = [];
        for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
          const x = c[0] + i * 5.6 + (j & 1 ? 2.8 : 0);
          const z = c[1] + j * 5;
          if (Math.hypot(x - c[0], z - c[1]) <= R * 0.72) tents.push(slot('tent', x, z, (r() - 0.5) * 0.3, 1, 'tents'));
        }
        tents.sort((p, q) => Math.hypot(p.x - c[0], p.z - c[1]) - Math.hypot(q.x - c[0], q.z - c[1]));
        list.push(...tents.slice(0, Math.min(30, Math.round(R * 1.1)))); // fewer tents: a garrison needs the aisles
        const gate = toward(c);
        if (!modern) {
          list.push(...closedRing(c, R, 'palisade', 'palisade', gate + 0.3));
          const towers = R >= 12 ? 2 : 1;
          for (let k = 0; k < towers; k++) list.push(slot('watchtower', c[0] + Math.cos(gate + 0.9 + k * Math.PI) * R, c[1] + Math.sin(gate + 0.9 + k * Math.PI) * R, gate, 1, 'palisade'));
          for (const ang of [0.3, -0.3, 1.8, 3.5, 5]) list.push(slot('torch', c[0] + Math.cos(gate + ang) * R * 0.88, c[1] + Math.sin(gate + ang) * R * 0.88, 0, 1, 'torches'));
        } else {
          list.push(...closedRing(c, R, 'sandbags', 'palisade', gate + 0.3), ...closedRing(c, R * 1.12, 'trench', 'palisade', gate + 0.3));
        }
        return list;
      };
      sites[fi] = fit(at, R, gen);
      place(gen(sites[fi].c, sites[fi].R));
    } else if (f.type === 'fort' && at) {
      const R = radius(f, 6, 24);
      const gen = (c: Pt, R: number): PropSlot[] => {
        const r = seeded(`${id}|fort${fi}|${Math.round(c[0])}|${Math.round(c[1])}|${Math.round(R)}`);
        const list: PropSlot[] = [];
        const around = (n: number, rad: number, model: ModelKind, scale = 1) => ringOf(c, rad, n, r() * TAU, (x, z, ang) => slot(model, x, z, ang + Math.PI / 2, scale, 'fort'));
        if (kit === 'premodern') {
          // every side is a whole number of 8-long wall segments, so the walls close with no gap or overlap
          const per = Math.max(1, Math.round((2 * R * 0.8) / SEGMENT_LEN.citadelWall));
          const H = (per * SEGMENT_LEN.citadelWall) / 2;
          const d = toward(c);
          const gateSide: 'x' | 'z' = Math.abs(Math.cos(d)) > Math.abs(Math.sin(d)) ? 'x' : 'z';
          const gateSign = gateSide === 'x' ? Math.sign(Math.cos(d)) : Math.sign(Math.sin(d));
          for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const gateHere = (sx !== 0 ? 'x' : 'z') === gateSide && (sx || sz) === gateSign;
            for (let k = 0; k < per; k++) {
              const u = -H + (k + 0.5) * SEGMENT_LEN.citadelWall;
              const model: ModelKind = gateHere && k === Math.floor(per / 2) ? 'citadelGate' : 'citadelWall';
              list.push(slot(model, c[0] + (sx ? sx * H : u), c[1] + (sz ? sz * H : u), sx ? Math.PI / 2 : 0, 1, 'fort'));
            }
          }
          for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) list.push(slot('watchtower', c[0] + sx * H, c[1] + sz * H, 0, 1, 'fort'));
          const houses = clamp(Math.round(R / 6), 2, 5);
          for (let k = 0; k < houses; k++) list.push(slot('tileHouse', c[0] + (k % 2 ? 1 : -1) * H * 0.35, c[1] + (k < 2 ? -1 : 1) * H * 0.3 + (k > 3 ? 5 : 0), r() * 0.3, 1, 'fort'));
          list.push(slot('torch', c[0] + Math.cos(d) * H * 0.7, c[1] + Math.sin(d) * H * 0.7, 0, 1, 'torches'));
        } else if (kit === 'indochina') {
          list.push(...around(clamp(Math.round(R / 3.5), 3, 7), R * 0.55, 'bunker'));
          list.push(...closedRing(c, R * 0.85, 'sandbags', 'fort', r() * TAU), ...closedRing(c, R, 'trench', 'fort', r() * TAU), ...around(12, R * 1.18, 'stake'));
        } else if (kit === 'vietnam') {
          const n = clamp(Math.round(R / 2.2), 3, 7);
          for (let k = 0; k < n; k++) list.push(slot('townHouse', c[0] + Math.cos((TAU * k) / n) * R * 0.5, c[1] + Math.sin((TAU * k) / n) * R * 0.5, ((TAU * k) / n) + Math.PI, 1, 'fort'));
          list.push(...closedRing(c, R * 0.95, 'sandbags', 'fort', r() * TAU));
        } else {
          const n = clamp(Math.round(R / 2.5), 3, 6);
          for (let k = 0; k < n; k++) list.push(slot('townHouse', c[0] + Math.cos((TAU * k) / n) * R * 0.55, c[1] + Math.sin((TAU * k) / n) * R * 0.55, (TAU * k) / n, 1, 'fort'));
          list.push(slot('factory', c[0], c[1], r() * 0.5, 1, 'fort'), ...around(2, R * 0.9, 'bunker'), ...around(8, R * 1.15, 'hedgehog'), ...around(6, R * 0.8, 'rubble'));
        }
        return list;
      };
      sites[fi] = fit(at, R, gen);
      place(gen(sites[fi].c, sites[fi].R));
    } else if (f.type === 'village' && at) {
      const R = radius(f, 5, 18);
      const gen = (c: Pt): PropSlot[] => {
        const r = seeded(`${id}|village${fi}|${Math.round(c[0])}|${Math.round(c[1])}`);
        const list: PropSlot[] = [];
        if (kit === 'ww2') {
          for (let k = 0; k < clamp(Math.round(R / 3), 3, 5); k++) list.push(slot('townHouse', c[0] + (r() - 0.5) * R * 1.3, c[1] + (r() - 0.5) * R * 1.3, r() * TAU, 0.8, 'village'));
          for (let k = 0; k < 4; k++) list.push(slot('pine', c[0] + (r() - 0.5) * R * 2.2, c[1] + (r() - 0.5) * R * 2.2, r() * TAU, 0.9 + r() * 0.3, 'village'));
          return list;
        }
        const huts = clamp(Math.round(R * 0.7), 3, 9);
        for (let k = 0; k < huts; k++) {
          const ang = k * 2.4 + r();
          const rad = Math.sqrt((k + 0.5) / huts) * R * 0.85;
          list.push(slot('hut', c[0] + Math.cos(ang) * rad, c[1] + Math.sin(ang) * rad, r() * TAU, 0.9 + r() * 0.2, 'village'));
        }
        for (let k = 0; k < clamp(Math.round(R / 7), 1, 3); k++) list.push(slot('tileHouse', c[0] + (k - 1) * 6 + (r() - 0.5) * 2, c[1] + (r() - 0.5) * 5, r() * 0.4, 1, 'village'));
        list.push(...ringOf(c, R * 1.1, clamp(Math.round(R / 3), 4, 6), r() * TAU, (x, z) => slot('bamboo', x + (r() - 0.5) * 2, z + (r() - 0.5) * 2, r() * TAU, 0.9 + r() * 0.3, 'bamboo')));
        return list;
      };
      place(gen(bestCentre(at, gen)));
    } else if (f.type === 'forest') {
      const a = f.points?.[0] ?? at;
      const b = f.points && f.points.length > 1 ? f.points[f.points.length - 1]! : undefined;
      if (!a) return;
      const len = b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
      const n = b ? clamp(Math.round(len / 2.4), 10, 84) : 26;
      const list: PropSlot[] = [];
      for (let k = 0; k < n; k++) {
        const t = b ? rand() : 0;
        const x = b ? a[0] + (b[0] - a[0]) * t : a[0] + (rand() - 0.5) * (f.size ?? 20);
        const z = b ? a[1] + (b[1] - a[1]) * t : a[1] + (rand() - 0.5) * (f.size ?? 20);
        const nx = b ? -(b[1] - a[1]) / len : 0;
        const nz = b ? (b[0] - a[0]) / len : 0;
        const side = (rand() - 0.5) * 16;
        const roll = rand();
        let model: ModelKind = TREES[0]!;
        let group = 'flora';
        if (kit === 'ww2') model = roll < 0.85 ? 'pine' : 'rock';
        else if (roll < 0.22) [model, group] = ['bamboo', 'bamboo'];
        else if (roll < 0.34 && riverLand) model = 'palm';
        list.push(slot(model, x + nx * side, z + nz * side, rand() * TAU, 0.8 + rand() * 0.5, group));
      }
      place(list);
    } else if (f.type === 'marsh' && at) {
      const R = (f.size ?? 10) * 0.6;
      place(Array.from({ length: 10 }, () => slot('reed', at[0] + (rand() - 0.5) * 2 * R, at[1] + (rand() - 0.5) * 2 * R, rand() * TAU, 0.8 + rand() * 0.5, 'flora')));
    } else if (f.type === 'stakes' && f.points && f.points.length >= 2) {
      const a = f.points[0]!;
      const b = f.points[f.points.length - 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const n = clamp(Math.round(len / 3), 3, 14);
      const half = (f.size ?? 6) * 0.45;
      const list: PropSlot[] = [];
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        for (const row of [-1, 0, 1]) {
          const off = row * half + ((k + row) % 2 ? 0.9 : -0.9);
          list.push(slot('stake', a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / len) * off, a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / len) * off, (rand() - 0.5) * 0.6, 1, 'stakes'));
        }
      }
      place(list.slice(0, 44));
      place(Array.from({ length: 5 }, (_, k) => slot('reed', a[0] + (b[0] - a[0]) * (k / 4) + (rand() - 0.5) * 6, a[1] + (b[1] - a[1]) * (k / 4) + (rand() - 0.5) * 6, rand() * TAU, 1, 'stakes')));
    } else if (f.type === 'hill' && at) {
      const size = f.size ?? 18;
      const list: PropSlot[] = [];
      for (let k = 0; k < clamp(Math.round(size / 2), 4, 10); k++) {
        const ang = rand() * TAU;
        const d = size * (0.2 + rand() * 0.85);
        const model: ModelKind = k < 2 || (kit === 'ww2' && k < 3) ? 'rock' : TREES[0]!;
        list.push(slot(model, at[0] + Math.cos(ang) * d, at[1] + Math.sin(ang) * d, rand() * TAU, model === 'rock' ? 0.8 + rand() * 0.6 : 0.8 + rand() * 0.4, 'flora'));
      }
      place(list);
    } else if (f.type === 'airfield' && at && kit !== 'premodern') {
      const near = nearestRiver(at, rivers);
      const along = near && near.d < 30 ? Math.atan2(-near.n[0], near.n[1]) : 0; // parallel to the river
      const dir: Pt = [Math.cos(along), Math.sin(along)];
      for (const off of [0, 8, -8, 16, -16, 24, -24]) {
        const p = slot('airstrip', at[0] + dir[1] * off, at[1] - dir[0] * off, along, clamp((f.size ?? 20) / 20, 0.6, 2), 'fort');
        if (valid(p)) { props.push(p); break; }
      }
    }
  });

  // reeds on river banks
  if (rivers.length && props.length < PROP_CAP) {
    const rand = seeded(`${id}|banks`);
    const list: PropSlot[] = [];
    for (const r of rivers) {
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i]!;
        const b = r.pts[i + 1]!;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        for (let k = 0; k < Math.min(3, Math.floor(len / 18)); k++) {
          const t = rand();
          const side = (rand() < 0.5 ? -1 : 1) * (r.half + 0.5 + rand());
          list.push(slot('reed', a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / len) * side, a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / len) * side, rand() * TAU, 0.8 + rand() * 0.5, 'flora'));
        }
      }
    }
    place(list.slice(0, 18));
  }

  // city blocks around the centre of an urban table
  if (scene.terrain === 'urban' && (kit === 'vietnam' || kit === 'ww2')) {
    const rand = seeded(`${id}|blocks`);
    const c = scene.features.find((f) => f.type === 'fort')?.at ?? [0, 0];
    for (let tries = 0; tries < 400 && props.filter((p) => p.model === 'townHouse').length < 18; tries++) {
      const ang = rand() * TAU;
      const d = 8 + rand() * 48;
      const x = c[0] + Math.cos(ang) * d * 1.3;
      const z = c[1] + Math.sin(ang) * d;
      if (!props.some((p) => Math.hypot(p.x - x, p.z - z) < 8) && clear(x, z, 'townHouse', 'fort') && !roads.some((r) => polyDist(x, z, r) < 3.5)) props.push(slot('townHouse', x, z, Math.round(rand() * 4) * (Math.PI / 2), 0.9 + rand() * 0.25, 'fort'));
    }
  }

  // Flora that makes sense: woods on slopes and high ground, in groves (not evenly), sparse on paddy, none inside
  // forts, camps and villages (their own props are placed above), reeds and palms by the water.
  const rand = seeded(`${id}|flora`);
  const relief = makeTerrain(scene);
  let peak = 6;
  for (let x = -114; x <= 114; x += 6) for (let z = -87; z <= 87; z += 6) peak = Math.max(peak, relief(x, z));
  const keepOut = scene.features.flatMap((f) => {
    const c = f.at ?? (f.points?.length ? ([f.points.reduce((t, q) => t + q[0], 0) / f.points.length, f.points.reduce((t, q) => t + q[1], 0) / f.points.length] as Pt) : undefined);
    return c && (f.type === 'fort' || f.type === 'camp' || f.type === 'village' || f.type === 'airfield') ? [{ c, r: (f.size ?? 14) * 0.62 }] : [];
  });
  const woods = scene.features.flatMap((f) => (f.type === 'forest' && f.points?.length ? [f.points as Pt[]] : []));
  const smooth01 = (a: number, b: number, x: number) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const upland = (x: number, z: number) => smooth01(0.1, 0.5, relief(x, z) / peak);
  const steepness = (x: number, z: number) => smooth01(0.08, 0.45, Math.hypot(relief(x + 1.5, z) - relief(x - 1.5, z), relief(x, z + 1.5) - relief(x, z - 1.5)) / 3);
  const grove = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.083 + 1.3) * Math.cos(z * 0.107 - 0.4) + 0.22 * Math.sin((x + z) * 0.19);
  const woodland = (x: number, z: number) => {
    if (keepOut.some((k) => Math.hypot(x - k.c[0], z - k.c[1]) < k.r)) return 0;
    const high = upland(x, z), steep = steepness(x, z);
    const paddy = scene.terrain === 'urban' ? 0.12 : 0.05;
    const inWood = woods.some((w) => polyDist(x, z, w) < 9) ? 0.5 : 0;
    const d = paddy + 0.78 * high + 0.25 * steep + inWood;
    return clamp(d * (0.25 + 0.95 * clamp(grove(x, z), 0, 1)), 0, 1);
  };
  const wetLand = (x: number, z: number) => rivers.some((r) => polyDist(x, z, r.pts) < r.half + 14);
  const budget = Math.min(scene.terrain === 'urban' ? 30 : 96, PROP_CAP - props.length);
  const mix = (roll: number, x: number, z: number): [ModelKind, string] => {
    const high = upland(x, z), steep = steepness(x, z);
    if (kit === 'ww2') return roll < 0.65 - 0.25 * steep ? ['pine', 'flora'] : ['rock', 'flora'];
    if (steep > 0.55 && roll < 0.3) return ['rock', 'flora'];
    if (wetLand(x, z) && high < 0.2) return roll < 0.45 ? ['palm', 'flora'] : roll < 0.8 ? ['bamboo', 'bamboo'] : ['broadleaf', 'flora'];
    if (high > 0.35) return roll < 0.7 ? ['broadleaf', 'flora'] : roll < 0.88 ? ['bamboo', 'bamboo'] : ['rock', 'flora'];
    if (roll < 0.55) return ['broadleaf', 'flora'];
    if (roll < 0.8) return ['bamboo', 'bamboo'];
    return [riverLand || scene.terrain === 'urban' ? 'palm' : 'broadleaf', 'flora'];
  };
  let added = 0;
  for (let tries = 0; tries < 9000 && added < budget; tries++) {
    const x = (rand() * 2 - 1) * X_MAX;
    const z = (rand() * 2 - 1) * Z_MAX;
    const edge = Math.max(Math.abs(x) / X_MAX, Math.abs(z) / Z_MAX);
    if (rand() > woodland(x, z) + 0.06 * Math.pow(edge, 3)) continue;
    const [model, group] = mix(rand(), x, z);
    const p = slot(model, x, z, rand() * TAU, 0.8 + rand() * 0.5, group);
    if (valid(p) && spaced(p.x, p.z, p.model) && !props.some((q) => !isTree(q.model) && Math.hypot(q.x - p.x, q.z - p.z) < 3)) {
      props.push(p);
      added++;
    }
  }

  // CS-05: grass tufts over open ground (not on routes, in water, or under a building), so the table reads as a
  // field. Only the premodern and Vietnam kits: a WW2 or Indochina table is a battlefield, not a meadow.
  if ((kit === 'premodern' || kit === 'vietnam') && props.length < PROP_CAP) {
    const grassRand = seeded(`${id}|grass`);
    const room = Math.min(120, PROP_CAP - props.length);
    let tufts = 0;
    for (let tries = 0; tries < 3000 && tufts < room; tries++) {
      const x = (grassRand() * 2 - 1) * X_MAX;
      const z = (grassRand() * 2 - 1) * Z_MAX;
      const p = slot('grass', x, z, grassRand() * TAU, 0.7 + grassRand() * 0.7, 'flora');
      // grass may sit near a tree, but never on a route, in a river, or under a building
      if (!clear(x, z, 'grass', 'flora')) continue;
      if (props.some((q) => !isTree(q.model) && Math.hypot(q.x - p.x, q.z - p.z) < 2.2)) continue;
      props.push(p);
      tufts++;
    }
  }
  return { props: props.slice(0, PROP_CAP), sites };
}

/** Everything the renderer places for a lesson: era kit, props, and units. Same lesson, same plan. */
export function buildPlan(lesson: SceneLesson): ScenePlan {
  const kit = eraKit(lesson);
  const scene = lesson.simulation?.scene;
  if (!scene) return { kit, props: [], units: [], sites: {}, bridges: [] };
  const id = lesson.id ?? 'lesson';
  const { props, sites } = planProps(id, scene, kit);
  return { kit, props, units: planUnits(id, scene, kit, lessonYear(lesson), lesson.simulation?.unitCounts, props, sites), sites, bridges: bridgesOf(scene) };
}

// ---------------------------------------------------------------- bridges (CS-05)

/** A river a route crosses: the crossing point, the river's half-width and the unit normal of the bank there. */
export type Bridge = { x: number; z: number; half: number; nx: number; nz: number; route: number };

/** The unit normal of the river segment nearest to p, and the distance to it. */
function nearestOnRiver(p: Pt, river: { pts: Pt[]; half: number }) {
  let best: { d: number; q: Pt; n: Pt } | undefined;
  for (let i = 0; i + 1 < river.pts.length; i++) {
    const a = river.pts[i]!, b = river.pts[i + 1]!;
    const d = segDist(p[0], p[1], a[0], a[1], b[0], b[1]);
    if (best && d >= best.d) continue;
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
    const u = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (len * len), 0, 1);
    best = { d, q: [a[0] + dx * u, a[1] + dz * u], n: [-dz / len, dx / len] };
  }
  return best;
}

/**
 * Where each route crosses a river (CS-05, rule 2): the point of the route nearest the river centre, kept when it
 * is inside the channel. A route that runs along a river without crossing it (its nearest point stays on the
 * bank) gets no bridge, so troops on the bank are not lifted onto a deck.
 */
export function bridgesOf(scene: Scene): Bridge[] {
  const rivers = riversOf(scene);
  const out: Bridge[] = [];
  scene.routes.forEach((route, ri) => {
    const pts = smoothPoly(route.points as Pt[], 3);
    let best: { d: number; p: Pt; river: { pts: Pt[]; half: number }; n: Pt } | undefined;
    for (const river of rivers) {
      for (const p of pts) {
        const near = nearestOnRiver(p, river);
        if (near && (!best || near.d < best.d)) best = { d: near.d, p, river, n: near.n };
      }
    }
    if (!best || best.d >= best.river.half * 0.85) return;
    // Several routes often cross the same river at the same ford: one deck there, not a pile of them.
    if (out.some((b) => Math.hypot(b.x - best!.p[0], b.z - best!.p[1]) < 10)) return;
    out.push({ x: best.p[0], z: best.p[1], half: best.river.half, nx: best.n[0], nz: best.n[1], route: ri });
  });
  return out;
}

/** The deck height of a bridge: a little above the water surface (the terrain is carved to <= 0 in a river). */
export const BRIDGE_DECK = 0.55;
