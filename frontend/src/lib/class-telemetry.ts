// A student's answers during class (the lesson's questions, the "Ôn luyện" review) reach the teacher's
// "Nội dung lớp cần củng cố" card. Anonymous: a question id, right or wrong, and the answer time; never a name,
// an IP address or the text of an answer. Two routes:
// - a class session the student joined with its code (cloud API): `POST /api/sessions/<code>/attempts/<clientId>`,
//   with the anonymous per-session id the join made;
// - the classroom LAN relay (`tools/lan-relay`), when it serves the app: `POST /api/telemetry/batch`.
// With neither, nothing is recorded. Before, every review answer was queued for a same-origin endpoint that only
// the relay has, so on the hosted site the queue grew forever; the first flush now clears those leftovers.
// Answers wait in the offline queue (`deltaSyncQueue`), so a lost connection only delays them.
import {
  deleteDeltaSyncItems,
  enqueueTelemetryAttempt,
  listDeltaSyncQueue,
  type QueuedTelemetryItem
} from '@packages/offline-store/index';
import { getJoined, isValidCode, postAttempts, type ClassAttempt } from './class-session';

/** The relay's demo class (tools/lan-relay keeps one roster-free class per code). */
export const RELAY_CLASS_CODE = '9A1-2026';
const RELAY_HASH_KEY = 'cham_su_anon_session_hash_v1';
/** Answers wait this long before a send, so a class of 40 answering together stays far under the API's per-school budget. */
export const FLUSH_DELAY_MS = 15_000;
/** Per request; the API takes at most 20 and the body must stay under 4 KB. */
export const SEND_BATCH = 15;
export const MAX_LATENCY_MS = 10 * 60 * 1000;

export type AttemptRoute = 'class' | 'relay' | 'none';
/** A lesson question (`<lessonId>:<questionId>`): the card links back to its lesson. Atlas questions are not sent. */
export const LESSON_NODE_RE = /^[a-z0-9-]{1,64}:[A-Za-z0-9_-]{1,64}$/;
let relayCheck: Promise<boolean> | null = null;

/** True when the page is served by the classroom LAN relay (it answers `/relay-status`). Checked once per page. */
export function relayAvailable(): Promise<boolean> {
  relayCheck ??= (async () => {
    try {
      const res = await fetch('/relay-status', { cache: 'no-store' });
      if (!res.ok || !(res.headers.get('Content-Type') || '').includes('json')) return false;
      const data = (await res.json()) as { status?: string; zeroPii?: boolean };
      return data.status === 'ok' && data.zeroPii === true;
    } catch {
      return false;
    }
  })();
  return relayCheck;
}

/** The relay's anonymous id for this device: random, never derived from the student. */
export function relayDeviceHash(): string {
  try {
    const existing = localStorage.getItem(RELAY_HASH_KEY);
    if (existing && /^[a-f0-9]{16,64}$/.test(existing)) return existing;
    const hex = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(RELAY_HASH_KEY, hex);
    return hex;
  } catch {
    return '0123456789abcdef0123456789abcdef';
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

function scheduleFlush() {
  if (typeof window !== 'undefined' && !listening) {
    listening = true;
    // Leaving the page or hiding the tab sends what is waiting (keepalive lets the request outlive the page).
    window.addEventListener('pagehide', () => void flushClassAttempts({ keepalive: true }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flushClassAttempts({ keepalive: true });
    });
    window.addEventListener('online', () => scheduleFlush());
  }
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushClassAttempts();
  }, FLUSH_DELAY_MS);
}

/**
 * Record one answer for the class. Call it only for a student's first pick on a question (a later pick comes
 * after the right/wrong feedback). Never throws: the class card must not get in the way of the lesson.
 */
export async function recordClassAttempt(
  attempt: { nodeId: string; isCorrect: boolean; latencyMs: number },
  now: Date = new Date()
): Promise<AttemptRoute> {
  if (!LESSON_NODE_RE.test(attempt.nodeId)) return 'none';
  const latencyMs = Math.min(MAX_LATENCY_MS, Math.max(0, Math.round(attempt.latencyMs)));
  const base = { nodeId: attempt.nodeId, isCorrect: attempt.isCorrect, latencyMs, timestamp: now.toISOString() };
  try {
    const joined = getJoined();
    if (joined) {
      await enqueueTelemetryAttempt({ ...base, classCode: joined.code, anonymousSessionHash: joined.clientId });
      scheduleFlush();
      return 'class';
    }
    if (await relayAvailable()) {
      await enqueueTelemetryAttempt({ ...base, classCode: RELAY_CLASS_CODE, anonymousSessionHash: relayDeviceHash() });
      void flushClassAttempts(); // on the LAN there is no request budget: send at once, as before
      return 'relay';
    }
  } catch {
    // Invalid id or full storage: drop this answer, keep the lesson going.
  }
  return 'none';
}

export type FlushResult = { sent: number; dropped: number; kept: number };
let inFlight: Promise<FlushResult> | null = null;

/** Send what is queued. One flush at a time; a second call while one runs gets the same promise. */
export function flushClassAttempts(options: { keepalive?: boolean } = {}): Promise<FlushResult> {
  inFlight ??= flush(options).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function flush({ keepalive = false }: { keepalive?: boolean }): Promise<FlushResult> {
  const result: FlushResult = { sent: 0, dropped: 0, kept: 0 };
  let queued: QueuedTelemetryItem[];
  try {
    queued = await listDeltaSyncQueue();
  } catch {
    return result;
  }
  const relay: QueuedTelemetryItem[] = [];
  const sessions = new Map<string, QueuedTelemetryItem[]>();
  for (const item of queued) {
    const { classCode, anonymousSessionHash } = item.payload;
    if (!isValidCode(classCode)) relay.push(item);
    else sessions.set(`${classCode}/${anonymousSessionHash}`, [...(sessions.get(`${classCode}/${anonymousSessionHash}`) ?? []), item]);
  }

  if (relay.length) {
    let delivered = false;
    if (await relayAvailable()) {
      try {
        const res = await fetch('/api/telemetry/batch', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ attempts: relay.map((q) => q.payload) }),
          keepalive
        });
        delivered = res.ok;
      } catch {
        delivered = false;
      }
      if (delivered) {
        await deleteDeltaSyncItems(relay.map((q) => q.id));
        result.sent += relay.length;
      } else {
        result.kept += relay.length;
      }
    } else {
      // Not on the relay: these can never be delivered from here.
      await deleteDeltaSyncItems(relay.map((q) => q.id));
      result.dropped += relay.length;
    }
  }

  for (const items of sessions.values()) {
    const { classCode, anonymousSessionHash } = items[0].payload;
    for (let i = 0; i < items.length; i += SEND_BATCH) {
      const chunk = items.slice(i, i + SEND_BATCH);
      const attempts: ClassAttempt[] = chunk.map((q) => ({ nodeId: q.payload.nodeId, correct: q.payload.isCorrect, latencyMs: q.payload.latencyMs }));
      const outcome = await postAttempts(classCode, anonymousSessionHash, attempts, keepalive);
      if (outcome === 'retry') {
        result.kept += items.length - i;
        break;
      }
      await deleteDeltaSyncItems(chunk.map((q) => q.id));
      if (outcome === 'sent') result.sent += chunk.length;
      else result.dropped += chunk.length;
    }
  }
  return result;
}

/** Test hook: forget the relay check and any pending timer. */
export function resetClassTelemetryForTests() {
  relayCheck = null;
  if (timer) clearTimeout(timer);
  timer = null;
}
