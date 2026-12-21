// Paints the battlefield map, routes and bump on canvas (no three.js, no text). Also used for thumbnails.
import type { Point, Scene } from '../lib/lesson-schema';
import { makeTerrain } from './terrain';

export const TABLE = { width: 240, depth: 186, canvasWidth: 2048, canvasHeight: 2048 };
export type SpriteKind = 'soldier' | 'elephant' | 'cannon' | 'boat' | 'tank' | 'banner';
export type Palette = ReturnType<typeof palette>;

export function palette() {
  const styles = typeof document === 'undefined'
    ? null
    : document.defaultView?.getComputedStyle(document.documentElement);
  const read = (key: string, fallback: string) => styles?.getPropertyValue(key).trim() || fallback;
  const scene = (key: string, fallback: string) => read(`--scene-${key}`, fallback);
  const defaults = {
    wood: '#916043', woodDark: '#50332c', bronze: '#c29a55', steel: '#73858a',
    skin: '#cb9875', cloth: '#ad9872', thatch: '#b59a60', tile: '#995641',
    brick: '#a36650', plaster: '#eadbc3', stone: '#92998c', earth: '#906c47',
    canvas: '#e4d5b4', leaf: '#63894f', leafDark: '#3e654d', leafLight: '#98b76d',
    hide: '#7e796b', ivory: '#f6eedb', black: '#343638', fire: '#ed9751'
  };
  const tones: Record<string, string> = {};
  for (const [key, value] of Object.entries(defaults)) tones[key] = scene(key, value);

  const silk = read('--silk-ivory', '#efe5cd');
  const light = read('--silk-light', '#f6eedb');
  const mist = read('--mist', '#d9d3c1');
  const ink = read('--ink', '#2b2926');
  const sepia = read('--sepia', '#6e5a44');
  const ochre = read('--ochre', '#b79b5e');
  const green = read('--deep-green', '#4f6355');
  const indigo = read('--muted-indigo', '#3e5c76');
  const red = read('--vermilion', '#9E2A22');
  const waterGrey = read('--water-grey-blue', '#9db0b3');
  const water = scene('water', '#77aaac');
  const land = scene('land', '#b7bd91');
  const landDry = scene('land-dry', '#ceb479');
  const rice = scene('paddy', '#98b36c');
  const bank = scene('bank', '#efdcac');
  const rock = scene('rock', '#949f91');

  return {
    silk, light, mist, ink, sepia, ochre, green, indigo, red, tones, waterGrey,
    water, land, landDry, rice, bank, rock,
    table: scene('table', '#714537'), frame: scene('frame', '#905d42'),
    backdrop: scene('backdrop', '#70463a'), backdropDeep: scene('backdrop-deep', '#291e20'),
    skyTop: scene('sky-top', '#aac8cf'), skyLow: scene('sky-low', '#f4ead4'),
    waterDeep: scene('water-deep', '#538689'), scorch: scene('scorch', '#897568'),
    snow: scene('snow', '#f3f1e6'),
    dawnTint: scene('dawn-tint', '#ffb98a'), nightTint: scene('night-tint', '#7f98d4'),
    washes: [silk, land, landDry, rice], mountains: [rock, tones.leaf, tones.leafDark, green],
    waterGlint: light, paddy: [rice, tones.leafLight], track: tones.earth,
    skin: tones.skin, headwear: [tones.thatch, tones.cloth],
    sideA: [red, tones.tile, tones.brick], sideB: [indigo, tones.steel, tones.black],
    elephant: tones.hide, elephantLight: rock, shellHighlight: tones.ivory,
    roof: tones.tile, structure: tones.wood
  };
}

export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

type Feature = Scene['features'][number];
type Sides = { a: string; b: string };
type Ctx = CanvasRenderingContext2D;
type Station = { x: number; z: number; s: number; nx: number; nz: number };

