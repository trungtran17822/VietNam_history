// The simplified relief lines (vector-paths-lite.json) stay in sync with the full ones and within tolerance.
// Run: node --test tests/atlas/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildLiteVectors, LITE_TOL, parseCompactPath, SHADOW_TOL } from '../../scripts/atlas/vector-lod.mjs';

const dir = new URL('../../frontend/src/content/atlas/', import.meta.url);
const full = JSON.parse(readFileSync(new URL('vector-paths.json', dir), 'utf8'));
const lite = JSON.parse(readFileSync(new URL('vector-paths-lite.json', dir), 'utf8'));
const points = (d) => parseCompactPath(d).reduce((n, r) => n + r.points.length, 0);

function segmentDistance([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(ax + t * dx - px, ay + t * dy - py);
}

/** Largest distance from a full-detail vertex to the simplified line that replaces it. */
function maxDeviation(fullD, liteD) {
  const a = parseCompactPath(fullD);
  const b = parseCompactPath(liteD);
  assert.equal(b.length, a.length, 'every ring and line survives simplification');
  const near = (p, q) => Math.abs(p[0] - q[0]) < 0.011 && Math.abs(p[1] - q[1]) < 0.011;
  let worst = 0;
  a.forEach((ring, i) => {
    const simple = b[i].points;
    assert.equal(b[i].closed, ring.closed);
    assert.ok(near(simple[0], ring.points[0]), `ring ${i} keeps its first point`);
    let j = 0;
    for (const p of ring.points.slice(1)) {
      if (j + 1 < simple.length && near(p, simple[j + 1])) {
        j++;
        continue;
      }
      worst = Math.max(worst, segmentDistance(p, simple[j], simple[Math.min(j + 1, simple.length - 1)]));
    }
    assert.equal(j, simple.length - 1, `ring ${i}: the simplified points are a subsequence of the full ones`);
  });
  return worst;
}

test('vector-paths-lite.json is what scripts/atlas/vector-lod.mjs makes from vector-paths.json', () => {
  assert.deepEqual(lite, buildLiteVectors(full), 'run: node scripts/atlas/vector-lod.mjs');
});

test('the lite lines stay within their tolerance and are much lighter', () => {
  assert.equal(lite.tolerance, LITE_TOL);
  assert.ok(maxDeviation(full.coastline, lite.coastline) <= LITE_TOL + 0.02);
  assert.ok(maxDeviation(full.borders, lite.borders) <= LITE_TOL + 0.02);
  assert.ok(maxDeviation(full.coastline, lite.shadow) <= SHADOW_TOL + 0.02);
  assert.ok(points(lite.coastline) * 2 < points(full.coastline));
  assert.ok(points(lite.borders) * 2 < points(full.borders));
  assert.ok(JSON.stringify(lite).length < JSON.stringify(full).length * 0.5);
});

test('islets and both archipelagos are copied unchanged into the lite file', () => {
  assert.deepEqual(lite.islets, full.islets);
  assert.equal(lite.archipelagoBufferR, full.archipelagoBufferR);
  assert.deepEqual(lite.archipelagoVectors, full.archipelagoVectors);
  assert.deepEqual(
    lite.archipelagoVectors.map((a) => [a.id, a.name, a.provinceId, a.coords]),
    [
      ['hoang-sa', 'Quần đảo Hoàng Sa', 'da-nang', [16.575, 111.731]],
      ['truong-sa', 'Quần đảo Trường Sa', 'khanh-hoa', [10.167, 114.038]]
    ]
  );
});
