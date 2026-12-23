import { describe, expect, it } from "vitest";
import { CARD_H, CARD_W, GRID_READY, NX, NY, buildPath, cardState, gridShape, gridSlot, poseGrid, poseRibbon, sampleAt, slotRect, type Vec3 } from "./ribbon-math";

const path = buildPath();
const desktop = { width: 1440, height: 860 };
const phone = { width: 390, height: 844 };

describe("ribbon path", () => {
  it("is resampled at (nearly) equal arc length", () => {
    const steps = path.points.slice(1).map((p, i) => Math.hypot(p[0] - path.points[i][0], p[1] - path.points[i][1], p[2] - path.points[i][2]));
    const mean = path.length / (path.points.length - 1);
    for (const step of steps) expect(Math.abs(step - mean)).toBeLessThan(mean * 0.05);
  });

  it("stays in front of the camera and gives unit tangents", () => {
    const op: Vec3 = [0, 0, 0], ot: Vec3 = [0, 0, 0];
    for (let s = 0; s <= path.length; s += path.length / 50) {
      sampleAt(path, s, op, ot);
      expect(op[2]).toBeLessThan(-5);
      expect(Math.hypot(...ot)).toBeCloseTo(1, 5);
    }
  });
});

describe("grid", () => {
  it("uses 3 × 2 on wide screens and 2 × 3 on phones", () => {
    expect(gridShape(desktop)).toEqual({ cols: 3, rows: 2 });
    expect(gridShape(phone)).toEqual({ cols: 2, rows: 3 });
  });

  it("keeps every slot on screen, clear of the header and the bottom bar", () => {
    for (const view of [desktop, phone, { width: 1280, height: 600 }]) {
      const { cols, rows } = gridShape(view);
      for (let i = 0; i < cols * rows; i++) {
        const r = slotRect(gridSlot(i, view), view);
        expect(r.left).toBeGreaterThan(0);
        expect(r.left + r.width).toBeLessThan(view.width);
        expect(r.top).toBeGreaterThan(view.height * 0.12);
        expect(r.top + r.height).toBeLessThan(view.height * 0.86);
        expect(r.width / r.height).toBeCloseTo(CARD_W / CARD_H, 5);
      }
    }
  });
});

describe("card states", () => {
  it("starts hidden, rides the ribbon, then lands in the grid", () => {
    expect(cardState(0, 0, path, 8, desktop).kind).toBe("hidden");
    const seen = new Set<string>();
    for (let p = 0; p <= 1; p += 0.01) seen.add(cardState(0, p, path, 8, desktop).kind);
    expect([...seen]).toEqual(["hidden", "ribbon", "grid"]);
    const end = cardState(0, 1, path, 8, desktop);
    expect(end).toEqual({ kind: "grid", q: 1 });
  });

  it("has every grid card landed by GRID_READY and hides the extra cards", () => {
    for (let i = 0; i < 6; i++) expect(cardState(i, GRID_READY, path, 8, desktop)).toEqual({ kind: "grid", q: 1 });
    expect(cardState(7, 1, path, 8, desktop).kind).toBe("hidden");
  });

  it("poses a flat card at its slot once landed", () => {
    const out = new Float32Array((NX + 1) * (NY + 1) * 3);
    poseGrid(out, 2, 1, desktop);
    const slot = gridSlot(2, desktop);
    expect(out[0]).toBeCloseTo(slot.x - slot.w / 2, 5);
    expect(out[1]).toBeCloseTo(slot.y + slot.h / 2, 5);
    for (let k = 2; k < out.length; k += 3) expect(out[k]).toBeCloseTo(-8, 5);
  });

  it("keeps a riding card upright and CARD_H tall", () => {
    const out = new Float32Array((NX + 1) * (NY + 1) * 3);
    poseRibbon(out, 0, path.length / 2, path);
    const top = NX / 2, bottom = NY * (NX + 1) + NX / 2;
    const h = Math.hypot(out[top * 3] - out[bottom * 3], out[top * 3 + 1] - out[bottom * 3 + 1], out[top * 3 + 2] - out[bottom * 3 + 2]);
    expect(h).toBeCloseTo(CARD_H, 3);
    expect(out[top * 3 + 1]).toBeGreaterThan(out[bottom * 3 + 1]);
  });
});
