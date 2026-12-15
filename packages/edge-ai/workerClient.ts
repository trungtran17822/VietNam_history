/**
 * Lazy-Spawn Edge-AI Worker Client with RAM Time-Multiplexing & 90s Idle Auto-Termination.
 * - Spawns Dedicated Web Worker ONLY when QA Funnel, Quick Review, or Micro-Rubric calls it.
 * - Automatically terminates after 90 seconds of inactivity -> 0 MB RAM.
 * - Registers with `resourceArbiter`: when 3D Diorama or Storytime POV becomes active,
 *   calls `suspendAndTerminate()` immediately so Worker RAM drops to 0 MB.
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

interface PendingRequest {
  resolve: (res: WorkerResponse) => void;
  reject: (err: Error) => void;
}

export class EdgeAiWorkerClient {
  private worker: Worker | null = null;
  private initialized = false;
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
    for (const [id, req] of this.pending.entries()) {
      req.reject(new Error('Edge-AI Worker suspended to free RAM for 3D/POV media'));
      this.pending.delete(id);
    }
    resourceArbiter.setWorkerStatus('TERMINATED (0MB)');
  }

  private bumpIdleTimer(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.suspendAndTerminate();
    }, IDLE_TIMEOUT_MS);
  }

  private async ensureWorker(): Promise<Worker | null> {
    if (typeof Worker === 'undefined') return null;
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
        for (const [id, req] of this.pending.entries()) {
          req.reject(new Error(err.message || 'Worker runtime error'));
          this.pending.delete(id);
        }
        this.suspendAndTerminate();
      };
      resourceArbiter.setWorkerStatus('ACTIVE');
    }
    if (!this.initialized) {
      const resolvedUrl =
        typeof window !== 'undefined' ? new URL(this.indexUrl, window.location.href).href : this.indexUrl;
      await this.dispatch({
        id: this.nextId(),
        type: 'INIT',
        indexUrl: resolvedUrl,
        webgpu: this.webgpuConfig
      });
      this.initialized = true;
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
      this.pending.set(req.id, { resolve, reject });
      this.worker.postMessage(req);
    });
  }

  /** Semantic search over pre-computed Int8 index (runs in Dedicated Web Worker when available). */
  async querySemantic(query: string, topK = 5, injectedIndex?: SemanticIndexData): Promise<SemanticQueryResult> {
    if (injectedIndex) this.fallbackIndex = injectedIndex;
    const worker = await this.ensureWorker();
    if (worker) {
      const res = await this.dispatch({ id: this.nextId(), type: 'QUERY_SEMANTIC', query, topK });
      if (res.ok && res.type === 'QUERY_SEMANTIC') return res.result;
    }
    if (!this.fallbackIndex) {
      const fetched = await fetch(this.indexUrl);
      this.fallbackIndex = (await fetched.json()) as SemanticIndexData;
    }
    return queryHybridSemanticIndex(this.fallbackIndex, query, topK);
  }

  /** Score a short student answer against a Micro-Rubric off the Main Thread. */
  async scoreRubric(answerText: string, rubric: RubricItem): Promise<RubricScoreResult> {
    const worker = await this.ensureWorker();
    if (worker) {
      const res = await this.dispatch({ id: this.nextId(), type: 'SCORE_RUBRIC', answerText, rubric });
      if (res.ok && res.type === 'SCORE_RUBRIC') return res.result;
    }
    return scoreRubricAnswer(answerText, rubric);
  }
}

export const workerClient = new EdgeAiWorkerClient();
