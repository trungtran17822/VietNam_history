/**
 * Level of detail for the atlas vector lines (relief map, ReliefMap.tsx).
 *
 * `frontend/src/content/atlas/vector-paths.json` holds the coastline and the province mesh at full detail
 * (~18.6k points each, 0.01-unit precision on the 1024 x 1129 relief grid). At the overview zooms one grid
 * unit is ~0.6 CSS px, so most of those points sit closer together than a pixel, yet every one of them is
 * stroked, filled and clipped again whenever the map is redrawn. Without GPU rasterisation that was most of
 * the cost of a zoom step.
 *
 * This script writes `vector-paths-lite.json`: the same lines simplified with Douglas-Peucker (`LITE_TOL`
 * grid units, ≈ 0.3 px at zoom 1, ≈ 0.6 px at zoom 2), a coarser coastline for the soft shadow, and the
 * islet discs plus the Hoàng Sa / Trường Sa archipelago points copied unchanged. The relief map ships only
 * the lite file in its first chunk and loads the full file when the reader zooms in past the lite range.
 *
 * Usage: node scripts/atlas/vector-lod.mjs        (also run at the end of scripts/build-atlas-tiles.mjs)
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LITE_TOL = 0.5;
export const SHADOW_TOL = 1.0;
/** Small rings keep their shape: their tolerance never exceeds this share of their own diagonal. */
const SMALL_RING_SHARE = 1 / 8;
const DIGITS = 2;

/** Parses the compact `M x,y l dx,dy dx,dy … [Z]` form written by build-atlas-tiles.mjs. */
export function parseCompactPath(d) {
  return d
    .split('M')
    .filter((part) => part.trim())
    .map((part) => {
      const closed = part.includes('Z');
      const [head, tail = ''] = part.replace('Z', '').split('l');
      const [x0, y0] = head.split(',').map(Number);
      const points = [[x0, y0]];
      for (const step of tail.trim().split(/\s+/).filter(Boolean)) {
        const [dx, dy] = step.split(',').map(Number);
        const [px, py] = points[points.length - 1];
        points.push([px + dx, py + dy]);
      }
      return { points, closed };
    });
}

/** Squared distance from p to the segment a-b. */
function segmentDistance2([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + t * dx - px;
  const qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}

/** Douglas-Peucker, iterative (rings run to thousands of points). Keeps both end points. */
export function simplifyLine(points, tol) {
  if (points.length < 3 || tol <= 0) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const tol2 = tol * tol;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1;
    let worstD = tol2;
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance2(points[i], points[a], points[b]);
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function diagonal(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

function fmt(n) {
  const s = n.toFixed(DIGITS).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}

/** Re-encodes rings in the compact form. Deltas come from rounded absolute points, so rounding never drifts. */
export function encodeCompactPath(rings) {
  const step = 10 ** DIGITS;
  const round = (v) => Math.round(v * step) / step;
  let out = '';
  for (const { points, closed } of rings) {
    let px = round(points[0][0]);
    let py = round(points[0][1]);
    const parts = [`M${fmt(px)},${fmt(py)}`];
    for (let i = 1; i < points.length; i++) {
      const x = round(points[i][0]);
      const y = round(points[i][1]);
      const dx = round(x - px);
      const dy = round(y - py);
      if (dx === 0 && dy === 0) continue;
      parts.push(`${parts.length === 1 ? 'l' : ' '}${fmt(dx)},${fmt(dy)}`);
      px = x;
      py = y;
    }
    if (parts.length < 2) continue;
    out += parts.join('') + (closed ? 'Z' : '');
  }
  return out;
}

/** Simplifies every ring of a compact path; a closed ring never drops below a triangle. */
export function simplifyCompactPath(d, tol) {
  const rings = parseCompactPath(d).map(({ points, closed }) => {
    const ringTol = closed ? Math.min(tol, diagonal(points) * SMALL_RING_SHARE) : tol;
    const simple = simplifyLine(points, ringTol);
    return { points: closed && simple.length < 4 ? points : simple, closed };
  });
  return encodeCompactPath(rings);
}

/** The lite payload: simplified lines, the rest of the full payload unchanged. */
export function buildLiteVectors(full) {
  return {
    version: full.version,
    width: full.width,
    height: full.height,
    tolerance: LITE_TOL,
    coastline: simplifyCompactPath(full.coastline, LITE_TOL),
    borders: simplifyCompactPath(full.borders, LITE_TOL),
    shadow: simplifyCompactPath(full.coastline, SHADOW_TOL),
    islets: full.islets,
    archipelagoBufferR: full.archipelagoBufferR,
    archipelagoVectors: full.archipelagoVectors
  };
}

const ATLAS_CONTENT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'src', 'content', 'atlas');

export async function writeLiteVectors(dir = ATLAS_CONTENT) {
  const full = JSON.parse(await readFile(path.join(dir, 'vector-paths.json'), 'utf8'));
  const lite = buildLiteVectors(full);
  const json = JSON.stringify(lite);
  await writeFile(path.join(dir, 'vector-paths-lite.json'), json);
  const count = (d) => parseCompactPath(d).reduce((n, r) => n + r.points.length, 0);
  console.log(
    `Generated frontend/src/content/atlas/vector-paths-lite.json (${(json.length / 1024).toFixed(1)} KB): ` +
      `coast ${count(full.coastline)} → ${count(lite.coastline)} points, borders ${count(full.borders)} → ${count(lite.borders)}, ` +
      `shadow ${count(lite.shadow)}.`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await writeLiteVectors();
}
