import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createSandtableControlState,
  DEFAULT_RESET_DURATION_MS,
  easeOutCubic,
  isSandtableIdle,
  onUserInteractEnd,
  onUserInteractStart,
  stepSandtableControls,
  toggleAutoRotate,
  triggerResetToOriginalView,
  type CameraPose
} from './sandtable-controls';

const INITIAL_POSE: CameraPose = {
  position: { x: 0, y: 18, z: 24 },
  target: { x: 0, y: 0, z: 0 },
  zoom: 1,
  yaw: 0,
  tilt: 0
};

describe('3D Sand Table Controls — Rotate, Original View Reset & Demand Rendering IDLE', () => {
  it('starts idle (0% GPU) and toggles auto-rotate 360° smoothly', () => {
    const state = createSandtableControlState(INITIAL_POSE);
    expect(isSandtableIdle(state)).toBe(true);
    expect(stepSandtableControls(state, 0, 0.016)).toBe(false);

    expect(toggleAutoRotate(state)).toBe(true);
    expect(isSandtableIdle(state)).toBe(false);
    expect(stepSandtableControls(state, 16, 1.0)).toBe(true);
    expect(state.currentPose.yaw).toBeGreaterThan(0.15);

    expect(toggleAutoRotate(state)).toBe(false);
    expect(isSandtableIdle(state)).toBe(true);
    expect(stepSandtableControls(state, 32, 0.016)).toBe(false);
  });

  it('respects prefers-reduced-motion during auto-rotate and instant reset', () => {
    const state = createSandtableControlState(INITIAL_POSE, { reducedMotion: true });
    toggleAutoRotate(state);
    // Does not spin or keep GPU busy when reduced-motion is enabled
    const keepRunning = stepSandtableControls(state, 16, 1.0);
    expect(keepRunning).toBe(false);
    expect(state.currentPose.yaw).toBe(0);

    // Move away manually then reset: snaps immediately to Original View
    state.currentPose.position = { x: 12, y: 9, z: 10 };
    state.currentPose.zoom = 1.6;
    state.currentPose.yaw = 1.4;
    triggerResetToOriginalView(state, 100);
    expect(state.resetTween).toBeNull();
    expect(state.autoRotate).toBe(false);
    expect(state.currentPose).toEqual(INITIAL_POSE);
    expect(isSandtableIdle(state)).toBe(true);
  });

  it('immediately disables autoRotate on manual user drag (controls start)', () => {
    const state = createSandtableControlState(INITIAL_POSE);
    toggleAutoRotate(state);
    expect(state.autoRotate).toBe(true);

    onUserInteractStart(state);
    expect(state.autoRotate).toBe(false);
    expect(isSandtableIdle(state)).toBe(false);

    onUserInteractEnd(state);
    expect(isSandtableIdle(state)).toBe(true);
  });

  it('smoothly flies camera back to exact Original View over ~450ms ease-out and returns to IDLE', () => {
    const state = createSandtableControlState(INITIAL_POSE);
    toggleAutoRotate(state);
    state.currentPose.position = { x: -10, y: 12, z: 8 };
    state.currentPose.target = { x: 4, y: 1, z: -3 };
    state.currentPose.zoom = 1.8;
    state.currentPose.yaw = 2.1;
    state.currentPose.tilt = 0.35;

    triggerResetToOriginalView(state, 1000, DEFAULT_RESET_DURATION_MS);
    expect(state.autoRotate).toBe(false);
    expect(state.resetTween).not.toBeNull();
    expect(isSandtableIdle(state)).toBe(false);

    // Mid-way (~225ms): cubic ease-out should be well past linear 50% (0.875)
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 3);
    const midRunning = stepSandtableControls(state, 1225, 0.016);
    expect(midRunning).toBe(true);
    expect(state.currentPose.zoom).toBeCloseTo(1.8 + (1 - 1.8) * 0.875, 3);

    // At 450ms: lands cleanly at exact Original View and sleeps to IDLE 0% GPU
    const endRunning = stepSandtableControls(state, 1450, 0.016);
    expect(endRunning).toBe(false);
    expect(state.resetTween).toBeNull();
    expect(state.currentPose).toEqual(INITIAL_POSE);
    expect(isSandtableIdle(state)).toBe(true);
  });

  it('exposes toggle-rotate and reset-view controls across both 3D sandtable architectures and preserves ResourceArbiter + zero backdrop-blur', () => {
    const playerSrc = readFileSync(new URL('../components/Player.tsx', import.meta.url), 'utf8');
    const silkSrc = readFileSync(new URL('./silk-map.ts', import.meta.url), 'utf8');
    const ww2Src = readFileSync(new URL('../../public/dioramas/ww2-diorama.html', import.meta.url), 'utf8');
    const bai4Src = readFileSync(new URL('../../public/dioramas/bai-4-ww2.html', import.meta.url), 'utf8');

    // The lesson player has ONE toolbar (ViewControls); a second overlay pair hid #btn-reset-view-* and broke E2E.
    expect(playerSrc).toContain("'toggle-rotate'");
    expect(playerSrc).toContain("'reset-view'");
    expect(playerSrc).toContain("label: 'Xoay sa bàn'");
    expect(playerSrc).toContain("label: 'Về góc nhìn ban đầu'");
    expect(playerSrc.match(/data-sandtable-action=/g)).toHaveLength(1);
    expect(playerSrc).not.toMatch(/backdrop-filter\s*:\s*blur\(/i);

    for (const src of [ww2Src, bai4Src]) {
      expect(src).toContain('data-sandtable-action="toggle-rotate"');
      expect(src).toContain('data-sandtable-action="reset-view"');
      expect(src).toContain('aria-label="Xoay sa bàn"');
      expect(src).toContain('aria-label="Về góc nhìn ban đầu"');
      expect(src).not.toMatch(/backdrop-filter\s*:\s*blur\(/i);
    }

    // SilkMapScene must preserve DemandRenderController & ResourceArbiter RAM Time-Multiplexing
    expect(silkSrc).toContain('resourceArbiter.acquireMediaSlot');
    expect(silkSrc).toContain('DemandRenderController');
    expect(silkSrc).toContain('sandtable:viewchange');
  });
});
