import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeSha256Hex,
  computeSha256PureJsHex,
  downloadLessonPackOffline,
  enqueueTelemetryAttempt,
  flushDeltaSyncQueue,
  getCachedOfflineJson,
  getFsrsCard,
  getOfflineProgress,
  getOfflineStorageMode,
  isServiceWorkerSupported,
  listDeltaSyncQueue,
  saveFsrsCard,
  saveOfflineProgress
} from '@packages/offline-store/index';

interface NodeCryptoLike {
  createHash(alg: string): { update(data: Uint8Array): { digest(enc: 'hex'): string } };
}

async function loadNodeCrypto(): Promise<NodeCryptoLike> {
  const modId = `${'node:'}crypto`;
  return (await import(/* @vite-ignore */ modId)) as NodeCryptoLike;
}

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

  it('Pure-JS SHA-256 matches node:crypto 100% on Vietnamese UTF-8, boundary lengths, and binary payloads', async () => {
    const { createHash } = await loadNodeCrypto();
    const encoder = new TextEncoder();
    const cases: Uint8Array[] = [
      new Uint8Array(0),
      encoder.encode('abc'),
      encoder.encode('a'.repeat(55)),
      encoder.encode('a'.repeat(56)),
      encoder.encode('a'.repeat(64)),
      encoder.encode('a'.repeat(128)),
      encoder.encode(
        'Quần đảo Hoàng Sa (TP. Đà Nẵng) và Quần đảo Trường Sa (tỉnh Khánh Hòa) — Chạm Sử Lịch sử & Địa lí lớp 9 (Chân trời sáng tạo) 1918–1945!'
      ),
      Uint8Array.from({ length: 256 }, (_, i) => i),
      Uint8Array.from({ length: 4099 }, (_, i) => (i * 37 + 13) & 0xff)
    ];

    for (const bytes of cases) {
      const expected = createHash('sha256').update(bytes).digest('hex');
      expect(computeSha256PureJsHex(bytes)).toBe(expected);
      expect(computeSha256PureJsHex(bytes.slice().buffer)).toBe(expected);
    }

    // Verify sub-view Uint8Array with non-zero byteOffset
    const parent = Uint8Array.from({ length: 120 }, (_, i) => (i * 19 + 7) & 0xff);
    const sliceView = parent.subarray(17, 93);
    expect(computeSha256PureJsHex(sliceView)).toBe(createHash('sha256').update(sliceView).digest('hex'));
  });

  it('computeSha256Hex falls back smoothly to Pure-JS when crypto.subtle is unavailable (HTTP LAN) and caches Atlas + semantic-index in IndexedDB mode', async () => {
    const { createHash } = await loadNodeCrypto();
    const originalCryptoDesc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });

    try {
      const payload = new TextEncoder().encode('Kiểm chứng SHA-256 trên mạng HTTP LAN nội bộ 192.168.1.15:4173');
      const expectedHash = createHash('sha256').update(payload).digest('hex');
      expect(await computeSha256Hex(payload)).toBe(expectedHash);

      // Node/HTTP LAN environment has no secure window/serviceWorker -> degrades to lan_indexeddb
      expect(isServiceWorkerSupported()).toBe(false);
      expect(getOfflineStorageMode()).toBe('lan_indexeddb');

      const lessonBytes = new TextEncoder().encode('{"id":"bai-1-lien-xo","title":"Nước Nga và Liên Xô"}');
      const rubricsBytes = new TextEncoder().encode('{"rubrics":[{"id":"r1"}]}');
      const atlasBytes = new TextEncoder().encode('{"sovereigntyLock":{"hoangSa":"Quần đảo Hoàng Sa"}}');
      const semanticBytes = new TextEncoder().encode('{"schemaVersion":"1.0.0","docs":[]}');

      const manifest = {
        schemaVersion: '1.0.0',
        algorithm: 'SHA-256',
        fileCount: 4,
        totalBytes: lessonBytes.byteLength + rubricsBytes.byteLength + atlasBytes.byteLength + semanticBytes.byteLength,
        files: {
          'lessons/bai-1-lien-xo.json': { sha256: createHash('sha256').update(lessonBytes).digest('hex'), bytes: lessonBytes.byteLength },
          'rubrics.json': { sha256: createHash('sha256').update(rubricsBytes).digest('hex'), bytes: rubricsBytes.byteLength },
          'atlas.json': { sha256: createHash('sha256').update(atlasBytes).digest('hex'), bytes: atlasBytes.byteLength },
          'semantic-index.json': { sha256: createHash('sha256').update(semanticBytes).digest('hex'), bytes: semanticBytes.byteLength }
        }
      };

      const lanFetch = (async (url: string) => {
        if (url.endsWith('manifest-checksums.json')) return new Response(JSON.stringify(manifest), { status: 200 });
        if (url.endsWith('bai-1-lien-xo.json')) return new Response(lessonBytes, { status: 200 });
        if (url.endsWith('rubrics.json')) return new Response(rubricsBytes, { status: 200 });
        if (url.endsWith('atlas.json')) return new Response(atlasBytes, { status: 200 });
        return new Response(semanticBytes, { status: 200 });
      }) as unknown as typeof fetch;

      const res = await downloadLessonPackOffline('bai-1-lien-xo', {
        baseUrl: './compiled',
        includeAtlas: true,
        includeSemanticIndex: true,
        fetcher: lanFetch
      });

      expect(res.status).toBe('ready');
      expect(res.storageMode).toBe('lan_indexeddb');
      expect(res.files).toEqual([
        'lessons/bai-1-lien-xo.json',
        'rubrics.json',
        'atlas.json',
        'semantic-index.json'
      ]);

      const cachedAtlas = await getCachedOfflineJson<{ sovereigntyLock: { hoangSa: string } }>('atlas.json');
      expect(cachedAtlas?.sovereigntyLock.hoangSa).toBe('Quần đảo Hoàng Sa');
      const cachedSem = await getCachedOfflineJson<{ schemaVersion: string }>('semantic-index.json');
      expect(cachedSem?.schemaVersion).toBe('1.0.0');
    } finally {
      if (originalCryptoDesc) {
        Object.defineProperty(globalThis, 'crypto', originalCryptoDesc);
      }
    }
  });
});
