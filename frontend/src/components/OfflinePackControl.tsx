/**
 * Offline Pack Download Button & SHA-256 Ready Badge (gated by `enableOfflinePwa`).
 * Styled in Chạm Sử `#0A2920` deep forest green & crisp white.
 */
import { useEffect, useState } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import {
  downloadLessonPackOffline,
  getOfflinePackStatus,
  type OfflinePackRecord
} from '@packages/offline-store/index';
import { reportMotionMetrics } from '@packages/motion-engine/index';

export function OfflinePackControl({ lessonId }: { lessonId: string }) {
  const enabled = isFeatureEnabled('enableOfflinePwa');
  const [record, setRecord] = useState<OfflinePackRecord | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    getOfflinePackStatus(lessonId).then((existing) => {
      if (!mounted) return;
      setRecord(existing);
      reportMotionMetrics({
        offlineCacheStatus: existing?.status === 'ready' ? `Sẵn sàng (${lessonId})` : existing?.status ?? 'Chưa tải'
      });
    });
    return () => {
      mounted = false;
    };
  }, [enabled, lessonId]);

  if (!enabled) return null;

  const handleDownload = async () => {
    setBusy(true);
    reportMotionMetrics({ offlineCacheStatus: 'Đang tải & kiểm SHA-256…' });
    const baseUrl = `${import.meta.env.BASE_URL}compiled`;
    const result = await downloadLessonPackOffline(lessonId, { baseUrl });
    setRecord(result);
    setBusy(false);
    reportMotionMetrics({
      offlineCacheStatus:
        result.status === 'ready'
          ? `Sẵn sàng (${Math.round(result.totalBytes / 1024)} KB · SHA-256 OK)`
          : result.status
    });
  };

  if (record?.status === 'ready') {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#0A2920]/30 bg-[#0A2920] px-3 py-2 text-xs font-semibold text-white shadow-sm"
        title="Gói bài học đã được kiểm định toàn vẹn SHA-256 và lưu sẵn ngoại tuyến"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-300" aria-hidden="true" />
        Sẵn sàng offline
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
      className="inline-flex items-center gap-1.5 rounded-lg border border-[#0A2920] bg-white px-3 py-2 text-xs font-semibold text-[#0A2920] transition-colors hover:bg-[#0A2920] hover:text-white disabled:opacity-60"
    >
      {busy ? 'Đang kiểm SHA-256…' : 'Tải học ngoại tuyến'}
    </button>
  );
}
