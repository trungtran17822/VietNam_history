/**
 * Offline-First Store (IndexedDB with automatic localStorage fallback) & SHA-256 Pack Verifier.
 * - Persists lesson learning progress, FSRS spaced-repetition state, verified offline packs,
 *   verified LAN Offline JSON assets (IndexedDB), and Zero-PII `deltaSyncQueue`.
 * - Verifies downloaded lesson packs via `computeSha256Hex` (`crypto.subtle` with automatic
 *   Pure-JS FIPS 180-4 fallback on HTTP LAN); purges corrupted cache entries and returns
 *   `corrupted_retry_required`.
 */
import { ClassAttemptTelemetrySchema, type ClassAttemptTelemetry } from '@schemas/index';
import type { ExamGoalConfig, GeneratedStudentExam } from '@packages/adaptive-engine/index';
import { computeSha256Hex, computeSha256PureJsHex } from './sha256';
import {
  MAX_STUDENT_EXAMS,
  STUDY_HUB_RECORD_ID,
  createAndSaveStudentExamWithAdapter,
  createEmptyStudyHubState,
  loadStudyHubStateWithAdapter,
  recordStudentExamAttemptWithAdapter,
  recordStudyHubActivityWithAdapter,
  resetInMemoryStudyHubCache,
  saveStudyHubExamGoalWithAdapter,
  saveStudyHubStateWithAdapter,
  type CreateStudentExamResult,
  type RecordStudentExamAttemptInput,
  type SavedStudentExamEnvelope,
  type StudentExamAttemptRecord,
  type StudentStudyHubState,
  type StudyHubStorageAdapter
} from './studyHubStore';

export {
  computeSha256Hex,
  computeSha256PureJsHex,
  MAX_STUDENT_EXAMS,
  STUDY_HUB_RECORD_ID,
  createEmptyStudyHubState,
  resetInMemoryStudyHubCache,
  type CreateStudentExamResult,
  type RecordStudentExamAttemptInput,
  type SavedStudentExamEnvelope,
  type StudentExamAttemptRecord,
  type StudentStudyHubState
};

export interface StoredLessonProgress {
  lessonId: string;
  progress: number;
  chapter: number;
  updatedAt: string;
}

export interface FsrsCardState {
  nodeId: string;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  dueAt: string;
  lastReviewedAt: string;
}

export type OfflinePackStatus = 'idle' | 'downloading' | 'ready' | 'corrupted_retry_required';
export type OfflineStorageMode = 'pwa_cache' | 'lan_indexeddb';

export interface OfflinePackRecord {
  packId: string;
  status: OfflinePackStatus;
  storageMode?: OfflineStorageMode;
  verifiedAt?: string;
  files: string[];
  totalBytes: number;
  failedFiles?: string[];
  message?: string;
}

export interface CachedOfflineAsset {
  key: string;
  sha256: string;
  bytes: number;
  contentType: string;
  content: string;
  cachedAt: string;
}

export interface ChecksumManifest {
  schemaVersion: string;
  algorithm: string;
  fileCount: number;
  totalBytes: number;
  files: Record<string, { sha256: string; bytes: number }>;
}

export interface QueuedTelemetryItem {
  id: string;
  payload: ClassAttemptTelemetry;
  queuedAt: string;
}

const DB_NAME = 'cham_su_offline_v1';
const DB_VERSION = 3;
const STORES = ['progress', 'fsrs', 'deltaSyncQueue', 'offlinePacks', 'cachedAssets', 'studyHub'] as const;
type StoreName = (typeof STORES)[number];

const LS_PREFIX = 'cham_su_offline_fallback_';
export const OFFLINE_CACHE_NAME = 'cham-su-compiled-v1';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('progress')) db.createObjectStore('progress', { keyPath: 'lessonId' });
        if (!db.objectStoreNames.contains('fsrs')) db.createObjectStore('fsrs', { keyPath: 'nodeId' });
        if (!db.objectStoreNames.contains('deltaSyncQueue')) db.createObjectStore('deltaSyncQueue', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('offlinePacks')) db.createObjectStore('offlinePacks', { keyPath: 'packId' });
        if (!db.objectStoreNames.contains('cachedAssets')) db.createObjectStore('cachedAssets', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('studyHub')) db.createObjectStore('studyHub', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function readFallbackMap<T>(store: StoreName): Record<string, T> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}${store}`);
    return raw ? (JSON.parse(raw) as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeFallbackMap<T>(store: StoreName, map: Record<string, T>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${LS_PREFIX}${store}`, JSON.stringify(map));
  } catch {
    // Ignore storage full/restricted in private mode
  }
}

