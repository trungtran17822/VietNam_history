/**
 * Lazy-Spawn Edge-AI Worker Client with RAM Time-Multiplexing & 90s Idle Auto-Termination.
 * - Spawns Dedicated Web Worker ONLY when QA Funnel, Quick Review, or Micro-Rubric calls it.
 * - Automatically terminates after 90 seconds of inactivity -> 0 MB RAM.
 * - Registers with `resourceArbiter`: when 3D Diorama or Storytime POV becomes active,
 *   calls `suspendAndTerminate()` immediately so Worker RAM drops to 0 MB.
 * - While such a media slot is held, it never (re)spawns the Worker: queries run on the light
 *   Int8 hybrid scorer inline (< 15 ms) instead, so time-multiplexing cannot be undone by a query.
 * - Any Worker failure (INIT error, termination mid-request, runtime error, no answer within
 *   REQUEST_TIMEOUT_MS) falls back to the same inline scorer instead of rejecting the caller, and
 *   the client stays inline for WORKER_RETRY_COOLDOWN_MS so each keystroke does not wait again.
 * - Concurrent first calls (search-as-you-type) share one INIT instead of each loading the index.
 */
import type { RubricItem } from '@schemas/index';
import { resourceArbiter } from '@packages/motion-engine/resourceArbiter';
import {
  queryHybridSemanticIndex,
  scoreRubricAnswer,
  type RubricScoreResult,
  type SemanticIndexData,
  type SemanticQueryResult
} from './hybridScorer';
import type { WebGpuAdapterConfig, WorkerRequest, WorkerResponse } from './semanticWorker';

const IDLE_TIMEOUT_MS = 90_000;
/** A Worker that has not answered by then is treated as lost (frozen tab, OOM-killed worker). */
export const REQUEST_TIMEOUT_MS = 8_000;
/** After a Worker failure, queries run inline for this long before a new Worker is tried. */
export const WORKER_RETRY_COOLDOWN_MS = 60_000;

interface PendingRequest {
  resolve: (res: WorkerResponse) => void;
  reject: (err: Error) => void;
}

export class EdgeAiWorkerClient {
  private worker: Worker | null = null;
  private initialized = false;
  /** The INIT in flight, shared by every caller that arrives before it settles. */
  private initPromise: Promise<void> | null = null;
  /** Epoch ms before which no Worker is spawned (set by a Worker failure, not by a 3D/POV suspend). */
  private retryAfter = 0;
  private pending = new Map<string, PendingRequest>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private fallbackIndex: SemanticIndexData | null = null;
  private indexUrl = './compiled/semantic-index.json';
  private webgpuConfig?: WebGpuAdapterConfig;

  constructor() {
    resourceArbiter.registerEdgeAiSuspend(() => {
      this.suspendAndTerminate();
    });
  }

  configure(options: { indexUrl?: string; webgpu?: WebGpuAdapterConfig }): void {
    if (options.indexUrl) this.indexUrl = options.indexUrl;
    if (options.webgpu) this.webgpuConfig = options.webgpu;
  }

  isRunning(): boolean {
    return this.worker !== null;
  }

