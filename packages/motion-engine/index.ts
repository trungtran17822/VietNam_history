/**
 * Motion Engine: Demand Rendering, Frame-Pacing (dt <= 0.05s, Tier 2 30 FPS cap),
 * Visibility/Intersection auto-pause, live telemetry for Dev Debug HUD, and
 * viewport culling + marker clustering for Atlas 70+ landmarks on mobile/iPad.
 */

export type RenderActivityState = 'ACTIVE' | 'IDLE 0% GPU';

export interface MotionTelemetrySnapshot {
  fps: number;
  renderState: RenderActivityState;
  tier: 1 | 2 | 3;
  drawCalls: number;
  activeSources: number;
  offlineCacheStatus: string;
  edgeAiWorkerStatus: string;
}

const telemetryState: MotionTelemetrySnapshot = {
  fps: 0,
  renderState: 'IDLE 0% GPU',
  tier: 1,
  drawCalls: 0,
  activeSources: 0,
  offlineCacheStatus: 'Chưa kiểm tra',
  edgeAiWorkerStatus: 'STANDBY (Sẵn sàng Phase 6)'
};

const activeControllerIds = new Set<string>();
const telemetryListeners = new Set<(snap: MotionTelemetrySnapshot) => void>();

function emitTelemetry(): void {
  const snap: MotionTelemetrySnapshot = {
    ...telemetryState,
    activeSources: activeControllerIds.size,
    renderState: activeControllerIds.size > 0 ? 'ACTIVE' : 'IDLE 0% GPU'
  };
  for (const cb of telemetryListeners) cb(snap);
}

export function getMotionTelemetry(): MotionTelemetrySnapshot {
  return {
    ...telemetryState,
    activeSources: activeControllerIds.size,
    renderState: activeControllerIds.size > 0 ? 'ACTIVE' : 'IDLE 0% GPU'
  };
}

export function subscribeMotionTelemetry(cb: (snap: MotionTelemetrySnapshot) => void): () => void {
  telemetryListeners.add(cb);
  cb(getMotionTelemetry());
  return () => {
    telemetryListeners.delete(cb);
  };
}

export function reportMotionMetrics(patch: Partial<Pick<MotionTelemetrySnapshot, 'fps' | 'tier' | 'drawCalls' | 'offlineCacheStatus' | 'edgeAiWorkerStatus'>>): void {
  let changed = false;
  if (patch.fps !== undefined && patch.fps !== telemetryState.fps) {
    telemetryState.fps = patch.fps;
    changed = true;
  }
  if (patch.tier !== undefined && patch.tier !== telemetryState.tier) {
    telemetryState.tier = patch.tier;
    changed = true;
  }
  if (patch.drawCalls !== undefined && patch.drawCalls !== telemetryState.drawCalls) {
    telemetryState.drawCalls = patch.drawCalls;
    changed = true;
  }
  if (patch.offlineCacheStatus !== undefined && patch.offlineCacheStatus !== telemetryState.offlineCacheStatus) {
    telemetryState.offlineCacheStatus = patch.offlineCacheStatus;
    changed = true;
  }
  if (patch.edgeAiWorkerStatus !== undefined && patch.edgeAiWorkerStatus !== telemetryState.edgeAiWorkerStatus) {
    telemetryState.edgeAiWorkerStatus = patch.edgeAiWorkerStatus;
    changed = true;
  }
  if (changed) emitTelemetry();
}

export interface DemandLoopOptions {
  id: string;
  targetElement?: HTMLElement | null;
  maxDeltaSeconds?: number;
  tier?: 1 | 2 | 3;
  /**
   * Called when a frame should render.
   * Return `true` to keep the loop alive on the next animation frame (continuous motion),
   * or `false` to go immediately IDLE (0% GPU, cancels rAF).
   */
  onFrame: (dtSeconds: number, nowMs: number) => boolean;
}

/**
 * Demand Rendering + Frame-Pacing controller:
 * - Only runs requestAnimationFrame while dirty or continuous motion is active.
 * - Immediately cancels rAF when idle so GPU drops to 0%.
 * - Clamps dt <= 0.05s and paces Tier 2 evenly at <= 30 FPS.
 * - Auto-pauses when `document.hidden` or target element leaves the viewport.
 */
export class DemandRenderController {
  private readonly id: string;
  private readonly maxDt: number;
  private readonly onFrame: (dtSeconds: number, nowMs: number) => boolean;
  private tier: 1 | 2 | 3;
  private rafId = 0;
  private running = false;
  private dirty = false;
  private inViewport = true;
  private destroyed = false;
  private lastTickMs = 0;
  private lastRenderMs = 0;
  private smoothedFps = 0;
  private intersectionObserver: IntersectionObserver | null = null;