async function idbPut<T extends Record<string, unknown>>(store: StoreName, key: string, value: T): Promise<void> {
  const db = await openDb();
  if (!db) {
    const map = readFallbackMap<T>(store);
    map[key] = value;
    writeFallbackMap(store, map);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }).catch(() => {
    const map = readFallbackMap<T>(store);
    map[key] = value;
    writeFallbackMap(store, map);
  });
}

async function idbGet<T>(store: StoreName, key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) {
    return readFallbackMap<T>(store)[key] ?? null;
  }
  return new Promise<T | null>((resolve) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => resolve(readFallbackMap<T>(store)[key] ?? null);
  });
}

async function idbGetAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  if (!db) {
    return Object.values(readFallbackMap<T>(store));
  }
  return new Promise<T[]>((resolve) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => resolve(Object.values(readFallbackMap<T>(store)));
  });
}

async function idbDelete(store: StoreName, key: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    const map = readFallbackMap<unknown>(store);
    delete map[key];
    writeFallbackMap(store, map);
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

// --- Progress & FSRS Persistence ---

export async function saveOfflineProgress(progress: StoredLessonProgress): Promise<void> {
  await idbPut('progress', progress.lessonId, progress as unknown as Record<string, unknown>);
}

export async function getOfflineProgress(lessonId: string): Promise<StoredLessonProgress | null> {
  return idbGet<StoredLessonProgress>('progress', lessonId);
}

export async function saveFsrsCard(card: FsrsCardState): Promise<void> {
  await idbPut('fsrs', card.nodeId, card as unknown as Record<string, unknown>);
}

export async function getFsrsCard(nodeId: string): Promise<FsrsCardState | null> {
  return idbGet<FsrsCardState>('fsrs', nodeId);
}

export async function getAllFsrsCards(): Promise<FsrsCardState[]> {
  return idbGetAll<FsrsCardState>('fsrs');
}

// --- Student Study Hub Persistence (Zero-PII, Hard-Locked MAX 5 Exam Envelopes) ---

const studyHubIdbAdapter: StudyHubStorageAdapter = {
  read: () => idbGet<StudentStudyHubState>('studyHub', STUDY_HUB_RECORD_ID),
  write: (state) => idbPut('studyHub', STUDY_HUB_RECORD_ID, state as unknown as Record<string, unknown>)
};

export async function loadStudyHubState(now: Date = new Date()): Promise<StudentStudyHubState> {
  return loadStudyHubStateWithAdapter(studyHubIdbAdapter, now);
}

export async function saveStudyHubState(state: StudentStudyHubState): Promise<StudentStudyHubState> {
  return saveStudyHubStateWithAdapter(studyHubIdbAdapter, state);
}

export async function createAndSaveStudentExam(
  generated: GeneratedStudentExam,
  now: Date = new Date()
): Promise<CreateStudentExamResult> {
  return createAndSaveStudentExamWithAdapter(studyHubIdbAdapter, generated, now);
}

export async function recordStudentExamAttempt(
  examId: string,
  input: RecordStudentExamAttemptInput,
  now: Date = new Date()
): Promise<StudentStudyHubState> {
  return recordStudentExamAttemptWithAdapter(studyHubIdbAdapter, examId, input, now);
}

export async function recordStudyHubActivity(
  now: Date = new Date()
): Promise<{ state: StudentStudyHubState; shieldConsumed: boolean }> {
  return recordStudyHubActivityWithAdapter(studyHubIdbAdapter, now);
}

export async function saveStudyHubExamGoal(
  goal: ExamGoalConfig | null,
  now: Date = new Date()
): Promise<StudentStudyHubState> {
  return saveStudyHubExamGoalWithAdapter(studyHubIdbAdapter, goal, now);
}

// --- Zero-PII Delta Sync Queue ---

/** Validate strictly against ClassAttemptTelemetrySchema (Zero-PII) and enqueue for sync. */
export async function enqueueTelemetryAttempt(attempt: ClassAttemptTelemetry): Promise<QueuedTelemetryItem> {
  const validated = ClassAttemptTelemetrySchema.parse(attempt);
  const item: QueuedTelemetryItem = {
    id: `${validated.classCode}:${validated.nodeId}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 7)}`,
    payload: validated,
    queuedAt: new Date().toISOString()
  };
  await idbPut('deltaSyncQueue', item.id, item as unknown as Record<string, unknown>);
  return item;
}

export async function listDeltaSyncQueue(): Promise<QueuedTelemetryItem[]> {
  return idbGetAll<QueuedTelemetryItem>('deltaSyncQueue');
}

/** Remove queued items once they are delivered, or once they never can be. */
export async function deleteDeltaSyncItems(ids: readonly string[]): Promise<void> {
  for (const id of ids) await idbDelete('deltaSyncQueue', id);
}

/** Flush queued Zero-PII telemetry to LAN Relay or API endpoint; keeps items on network failure. */
export async function flushDeltaSyncQueue(
  endpoint = '/api/telemetry/batch',
  fetcher: typeof fetch = fetch
): Promise<{ sent: number; remaining: number; ok: boolean }> {
  const queued = await listDeltaSyncQueue();
  if (queued.length === 0) {
    return { sent: 0, remaining: 0, ok: true };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { sent: 0, remaining: queued.length, ok: false };
  }
  try {
    const res = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ attempts: queued.map((q) => q.payload) })
    });
    if (!res.ok) {
      return { sent: 0, remaining: queued.length, ok: false };
    }
    for (const item of queued) {
      await idbDelete('deltaSyncQueue', item.id);
    }
    return { sent: queued.length, remaining: 0, ok: true };
  } catch {
    return { sent: 0, remaining: queued.length, ok: false };
  }
}

