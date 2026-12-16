// Edge-AI device cases: renderer classification on real WebGL strings, and the Worker client's
// fallbacks (media slot held, INIT failure, silent Worker, suspension during INIT).
import { afterEach, describe, expect, it, vi } from 'vitest';
import semanticIndexJson from '@content/compiled/semantic-index.json';
import { classifyHardware, isSoftwareRenderer } from '@packages/hardware-probe/index';
import { resourceArbiter } from '@packages/motion-engine/resourceArbiter';
import { EdgeAiWorkerClient, REQUEST_TIMEOUT_MS, WORKER_RETRY_COOLDOWN_MS } from '@packages/edge-ai/workerClient';
import type { SemanticIndexData } from '@packages/edge-ai/hybridScorer';
import { classifyRenderer } from './device';

const INDEX = semanticIndexJson as unknown as SemanticIndexData;
const QUERY = 'Chính sách kinh tế mới NEP của Lênin năm 1921';

describe('renderer strings → device class', () => {
  it('treats Mesa hardware drivers on Linux as GPUs, and only Mesa software paths as software', () => {
    for (const hw of [
      'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)',
      'ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 15.0.7, DRM 3.49), OpenGL 4.6)',
      'Mesa Intel(R) Xe Graphics (TGL GT2)'
    ]) {
      expect(isSoftwareRenderer(hw), hw).toBe(false);
      expect(classifyRenderer(hw), hw).toBe('ok');
    }
    for (const sw of [
      'ANGLE (Mesa, llvmpipe (LLVM 15.0.7, 256 bits), OpenGL 4.5)',
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      'softpipe',
      'Microsoft Basic Render Driver'
    ]) {
      expect(isSoftwareRenderer(sw), sw).toBe(true);
      expect(classifyRenderer(sw), sw).toBe('software');
    }
  });

  it('flags low-end mobile GPUs in their real "(TM)" form, not the strong ones', () => {
    for (const weak of ['Adreno (TM) 506', 'Adreno (TM) 610', 'ANGLE (Qualcomm, Adreno (TM) 308)', 'Mali-G52', 'Mali-G57 MC2', 'Mali-400 MP', 'Mali-T720']) {
      expect(classifyRenderer(weak), weak).toBe('weak');
    }
    for (const ok of ['Adreno (TM) 650', 'Adreno (TM) 660', 'Adreno (TM) 730', 'Mali-G78 MP14', 'Mali-G710', 'Apple GPU']) {
      expect(classifyRenderer(ok), ok).toBe('ok');
    }
  });

  it('keeps a Linux laptop with a Mesa hardware driver on Tier 1', () => {
    const renderer = 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)';
    const { tier } = classifyHardware({
      webgl2: true,
      maxTextureSize: 16384,
      softwareRenderer: isSoftwareRenderer(renderer),
      webgpu: false,
      deviceMemoryGB: 8,
      hardwareConcurrency: 8,
      effectiveConnectionType: '4g',
      prefersReducedMotion: false,
      initialFps: 60
    });
    expect(tier).toBe(1);
  });
});

type Reply = (req: { id: string; type: string }) => unknown;

/** A stand-in Dedicated Worker: `reply` decides each answer (undefined = stay silent). */
function installFakeWorker(reply: Reply) {
  const spawned: FakeWorker[] = [];
  class FakeWorker {
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onerror: ((err: { message: string }) => void) | null = null;
    terminated = false;
    received: string[] = [];
    constructor() {
      spawned.push(this);
    }
    postMessage(req: { id: string; type: string }) {
      this.received.push(req.type);
      const answer = reply(req);
      if (answer !== undefined) queueMicrotask(() => this.onmessage?.({ data: answer }));
    }
    terminate() {
      this.terminated = true;
    }
  }
  vi.stubGlobal('Worker', FakeWorker);
  return spawned;
}

