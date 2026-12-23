import { describe, expect, it } from 'vitest';
import { LANDMARKS } from './places';
import {
  archipelagos,
  cameraAfter,
  frame,
  gestureBetween,
  home,
  IDENTITY,
  isIdentity,
  ISLANDS,
  lookup,
  markers,
  panGesture,
  project,
  zoomAt,
  zoomGesture,
} from './relief';

describe('Atlas relief', () => {
  it('keeps both archipelago labels at the locked coordinates on small and large maps', () => {
    expect(archipelagos.map(({ name, coords }) => [name, coords])).toEqual([
      ['Quần đảo Hoàng Sa', [16.575, 111.731]],
      ['Quần đảo Trường Sa', [10.167, 114.038]],
    ]);
    for (const size of [
      { width: 340, height: 320 },
      { width: 370, height: 210 },
      { width: 950, height: 750 },
    ]) {
      const pins = markers(size, home, []);
      expect(pins).toHaveLength(2);
      archipelagos.forEach((p, index) => {
        const pin = pins[index];
        expect(pin).toMatchObject({ ...project(p.coords, frame(size, home)), label: true });
        expect(pin.x + pin.dx).toBeLessThan(size.width);
        expect(pin.y + pin.dy).toBeGreaterThan(0);
      });
      for (const p of LANDMARKS) {
        expect(
          markers(size, home, [], p.id).some((m) => m.id === p.id),
          p.name,
        ).toBe(true);
      }
    }
  });
  it('supports exact matches, region and kind filters without losing places', () => {
    const first = LANDMARKS[0].id;
    const all = lookup('', [], '', first);
    expect(new Set(all.map((p) => p.id)).size).toBe(LANDMARKS.length + 2);
    expect(all).toHaveLength(LANDMARKS.length + 2);
    expect(lookup('ho hoan', [], '', first)[0].id).toBe('ho-hoan-kiem');
    expect(lookup('', [], ISLANDS, first).map((p) => p.id)).toEqual(archipelagos.map((p) => p.id));
    const filtered = lookup('', ['unesco'], 'Trung Bộ', first);
    expect(filtered.some((p) => p.id === 'pho-co-hoi-an')).toBe(true);
    expect(filtered.some((p) => p.id === 'vinh-ha-long')).toBe(false);
  });
  it('zooms around the cursor and resets at the lower limit', () => {
    const zoomed = zoomAt(home, 2, 50, -20);
    expect(zoomed).toEqual({ zoom: 2, x: -50, y: 20 });
    expect(zoomAt(zoomed, 0.3)).toEqual(home);
    expect(zoomAt(home, 20).zoom).toBe(6);
  });
});

describe('Atlas relief gestures', () => {
  const size = { width: 900, height: 700 };
  const cam = { x: 40, y: -25, zoom: 2 };

  it('keeps the zoom anchor fixed and composes pans', () => {
    const before = panGesture(IDENTITY, 12, -8);
    const after = zoomGesture(before, 1.5, 300, 200);
    // The committed-picture point shown at (300, 200) stays there.
    const p = { x: (300 - before.tx) / before.s, y: (200 - before.ty) / before.s };
    expect(after.s * p.x + after.tx).toBeCloseTo(300, 8);
    expect(after.s * p.y + after.ty).toBeCloseTo(200, 8);
    expect(panGesture(before, 3, 4)).toEqual({ s: 1, tx: 15, ty: -4 });
    expect(isIdentity(IDENTITY)).toBe(true);
    expect(isIdentity(before)).toBe(false);
  });

  it('round-trips an in-range target', () => {
    const target = { x: -60, y: 110, zoom: 3 };
    const next = cameraAfter(size, cam, gestureBetween(size, cam, target), 4);
    expect(next.x).toBeCloseTo(target.x, 6);
    expect(next.y).toBeCloseTo(target.y, 6);
    expect(next.zoom).toBeCloseTo(target.zoom, 8);
  });

  it('returns home below the lower limit and clamps pan and zoom', () => {
    expect(cameraAfter(size, cam, zoomGesture(IDENTITY, 0.4, 100, 100), 4)).toEqual(home);
    const far = cameraAfter(size, cam, panGesture(IDENTITY, 100_000, -100_000), 4);
    const rect = frame(size, far);
    expect(far.x).toBeCloseTo(0.48 * rect.width, 6);
    expect(far.y).toBeCloseTo(-0.48 * rect.height, 6);
    // Over the ceiling: clamped, with the same map point under the viewport centre.
    const g = zoomGesture(IDENTITY, 3, 450, 350);
    const capped = cameraAfter(size, cam, g, 4);
    expect(capped.zoom).toBe(4);
    const centre = (c: typeof cam) => (450 - frame(size, c).left) / frame(size, c).width;
    expect(centre(capped)).toBeCloseTo(centre(cam), 8);
  });
});
