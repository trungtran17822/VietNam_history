// CS-03: the device profile. One probe per page load decides the starting quality and the render budget:
// a software rasteriser (SwiftShader, llvmpipe: CI, VMs, old school PCs) or a GPU on the blocklist starts low;
// anything else starts high. The scene then lowers itself further when it cannot hold its frame rate.
// Pure helpers (no DOM) are tested in device.test.ts; `probeDevice` needs a canvas and a WebGL context.
import type { Quality } from '../scene/silk-map';

export type DeviceProfile = {
  /** 'software' = no GPU acceleration, 'weak' = a known slow GPU, 'ok' = a normal GPU, 'unknown' = WebGL refused. */
  tier: 'software' | 'weak' | 'ok' | 'unknown';
  /** The unmasked renderer string, when the browser exposes it. */
  renderer: string;
  /** Quality the scene starts with. */
  quality: Quality;
  /** How many of the plan's props and units to draw (1 = all). */
  density: number;
  /** Device pixel ratio the renderer may use. */
  pixelRatio: number;
  /** Whether dynamic shadows may be on. */
  shadows: boolean;
};

// GPUs that are technically accelerated but too slow for the full table (old integrated chips, low-end mobile).
// Android reports "Adreno (TM) 506": the old `adreno [2-6]` never matched that form (so weak Adrenos got
// the full table) and would have flagged the strong 640-690 series. Low-end = Adreno 2xx-5xx and 60x-61x,
// Mali-4xx/T-series and the entry Bifrost/Valhall G31/G51/G52/G57.
const WEAK = /mali-[4-9]\d\d|mali-t|mali-g(?:31|51|52|57)\b|adreno (?:\(tm\) )?(?:[2-5]\d\d|6[01]\d)\b|powervr sgx|powervr rogue ge8|intel\(r\) hd graphics [2-5]|intel hd graphics [2-5]|gma 9|vivante|videocore|\b[23]08\b/i;
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|offscreen/i;

/** Classifies a WebGL renderer string (WEBGL_debug_renderer_info). */
export function classifyRenderer(renderer: string): DeviceProfile['tier'] {
  if (!renderer) return 'unknown';
  if (SOFTWARE.test(renderer)) return 'software';
  if (WEAK.test(renderer)) return 'weak';
  return 'ok';
}

/** The starting profile for a tier; `devicePixelRatio` is the screen's. */
export function profileFor(tier: DeviceProfile['tier'], renderer = '', devicePixelRatio = 1): DeviceProfile {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (tier === 'software') return { tier, renderer, quality: 'low', density: 0.55, pixelRatio: 1, shadows: false };
  if (tier === 'weak') return { tier, renderer, quality: 'low', density: 0.75, pixelRatio: Math.min(dpr, 1), shadows: false };
  if (tier === 'unknown') return { tier, renderer, quality: 'low', density: 0.75, pixelRatio: 1, shadows: false };
  return { tier, renderer, quality: 'high', density: 1, pixelRatio: Math.min(dpr, 1.5), shadows: true };
}

let cached: DeviceProfile | null = null;

/** Probes the device once per page load: a throwaway canvas and WebGL context, then the profile. */
export function probeDevice(): DeviceProfile {
  if (cached) return cached;
  let renderer = '';
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || '') : '';
      gl.getExtension('WEBGL_lose_context')?.loseContext(); // free the throwaway context at once
    }
  } catch {
    renderer = '';
  }
  cached = profileFor(classifyRenderer(renderer), renderer, typeof window === 'undefined' ? 1 : window.devicePixelRatio);
  return cached;
}

/** The profile with the user's quality choice applied (the header menu's "Đồ hoạ" switch wins). */
export function withChoice(profile: DeviceProfile, choice: Quality): DeviceProfile {
  if (choice === 'low') return { ...profile, quality: 'low', density: Math.min(profile.density, 0.75), pixelRatio: Math.min(profile.pixelRatio, 1), shadows: false };
  // "Cao" on a software rasteriser stays low: the full table would crawl there.
  if (profile.tier === 'software' || profile.tier === 'unknown') return profile;
  return { ...profile, quality: 'high', density: 1, pixelRatio: Math.min(profile.pixelRatio, 1.5), shadows: true };
}

/** The next profile down after a slow stretch, or null when already at the floor. */
export function degrade(profile: DeviceProfile): DeviceProfile | null {
  if (profile.density > 0.75) return { ...profile, density: 0.75, pixelRatio: Math.min(profile.pixelRatio, 1) };
  if (profile.quality === 'high') return { ...profile, quality: 'low', density: Math.min(profile.density, 0.75), pixelRatio: Math.min(profile.pixelRatio, 1), shadows: false };
  if (profile.density > 0.55) return { ...profile, density: 0.55 };
  return null;
}

/** A short Vietnamese description for the header menu. */
export function describeDevice(profile: DeviceProfile): string {
  const tier = { software: 'không tăng tốc phần cứng', weak: 'GPU yếu', ok: 'GPU', unknown: 'chưa rõ GPU' }[profile.tier];
  return `${tier} · mức ${Math.round(profile.density * 100)}%`;
}
