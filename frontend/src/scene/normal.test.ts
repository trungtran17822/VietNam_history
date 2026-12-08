import { describe, expect, it } from 'vitest';
import { sampleHeight, sobelNormals } from './normal';

const normalAt = (px: Uint8ClampedArray, w: number, x: number, y: number) => {
  const i = (y * w + x) * 4;
  return [px[i]!, px[i + 1]!, px[i + 2]!];
};

describe('sobelNormals', () => {
  it('gives flat ground a straight-up normal', () => {
    const w = 5, h = 5;
    const flat = new Float32Array(w * h).fill(3);
    const px = sobelNormals(flat, w, h, 1, 1);
    // (0, 1, 0) encodes as (128, 255, 128): x and z neutral, y up.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) expect(normalAt(px, w, x, y)).toEqual([128, 255, 128]);
  });

  it('tilts the normal away from a slope that rises to the east', () => {
    const w = 5, h = 5;
    const grid = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) grid[y * w + x] = x; // height = x
    const px = sobelNormals(grid, w, h, 1, 1);
    const [r, g, b] = normalAt(px, w, 2, 2);
    expect(r).toBeLessThan(128); // the normal leans west, against the rise
    expect(g).toBeGreaterThan(128);
    expect(b).toBe(128); // no north-south slope
  });

  it('keeps every channel in range and the alpha opaque', () => {
    const w = 7, h = 4;
    const grid = new Float32Array(w * h).map((_, i) => Math.sin(i) * 12);
    const px = sobelNormals(grid, w, h, 0.5, 0.5);
    expect(px.length).toBe(w * h * 4);
    for (let i = 0; i < px.length; i += 4) {
      expect(px[i]! >= 0 && px[i]! <= 255).toBe(true);
      expect(px[i + 3]).toBe(255);
    }
  });
});

describe('sampleHeight', () => {
  it('samples the height field across the table, centred on the origin', () => {
    const grid = sampleHeight((x, z) => x + z, 3, 3, 4, 4);
    // corners: (-2,-2), (2,-2), (-2,2), (2,2)
    expect(grid[0]).toBe(-4);
    expect(grid[2]).toBe(0);
    expect(grid[6]).toBe(0);
    expect(grid[8]).toBe(4);
  });
});
