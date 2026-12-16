/**
 * Hardware Probe (< 300ms) for 3-Tier Adaptive Rendering in Chạm Sử.
 * Probes WebGL2, MAX_TEXTURE_SIZE, WebGPU, deviceMemory, hardwareConcurrency,
 * Network Information effectiveType, prefers-reduced-motion, and initial FPS sample.
 */

export type HardwareTier = 1 | 2 | 3;

export interface HardwareProfile {
  tier: HardwareTier;
  detectedTier: HardwareTier;
  overrideTier: HardwareTier | null;
  reasons: string[];
  webgl2: boolean;
  maxTextureSize: number;
  renderer: string;
  softwareRenderer: boolean;
  webgpu: boolean;
  deviceMemoryGB: number | null;
  hardwareConcurrency: number;
  effectiveConnectionType: string;
  prefersReducedMotion: boolean;
  initialFps: number;
  probeDurationMs: number;
}

export const HARDWARE_TIER_OVERRIDE_KEY = 'cham_su_hardware_tier_override_v1';
const TIER_CHANGE_EVENT = 'cham-su:hardware-tier-override';
// Software rasterisers only. Not "mesa": Mesa is also the driver stack of every hardware GPU on Linux
// ("ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)", radeonsi, nouveau), and
// matching it sent those machines to Tier 2. Mesa's software paths are named llvmpipe / softpipe.
const SOFTWARE_RENDERER_RE = /swiftshader|llvmpipe|softpipe|lavapipe|software|microsoft basic render|vmware svga|offscreen/i;

/** True when the WebGL renderer string names a software rasteriser (no GPU acceleration). */
export function isSoftwareRenderer(renderer: string): boolean {
  return SOFTWARE_RENDERER_RE.test(renderer);
}

type NavigatorExt = Navigator & {
  gpu?: unknown;
  deviceMemory?: number;
  connection?: { effectiveType?: string };
};

let cachedProbe: HardwareProfile | null = null;
let inflightProbe: Promise<HardwareProfile> | null = null;

function parseTier(raw: string | null): HardwareTier | null {
  if (raw === '1') return 1;
  if (raw === '2') return 2;
  if (raw === '3') return 3;
  return null;
}

/** Read manual tier override from localStorage (null when automatic detection is active). */
export function getTierOverride(): HardwareTier | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return null;
  }
  try {
    return parseTier(window.localStorage.getItem(HARDWARE_TIER_OVERRIDE_KEY));
  } catch {
    return null;
  }
}

/** Persist a manual tier override (1 | 2 | 3) or clear it with null. */
export function setTierOverride(tier: HardwareTier | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (tier === null) {
      window.localStorage.removeItem(HARDWARE_TIER_OVERRIDE_KEY);
    } else {
      window.localStorage.setItem(HARDWARE_TIER_OVERRIDE_KEY, String(tier));
    }
  } catch {
    // Storage unavailable (private mode or quota): notify listeners in-memory anyway.
  }

  if (cachedProbe) {
    cachedProbe = {
      ...cachedProbe,
      overrideTier: tier,
      tier: tier ?? cachedProbe.detectedTier
    };
  }
  window.dispatchEvent(new CustomEvent<HardwareTier | null>(TIER_CHANGE_EVENT, { detail: tier }));
}

/** Subscribe to instant tier override updates (e.g. from Dev Debug HUD). */
export function subscribeTierOverride(listener: (tier: HardwareTier | null) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<HardwareTier | null>;
    listener(custom.detail ?? getTierOverride());
  };
  window.addEventListener(TIER_CHANGE_EVENT, handler);
  return () => window.removeEventListener(TIER_CHANGE_EVENT, handler);
}

function probeWebGL2(): { webgl2: boolean; maxTextureSize: number; renderer: string; softwareRenderer: boolean } {
  if (typeof document === 'undefined') {
    return { webgl2: false, maxTextureSize: 0, renderer: 'non-browser', softwareRenderer: true };
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  try {
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) as WebGL2RenderingContext | null;
    if (!gl) {
      return { webgl2: false, maxTextureSize: 0, renderer: 'unavailable', softwareRenderer: true };
    }
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
    let renderer = '';
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugExt) {
      renderer = String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) || '');
    }
    if (!renderer) {
      renderer = String(gl.getParameter(gl.RENDERER) || '');
    }
    const softwareRenderer = isSoftwareRenderer(renderer);
    // Immediately release the probe WebGL context so it never consumes a GPU slot.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { webgl2: true, maxTextureSize, renderer, softwareRenderer };
  } catch {
    return { webgl2: false, maxTextureSize: 0, renderer: 'error', softwareRenderer: true };
  }
}

/** Sample initial FPS within a strict <= 90ms window so total probe stays well under 300ms. */
function sampleInitialFps(maxWindowMs = 85): Promise<number> {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    return Promise.resolve(60);
  }
  if (typeof document !== 'undefined' && document.hidden) {
    return Promise.resolve(60);
  }

  return new Promise<number>((resolve) => {
    const start = performance.now();
    let frames = 0;
    let rafId = 0;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timer);
      const elapsed = Math.max(1, performance.now() - start);
      if (frames <= 1) {
        resolve(60);
        return;
      }
      const fps = Math.round(((frames - 1) * 1000) / elapsed);
      resolve(Math.max(1, Math.min(240, fps)));
    };

    const timer = setTimeout(finish, maxWindowMs + 25);

    const step = (now: number) => {
      frames++;
      if (frames >= 5 || now - start >= maxWindowMs) {
        finish();
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
  });
}