  constructor(options: DemandLoopOptions) {
    this.id = options.id;
    this.maxDt = Math.min(0.05, options.maxDeltaSeconds ?? 0.05);
    this.tier = options.tier ?? 1;
    this.onFrame = options.onFrame;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    if (options.targetElement && typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          const nextVisible = entry ? entry.isIntersecting : true;
          if (nextVisible === this.inViewport) return;
          this.inViewport = nextVisible;
          if (!this.inViewport) {
            this.stopLoop();
          } else if (this.dirty) {
            this.startLoop();
          }
        },
        { threshold: 0.01 }
      );
      this.intersectionObserver.observe(options.targetElement);
    }
  }

  setTier(tier: 1 | 2 | 3): void {
    this.tier = tier;
    reportMotionMetrics({ tier });
  }

  /** Request at least one rendered frame; wakes rAF loop if paused and visible. */
  requestRender(): void {
    if (this.destroyed) return;
    this.dirty = true;
    if (this.canRun()) {
      this.startLoop();
    }
  }

  get isActive(): boolean {
    return this.running;
  }

  get fps(): number {
    return Math.round(this.smoothedFps);
  }

  private canRun(): boolean {
    if (this.destroyed || !this.inViewport) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    return true;
  }

  private onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.stopLoop();
    } else if (this.dirty && this.canRun()) {
      this.startLoop();
    }
  };

  private startLoop(): void {
    if (this.running || this.destroyed || typeof requestAnimationFrame !== 'function') return;
    this.running = true;
    this.lastTickMs = performance.now();
    this.lastRenderMs = 0;
    activeControllerIds.add(this.id);
    emitTelemetry();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    activeControllerIds.delete(this.id);
    reportMotionMetrics({ fps: 0 });
    emitTelemetry();
  }

  private tick = (now: number): void => {
    if (!this.running || !this.canRun()) {
      this.stopLoop();
      return;
    }

    // Tier 2 even 30 FPS pacing (min interval ~33.3ms)
    const minFrameIntervalMs = this.tier === 2 ? 1000 / 30 : 0;
    if (minFrameIntervalMs > 0 && this.lastRenderMs > 0 && now - this.lastRenderMs < minFrameIntervalMs - 1.5) {
      this.rafId = requestAnimationFrame(this.tick);
      return;
    }

    const rawSec = Math.max(0.0001, (now - this.lastTickMs) / 1000);
    const dt = Math.min(this.maxDt, rawSec);
    this.lastTickMs = now;
    this.lastRenderMs = now;
    this.dirty = false;

    const instFps = 1 / rawSec;
    this.smoothedFps = this.smoothedFps ? this.smoothedFps * 0.85 + instFps * 0.15 : instFps;
    reportMotionMetrics({ fps: Math.round(this.smoothedFps), tier: this.tier });

    const keepRunning = this.onFrame(dt, now);
    if (keepRunning || this.dirty) {
      this.rafId = requestAnimationFrame(this.tick);
    } else {
      // Scene is idle: stop rAF completely -> 0% GPU
      this.stopLoop();
    }
  };

  destroy(): void {
    this.destroyed = true;
    this.stopLoop();
    this.intersectionObserver?.disconnect();
    this.intersectionObserver = null;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
  }
}

export interface ScreenMarkerPoint {
  id: string;
  x: number;
  y: number;
  priority: number;
}

export interface ViewportBounds {
  width: number;
  height: number;
  margin?: number;
}

export interface MarkerClusterResult {
  visibleIds: Set<string>;
  clusters: Array<{
    id: string;
    x: number;
    y: number;
    ids: string[];
  }>;
}

/**
 * Viewport culling + distance-based marker clustering for Atlas 70+ landmarks
 * on mobile/iPad touch screens. Keeps highest-priority landmarks as cluster anchors.
 */
export function clusterViewportMarkers(
  points: readonly ScreenMarkerPoint[],
  viewport: ViewportBounds,
  clusterRadiusPx: number
): MarkerClusterResult {
  const margin = viewport.margin ?? 48;
  const visible = points
    .filter(
      (p) =>
        p.x >= -margin &&
        p.x <= viewport.width + margin &&
        p.y >= -margin &&
        p.y <= viewport.height + margin
    )
    .sort((a, b) => b.priority - a.priority);

  const visibleIds = new Set(visible.map((p) => p.id));
  const placed: Array<{ id: string; x: number; y: number; ids: string[] }> = [];
  const radius = Math.max(12, clusterRadiusPx);

  for (const pt of visible) {
    const neighbor = placed.find((c) => Math.hypot(c.x - pt.x, c.y - pt.y) < radius);
    if (neighbor) {
      neighbor.ids.push(pt.id);
    } else {
      placed.push({ id: pt.id, x: pt.x, y: pt.y, ids: [pt.id] });
    }
  }

  return {
    visibleIds,
    clusters: placed.filter((c) => c.ids.length > 1)
  };
}