  /** Immediately terminate Worker and clear RAM to 0 MB (called on 3D/POV active or 90s idle). */
  suspendAndTerminate(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore termination errors
      }
      this.worker = null;
    }
    this.initialized = false;
    this.initPromise = null;
    for (const [id, req] of this.pending.entries()) {
      req.reject(new Error('Edge-AI Worker suspended to free RAM for 3D/POV media'));
      this.pending.delete(id);
    }
    resourceArbiter.setWorkerStatus('TERMINATED (0MB)');
  }

  /** A Worker failed (timeout, runtime error, INIT error): answer inline for a while. */
  private backOff(): void {
    this.retryAfter = Date.now() + WORKER_RETRY_COOLDOWN_MS;
  }

  private bumpIdleTimer(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.suspendAndTerminate();
    }, IDLE_TIMEOUT_MS);
  }

  private async ensureWorker(): Promise<Worker | null> {
    if (typeof Worker === 'undefined') return null;
    if (Date.now() < this.retryAfter) return null;
    // A 3D scene or POV holds the RAM: do not spawn a Worker it would have to evict again.
    if (resourceArbiter.isMediaActive()) {
      if (this.worker) this.suspendAndTerminate();
      return null;
    }
    if (this.worker && this.initialized) {
      this.bumpIdleTimer();
      return this.worker;
    }
    if (!this.worker) {
      this.worker = new Worker(new URL('./semanticWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.ok) entry.resolve(msg);
        else entry.reject(new Error(msg.error));
      };
      this.worker.onerror = (err) => {
        this.backOff();
        for (const [id, req] of this.pending.entries()) {
          req.reject(new Error(err.message || 'Worker runtime error'));
          this.pending.delete(id);
        }
        this.suspendAndTerminate();
      };
      resourceArbiter.setWorkerStatus('ACTIVE');
    }
    if (!this.initialized) {
      if (!this.initPromise) {
        const worker = this.worker;
        const resolvedUrl =
          typeof window !== 'undefined' ? new URL(this.indexUrl, window.location.href).href : this.indexUrl;
        const init = this.dispatch({
          id: this.nextId(),
          type: 'INIT',
          indexUrl: resolvedUrl,
          webgpu: this.webgpuConfig
        }).then(
          () => {
            // Suspended (3D/POV, timeout) while INIT was in flight: that Worker is gone and the next
            // one must run INIT itself, so `initialized` stays false.
            if (this.worker === worker) this.initialized = true;
          },
          (err: unknown) => {
            // A Worker that cannot load its index is useless: free it now (no idle timer was armed
            // yet). A Worker already replaced was suspended for 3D/POV, which is not a failure.
            if (this.worker === worker) {
              this.suspendAndTerminate();
              this.backOff();
            }
            throw err;
          }
        );
        this.initPromise = init;
        const clear = () => {
          if (this.initPromise === init) this.initPromise = null;
        };
        init.then(clear, clear);
      }
      await this.initPromise;
      if (!this.initialized || !this.worker) return null;
    }
    this.bumpIdleTimer();
    return this.worker;
  }

  private nextId(): string {
    return `eai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  private dispatch(req: WorkerRequest): Promise<WorkerResponse> {
    return new Promise<WorkerResponse>((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Worker not available'));
        return;
      }
      const timer = setTimeout(() => {
        if (!this.pending.has(req.id)) return;
        this.pending.delete(req.id);
        reject(new Error(`Edge-AI Worker did not answer within ${REQUEST_TIMEOUT_MS} ms`));
        // A silent worker is not trusted again: free it, and answer inline until the cooldown ends.
        this.backOff();
        this.suspendAndTerminate();
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(req.id, {
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        }
      });
      try {
        this.worker.postMessage(req);
      } catch (err) {
        this.pending.get(req.id)?.reject(err instanceof Error ? err : new Error(String(err)));
        this.pending.delete(req.id);
      }
    });
  }

  /** Runs `request` on the Worker; null means "use the inline scorer" (no Worker, or it failed). */
  private async viaWorker<T>(request: (worker: Worker) => Promise<T | null>): Promise<T | null> {
    try {
      const worker = await this.ensureWorker();
      return worker ? await request(worker) : null;
    } catch {
      return null;
    }
  }

  /** Semantic search over pre-computed Int8 index (runs in Dedicated Web Worker when available). */
  async querySemantic(query: string, topK = 5, injectedIndex?: SemanticIndexData): Promise<SemanticQueryResult> {
    if (injectedIndex) this.fallbackIndex = injectedIndex;
    const viaWorker = await this.viaWorker(async () => {
      const res = await this.dispatch({ id: this.nextId(), type: 'QUERY_SEMANTIC', query, topK });
      return res.ok && res.type === 'QUERY_SEMANTIC' ? res.result : null;
    });
    if (viaWorker) return viaWorker;
    const index = this.fallbackIndex ?? (await this.loadFallbackIndex());
    // No index (offline on a first visit, server error): no hits, so the funnel moves on to its
    // remote tier or its "not found" answer instead of failing silently.
    if (!index) return { query, mode: 'hybrid-int8', latencyMs: 0, hits: [] };
    return queryHybridSemanticIndex(index, query, topK);
  }

  /** Main-thread copy of the index for the inline scorer; null when it cannot be loaded (not cached). */
  private async loadFallbackIndex(): Promise<SemanticIndexData | null> {
    try {
      const res = await fetch(this.indexUrl);
      if (!res.ok) return null;
      this.fallbackIndex = (await res.json()) as SemanticIndexData;
      return this.fallbackIndex;
    } catch {
      return null;
    }
  }

  /** Score a short student answer against a Micro-Rubric off the Main Thread. */
  async scoreRubric(answerText: string, rubric: RubricItem): Promise<RubricScoreResult> {
    const viaWorker = await this.viaWorker(async () => {
      const res = await this.dispatch({ id: this.nextId(), type: 'SCORE_RUBRIC', answerText, rubric });
      return res.ok && res.type === 'SCORE_RUBRIC' ? res.result : null;
    });
    return viaWorker ?? scoreRubricAnswer(answerText, rubric);
  }
}

export const workerClient = new EdgeAiWorkerClient();
