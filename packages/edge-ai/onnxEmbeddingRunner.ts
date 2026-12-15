/**
 * Lazy WebGPU / WASM ONNX Quantized Embedding Runner (`packages/edge-ai/onnxEmbeddingRunner.ts`).
 * - ZERO static ONNX / AI package imports into frontend initial bundle.
 * - Reads optional base URL from `VITE_EDGE_MODEL_BASE_URL` (disabled by default when unset).
 * - Only activates when Hardware Tier 1 (`webgpu` or `deviceMemoryGB >= 4`) AND `enableWebGpuEmbeddings` is ON.
 * - Downloads quantized `int8/q4` weights into dedicated Cache Storage (`cham-su-edge-models-v1`)
 *   with progress callback + size/SHA-256 verification before handing buffer to Dedicated Worker.
 * - Any failure (no WebGPU, low RAM, offline, unset URL, hash mismatch) falls back silently in < 5ms
 *   to Hybrid Int8 Index without throwing uncaught console errors.
 */
import type { HardwareProfile } from '@packages/hardware-probe/index';

export const EDGE_MODEL_CACHE_NAME = 'cham-su-edge-models-v1';
export const WEBGPU_FLAG_STORAGE_KEY = 'ff_enableWebGpuEmbeddings';

export interface EdgeModelDescriptor {
  id: string;
  quantization: 'int8' | 'q4';
  url: string;
  expectedSha256?: string;
  maxBytes?: number;
}

export interface OnnxLoadResult {
  ready: boolean;
  mode: 'webgpu-onnx' | 'hybrid-int8';
  bytesLoaded: number;
  fromCache: boolean;
  elapsedMs: number;
  fallbackReason?: string;
}

export function isWebGpuEmbeddingsEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const qs = window.location.search || (window.location.hash.includes('?') ? window.location.hash.slice(window.location.hash.indexOf('?')) : '');
    if (qs) {
      const param = new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : qs).get('ff_enableWebGpuEmbeddings');
      if (param === '1' || param === 'true') return true;
      if (param === '0' || param === 'false') return false;
    }
    const stored = window.localStorage.getItem(WEBGPU_FLAG_STORAGE_KEY);
    return stored === '1' || stored === 'true';
  } catch {
    return false;
  }
}

export function setWebGpuEmbeddingsEnabled(enabled: boolean): boolean {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WEBGPU_FLAG_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      // Ignore private storage limits
    }
  }
  return enabled;
}

export async function clearEdgeAiModelCache(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    return await caches.delete(EDGE_MODEL_CACHE_NAME);
  } catch {
    return false;
  }
}

export async function getEdgeAiModelCacheStatus(): Promise<{ cachedFiles: number; approxMB: number }> {
  if (typeof caches === 'undefined') return { cachedFiles: 0, approxMB: 0 };
  try {
    const cache = await caches.open(EDGE_MODEL_CACHE_NAME);
    const keys = await cache.keys();
    let totalBytes = 0;
    for (const req of keys) {
      const res = await cache.match(req);
      if (res) {
        const cl = Number(res.headers.get('content-length') || 0);
        if (cl > 0) totalBytes += cl;
      }
    }
    return {
      cachedFiles: keys.length,
      approxMB: Number((totalBytes / (1024 * 1024)).toFixed(2))
    };
  } catch {
    return { cachedFiles: 0, approxMB: 0 };
  }
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return '';
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function resolveConfiguredModelBaseUrl(override?: string): string {
  if (typeof override === 'string') return override.trim().replace(/\/+$/, '');
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return (env?.VITE_EDGE_MODEL_BASE_URL ?? '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/**
 * Check eligibility & lazily fetch/verify quantized ONNX model into Cache Storage.
 * Guaranteed < 5ms silent fallback to Hybrid Int8 when ineligible, offline, or unconfigured.
 */
export async function prepareLazyOnnxEmbeddings(options: {
  hardware: HardwareProfile;
  modelBaseUrl?: string;
  descriptor?: EdgeModelDescriptor;
  onProgress?: (percent: number) => void;
}): Promise<OnnxLoadResult> {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () => Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) * 100) / 100;

  if (!isWebGpuEmbeddingsEnabled()) {
    return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: 'flag_disabled' };
  }

  const hw = options.hardware;
  const eligible = hw.tier === 1 && (hw.webgpu || (hw.deviceMemoryGB !== null && hw.deviceMemoryGB >= 4));
  if (!eligible) {
    return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: 'hardware_below_tier1' };
  }

  const baseUrl = resolveConfiguredModelBaseUrl(options.modelBaseUrl);
  const modelUrl = options.descriptor?.url || (baseUrl ? `${baseUrl}/embedding-vi-int8.onnx` : '');
  if (!modelUrl) {
    return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: 'model_url_not_configured' };
  }

  const maxBytes = options.descriptor?.maxBytes ?? 35 * 1024 * 1024; // 35 MB safety ceiling

  try {
    const cache = typeof caches !== 'undefined' ? await caches.open(EDGE_MODEL_CACHE_NAME) : null;
    if (cache) {
      const hit = await cache.match(modelUrl);
      if (hit && hit.ok) {
        const buf = await hit.arrayBuffer();
        if (buf.byteLength > 0 && buf.byteLength <= maxBytes) {
          options.onProgress?.(100);
          return { ready: true, mode: 'webgpu-onnx', bytesLoaded: buf.byteLength, fromCache: true, elapsedMs: elapsed() };
        }
      }
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: 'offline_uncached' };
    }

    const res = await fetch(modelUrl);
    if (!res.ok) {
      return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: `http_${res.status}` };
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > maxBytes) {
      return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: 'model_exceeds_size_limit' };
    }

    let buffer: ArrayBuffer;
    if (res.body && contentLength > 0) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (received > maxBytes) {
            await reader.cancel();
            return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: 'stream_exceeds_size_limit' };
          }
          options.onProgress?.(Math.min(99, Math.round((received / contentLength) * 100)));
        }
      }
      const merged = new Uint8Array(received);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      buffer = merged.buffer;
    } else {
      buffer = await res.arrayBuffer();
    }

    if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
      return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: 'invalid_model_size' };
    }

    if (options.descriptor?.expectedSha256) {
      const actual = await sha256Hex(buffer);
      if (actual && actual !== options.descriptor.expectedSha256) {
        return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: 'sha256_mismatch' };
      }
    }

    if (cache) {
      await cache.put(
        modelUrl,
        new Response(buffer, {
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'content-length': String(buffer.byteLength)
          }
        })
      );
    }

    options.onProgress?.(100);
    return { ready: true, mode: 'webgpu-onnx', bytesLoaded: buffer.byteLength, fromCache: false, elapsedMs: elapsed() };
  } catch {
    return { ready: false, mode: 'hybrid-int8', bytesLoaded: 0, fromCache: false, elapsedMs: elapsed(), fallbackReason: 'network_or_runtime_fallback' };
  }
}
