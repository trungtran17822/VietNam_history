// Loads what the class got wrong for the teacher's screens: the "cần củng cố" card and the warm-up of stage 1.
// Data: the class's anonymous answers in the teacher's recent class sessions (cloud API, read with each session's
// teacher key), or the LAN relay's summary when the relay serves the app (`tools/lan-relay`).
import { useEffect, useState } from 'react';
import type { ClassWeaknessSummary } from '@packages/adaptive-engine/index';
import { isFeatureEnabled } from '../config/featureFlags';
import { fetchWeakness, isConfigured, listRecentSessions } from './class-session';
import { RELAY_CLASS_CODE, relayAvailable } from './class-telemetry';
import { fromRelaySummary, mergeWeakness, type ClassWeakness } from './class-weakness';

async function loadClassWeakness(lessonIds: string[], limit: number): Promise<ClassWeakness | null> {
  if (await relayAvailable()) {
    try {
      const res = await fetch(`/api/teacher/weakness-summary?classCode=${encodeURIComponent(RELAY_CLASS_CODE)}`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as ClassWeaknessSummary;
        if (Array.isArray(data?.topWeaknesses)) return fromRelaySummary(data, limit);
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
  return reports.length ? mergeWeakness(reports, limit) : null;
}

/** The `limit` most-missed questions; null while loading, without data, or with the feature off. */
export function useClassWeakness(lessons: readonly { id: string }[], limit: number): ClassWeakness | null {
  const enabled = isFeatureEnabled('enableAdaptiveReview');
  const [data, setData] = useState<ClassWeakness | null>(null);
  const lessonKey = lessons.map((l) => l.id).join(',');
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void loadClassWeakness(lessonKey ? lessonKey.split(',') : [], limit).then(
      (result) => !cancelled && setData(result),
      () => !cancelled && setData(null)
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, lessonKey, limit]);
  return enabled ? data : null;
}
