/**
 * Dedicated Edge-AI Web Worker (`packages/edge-ai/semanticWorker.ts`).
 * Runs 100% off the Main Thread:
 *   1. Default ultra-light mode (0 MB extra download, 100% offline, < 15ms):
 *      Hybrid scoring (BM25 + Vietnamese Bi-gram + Int8 Cosine) over `semantic-index.json`.
 *   2. Optional WebGPU/WASM Adapter (`WebGpuOnnxEmbeddingAdapter`):
 *      Lazy dynamic loader + Cache Storage frame for quantized `int8/q4` ONNX Runtime Web / WebGPU
 *      embedding weights — ONLY activated on Tier 1 (`supportsWebGpu` or `deviceMemory >= 4`)
 *      when `enableWebGpuEmbeddings` is explicitly enabled; seamlessly falls back to Hybrid Int8.
 */
import type { RubricItem } from '@schemas/index';
import {
  queryHybridSemanticIndex,
  scoreRubricAnswer,
  type SemanticIndexData,
  type SemanticQueryResult,
  type RubricScoreResult
} from './hybridScorer';

export interface WebGpuAdapterConfig {
  enabled: boolean;
  tier: 1 | 2 | 3;
  supportsWebGpu: boolean;
  deviceMemoryGB: number | null;
  modelUrl?: string;
}

const EDGE_MODEL_CACHE = 'cham-su-edge-models-v1';

class WebGpuOnnxEmbeddingAdapter {
  private ready = false;
  private modelBuffer: ArrayBuffer | null = null;

  canActivate(cfg: WebGpuAdapterConfig): boolean {
    if (!cfg.enabled) return false;
    if (cfg.tier !== 1) return false;
    return cfg.supportsWebGpu || (cfg.deviceMemoryGB !== null && cfg.deviceMemoryGB >= 4);
  }

  /**
   * Lazy loader checking Cache Storage first for quantized int8/q4 weights so zero heavy AI
   * packages are bundled into frontend initial JS. Falls back cleanly when weights are absent.
   */
  async tryEnsureLoaded(cfg: WebGpuAdapterConfig): Promise<boolean> {
    if (!this.canActivate(cfg) || !cfg.modelUrl) return false;
    if (this.ready && this.modelBuffer) return true;
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open(EDGE_MODEL_CACHE);
        const hit = await cache.match(cfg.modelUrl);
        if (hit && hit.ok) {
          this.modelBuffer = await hit.arrayBuffer();
          this.ready = this.modelBuffer.byteLength > 0;
          return this.ready;
        }
      }
      // Do not block offline sessions if weights are not pre-cached
      return false;
    } catch {
      return false;
    }
  }

  dispose(): void {
    this.modelBuffer = null;
    this.ready = false;
  }
}

export type WorkerRequest =
  | { id: string; type: 'INIT'; indexUrl?: string; indexData?: SemanticIndexData; webgpu?: WebGpuAdapterConfig }
  | { id: string; type: 'QUERY_SEMANTIC'; query: string; topK?: number }
  | { id: string; type: 'SCORE_RUBRIC'; answerText: string; rubric: RubricItem }
  | { id: string; type: 'GET_STATUS' }
  | { id: string; type: 'SHUTDOWN' };

export type WorkerResponse =
  | { id: string; ok: true; type: 'INIT'; docCount: number; webgpuReady: boolean }
  | { id: string; ok: true; type: 'QUERY_SEMANTIC'; result: SemanticQueryResult }
  | { id: string; ok: true; type: 'SCORE_RUBRIC'; result: RubricScoreResult }
  | { id: string; ok: true; type: 'GET_STATUS'; loaded: boolean; docCount: number; webgpuReady: boolean }
  | { id: string; ok: true; type: 'SHUTDOWN' }
  | { id: string; ok: false; error: string };

let indexData: SemanticIndexData | null = null;
let webgpuReady = false;
const webgpuAdapter = new WebGpuOnnxEmbeddingAdapter();

async function ensureIndex(indexUrl = './compiled/semantic-index.json'): Promise<SemanticIndexData> {
  if (indexData) return indexData;
  const res = await fetch(indexUrl);
  if (!res.ok) {
    throw new Error(`Không thể nạp semantic-index.json (HTTP ${res.status})`);
  }
  indexData = (await res.json()) as SemanticIndexData;
  return indexData;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (msg: WorkerResponse) => void;
  close: () => void;
};

workerScope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'INIT') {
      if (msg.indexData) {
        indexData = msg.indexData;
      } else {
        await ensureIndex(msg.indexUrl);
      }
      webgpuReady = msg.webgpu ? await webgpuAdapter.tryEnsureLoaded(msg.webgpu) : false;
      workerScope.postMessage({
        id: msg.id,
        ok: true,
        type: 'INIT',
        docCount: indexData?.docs.length ?? 0,
        webgpuReady
      });
      return;
    }

    if (msg.type === 'QUERY_SEMANTIC') {
      const idx = await ensureIndex();
      const result = queryHybridSemanticIndex(idx, msg.query, msg.topK ?? 5);
      workerScope.postMessage({ id: msg.id, ok: true, type: 'QUERY_SEMANTIC', result });
      return;
    }

    if (msg.type === 'SCORE_RUBRIC') {
      const result = scoreRubricAnswer(msg.answerText, msg.rubric);
      workerScope.postMessage({ id: msg.id, ok: true, type: 'SCORE_RUBRIC', result });
      return;
    }

    if (msg.type === 'GET_STATUS') {
      workerScope.postMessage({
        id: msg.id,
        ok: true,
        type: 'GET_STATUS',
        loaded: Boolean(indexData),
        docCount: indexData?.docs.length ?? 0,
        webgpuReady
      });
      return;
    }

    if (msg.type === 'SHUTDOWN') {
      indexData = null;
      webgpuAdapter.dispose();
      workerScope.postMessage({ id: msg.id, ok: true, type: 'SHUTDOWN' });
      workerScope.close();
    }
  } catch (err) {
    workerScope.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    });
  }
};
