import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enqueueTelemetryAttempt, listDeltaSyncQueue } from '@packages/offline-store/index';
import { flushClassAttempts, recordClassAttempt, RELAY_CLASS_CODE, resetClassTelemetryForTests, SEND_BATCH } from './class-telemetry';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

const CLIENT = '0123456789abcdef0123456789abcdef';
const join = (code = 'K7M2QX') =>
  localStorage.setItem('sv_class_student', JSON.stringify({ code, lessonId: 'bai-1-lien-xo', clientId: CLIENT, joinedAt: Date.now(), expiresAt: Date.now() + 3_600_000 }));

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;
function serve(route: Route) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return route(String(url), init);
  }));
  return calls;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/html' } });

describe('class telemetry: anonymous answers for the teacher card', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    resetClassTelemetryForTests();
  });
  afterEach(() => {
    resetClassTelemetryForTests();
    vi.unstubAllGlobals();
  });

  it('records nothing when the student is in no class session and no LAN relay serves the page', async () => {
    serve((url) => (url === '/relay-status' ? notFound() : json({ ok: true })));
    expect(await recordClassAttempt({ nodeId: 'bai-1-lien-xo:b1-q1', isCorrect: false, latencyMs: 4000 })).toBe('none');
    expect(await listDeltaSyncQueue()).toEqual([]);
  });

  it('a joined student queues the answer for the class session and sends only three fields per answer', async () => {
    join();
    const calls = serve(() => json({ ok: true, stored: 1 }));
    expect(await recordClassAttempt({ nodeId: 'bai-1-lien-xo:b1-q1', isCorrect: false, latencyMs: 4321.6 })).toBe('class');
    expect(await recordClassAttempt({ nodeId: 'geo:sovereignty:hoang-sa', isCorrect: true, latencyMs: 1000 })).toBe('none');
    expect(await flushClassAttempts()).toEqual({ sent: 1, dropped: 0, kept: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(new RegExp(`/api/sessions/K7M2QX/attempts/${CLIENT}$`));
    expect(calls[0].body).toEqual({ attempts: [{ nodeId: 'bai-1-lien-xo:b1-q1', correct: false, latencyMs: 4322 }] });
    expect(await listDeltaSyncQueue()).toEqual([]);
  });

  it(`sends in batches of ${SEND_BATCH}, keeps the rest when offline, and drops answers for a session that has ended`, async () => {
    join();
    for (let i = 0; i < SEND_BATCH + 5; i += 1) await recordClassAttempt({ nodeId: `bai-1-lien-xo:q${i}`, isCorrect: i % 2 === 0, latencyMs: 1000 });
    let n = 0;
    serve(() => (n++ === 0 ? json({ ok: true, stored: SEND_BATCH }) : Promise.reject(new TypeError('offline'))));
    expect(await flushClassAttempts()).toEqual({ sent: SEND_BATCH, dropped: 0, kept: 5 });
    expect(await listDeltaSyncQueue()).toHaveLength(5);
    serve(() => json({ error: 'closed', message: 'Mã phiên không đúng hoặc đã hết hạn.' }, 410));
    expect(await flushClassAttempts()).toEqual({ sent: 0, dropped: 5, kept: 0 });
    expect(await listDeltaSyncQueue()).toEqual([]);
  });

  it('on the LAN relay, answers go to its batch endpoint at once', async () => {
    const calls = serve((url) => (url === '/relay-status' ? json({ status: 'ok', zeroPii: true }) : json({ accepted: 1 })));
    expect(await recordClassAttempt({ nodeId: 'bai-2-chau-au-my:b2-q1', isCorrect: true, latencyMs: 2000 })).toBe('relay');
    await flushClassAttempts();
    const batch = calls.find((c) => c.url === '/api/telemetry/batch');
    expect(batch?.body).toMatchObject({ attempts: [{ classCode: RELAY_CLASS_CODE, nodeId: 'bai-2-chau-au-my:b2-q1', isCorrect: true }] });
    expect(await listDeltaSyncQueue()).toEqual([]);
  });

  it('clears relay answers queued on a site without the relay (they could never be delivered)', async () => {
    await enqueueTelemetryAttempt({ classCode: RELAY_CLASS_CODE, anonymousSessionHash: CLIENT, nodeId: 'bai-1-lien-xo:b1-q2', isCorrect: true, latencyMs: 1, timestamp: new Date().toISOString() });
    serve((url) => (url === '/relay-status' ? notFound() : json({})));
    expect(await flushClassAttempts()).toEqual({ sent: 0, dropped: 1, kept: 0 });
    expect(await listDeltaSyncQueue()).toEqual([]);
  });
});
