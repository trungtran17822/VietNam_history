/**
 * Pure camera-control state machine for 3D Sand Tables (SilkMapScene & Standalone Dioramas).
 * Handles:
 *  - Auto-rotate 360° toggle (respecting `prefers-reduced-motion`)
 *  - Immediate auto-rotate disable on manual user drag/touch (`onUserInteract`)
 *  - Smooth 450ms cubic ease-out reset to captured Original View (`initialPos`, `initialTarget`)
 *  - Demand Rendering idle detection (`isIdle() === true` -> 0% GPU when autoRotate=false & reset finished)
 */

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface CameraPose {
  position: Vec3Tuple;
  target: Vec3Tuple;
  zoom: number;
  yaw: number;
  tilt: number;
}

export interface SandtableResetTween {
  startMs: number;
  durationMs: number;
  from: CameraPose;
  to: CameraPose;
}

export interface SandtableControlState {
  initialPose: CameraPose;
  currentPose: CameraPose;
  autoRotate: boolean;
  autoRotateSpeed: number;
  reducedMotion: boolean;
  interacting: boolean;
  playing: boolean;
  resetTween: SandtableResetTween | null;
}

export const DEFAULT_RESET_DURATION_MS = 450;
export const DEFAULT_AUTO_ROTATE_SPEED = 1.0;

export function clonePose(pose: CameraPose): CameraPose {
  return {
    position: { ...pose.position },
    target: { ...pose.target },
    zoom: pose.zoom,
    yaw: pose.yaw,
    tilt: pose.tilt
  };
}

export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export function createSandtableControlState(
  initialPose: CameraPose,
  options: { reducedMotion?: boolean; autoRotateSpeed?: number } = {}
): SandtableControlState {
  return {
    initialPose: clonePose(initialPose),
    currentPose: clonePose(initialPose),
    autoRotate: false,
    autoRotateSpeed: options.autoRotateSpeed ?? DEFAULT_AUTO_ROTATE_SPEED,
    reducedMotion: Boolean(options.reducedMotion),
    interacting: false,
    playing: false,
    resetTween: null
  };
}

/** Toggle 360° auto-rotation around table center. */
export function toggleAutoRotate(state: SandtableControlState): boolean {
  state.autoRotate = !state.autoRotate;
  if (state.autoRotate) {
    state.resetTween = null;
  }
  return state.autoRotate;
}

/** Called on OrbitControls `start` or manual pointer drag: immediately stops autoRotate & any reset tween. */
export function onUserInteractStart(state: SandtableControlState): void {
  state.interacting = true;
  state.autoRotate = false;
  state.resetTween = null;
}

export function onUserInteractEnd(state: SandtableControlState): void {
  state.interacting = false;
}

/** Stops autoRotate and smoothly resets camera to Original View (~450ms ease-out, or instant on reduced motion). */
export function triggerResetToOriginalView(
  state: SandtableControlState,
  nowMs: number,
  durationMs = DEFAULT_RESET_DURATION_MS
): void {
  state.autoRotate = false;
  if (state.reducedMotion || durationMs <= 0) {
    state.currentPose = clonePose(state.initialPose);
    state.resetTween = null;
    return;
  }
  state.resetTween = {
    startMs: nowMs,
    durationMs,
    from: clonePose(state.currentPose),
    to: clonePose(state.initialPose)
  };
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

/** Advance one frame; returns true if the render loop should keep ticking, false when WebGL can sleep (IDLE 0% GPU). */
export function stepSandtableControls(state: SandtableControlState, nowMs: number, dtSec: number): boolean {
  if (state.resetTween) {
    const raw = (nowMs - state.resetTween.startMs) / Math.max(1, state.resetTween.durationMs);
    const k = easeOutCubic(raw);
    const { from, to } = state.resetTween;
    state.currentPose = {
      position: {
        x: lerp(from.position.x, to.position.x, k),
        y: lerp(from.position.y, to.position.y, k),
        z: lerp(from.position.z, to.position.z, k)
      },
      target: {
        x: lerp(from.target.x, to.target.x, k),
        y: lerp(from.target.y, to.target.y, k),
        z: lerp(from.target.z, to.target.z, k)
      },
      zoom: lerp(from.zoom, to.zoom, k),
      yaw: lerp(from.yaw, to.yaw, k),
      tilt: lerp(from.tilt, to.tilt, k)
    };
    if (raw >= 1) {
      state.currentPose = clonePose(to);
      state.resetTween = null;
    }
  } else if (state.autoRotate && !state.reducedMotion) {
    // Gentle 360° orbit (~0.22 rad/s at speed 1.0 => ~28.5s full revolution)
    state.currentPose.yaw += Math.max(0, dtSec) * 0.22 * state.autoRotateSpeed;
  }

  return !isSandtableIdle(state);
}

/** True when WebGL Demand Rendering can sleep at IDLE 0% GPU. */
export function isSandtableIdle(state: SandtableControlState): boolean {
  const activelyRotating = state.autoRotate && !state.reducedMotion;
  return !activelyRotating && state.resetTween === null && !state.interacting && !state.playing;
}
