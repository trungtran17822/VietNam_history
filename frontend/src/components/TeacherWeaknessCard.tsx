/**
 * Teacher dashboard card: the three questions the class got wrong most often.
 * Data: the class's anonymous answers in the teacher's recent class sessions (cloud API, read with each
 * session's teacher key), or the LAN relay's summary when the relay serves the app (`tools/lan-relay`).
 * Hidden until some question has enough answers (`lib/class-weakness.ts`).
 */
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import type { ClassWeaknessSummary } from '@packages/adaptive-engine/index';
import { fetchWeakness, isConfigured, listRecentSessions } from '../lib/class-session';
import { RELAY_CLASS_CODE, relayAvailable } from '../lib/class-telemetry';
import { describeSpot, fromRelaySummary, mergeWeakness, type ClassWeakness } from '../lib/class-weakness';
import type { AppLesson } from '../lib/storage';

async function loadClassWeakness(lessonIds: string[]): Promise<ClassWeakness | null> {
  if (await relayAvailable()) {
    try {
      const res = await fetch(`/api/teacher/weakness-summary?classCode=${encodeURIComponent(RELAY_CLASS_CODE)}`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as ClassWeaknessSummary;
        if (Array.isArray(data?.topWeaknesses)) return fromRelaySummary(data);
      }
    } catch {
      /* relay went away: try the cloud sessions */
    }
  }
  if (!isConfigured()) return null;
  const sessions = listRecentSessions(lessonIds);
  if (!sessions.length) return null;
  const results = await Promise.allSettled(sessions.map(fetchWeakness));
  const reports = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  return reports.length ? mergeWeakness(reports) : null;
}

export function TeacherWeaknessCard({ lessons }: { lessons: readonly AppLesson[] }) {
  const enabled = isFeatureEnabled('enableAdaptiveReview');
  const [data, setData] = useState<ClassWeakness | null>(null);
  const lessonKey = lessons.map((l) => l.id).join(',');

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void loadClassWeakness(lessonKey ? lessonKey.split(',') : []).then(
      (result) => !cancelled && setData(result),
      () => !cancelled && setData(null)
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, lessonKey]);

  // Only worth the space once the class has results: no loading line, no empty-state card.
  if (!enabled || !data || data.spots.length === 0) return null;

  const from = data.source === 'relay' ? 'Mạng lớp học (LAN)' : data.sessions === 1 ? '1 phiên lớp gần đây' : `${data.sessions} phiên lớp gần đây`;
  return (
    <section
      aria-label="Nội dung lớp cần củng cố"
      className="mt-6 rounded-xl border border-[#0A2920]/25 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0A2920]">Kết quả ẩn danh của lớp</p>
          <h2 className="mt-0.5 font-heading text-xl font-bold text-[#0A2920]">Nội dung lớp cần củng cố</h2>
        </div>
        <span className="rounded-full border border-[#0A2920]/25 bg-[#0A2920]/8 px-3 py-1 text-xs font-semibold text-[#0A2920]">{from}</span>
      </div>
      <p className="mt-2 text-xs muted">
        {data.attempts} lượt trả lời từ {data.devices} máy học sinh ẩn danh (không lưu tên hay IP). Chỉ tính lần chọn đầu của mỗi câu.
      </p>
      <ol className="mt-3 grid gap-3 md:grid-cols-3">
        {data.spots.map((spot, idx) => {
          const label = describeSpot(spot, lessons);
          return (
            <li key={spot.nodeId} className="flex flex-col justify-between gap-2 rounded-lg border border-[#0A2920]/20 bg-[#F7F2E7]/60 p-3.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-[#0A2920] px-2 py-0.5 text-xs font-bold text-white">#{idx + 1}</span>
                  <span className="text-xs font-bold text-[#9E2A22]">
                    Sai {spot.errorRate}% ({spot.wrong}/{spot.attempts})
                  </span>
                </div>
                <p className="mt-2 text-xs font-semibold muted">{label.lessonTitle}</p>
                {label.question && <p className="mt-0.5 line-clamp-3 text-sm font-semibold text-ink">{label.question}</p>}
                <p className="mt-1 text-xs muted">Thời gian trả lời trung bình: {(spot.avgLatencyMs / 1000).toFixed(1)} giây</p>
              </div>
              {label.found && (
                <Link to="/lesson/$id" params={{ id: spot.lessonId }} className="btn btn-secondary btn-sm mt-1 justify-center no-underline">
                  Mở bài giảng để củng cố →
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