export interface ClassificationInput {
  webgl2: boolean;
  maxTextureSize: number;
  softwareRenderer: boolean;
  webgpu: boolean;
  deviceMemoryGB: number | null;
  hardwareConcurrency: number;
  effectiveConnectionType: string;
  prefersReducedMotion: boolean;
  initialFps: number;
}

/** Pure deterministic classifier so unit tests can verify every tier boundary cleanly.
 *  Policy: Auto-Tier 3 (disabling WebGL <canvas> for 2D SVG fallback) ONLY triggers when WebGL2
 *  is unavailable. When WebGL2 exists but hardware/renderer is constrained (e.g. SwiftShader on CI,
 *  low RAM/CPU/FPS), we downgrade to Tier 2 (lightweight 3D <canvas>, DPR <= 1, shadows off).
 *  Users/teachers can still manually select Tier 3 via `setTierOverride(3)`.
 */
export function classifyHardware(input: ClassificationInput): { tier: HardwareTier; reasons: string[] } {
  const constrainedReasons: string[] = [];

  if (input.webgl2 && input.maxTextureSize > 0 && input.maxTextureSize < 2048) {
    constrainedReasons.push(`MAX_TEXTURE_SIZE thấp (${input.maxTextureSize}px)`);
  }
  if (input.softwareRenderer) {
    constrainedReasons.push('Đang dùng bộ dựng phần mềm (software rasterizer)');
  }
  if (input.deviceMemoryGB !== null && input.deviceMemoryGB <= 2) {
    constrainedReasons.push(`RAM thiết bị rất thấp (${input.deviceMemoryGB} GB)`);
  }
  if (input.hardwareConcurrency <= 2) {
    constrainedReasons.push(`Ít luồng CPU (${input.hardwareConcurrency} lõi)`);
  }
  if (input.initialFps > 0 && input.initialFps < 18) {
    constrainedReasons.push(`FPS khởi tạo rất thấp (${input.initialFps} FPS)`);
  }

  if (!input.webgl2) {
    return {
      tier: 3,
      reasons: ['Không hỗ trợ WebGL2', ...constrainedReasons]
    };
  }

  const tier2Reasons: string[] = [...constrainedReasons];

  if (input.deviceMemoryGB !== null && input.deviceMemoryGB > 2 && input.deviceMemoryGB <= 4) {
    tier2Reasons.push(`RAM thiết bị trung bình thấp (${input.deviceMemoryGB} GB)`);
  }
  if (input.hardwareConcurrency > 2 && input.hardwareConcurrency <= 4) {
    tier2Reasons.push(`CPU phổ thông (${input.hardwareConcurrency} lõi)`);
  }
  if (input.maxTextureSize >= 2048 && input.maxTextureSize < 4096) {
    tier2Reasons.push(`MAX_TEXTURE_SIZE giới hạn (${input.maxTextureSize}px)`);
  }
  if (['slow-2g', '2g', '3g'].includes(input.effectiveConnectionType)) {
    tier2Reasons.push(`Mạng băng thông thấp (${input.effectiveConnectionType})`);
  }
  if (input.prefersReducedMotion) {
    tier2Reasons.push('Người dùng bật chế độ giảm chuyển động (prefers-reduced-motion)');
  }
  if (input.initialFps >= 18 && input.initialFps < 38) {
    tier2Reasons.push(`FPS khởi tạo trung bình (${input.initialFps} FPS)`);
  }

  if (tier2Reasons.length > 0) {
    return { tier: 2, reasons: tier2Reasons };
  }

  return {
    tier: 1,
    reasons: [
      input.webgpu
        ? 'GPU hỗ trợ WebGL2 + WebGPU, đủ chuẩn Sa bàn 3D đầy đủ'
        : 'GPU hỗ trợ WebGL2 đầy đủ, tài nguyên đạt chuẩn Tier 1'
    ]
  };
}

/**
 * Probe hardware capabilities asynchronously in < 300ms and return the active HardwareProfile.
 */
export async function probeHardware(options?: { forceRefresh?: boolean }): Promise<HardwareProfile> {
  if (cachedProbe && !options?.forceRefresh) {
    const overrideTier = getTierOverride();
    return {
      ...cachedProbe,
      overrideTier,
      tier: overrideTier ?? cachedProbe.detectedTier
    };
  }
  if (inflightProbe && !options?.forceRefresh) {
    return inflightProbe;
  }

  inflightProbe = (async () => {
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const nav = (typeof navigator !== 'undefined' ? navigator : {}) as NavigatorExt;
    const glInfo = probeWebGL2();
    const webgpu = Boolean(nav.gpu);
    const deviceMemoryGB = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
    const hardwareConcurrency = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 ? nav.hardwareConcurrency : 4;
    const effectiveConnectionType = nav.connection?.effectiveType ?? 'unknown';
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const initialFps = await sampleInitialFps(85);
    const { tier: detectedTier, reasons } = classifyHardware({
      ...glInfo,
      webgpu,
      deviceMemoryGB,
      hardwareConcurrency,
      effectiveConnectionType,
      prefersReducedMotion,
      initialFps
    });

    const overrideTier = getTierOverride();
    const ended = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const profile: HardwareProfile = {
      tier: overrideTier ?? detectedTier,
      detectedTier,
      overrideTier,
      reasons,
      webgl2: glInfo.webgl2,
      maxTextureSize: glInfo.maxTextureSize,
      renderer: glInfo.renderer,
      softwareRenderer: glInfo.softwareRenderer,
      webgpu,
      deviceMemoryGB,
      hardwareConcurrency,
      effectiveConnectionType,
      prefersReducedMotion,
      initialFps,
      probeDurationMs: Math.round(ended - started)
    };

    cachedProbe = profile;
    inflightProbe = null;
    return profile;
  })();

  return inflightProbe;
}