/** Automatically flush queued Zero-PII telemetry whenever network comes back online. */
export function registerAutoDeltaSync(endpoint = '/api/telemetry/batch'): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => {
    void flushDeltaSyncQueue(endpoint);
  };
  window.addEventListener('online', handler);
  return () => window.removeEventListener('online', handler);
}

// --- Secure Context Detection & IndexedDB Offline Asset Cache ---

/**
 * Returns true only when the browser is in a Secure Context (`https://` or `localhost`)
 * with both Service Worker and Cache Storage available. On HTTP LAN (`http://192.168.x.x`),
 * returns `false` so the app gracefully degrades to IndexedDB Offline Cache.
 */
export function isServiceWorkerSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.isSecureContext &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      typeof caches !== 'undefined'
  );
}

export function getOfflineStorageMode(): OfflineStorageMode {
  return isServiceWorkerSupported() ? 'pwa_cache' : 'lan_indexeddb';
}

export async function getCachedOfflineAsset(relPath: string): Promise<CachedOfflineAsset | null> {
  return idbGet<CachedOfflineAsset>('cachedAssets', relPath);
}

export async function getCachedOfflineJson<T = unknown>(relPath: string): Promise<T | null> {
  const entry = await getCachedOfflineAsset(relPath);
  if (!entry) return null;
  try {
    return JSON.parse(entry.content) as T;
  } catch {
    return null;
  }
}

export async function getOfflinePackStatus(packId: string): Promise<OfflinePackRecord | null> {
  return idbGet<OfflinePackRecord>('offlinePacks', packId);
}

export async function listOfflinePacks(): Promise<OfflinePackRecord[]> {
  return idbGetAll<OfflinePackRecord>('offlinePacks');
}

export interface DownloadPackOptions {
  baseUrl?: string;
  includeAtlas?: boolean;
  includeSemanticIndex?: boolean;
  fetcher?: typeof fetch;
}

/**
 * Download a compiled lesson pack offline and verify every file's SHA-256 against
 * `manifest-checksums.json` (using `crypto.subtle` or Pure-JS SHA-256 fallback on HTTP LAN).
 * - In Secure Contexts (`pwa_cache`), stores verified files in Cache Storage.
 * - On HTTP LAN (`lan_indexeddb`, when `!window.isSecureContext` or no Service Worker),
 *   gracefully stores verified JSON files directly in IndexedDB (`cachedAssets` store)
 *   without throwing or hanging.
 * - If ANY hash mismatches or fetch truncates mid-transfer, immediately purges corrupted
 *   entries and returns `corrupted_retry_required`.
 */
