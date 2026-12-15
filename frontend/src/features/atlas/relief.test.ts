import { describe, expect, it } from 'vitest';
import { LANDMARKS } from './places';
import { archipelagos, frame, home, ISLANDS, lookup, markers, project, zoomAt } from './relief';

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