const W = TABLE.width;
const D = TABLE.depth;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const range = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function sampleLine(points: readonly Point[], step = 1.4): Station[] {
  if (!points.length) return [];
  let [x, z] = points[0];
  let s = 0;
  const nodes: Station[] = [{ x, z, s, nx: 0, nz: 1 }];
  for (let i = 1; i < points.length; i++) {
    const [ex, ez] = points[i];
    const dx = ex - x, dz = ez - z;
    const length = Math.hypot(dx, dz);
    if (length < 0.0001) continue;
    const n = Math.ceil(length / Math.max(0.25, step));
    for (let j = 1; j <= n; j++) {
      const t = j / n;
      nodes.push({ x: x + dx * t, z: z + dz * t, s: s + length * t, nx: 0, nz: 1 });
    }
    x = ex;
    z = ez;
    s += length;
  }
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i], a = nodes[Math.max(0, i - 1)], b = nodes[Math.min(nodes.length - 1, i + 1)];
    let dx = b.x - a.x, dz = b.z - a.z;
    if (Math.hypot(dx, dz) < 0.0001) {
      dx = p.x - a.x;
      dz = p.z - a.z;
    }
    const length = Math.hypot(dx, dz) || 1;
    p.nx = -dz / length;
    p.nz = dx / length;
  }
  return nodes;
}

export function riverWidth(f: Feature) {
  return Math.max(1.2, f.size ?? 8);
}

// Both renderers use the same arrow profile, measured in world units.
export const ARROW = {
  tail: 0.55, shaft: 1.3, head: 4.1, length: 7, edge: 0.19,
  guide: 0.48, guideEdge: 0.14, dash: 2.65, gap: 1.75
};

export function lineSection(nodes: readonly Station[], start: number, end: number): Station[] {
  if (nodes.length < 2 || end <= start) return [];
  function firstAt(s: number) {
    let lo = 1, hi = nodes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (nodes[mid].s < s) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  function at(i: number, s: number): Station {
    const a = nodes[i - 1], b = nodes[i];
    if (s <= a.s) return a;
    if (s >= b.s) return b;
    const t = (s - a.s) / (b.s - a.s);
    const nx = mix(a.nx, b.nx, t), nz = mix(a.nz, b.nz, t);
    const length = Math.hypot(nx, nz);
    return {
      x: mix(a.x, b.x, t), z: mix(a.z, b.z, t), s,
      nx: length > 0.001 ? nx / length : b.nx,
      nz: length > 0.001 ? nz / length : b.nz
    };
  }
  const i = firstAt(start), j = firstAt(end);
  const result = [at(i, start)];
  for (let k = i; k < j; k++) {
    if (nodes[k].s > start) result.push(nodes[k]);
  }
  result.push(at(j, end));
  return result;
}

function surface(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function world(g: Ctx, w: number, h: number) {
  g.transform(w / W, 0, 0, h / D, w / 2, h / 2);
  g.lineCap = 'round';
  g.lineJoin = 'round';
}

function path(g: Ctx, points: readonly Point[]) {
  g.beginPath();
  if (!points.length) return;
  g.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) g.lineTo(...points[i]);
}

function stroke(g: Ctx, color: string, width: number, alpha = 1) {
  g.globalAlpha = alpha;
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
  g.globalAlpha = 1;
}

function area(f: Feature) {
  const r = Math.max(0.6, f.size ?? 6);
  if (f.points?.length) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const [x, z] of f.points) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, z);
      bottom = Math.max(bottom, z);
    }
    return {
      x: (left + right) / 2, z: (top + bottom) / 2,
      rx: Math.max(r, (right - left) / 2), rz: Math.max(r * 0.72, (bottom - top) / 2)
    };
  }
  const [x, z] = f.at ?? [0, 0];
  return { x, z, rx: r, rz: r * 0.72 };
}

