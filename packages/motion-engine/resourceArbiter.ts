/**
 * Time-Multiplexing RAM Resource Arbiter (Anti-OOM for 3–4 GB RAM iPads & Phones).
 * Coordinates GPU/RAM residency between Heavy Media (3D Diorama / Storytime POV)
 * and the Edge-AI Semantic Worker:
 *   - Whenever a 3D scene or Storytime POV acquires a media slot -> immediately invokes
 *     all registered Edge-AI suspend/terminate hooks so Worker RAM drops to 0 MB.
 *   - Reports live `Worker RAM: TERMINATED (0MB)` vs `Worker RAM: ACTIVE` to Dev Debug HUD.
 */
import { reportMotionMetrics } from './index';

export type WorkerRamStatus = 'TERMINATED (0MB)' | 'ACTIVE';

type SuspendCallback = () => void;

class ResourceArbiter {
  private readonly activeMediaOwners = new Set<string>();
  private readonly suspendCallbacks = new Set<SuspendCallback>();
  private workerStatus: WorkerRamStatus = 'TERMINATED (0MB)';

  constructor() {
    this.publishStatus();
  }

  /** Called by SilkMapScene / ProceduralPovPlayer when mounted or playing. */
  acquireMediaSlot(ownerId: string): void {
    this.activeMediaOwners.add(ownerId);
    // Enforce strict RAM time-multiplexing: terminate Edge-AI Worker to reclaim RAM immediately.
    for (const suspend of this.suspendCallbacks) {
      try {
        suspend();
      } catch {
        // Ignore teardown errors during defensive RAM release
      }
    }
    this.setWorkerStatus('TERMINATED (0MB)');
  }

  /** Called when 3D Diorama or Storytime POV unmounts. */
  releaseMediaSlot(ownerId: string): void {
    this.activeMediaOwners.delete(ownerId);
    this.publishStatus();
  }

  isMediaActive(): boolean {
    return this.activeMediaOwners.size > 0;
  }

  registerEdgeAiSuspend(cb: SuspendCallback): () => void {
    this.suspendCallbacks.add(cb);
    return () => {
      this.suspendCallbacks.delete(cb);
    };
  }

  setWorkerStatus(status: WorkerRamStatus): void {
    this.workerStatus = status;
    this.publishStatus();
  }

  getWorkerStatus(): WorkerRamStatus {
    return this.workerStatus;
  }

  private publishStatus(): void {
    reportMotionMetrics({
      edgeAiWorkerStatus: `Worker RAM: ${this.workerStatus}`
    });
  }
}

export const resourceArbiter = new ResourceArbiter();