describe('Edge-AI Worker client fallbacks', () => {
  afterEach(() => {
    resourceArbiter.releaseMediaSlot('test-media');
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('never spawns the Worker while a 3D/POV media slot holds the RAM, and still answers', async () => {
    const spawned = installFakeWorker(() => undefined);
    const client = new EdgeAiWorkerClient();
    resourceArbiter.acquireMediaSlot('test-media');
    const res = await client.querySemantic(QUERY, 3, INDEX);
    expect(spawned).toHaveLength(0);
    expect(client.isRunning()).toBe(false);
    expect(res.hits[0].deepLink.id).toBe('bai-1-lien-xo');
  });

  it('falls back to the inline scorer and frees the Worker when INIT fails', async () => {
    const spawned = installFakeWorker((req) => ({ id: req.id, ok: false, error: 'index 404' }));
    const client = new EdgeAiWorkerClient();
    const res = await client.querySemantic(QUERY, 3, INDEX);
    expect(res.hits[0].deepLink.id).toBe('bai-1-lien-xo');
    expect(spawned[0].terminated).toBe(true);
    expect(client.isRunning()).toBe(false);
  });

  it('gives up on a silent Worker after the request timeout and answers inline', async () => {
    vi.useFakeTimers();
    const spawned = installFakeWorker((req) =>
      req.type === 'INIT' ? { id: req.id, ok: true, type: 'INIT', docCount: 1, webgpuReady: false } : undefined
    );
    const client = new EdgeAiWorkerClient();
    const pending = client.querySemantic(QUERY, 3, INDEX);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
    const res = await pending;
    expect(res.hits[0].deepLink.id).toBe('bai-1-lien-xo');
    expect(spawned[0].terminated).toBe(true);
    expect(client.isRunning()).toBe(false);
  });

  it('re-runs INIT on the next Worker when the first was suspended mid-INIT', async () => {
    let first = true;
    const spawned = installFakeWorker((req) => {
      if (req.type === 'INIT' && first) {
        first = false;
        // A 3D scene opens while INIT is in flight.
        resourceArbiter.acquireMediaSlot('test-media');
        return undefined;
      }
      if (req.type === 'INIT') return { id: req.id, ok: true, type: 'INIT', docCount: 1, webgpuReady: false };
      return { id: req.id, ok: true, type: 'QUERY_SEMANTIC', result: { hits: [], latencyMs: 0 } };
    });
    const client = new EdgeAiWorkerClient();
    const firstRes = await client.querySemantic(QUERY, 3, INDEX);
    expect(firstRes.hits[0].deepLink.id).toBe('bai-1-lien-xo');
    expect(spawned[0].terminated).toBe(true);

    resourceArbiter.releaseMediaSlot('test-media');
    await client.querySemantic(QUERY, 3, INDEX);
    expect(spawned).toHaveLength(2);
    expect(spawned[1].received).toEqual(['INIT', 'QUERY_SEMANTIC']);
    client.suspendAndTerminate();
  });
  it('shares one INIT between queries typed before the Worker is ready', async () => {
    const spawned = installFakeWorker((req) =>
      req.type === 'INIT'
        ? { id: req.id, ok: true, type: 'INIT', docCount: 1, webgpuReady: false }
        : { id: req.id, ok: true, type: 'QUERY_SEMANTIC', result: { query: '', mode: 'hybrid-int8', latencyMs: 1, hits: [] } }
    );
    const client = new EdgeAiWorkerClient();
    await Promise.all(['Ng', 'Ngọ', 'Ngọc', 'Ngọc Hồi'].map((q) => client.querySemantic(q, 3, INDEX)));
    expect(spawned).toHaveLength(1);
    expect(spawned[0].received.filter((t) => t === 'INIT')).toHaveLength(1);
    expect(spawned[0].received.filter((t) => t === 'QUERY_SEMANTIC')).toHaveLength(4);
    client.suspendAndTerminate();
  });

  it('answers inline during the cooldown after a silent Worker, then tries a new Worker', async () => {
    vi.useFakeTimers();
    const spawned = installFakeWorker((req) =>
      req.type === 'INIT' ? { id: req.id, ok: true, type: 'INIT', docCount: 1, webgpuReady: false } : undefined
    );
    const client = new EdgeAiWorkerClient();
    const first = client.querySemantic(QUERY, 3, INDEX);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
    await first;
    // The next keystroke does not wait another REQUEST_TIMEOUT_MS on a fresh Worker.
    const second = await client.querySemantic(QUERY, 3, INDEX);
    expect(second.hits[0].deepLink.id).toBe('bai-1-lien-xo');
    expect(spawned).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(WORKER_RETRY_COOLDOWN_MS);
    const third = client.querySemantic(QUERY, 3, INDEX);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
    await third;
    expect(spawned).toHaveLength(2);
  });

  it('a 3D/POV suspend is not a failure: the next query may spawn a Worker at once', async () => {
    const spawned = installFakeWorker((req) => {
      if (req.type === 'INIT') {
        resourceArbiter.acquireMediaSlot('test-media');
        return undefined;
      }
      return undefined;
    });
    const client = new EdgeAiWorkerClient();
    await client.querySemantic(QUERY, 3, INDEX);
    resourceArbiter.releaseMediaSlot('test-media');
    const respawned = installFakeWorker((req) =>
      req.type === 'INIT'
        ? { id: req.id, ok: true, type: 'INIT', docCount: 1, webgpuReady: false }
        : { id: req.id, ok: true, type: 'QUERY_SEMANTIC', result: { query: '', mode: 'hybrid-int8', latencyMs: 1, hits: [] } }
    );
    await client.querySemantic(QUERY, 3, INDEX);
    expect(spawned).toHaveLength(1);
    expect(spawned[0].terminated).toBe(true);
    expect(respawned).toHaveLength(1);
    expect(respawned[0].received).toEqual(['INIT', 'QUERY_SEMANTIC']);
    client.suspendAndTerminate();
  });

  it('returns no hits instead of throwing when the index cannot be loaded', async () => {
    vi.stubGlobal('Worker', undefined);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const client = new EdgeAiWorkerClient();
    const res = await client.querySemantic(QUERY, 3);
    expect(res.hits).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    expect((await client.querySemantic(QUERY, 3)).hits).toEqual([]);
  });
});
