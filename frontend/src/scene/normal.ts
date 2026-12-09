// CS-05: the terrain normal map, computed from the lesson's own height field with a Sobel filter, so the
// relief shades like real ground (a bump map of random grain only added noise). Pure: no three.js, no DOM;
// look.ts samples the height field into a grid and wraps the result in a canvas texture. Tested in normal.test.ts.

export type HeightFn = (x: number, z: number) => number;

/**
 * Sobel normals of a height grid, as an RGBA byte array (tangent-space normal in RGB, 255 alpha).
 * `samples` is row-major, `w` × `h`; `cell` is the world distance between two samples on each axis.
 * Flat ground is (128, 128, 255); a slope tilts the normal away from the rise.
 */
export function sobelNormals(samples: Float32Array, w: number, h: number, cellX: number, cellZ: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const at = (x: number, y: number) => samples[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Sobel: the gradient of height across the 3×3 neighbourhood.
      const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) / (8 * cellX);
      const gz = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) / (8 * cellZ);
      // The surface normal of y = f(x, z) is (-df/dx, 1, -df/dz), normalised.
      const nx = -gx, ny = 1, nz = -gz;
      const len = Math.hypot(nx, ny, nz) || 1;
      const i = (y * w + x) * 4;
      out[i] = Math.round((nx / len * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny / len * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz / len * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

/** Samples `height` over the table (width × depth world units) into a row-major grid of `w` × `h`. */
export function sampleHeight(height: HeightFn, w: number, h: number, width: number, depth: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const z = (y / (h - 1) - 0.5) * depth;
    for (let x = 0; x < w; x++) out[y * w + x] = height((x / (w - 1) - 0.5) * width, z);
  }
  return out;
}
