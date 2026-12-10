import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeSha256Hex,
  downloadLessonPackOffline,
  enqueueTelemetryAttempt,
  flushDeltaSyncQueue,
  listDeltaSyncQueue,
  saveFsrsCard,
  getFsrsCard,
  saveOfflineProgress,
  getOfflineProgress
} from '@packages/offline-store/index';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

describe('offline-store (IndexedDB/localStorage fallback, SHA-256 & Zero-PII sync)', () => {
  beforeEach(() => {
    const store = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store });
  });

  it('persists lesson progress and FSRS state cleanly via fallback storage', async () => {
    await saveOfflineProgress({ lessonId: 'bai-1-lien-xo', progress: 0.5, chapter: 1, updatedAt: '2026-12-10T16:00:00Z' });
    const prog = await getOfflineProgress('bai-1-lien-xo');
    expect(prog?.chapter).toBe(1);

    await saveFsrsCard({
      nodeId: 'bai-1-lien-xo:b1-q1',
      stability: 2.5,
      difficulty: 4.2,
      reps: 1,
      lapses: 0,
      dueAt: '2026-12-12T16:00:00Z',
      lastReviewedAt: '2026-12-10T16:00:00Z'
    });
    const card = await getFsrsCard('bai-1-lien-xo:b1-q1');
    expect(card?.stability).toBe(2.5);
  });

  it('rejects PII and flushes valid Zero-PII telemetry queue cleanly', async () => {
    await expect(
      enqueueTelemetryAttempt({
        classCode: '9A1-2026',
        anonymousSessionHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
        nodeId: 'bai-1-lien-xo:b1-q1',
        isCorrect: false,
        latencyMs: 2100,
        timestamp: '2026-12-10T16:00:00Z',
        // @ts-expect-error testing strict PII rejection
        studentEmail: 'student@school.edu.vn'
      })
    ).rejects.toThrow();

    await enqueueTelemetryAttempt({
      classCode: '9A1-2026',
      anonymousSessionHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      nodeId: 'bai-1-lien-xo:b1-q1',
      isCorrect: false,
      latencyMs: 2100,
      timestamp: '2026-12-10T16:00:00Z'
    });
    expect(await listDeltaSyncQueue()).toHaveLength(1);

    const mockFetch = (async () => new Response(JSON.stringify({ accepted: 1 }), { status: 202 })) as unknown as typeof fetch;
    const flushed = await flushDeltaSyncQueue('/api/telemetry/batch', mockFetch);
    expect(flushed).toEqual({ sent: 1, remaining: 0, ok: true });
    expect(await listDeltaSyncQueue()).toHaveLength(0);
  });

  it('verifies SHA-256 on offline pack download and flags corrupted_retry_required on hash mismatch', async () => {
    const lessonBytes = new TextEncoder().encode('{"id":"bai-1-lien-xo"}');
    const rubricsBytes = new TextEncoder().encode('{"rubrics":[]}');
    const lessonHash = await computeSha256Hex(lessonBytes.buffer);
    const rubricsHash = await computeSha256Hex(rubricsBytes.buffer);

    const manifest = {
      schemaVersion: '1.0.0',
      algorithm: 'SHA-256',
      fileCount: 2,
      totalBytes: lessonBytes.byteLength + rubricsBytes.byteLength,
      files: {
        'lessons/bai-1-lien-xo.json': { sha256: lessonHash, bytes: lessonBytes.byteLength },
        'rubrics.json': { sha256: rubricsHash, bytes: rubricsBytes.byteLength }
      }
    };

    const goodFetch = (async (url: string) => {
      if (url.endsWith('manifest-checksums.json')) return new Response(JSON.stringify(manifest), { status: 200 });
      if (url.endsWith('bai-1-lien-xo.json')) return new Response(lessonBytes, { status: 200 });
      return new Response(rubricsBytes, { status: 200 });
    }) as unknown as typeof fetch;

    const okResult = await downloadLessonPackOffline('bai-1-lien-xo', { baseUrl: './compiled', fetcher: goodFetch });
    expect(okResult.status).toBe('ready');

    // Simulate Wi-Fi corruption (truncated/tampered bytes)
    const corruptFetch = (async (url: string) => {
      if (url.endsWith('manifest-checksums.json')) return new Response(JSON.stringify(manifest), { status: 200 });
      if (url.endsWith('bai-1-lien-xo.json')) return new Response('{"id":"TRUNCATED_WIFI_DROP', { status: 200 });
      return new Response(rubricsBytes, { status: 200 });
    }) as unknown as typeof fetch;

    const badResult = await downloadLessonPackOffline('bai-1-lien-xo', { baseUrl: './compiled', fetcher: corruptFetch });
    expect(badResult.status).toBe('corrupted_retry_required');
    expect(badResult.failedFiles).toContain('lessons/bai-1-lien-xo.json');
  });
});
