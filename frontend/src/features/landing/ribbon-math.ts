// Pure geometry of the landing "ribbon" hero: a strip of photo cards that sweeps
// through space while the page scrolls, then lands in a grid. No DOM, no WebGL.

export type Vec3 = [number, number, number];

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => t * t * (3 - 2 * t);
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
/** 0 before `a`, 1 after `b`, linear in between. */
export const span = (p: number, a: number, b: number) => clamp((p - a) / (b - a));

export const CARD_W = 2.1;
export const CARD_H = 1.32;
export const STEP = CARD_W + 0.03;
export const NX = 28;
export const NY = 3;
/** Depth of the grid plane in front of the camera. */
export const GZ = 8;
/** Scroll progress where the ribbon starts and where its last card leaves the rail. */
export const RIB_A = 0.14;
export const RIB_B = 0.63;
/** After this progress the cards sit in the grid and can be picked. */
export const GRID_READY = 0.86;

export type RibbonPath = { length: number; points: Vec3[]; tangents: Vec3[] };

const PH0 = -1.5;
const PH1 = Math.PI * 2 + 1.35;

function control(): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i <= 160; i++) {
    const t = i / 160, ph = mix(PH0, PH1, t), cs = Math.cos(ph), u = 2 * t - 1;
    // a shallow arc close to the camera, then long runs far behind it
    const depth = cs > 0 ? 7.6 + 16.4 * cs ** 0.9 : 7.6 + 2.2 * cs;
    const edge = 0.84 + 0.5 * span(0.14 - t, 0, 0.14) + 0.8 * span(t, 0.84, 1);
    pts.push([edge * Math.sin(ph) * depth * 0.561, 0.5 * Math.sign(u) * Math.abs(u) ** 1.4 * depth * 0.63, -depth]);
  }
  return pts;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Centripetal Catmull-Rom point between p1 and p2 (Barry-Goldman). */
function catmull(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, s: number): Vec3 {
  const knot = (a: Vec3, b: Vec3) => Math.max(1e-4, Math.sqrt(dist(a, b)));
  const t0 = 0, t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
  const t = mix(t1, t2, s);
  const lerp = (a: Vec3, b: Vec3, ta: number, tb: number): Vec3 => {
    const k = (t - ta) / (tb - ta);
    return [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
  };
  const a1 = lerp(p0, p1, t0, t1), a2 = lerp(p1, p2, t1, t2), a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2), b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

/** The ribbon's centre line, resampled at equal arc length. */
export function buildPath(samples = 1200): RibbonPath {
  const c = control();
  const n = c.length;
  // extrapolate the ends like an open curve
  const first = sub(c[0], sub(c[1], c[0]));
  const last = sub(c[n - 1], sub(c[n - 2], c[n - 1]));
  const at = (i: number) => (i < 0 ? first : i >= n ? last : c[i]);
  const dense: Vec3[] = [];
  const PER = 12;
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < PER; k++) dense.push(catmull(at(i - 1), at(i), at(i + 1), at(i + 2), k / PER));
  }
  dense.push(c[n - 1]);
  const cum = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + dist(dense[i], dense[i - 1]));
  const length = cum[cum.length - 1];
  const points: Vec3[] = [];
  let j = 0;
  for (let i = 0; i <= samples; i++) {
    const want = (i / samples) * length;
    while (j < dense.length - 2 && cum[j + 1] < want) j++;
    const k = (want - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    const a = dense[j], b = dense[j + 1];
    points.push([mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)]);
  }
  const tangents = points.map((_, i) => {
    const d = sub(points[Math.min(samples, i + 1)], points[Math.max(0, i - 1)]);
    const l = Math.hypot(...d) || 1;
    return [d[0] / l, d[1] / l, d[2] / l] as Vec3;
  });
  return { length, points, tangents };
}

/** Point and unit tangent at arc length `s` (clamped to the path). */
export function sampleAt(path: RibbonPath, s: number, op: Vec3, ot: Vec3) {
  const samples = path.points.length - 1;
  const f = clamp(s / path.length) * samples;
  const i = Math.min(samples - 1, Math.floor(f)), k = f - i;
  const a = path.points[i], b = path.points[i + 1], ta = path.tangents[i], tb = path.tangents[i + 1];
  for (let d = 0; d < 3; d++) { op[d] = mix(a[d], b[d], k); ot[d] = mix(ta[d], tb[d], k); }
  const l = Math.hypot(ot[0], ot[1], ot[2]) || 1;
  ot[0] /= l; ot[1] /= l; ot[2] /= l;
}

export type View = { width: number; height: number };

/** Vertical field of view (degrees) that keeps the ribbon's width on narrow screens. */
export function fovFor({ width, height }: View) {
  const aspect = width / height;
  return aspect < 16 / 9 ? (Math.atan(0.561 / aspect) * 360) / Math.PI : 35;
}

export function gridShape({ width, height }: View) {
  return width / height < 0.9 ? { cols: 2, rows: 3 } : { cols: 3, rows: 2 };
}

export type Slot = { x: number; y: number; w: number; h: number; vw: number; vh: number; c: number; r: number };

