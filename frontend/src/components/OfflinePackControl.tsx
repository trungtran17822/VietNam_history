/**
 * Offline Pack Download Button & SHA-256 Ready Badge (gated by `enableOfflinePwa`).
 * - In Secure Contexts (HTTPS / localhost): caches verified files via Cache Storage + Service Worker.
 * - On HTTP LAN (`!window.isSecureContext` or no Service Worker): gracefully degrades to
 *   IndexedDB Offline Cache (lesson JSON + Atlas + `semantic-index.json` verified via Pure-JS SHA-256)
 *   and displays `LAN Offline (IndexedDB)`.
 * Styled in Chạm Sử `#0A2920` deep forest green & crisp white.
 */
import { useEffect, useState } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import {
  downloadLessonPackOffline,
  getOfflinePackStatus,
  getOfflineStorageMode,
  isServiceWorkerSupported,
  type OfflinePackRecord
} from '@packages/offline-store/index';
import { reportMotionMetrics } from '@packages/motion-engine/index';

export function OfflinePackControl({ lessonId }: { lessonId: string }) {
  const enabled = isFeatureEnabled('enableOfflinePwa');
  const [record, setRecord] = useState<OfflinePackRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const swSupported = isServiceWorkerSupported();
  const isLanIndexedDb = !swSupported || record?.storageMode === 'lan_indexeddb';

  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    const modeLabel = getOfflineStorageMode() === 'lan_indexeddb' ? 'LAN Offline (IndexedDB)' : 'PWA Cache';
    getOfflinePackStatus(lessonId)
      .then((existing) => {
        if (!mounted) return;
        setRecord(existing);
        reportMotionMetrics({
          offlineCacheStatus:
            existing?.status === 'ready'
              ? `${modeLabel} · Sẵn sàng (${lessonId})`
              : existing?.status ?? `${modeLabel} · Chưa tải`
        });
      })
      .catch(() => {
        if (!mounted) return;
        reportMotionMetrics({ offlineCacheStatus: `${modeLabel} · Chưa tải` });
      });
    return () => {
      mounted = false;
    };
  }, [enabled, lessonId]);

  if (!enabled) return null;

  const handleDownload = async () => {
    setBusy(true);
    const modeLabel = isLanIndexedDb ? 'LAN Offline (IndexedDB)' : 'PWA Cache';
    reportMotionMetrics({ offlineCacheStatus: `Đang tải & kiểm SHA-256 (${modeLabel})…` });
    try {
      const baseUrl = `${import.meta.env.BASE_URL}compiled`;
      const result = await downloadLessonPackOffline(lessonId, {
        baseUrl,
        includeAtlas: true,
        includeSemanticIndex: true
      });
      setRecord(result);
      reportMotionMetrics({
        offlineCacheStatus:
          result.status === 'ready'
            ? `${result.storageMode === 'lan_indexeddb' ? 'LAN Offline (IndexedDB)' : 'Sẵn sàng'} (${Math.round(result.totalBytes / 1024)} KB · SHA-256 OK)`
            : result.status
      });
    } catch (err) {
      const fallbackRecord: OfflinePackRecord = {
        packId: lessonId,
        status: 'corrupted_retry_required',
        storageMode: getOfflineStorageMode(),
        files: [],
        totalBytes: 0,
        message: `Không thể lưu gói ngoại tuyến (${err instanceof Error ? err.message : 'lỗi mạng'}). Hãy thử lại.`
      };
      setRecord(fallbackRecord);
      reportMotionMetrics({ offlineCacheStatus: 'corrupted_retry_required' });
    } finally {
      setBusy(false);
    }
  };

  if (record?.status === 'ready') {
    return (
      <span
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#C8A96A]/70 bg-[#0C0E12]/70 px-3.5 py-2 text-xs font-semibold text-[#F7F3EA] shadow-sm"
        title={
          isLanIndexedDb
            ? 'Chế độ LAN HTTP: bài học, Atlas và semantic-index đã được kiểm định SHA-256 và lưu trực tiếp vào IndexedDB'
            : 'Gói bài học đã được kiểm định toàn vẹn SHA-256 và lưu sẵn ngoại tuyến'
        }
      >
        <span className="h-2 w-2 rounded-full bg-emerald-300" aria-hidden="true" />
        {isLanIndexedDb ? 'LAN Offline (IndexedDB)' : 'Sẵn sàng offline'}
      </span>
    );
  }

  if (record?.status === 'corrupted_retry_required') {
    return (
      <div className="inline-flex flex-wrap items-center gap-2">
        <span className="rounded-md border border-[#9E2A22]/40 bg-[#fbf0e8] px-2.5 py-1 text-xs font-medium text-[#9E2A22]">
          {record.message || 'Gói tải lỗi SHA-256'}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={handleDownload}
          className="btn btn-secondary btn-sm border-[#0A2920] text-[#0A2920]"
        >
          {busy ? 'Đang tải lại…' : 'Tải lại gói offline'}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={handleDownload}
      title={
        isLanIndexedDb
          ? 'Tải bài học, Atlas và chỉ mục tìm kiếm vào IndexedDB (tương thích HTTP LAN không cần Service Worker)'
          : 'Tải gói bài học kiểm định SHA-256 để học ngoại tuyến'
      }
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#C8A96A]/75 bg-[#F7F3EA] px-3.5 py-2 text-xs font-semibold text-[#0A2920] transition-colors hover:bg-[#E6C77A] disabled:opacity-60"
    >
      {busy ? 'Đang kiểm SHA-256…' : isLanIndexedDb ? 'Lưu LAN Offline' : 'Lưu học ngoại tuyến'}
    </button>
  );
}
