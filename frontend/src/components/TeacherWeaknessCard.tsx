/**
 * Teacher Dashboard Card: Top 3 điểm kiến thức lớp đang hổng.
 * Fetches realtime from LAN Relay / API (`GET /api/teacher/weakness-summary`)
 * and seamlessly falls back to local Zero-PII `deltaSyncQueue` aggregation when standalone.
 */
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { listDeltaSyncQueue } from '@packages/offline-store/index';
import { getClassWeaknessSummary, type ClassWeaknessSummary } from '@packages/adaptive-engine/index';
import { Icon } from './ui';

function parseNodeDeepLink(nodeId: string): { lessonId: string; label: string } {
  const [lessonId, questionId] = nodeId.split(':');
  return {
    lessonId: lessonId || 'bai-1-lien-xo',
    label: questionId ? `${lessonId} · Câu ${questionId}` : nodeId
  };
}

export function TeacherWeaknessCard({ classCode = '9A1-2026' }: { classCode?: string }) {
  const enabled = isFeatureEnabled('enableAdaptiveReview');
  const [summary, setSummary] = useState<ClassWeaknessSummary | null>(null);
  const [sourceLabel, setSourceLabel] = useState<'LAN Relay Realtime' | 'Dữ liệu cục bộ (Standalone)'>('Dữ liệu cục bộ (Standalone)');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function loadSummary() {
      setLoading(true);
      try {
        const res = await fetch(`/api/teacher/weakness-summary?classCode=${encodeURIComponent(classCode)}`, {
          cache: 'no-store'
        });
        if (res.ok) {
          const data = (await res.json()) as ClassWeaknessSummary;
          if (!cancelled && data && Array.isArray(data.topWeaknesses)) {
            setSummary(data);
            setSourceLabel('LAN Relay Realtime');
            setLoading(false);
            return;
          }
        }
      } catch {
        // Standalone mode (no LAN Relay on this origin): fall back cleanly to local Zero-PII queue
      }

      try {
        const queued = await listDeltaSyncQueue();
        const localSummary = getClassWeaknessSummary(queued.map((q) => q.payload));
        if (!cancelled) {
          setSummary(localSummary);
          setSourceLabel('Dữ liệu cục bộ (Standalone)');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadSummary();
    return () => {
      cancelled = true;
    };
  }, [enabled, classCode]);

  if (!enabled) return null;

  return (
    <section
      aria-label="Top 3 điểm kiến thức lớp đang hổng"
      className="mt-6 rounded-xl border border-[#0A2920]/25 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0A2920]">
            Phân tích lớp học ẩn danh (Zero-PII)
          </p>
          <h2 className="mt-0.5 font-serif text-xl font-bold text-[#0A2920]">
            Top 3 điểm kiến thức lớp đang hổng
          </h2>
        </div>
        <span className="rounded-full border border-[#0A2920]/25 bg-[#0A2920]/8 px-3 py-1 text-xs font-semibold text-[#0A2920]">
          {sourceLabel}
        </span>
      </div>

      {loading ? (
        <p className="mt-3 text-sm muted">Đang tổng hợp dữ liệu ẩn danh…</p>
      ) : !summary || summary.topWeaknesses.length === 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-[#0A2920]/25 bg-[#F7F2E7]/60 px-4 py-3 text-sm">
          <p className="text-ink/85">
            Chưa có lượt làm bài Ôn tập nhanh 5 phút nào được ghi nhận. Khi học sinh làm bài trên lớp hoặc qua LAN Relay, Top 3 nút kiến thức cần củng cố sẽ hiện tự động tại đây.
          </p>
          <Link to="/review" search={{ tab: 'quick' }} className="btn btn-primary btn-sm shrink-0 no-underline">
            <Icon name="play" /> Mở thử Ôn tập nhanh 5 phút
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-2 text-xs muted">
            Tổng {summary.totalAttempts} lượt trả lời từ {summary.uniqueAnonymousStudents} phiên học sinh ẩn danh (không lưu tên hay IP).
          </p>
          <ol className="mt-3 grid gap-3 md:grid-cols-3">
            {summary.topWeaknesses.map((item, idx) => {
              const target = parseNodeDeepLink(item.nodeId);
              return (
                <li
                  key={item.nodeId}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-[#0A2920]/20 bg-[#F7F2E7]/60 p-3.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-[#0A2920] px-2 py-0.5 text-xs font-bold text-white">
                        #{idx + 1}
                      </span>
                      <span className="text-xs font-bold text-[#9E2A22]">
                        Sai {item.errorRate}% ({item.wrongCount}/{item.totalAttempts})
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-ink">{target.label}</p>
                    <p className="mt-0.5 text-xs muted">
                      Thời gian trả lời TB: {(item.avgLatencyMs / 1000).toFixed(1)}s · {item.uniqueStudents} phiên ẩn danh
                    </p>
                  </div>
                  <Link
                    to="/lesson/$id"
                    params={{ id: target.lessonId }}
                    className="btn btn-secondary btn-sm mt-1 justify-center no-underline"
                  >
                    Mở bài giảng để củng cố →
                  </Link>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