/** Where card `i` lands in the final grid, in world units on the plane z = -GZ. */
export function gridSlot(i: number, view: View): Slot {
  const { cols, rows } = gridShape(view);
  const tanH = Math.tan((fovFor(view) * Math.PI) / 360);
  const vh = 2 * GZ * tanH, vw = vh * (view.width / view.height);
  // leave room under the header and above the bottom bar
  const fit = cols === 3 ? 0.74 : 0.88;
  let gw = vw * fit, gap = gw * 0.017;
  let cw = (gw - gap * (cols - 1)) / cols, ch = cw / (CARD_W / CARD_H);
  const maxH = vh * (cols === 3 ? 0.66 : 0.62);
  let gh = ch * rows + gap * 1.6 * (rows - 1);
  if (gh > maxH) {
    const k = maxH / gh;
    gw *= k; gap *= k; cw *= k; ch *= k; gh = maxH;
  }
  const c = i % cols, r = Math.floor(i / cols);
  return { x: -gw / 2 + cw / 2 + c * (cw + gap), y: gh / 2 - ch / 2 - r * (ch + gap * 1.6), w: cw, h: ch, vw, vh, c, r };
}

/** Screen rectangle (CSS px) of a grid slot. */
export function slotRect(slot: Slot, view: View) {
  const left = (slot.x - slot.w / 2) / slot.vw + 0.5, top = 0.5 - (slot.y + slot.h / 2) / slot.vh;
  return { left: left * view.width, top: top * view.height, width: (slot.w / slot.vw) * view.width, height: (slot.h / slot.vh) * view.height };
}

/** Overall head position of the ribbon (arc length of card 0's centre). */
export function ribbonHead(p: number, path: RibbonPath, count: number) {
  return mix(0, path.length + count * STEP, span(p, RIB_A, RIB_B));
}

/** Progress at which card `i` leaves the rail and starts flying to its slot. */
export function landingStart(i: number, path: RibbonPath, count: number) {
  const end = path.length - CARD_W;
  return mix(RIB_A, RIB_B, (end + i * STEP) / (path.length + count * STEP));
}

export type CardState =
  | { kind: "hidden" }
  | { kind: "ribbon"; head: number }
  | { kind: "grid"; q: number };

/** What card `i` is doing at scroll progress `p`. */
export function cardState(i: number, p: number, path: RibbonPath, count: number, view: View): CardState {
  const head = ribbonHead(p, path, count);
  const s = head - i * STEP, end = path.length - CARD_W;
  if (s < end) return s > CARD_W ? { kind: "ribbon", head } : { kind: "hidden" };
  const { cols, rows } = gridShape(view);
  if (i >= cols * rows) return { kind: "hidden" };
  const st = landingStart(i, path, count);
  const q = easeOut(span(p, st, st + 0.13));
  return q > 0.001 ? { kind: "grid", q } : { kind: "hidden" };
}

/** Fill `out` with the card's (NX+1)*(NY+1) vertices while it rides the ribbon. */
export function poseRibbon(out: Float32Array, i: number, head: number, path: RibbonPath) {
  const centre = head - i * STEP;
  const op: Vec3 = [0, 0, 0], ot: Vec3 = [0, 0, 0];
  for (let ix = 0; ix <= NX; ix++) {
    sampleAt(path, centre + (ix / NX - 0.5) * CARD_W, op, ot);
    // keep the sheet upright: the world's up, minus its part along the tangent
    let ux = -ot[1] * ot[0], uy = 1 - ot[1] * ot[1], uz = -ot[1] * ot[2];
    const l = Math.hypot(ux, uy, uz) || 1;
    ux /= l; uy /= l; uz /= l;
    for (let iy = 0; iy <= NY; iy++) {
      const k = (iy * (NX + 1) + ix) * 3, lv = (0.5 - iy / NY) * CARD_H;
      out[k] = op[0] + ux * lv; out[k + 1] = op[1] + uy * lv; out[k + 2] = op[2] + uz * lv;
    }
  }
}

/** Fill `out` with the card's vertices while it flies to (q = 1: sits in) its grid slot. */
export function poseGrid(out: Float32Array, i: number, q: number, view: View) {
  const g = gridSlot(i, view);
  const { cols, rows } = gridShape(view);
  const dx = (g.c - (cols - 1) / 2) * 1.2, dy = g.r < rows / 2 ? 1 : -1;
  const ox = dx * g.vw * 0.62 * (1 - q), oy = dy * g.vh * (g.c === 1 ? 0.95 : 0.34) * (1 - q);
  const tilt = (1 - q) * 0.22 * (g.c - 1 || 0.5) * dy;
  const cs = Math.cos(tilt), sn = Math.sin(tilt);
  for (let iy = 0; iy <= NY; iy++) for (let ix = 0; ix <= NX; ix++) {
    const k = (iy * (NX + 1) + ix) * 3, x = (ix / NX - 0.5) * g.w, y = (0.5 - iy / NY) * g.h;
    out[k] = g.x + ox + x * cs - y * sn;
    out[k + 1] = g.y + oy + x * sn + y * cs;
    out[k + 2] = -GZ - (1 - q) * 0.6 * Math.sin((ix / NX) * Math.PI);
  }
}

/** Perspective projection (column-major, WebGL), camera at the origin looking down -Z. */
export function perspective(fovDeg: number, aspect: number, near = 0.1, far = 100) {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