function wash(g: Ctx, x: number, z: number, rx: number, rz: number, color: string, alpha: number) {
  g.save();
  g.translate(x, z);
  g.scale(rx, rz);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  grad.addColorStop(0, color);
  grad.addColorStop(0.38, color);
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.globalAlpha = alpha;
  g.fillStyle = grad;
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

function noiseLayer(rand: () => number, cols: number, rows: number) {
  const stride = cols + 1;
  const grid = Float32Array.from({ length: stride * (rows + 1) }, rand);
  return (u: number, v: number) => {
    const x = u * cols, y = v * rows;
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const tx = fx * fx * (3 - 2 * fx), ty = fy * fy * (3 - 2 * fy);
    const k = iy * stride + ix;
    return mix(mix(grid[k], grid[k + 1], tx), mix(grid[k + stride], grid[k + stride + 1], tx), ty);
  };
}

export type MapDetail = 'full' | 'low' | 'thumb';
export type MapOptions = { detail?: MapDetail; height?: (x: number, z: number) => number };
const GROUND_RES: Record<MapDetail, number> = { full: 1024, low: 640, thumb: 320 };
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** RGB triples of CSS colours, decoded once through a canvas. */
function rgbOf(colors: readonly string[]): number[][] {
  const strip = surface(colors.length, 1);
  const g = strip.getContext('2d', { willReadFrequently: true })!;
  colors.forEach((color, i) => {
    g.fillStyle = color;
    g.fillRect(i, 0, 1, 1);
  });
  const data = g.getImageData(0, 0, colors.length, 1).data;
  return colors.map((_, i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
}

/**
 * The ground of the sand table, painted from the lesson's own height field: an elevation colour ramp (paddy green
 * lowland -> olive foothills -> dark forested mountain -> brown/grey rock), a baked hillshade, a canopy mottle on the
 * forested slopes and thin topographic contours (every fifth one darker), like a military relief model.
 * The light comes from the north-west (x < 0, z < 0 on the table), tilted towards the 3D key light so both agree.
 */
function reliefGround(scene: Scene, kit: string, c: Palette, rand: () => number, detail: MapDetail, heightFn?: (x: number, z: number) => number) {
  const res = GROUND_RES[detail];
  const height = heightFn ?? makeTerrain(scene);
  const urban = scene.terrain === 'urban', snowy = kit === 'ww2';
  // height grid at half resolution, bilinear in the pixel loop
  const gn = res / 2;
  const grid = new Float32Array((gn + 1) * (gn + 1));
  let peak = 0;
  for (let j = 0; j <= gn; j++) {
    const z = (j / gn - 0.5) * D;
    for (let i = 0; i <= gn; i++) {
      const h = height((i / gn - 0.5) * W, z);
      grid[j * (gn + 1) + i] = h;
      if (h > peak) peak = h;
    }
  }
  const stride = gn + 1;
  const at = (fx: number, fy: number) => {
    const x = clamp(fx) * gn, y = clamp(fy) * gn;
    const ix = Math.min(gn - 1, Math.floor(x)), iy = Math.min(gn - 1, Math.floor(y));
    const tx = x - ix, ty = y - iy, k = iy * stride + ix;
    return mix(mix(grid[k], grid[k + 1], tx), mix(grid[k + stride], grid[k + stride + 1], tx), ty);
  };
  const relief = Math.max(peak, 10);
  // ramp stops (scalar s in 0..1): lowland paddy, land, olive, leaf, forest, brown, rock
  const ramp = (urban
    ? [c.silk, c.mist, c.tones.plaster, c.tones.stone, c.tones.stone, c.tones.earth, c.rock]
    : snowy
      ? [c.landDry, c.land, c.landDry, c.tones.earth, c.tones.leafDark, c.tones.earth, c.rock]
      : [c.rice, c.land, mixHex(c.land, c.tones.leaf, 0.55), c.tones.leaf, c.tones.leafDark, mixHex(c.tones.leafDark, c.tones.earth, 0.55), c.rock]
  );
  const rgb = rgbOf([...ramp, c.landDry, c.tones.earth, c.tones.woodDark, c.rock]);
  const stops = [0, 0.14, 0.3, 0.46, 0.64, 0.82, 1];
  const dry = rgb[7], soil = rgb[8], ink = rgb[9], crag = rgb[10];
  const image = new ImageData(res, res);
  const broad = noiseLayer(rand, 5, 4), mid = noiseLayer(rand, 21, 17), fine = noiseLayer(rand, Math.round(res / 5), Math.round(res / 5));
  const patch = noiseLayer(rand, 9, 7), grain = noiseLayer(rand, Math.round(res / 3), Math.round(res / 3));
  // light from the west-north-west, high: unit vector towards the light
  const lx = -0.62, lz = -0.38, ly = 0.68;
  const exaggerate = range(16 / Math.max(peak, 3), 1.1, 3.0);
  const unitX = W / res, unitZ = D / res;
  const flatLight = ly;
  const iv = range(peak / 9, 0.5, 2.4);
  const contours = !urban && peak >= 1.4 && detail !== 'thumb';
  const lineA = mixRgb(ink, soil, 0.35);
  for (let py = 0; py < res; py++) {
    const v = (py + 0.5) / res;
    for (let px = 0; px < res; px++) {
      const u = (px + 0.5) / res;
      const h = at(u, v);
      const hx0 = at(u - 1 / res, v), hx1 = at(u + 1 / res, v), hz0 = at(u, v - 1 / res), hz1 = at(u, v + 1 / res);
      const gx = (hx1 - hx0) / (2 * unitX), gz = (hz1 - hz0) / (2 * unitZ); // world slope (rise per unit)
      const slope = Math.hypot(gx, gz);
      const n = broad(u, v) * 0.5 + mid(u, v) * 0.34 + fine(u, v) * 0.16;
      // elevation scalar: absolute in the lowlands, relative to the table's peak above
      const s = h < 5 ? (Math.max(h, 0) / 5) * 0.3 : 0.3 + 0.7 * clamp((h - 5) / Math.max(5, relief - 5));
      let si = 0;
      while (si < stops.length - 2 && s > stops[si + 1]) si++;
      const t = clamp((s - stops[si]) / (stops[si + 1] - stops[si]));
      const a = rgb[si], b = rgb[si + 1];
      let r = mix(a[0], b[0], t), gr = mix(a[1], b[1], t), bl = mix(a[2], b[2], t);
      // dry patches in the lowland, exposed rock on steep ground
      const dryness = (1 - smoothstep(0.1, 0.34, s)) * smoothstep(0.5, 0.78, patch(u, v)) * 0.55;
      r = mix(r, dry[0], dryness); gr = mix(gr, dry[1], dryness); bl = mix(bl, dry[2], dryness);
      const cliff = smoothstep(0.45, 1.1, slope) * smoothstep(0.25, 0.5, s);
      r = mix(r, crag[0], cliff * 0.6); gr = mix(gr, crag[1], cliff * 0.6); bl = mix(bl, crag[2], cliff * 0.6);
      // canopy mottle on forested ground, soft grain elsewhere
      const forested = smoothstep(0.34, 0.56, s) * (1 - smoothstep(0.74, 0.92, s));
      const mottle = 1 + (grain(u, v) - 0.5) * (0.22 * forested + 0.07) + (n - 0.5) * 0.14;
      // baked hillshade
      const nl = Math.hypot(gx * exaggerate, 1, gz * exaggerate);
      const lit = (-gx * exaggerate * lx + ly - gz * exaggerate * lz) / nl;
      const shade = 0.98 + range((lit - flatLight) * 0.95, -0.34, 0.3);
      let k = mottle * shade;
      r *= k; gr *= k; bl *= k;
      if (contours && h > 0.15) {
        const val = h / iv, f = Math.abs(val - Math.round(val)) * iv; // height distance to the nearest line
        const per = Math.max(0.0015, slope * Math.max(unitX, unitZ)); // height change per pixel
        const idx = Math.round(val), major = idx % 5 === 0;
        const w = major ? 1.15 : 0.75; // half width in pixels
        const cover = (1 - smoothstep(w - 0.45, w + 0.55, f / per)) * smoothstep(0.003, 0.02, per) * smoothstep(0.15, 0.6, h);
        const alpha = cover * (major ? 0.58 : 0.32);
        r = mix(r, lineA[0], alpha); gr = mix(gr, lineA[1], alpha); bl = mix(bl, lineA[2], alpha);
      }
      const o = (py * res + px) * 4;
      image.data[o] = r; image.data[o + 1] = gr; image.data[o + 2] = bl; image.data[o + 3] = 255;
    }
  }
  const out = surface(res, res);
  out.getContext('2d')!.putImageData(image, 0, 0);
  return { canvas: out, height, peak };
}

function mixRgb(a: number[], b: number[], t: number) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

/** Mixes two CSS hex colours (the palette gives hex strings; anything else falls back to `a`). */
function mixHex(a: string, b: string, t: number): string {
  const parse = (hex: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
  };
  const x = parse(a), y = parse(b);
  if (!x || !y) return a;
  return `rgb(${Math.round(mix(x[0], y[0], t))},${Math.round(mix(x[1], y[1], t))},${Math.round(mix(x[2], y[2], t))})`;
}

function parcels(g: Ctx, scene: Scene, kit: string, c: Palette, rand: () => number, height: (x: number, z: number) => number) {
  if (scene.terrain === 'urban') {
    parcelsUrban(g, c, rand);
    return;
  }
  if (kit === 'ww2' || scene.terrain === 'mountain-pass') return;
  // paddy patchwork with dikes, only on flat lowland: off hills, forests, camps, forts and villages
  const keepOut = scene.features.filter((f) => ['forest', 'hill', 'fort', 'camp', 'village', 'airfield', 'marsh'].includes(f.type));
  const areas = keepOut.map((f) => ({ ...area(f), hill: f.type === 'hill' }));
  const fills = [c.rice, c.tones.leafLight, c.landDry, c.tones.thatch, c.rice];
  g.save();
  g.rotate(-0.09);
  g.transform(1, 0, 0.11, 1, 0, 0);
  for (let z = -D * 0.82; z < D * 0.82;) {
    const depth = 3.4 + rand() * 5.2;
    for (let x = -W * 0.8 + rand() * 4; x < W * 0.8;) {
      const width = 5 + rand() * 11;
      // the rotated grid is mapped back to the table to read the ground under the parcel's centre
      const cx = x + width / 2, cz = z + depth / 2;
      const sx = cx + 0.11 * cz, wx = sx * Math.cos(-0.09) - cz * Math.sin(-0.09), wz = sx * Math.sin(-0.09) + cz * Math.cos(-0.09);
      x += width;
      if (Math.abs(wx) > W / 2 || Math.abs(wz) > D / 2) continue;
      const h = height(wx, wz);
      const slope = Math.hypot(height(wx + 1.5, wz) - height(wx - 1.5, wz), height(wx, wz + 1.5) - height(wx, wz - 1.5)) / 3;
      let mask = (1 - smoothstep(2.2, 4.6, h)) * (1 - smoothstep(0.18, 0.5, slope)) * smoothstep(0.15, 0.6, h);
      for (const f of areas) {
        const d = Math.hypot((wx - f.x) / (f.rx * 1.25), (wz - f.z) / (f.rz * 1.25));
        mask = Math.min(mask, smoothstep(0.7, 1.1, d));
      }
      if (mask < 0.05) continue;
      const dw = width - 0.2, dd = depth - 0.2;
      g.globalAlpha = mask * (0.5 + rand() * 0.28);
      g.fillStyle = fills[Math.floor(rand() * fills.length)];
      g.fillRect(cx - width / 2, cz - depth / 2, dw, dd);
      // a thin lit dike on two sides, a dark one on the others, so each field reads as a raised bed
      g.lineWidth = 0.16;
      g.globalAlpha = mask * 0.5;
      g.strokeStyle = c.bank;
      g.beginPath();
      g.moveTo(cx - width / 2, cz + depth / 2 - 0.1); g.lineTo(cx - width / 2, cz - depth / 2); g.lineTo(cx + width / 2 - 0.2, cz - depth / 2);
      g.stroke();
      g.strokeStyle = c.tones.leafDark;
      g.globalAlpha = mask * 0.32;
      g.beginPath();
      g.moveTo(cx + width / 2 - 0.2, cz - depth / 2); g.lineTo(cx + width / 2 - 0.2, cz + depth / 2 - 0.1); g.lineTo(cx - width / 2, cz + depth / 2 - 0.1);
      g.stroke();
    }
    z += depth;
  }
  g.restore();
  g.globalAlpha = 1;
}

function parcelsUrban(g: Ctx, c: Palette, rand: () => number) {
  const fills = [c.tones.plaster, c.tones.stone, c.tones.brick, c.landDry];
  g.save();
  g.rotate(-0.19);
  g.fillStyle = c.light;
  g.globalAlpha = 0.72;
  g.fillRect(-W, -D, W * 2, D * 2);
  for (let z = -D * 0.72; z < D * 0.72;) {
    const depth = 5 + rand() * 5;
    for (let x = -W * 0.68 + rand() * 4; x < W * 0.68;) {
      const width = 6 + rand() * 8;
      g.globalAlpha = 0.42 + rand() * 0.16;
      g.fillStyle = fills[Math.floor(rand() * fills.length)];
      g.fillRect(x, z, width - 0.43, depth - 0.43);
      x += width;
    }
    z += depth;
  }
  g.restore();
  g.globalAlpha = 1;
}

function paintFeature(g: Ctx, f: Feature, c: Palette, kit: string, coast: boolean, camp: boolean, rand: () => number) {
  const points = f.points ?? [];
  if (f.type === 'river' || f.type === 'road') {
    if (points.length < 2) return;
    path(g, points);
    if (f.type === 'river') {
      const w = riverWidth(f);
      stroke(g, c.bank, w + (coast ? 7.5 : 5.4), 0.28); // wide soft sand
      stroke(g, c.bank, w + (coast ? 4.6 : 2.9), 0.55);
      stroke(g, c.bank, w + (coast ? 3.6 : 1.65));
      stroke(g, c.water, w);
      stroke(g, c.waterDeep, w * 0.54, 0.27);
      return;
    }
    const w = Math.max(0.52, f.size ?? 1.4);
    stroke(g, c.bank, w + 0.44);
    stroke(g, c.track, w, 0.87);
    const first = points[0], last = points[points.length - 1];
    const closed = points.length > 2 && Math.hypot(last[0] - first[0], last[1] - first[1]) < 1;
    if (kit === 'ww2' && (closed || (camp && f.size !== undefined && f.size <= 1.5))) {
      g.beginPath();
      let next = 0;
      for (const p of sampleLine(points, 0.9)) {
        if (p.s < next) continue;
        g.moveTo(p.x - p.nz, p.z + p.nx);
        g.lineTo(p.x + p.nx * 1.2, p.z + p.nz * 1.2);
        g.lineTo(p.x + p.nz, p.z - p.nx);
        next = p.s + 3;
      }
      stroke(g, c.sepia, 0.36, 0.84);
    }
    return;
  }

  const { x, z, rx, rz } = area(f);
  const dot = (): Point => {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand());
    return [x + rx * r * Math.cos(a), z + rz * r * Math.sin(a)];
  };
  if (f.type === 'hill') {
    wash(g, x, z, rx * 1.24, rz * 1.24, c.tones.leafDark, 0.16);
    wash(g, x - rx * 0.16, z + rz * 0.09, rx * 0.88, rz * 0.72, c.tones.leaf, 0.10);
    return;
  }
  if (f.type === 'forest' || f.type === 'marsh') {
    const forest = f.type === 'forest';
    wash(g, x, z, rx * 1.17, rz * 1.17, forest ? c.tones.leafDark : c.waterGrey, forest ? 0.75 : 0.58);
    g.globalAlpha = forest ? 0.35 : 0.31;
    for (let i = 0; i < Math.min(52, rx * 2 + 5); i++) {
      const [px, pz] = dot();
      g.fillStyle = forest ? (i % 4 ? c.tones.leafDark : c.tones.leaf) : c.waterDeep;
      g.beginPath();
      g.ellipse(px, pz, forest ? 0.8 + rand() : 0.5 + rand(), forest ? 0.62 + rand() * 0.4 : 0.13,
        forest ? -0.32 : 0, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    return;
  }
  if (f.type === 'stakes') {
    const line = sampleLine(points, 1);
    const count = Math.min(60, Math.max(7, Math.ceil(line.length / 2) || Math.ceil(rx * 2)));
    g.beginPath();
    for (let i = 0; i < count; i++) {
      const p = line[Math.floor(i * line.length / count)];
      const [px, pz] = p ? [p.x + (rand() - 0.5) * 2, p.z + (rand() - 0.5) * 2] : dot();
      g.moveTo(px - 0.25, pz + 0.46);
      g.lineTo(px + 0.26, pz - 0.48);
    }
    stroke(g, c.tones.woodDark, 0.34);
    return;
  }
  if (f.type === 'airfield') {
    const a = points[0], b = points[points.length - 1];
    g.save();
    g.translate(x, z);
    g.rotate(a && b ? Math.atan2(b[1] - a[1], b[0] - a[0]) : -0.18);
    const half = a && b ? Math.max(3, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2) : rx;
    g.fillStyle = c.bank;
    g.fillRect(-half, -1.65, half * 2, 3.3);
    g.fillStyle = c.tones.stone;
    g.fillRect(-half, -1.22, half * 2, 2.44);
    g.restore();
    return;
  }
  if (f.type === 'fort' || f.type === 'camp' || f.type === 'village') {
    const tint = f.type === 'fort' ? c.track : f.type === 'camp' ? c.tones.canvas : c.bank;
    wash(g, x, z, rx * 1.07, rz * 1.07, tint, f.type === 'fort' ? 0.20 : 0.31);
  }
}

export function paintMap(canvas: HTMLCanvasElement, scene: Scene, colors: Palette = palette(), seed = 1789, options: MapOptions = {}): HTMLCanvasElement {
  canvas.width = TABLE.canvasWidth;
  canvas.height = TABLE.canvasHeight;
  const g = canvas.getContext('2d')!;
  const kit = (scene as Scene & { kit?: string }).kit ?? 'premodern';
  const rand = seededRandom(seed);
  const detail = options.detail ?? 'full';
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const base = reliefGround(scene, kit, colors, rand, detail, options.height);
  g.drawImage(base.canvas, 0, 0, canvas.width, canvas.height);
  g.save();
  world(g, canvas.width, canvas.height);
  parcels(g, scene, kit, colors, rand, base.height);
  if (kit === 'ww2') {
    for (let i = 0; i < 10; i++) {
      wash(g, (rand() - 0.5) * W, (rand() - 0.5) * D, 5 + rand() * 9, 2 + rand() * 4, colors.snow, 0.15);
    }
  }
  const camp = scene.features.some(f => f.type === 'camp');
  const layer = (f: Feature) => {
    switch (f.type) {
      case 'hill': case 'forest': case 'marsh': return 0;
      case 'river': return 1;
      case 'road': return 2;
      default: return 3;
    }
  };
  for (const f of [...scene.features].sort((a, b) => layer(a) - layer(b))) {
    paintFeature(g, f, colors, kit, scene.terrain === 'coast-river', camp, rand);
  }
  g.restore();
  return canvas;
}

export function routeReveal(route: Scene['routes'][number], time: number): number {
  if (route.to <= route.from) return time >= route.from ? 1 : 0;
  return clamp((time - route.from) / (route.to - route.from));
}

function ribbon(g: Ctx, nodes: readonly Station[], half: (s: number) => number, color: string) {
  if (nodes.length < 2) return;
  g.beginPath();
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i], w = half(p.s);
    const x = p.x + p.nx * w, z = p.z + p.nz * w;
    if (i === 0) g.moveTo(x, z);
    else g.lineTo(x, z);
  }
  for (let i = nodes.length - 1; i >= 0; i--) {
    const p = nodes[i], w = half(p.s);
    g.lineTo(p.x - p.nx * w, p.z - p.nz * w);
  }
  g.closePath();
  g.fillStyle = color;
  g.fill();
}

export function paintRoutes(context: Ctx, routes: Scene['routes'], factionColors: Sides, time: number) {
  const g = context, c = palette();
  g.save();
  world(g, TABLE.canvasWidth, TABLE.canvasHeight);
  for (const route of routes) {
    const nodes = sampleLine(route.points);
    if (nodes.length < 2) continue;
    const end = nodes[nodes.length - 1].s, tip = end * routeReveal(route, time);
    const color = factionColors[route.faction] || (route.faction === 'a' ? c.red : c.indigo);
    const remaining = lineSection(nodes, tip, end);
    if (remaining.length) {
      g.beginPath();
      g.moveTo(remaining[0].x, remaining[0].z);
      for (let i = 1; i < remaining.length; i++) g.lineTo(remaining[i].x, remaining[i].z);
      g.lineCap = 'butt';
      g.setLineDash([ARROW.dash, ARROW.gap]);
      g.lineDashOffset = tip;
      stroke(g, c.light, ARROW.guide * 2, 0.72);
      stroke(g, color, (ARROW.guide - ARROW.guideEdge) * 2, 0.60);
      g.setLineDash([]);
    }
    if (tip <= 0) continue;
    const head = Math.min(ARROW.length, tip), base = tip - head;
    if (base > 0) {
      const half = (s: number) => mix(ARROW.tail, ARROW.shaft, clamp(s / base));
      // Short opacity bands follow bends in the tail.
      const stops = [0, 0.045, 0.10, 0.17, 0.25, 1];
      for (let i = 1; i < stops.length; i++) {
        const part = lineSection(nodes, base * stops[i - 1], base * stops[i]);
        g.globalAlpha = [0.42, 0.57, 0.71, 0.86, 1][i - 1];
        ribbon(g, part, s => half(s) + ARROW.edge, c.light);
        ribbon(g, part, half, color);
      }
    }
    const halfHead = Math.min(ARROW.head, head * 0.78);
    const headWidth = (s: number) => halfHead * (tip - s) / head;
    g.globalAlpha = 1;
    ribbon(g, lineSection(nodes, base, tip), headWidth, c.light);
    const inset = Math.min(ARROW.edge, head * 0.12);
    ribbon(g, lineSection(nodes, base + inset, tip - inset),
      s => Math.max(0, headWidth(s) - inset), color);
  }
  g.restore();
}

export function paintThumbnail(canvas: HTMLCanvasElement, scene: Scene, factionColors: Sides) {
  paintMap(canvas, scene);
  paintRoutes(canvas.getContext('2d')!, scene.routes, factionColors, Infinity);
  return canvas;
}

export function paintTerrainBump(scene: Scene, seed = 1789): HTMLCanvasElement {
  const canvas = surface(384, 298), g = canvas.getContext('2d')!;
  const rand = seededRandom(seed), image = g.createImageData(canvas.width, canvas.height);
  for (let k = 0; k < image.data.length; k += 4) {
    image.data[k] = image.data[k + 1] = image.data[k + 2] = 126 + rand() * 5;
    image.data[k + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  g.save();
  world(g, canvas.width, canvas.height);
  for (const f of scene.features) {
    if (f.type === 'hill' || f.type === 'forest') {
      const { x, z, rx, rz } = area(f);
      wash(g, x, z, rx, rz, 'rgba(255,255,255,1)', f.type === 'hill' ? 0.48 : 0.15);
    }
  }
  for (const f of scene.features) {
    if (f.type !== 'river' || !f.points?.length) continue;
    path(g, f.points);
    stroke(g, 'rgba(0,0,0,1)', riverWidth(f), 0.19);
  }
  g.restore();
  return canvas;
}