export async function downloadLessonPackOffline(
  lessonId: string,
  options?: DownloadPackOptions
): Promise<OfflinePackRecord> {
  const fetcher = options?.fetcher ?? fetch;
  const base = (options?.baseUrl ?? './compiled').replace(/\/+$/, '');
  const targetFiles = [`lessons/${lessonId}.json`, 'rubrics.json'];
  if (options?.includeAtlas) targetFiles.push('atlas.json');
  if (options?.includeSemanticIndex) targetFiles.push('semantic-index.json');

  let cache: Cache | null = null;
  if (isServiceWorkerSupported()) {
    try {
      cache = await caches.open(OFFLINE_CACHE_NAME);
    } catch {
      cache = null;
    }
  }
  const storageMode: OfflineStorageMode = cache ? 'pwa_cache' : 'lan_indexeddb';
  const writtenUrls: string[] = [];
  const writtenAssetKeys: string[] = [];

  const purgeCorrupted = async (failedFiles: string[], message: string): Promise<OfflinePackRecord> => {
    if (cache) {
      for (const u of writtenUrls) {
        await cache.delete(u).catch(() => {});
      }
      for (const rel of targetFiles) {
        await cache.delete(`${base}/${rel}`).catch(() => {});
      }
    }
    for (const rel of new Set([...writtenAssetKeys, ...targetFiles])) {
      await idbDelete('cachedAssets', rel);
    }
    const record: OfflinePackRecord = {
      packId: lessonId,
      status: 'corrupted_retry_required',
      storageMode,
      files: [],
      totalBytes: 0,
      failedFiles,
      message
    };
    await idbPut('offlinePacks', lessonId, record as unknown as Record<string, unknown>);
    return record;
  };

  try {
    const manifestUrl = `${base}/manifest-checksums.json`;
    const manifestRes = await fetcher(manifestUrl, { cache: 'no-store' });
    if (!manifestRes.ok) {
      return purgeCorrupted(
        ['manifest-checksums.json'],
        `Không thể tải bảng kiểm SHA-256 (HTTP ${manifestRes.status}). Vui lòng thử lại.`
      );
    }
    const manifest = (await manifestRes.json()) as ChecksumManifest;
    const decoder = new TextDecoder();
    let totalBytes = 0;

    for (const rel of targetFiles) {
      const expected = manifest.files?.[rel];
      if (!expected?.sha256) {
        return purgeCorrupted([rel], `Tệp ${rel} không có mã kiểm SHA-256 trong manifest.`);
      }
      const fileUrl = `${base}/${rel}`;
      const res = await fetcher(fileUrl, { cache: 'no-store' });
      if (!res.ok) {
        return purgeCorrupted([rel], `Lỗi tải ${rel} (HTTP ${res.status}). Đã dọn cache lỗi.`);
      }
      const buf = await res.arrayBuffer();
      const actualHash = await computeSha256Hex(buf);
      if (actualHash !== expected.sha256) {
        return purgeCorrupted(
          [rel],
          `Phát hiện sai lệch SHA-256 ở ${rel} (có thể do rớt Wi-Fi giữa chừng). Đã xóa cache lỗi, hãy tải lại.`
        );
      }
      if (cache) {
        await cache.put(
          fileUrl,
          new Response(buf, {
            status: 200,
            headers: { 'content-type': 'application/json; charset=utf-8', 'x-cham-su-sha256': actualHash }
          })
        );
        writtenUrls.push(fileUrl);
      } else {
        const asset: CachedOfflineAsset = {
          key: rel,
          sha256: actualHash,
          bytes: buf.byteLength,
          contentType: 'application/json; charset=utf-8',
          content: decoder.decode(buf),
          cachedAt: new Date().toISOString()
        };
        await idbPut('cachedAssets', rel, asset as unknown as Record<string, unknown>);
        writtenAssetKeys.push(rel);
      }
      totalBytes += buf.byteLength;
    }

    const readyRecord: OfflinePackRecord = {
      packId: lessonId,
      status: 'ready',
      storageMode,
      verifiedAt: new Date().toISOString(),
      files: targetFiles,
      totalBytes
    };
    await idbPut('offlinePacks', lessonId, readyRecord as unknown as Record<string, unknown>);
    return readyRecord;
  } catch (err) {
    return purgeCorrupted(
      targetFiles,
      `Gián đoạn kết nối khi tải gói ngoại tuyến (${err instanceof Error ? err.message : 'network error'}).`
    );
  }
}
