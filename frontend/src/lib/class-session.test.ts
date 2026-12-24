import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassSessionError, fetchWeakness, getJoined, join, joinByCode, listRecentSessions, normalizeCode, openSession, postAttempts, RECENT_DAYS, RECENT_MAX } from './class-session';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
}

const session = (over: Record<string, unknown> = {}) => ({ code: 'K7M2QX', lessonId: 'ngoc-hoi-ha-hoi-1789', expiresAt: Date.now() + 3_600_000, open: true, ...over });

function serve(body: unknown, status = 200) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('class session: join by code', () => {
  beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('finds the lesson from the code alone and remembers the join', async () => {
    const fetchMock = serve(session());
    const joined = await joinByCode(' k7m 2qx ');
    expect(joined.code).toBe('K7M2QX');
    expect(joined.lessonId).toBe('ngoc-hoi-ha-hoi-1789');
    expect(joined.clientId).toMatch(/^[0-9a-f]{32}$/);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/\/api\/sessions\/K7M2QX$/);
    expect(getJoined('ngoc-hoi-ha-hoi-1789')?.code).toBe('K7M2QX');
    expect(getJoined('another-lesson')).toBeNull();
  });

  it('keeps the anonymous id when the same device joins the same code again', async () => {
    serve(session());
    const first = await joinByCode('K7M2QX');
    const again = await joinByCode('K7M-2QX');
    expect(again.clientId).toBe(first.clientId);
  });

  it('rejects a malformed code before any request', async () => {
    const fetchMock = serve(session());
    await expect(joinByCode('K7M')).rejects.toMatchObject({ code: 'invalid_code' });
    await expect(joinByCode('K7M2Q0')).rejects.toBeInstanceOf(ClassSessionError); // 0 is not in the alphabet
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a closed session and passes on the server message for an unknown code', async () => {
    serve(session({ open: false }));
    await expect(joinByCode('K7M2QX')).rejects.toMatchObject({ code: 'closed' });
    serve({ error: 'not_found', message: 'Mã phiên không đúng hoặc đã hết hạn.' }, 404);
    await expect(joinByCode('K7M2QX')).rejects.toThrow('Mã phiên không đúng hoặc đã hết hạn.');
    expect(getJoined()).toBeNull();
  });

  it('inside a lesson, a code for another lesson is refused', async () => {
    serve(session({ lessonId: 'rach-gam-xoai-mut-1785' }));
    await expect(join('K7M2QX', 'ngoc-hoi-ha-hoi-1789')).rejects.toMatchObject({ code: 'wrong_lesson' });
    expect(normalizeCode('k7m 2qx')).toBe('K7M2QX');
  });
});

describe("class session: the teacher's recent sessions for the dashboard card", () => {
  beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  const created = (code: string, expiresAt = Date.now() + 3_600_000) => ({ code, teacherKey: 'a'.repeat(32), lessonId: 'x', expiresAt });

  it('remembers each opened session, newest first, and finds one opened before the list existed', async () => {
    serve(created('AAAAAA'));
    await openSession('bai-1-lien-xo');
    serve(created('BBBBBB', Date.now() + 7_200_000));
    await openSession('bai-2-chau-au-my');
    localStorage.setItem('sv_class_teacher_bai-3-chau-a', JSON.stringify({ code: 'CCCCCC', teacherKey: 'c'.repeat(32), expiresAt: Date.now() + 60_000 }));
    expect(listRecentSessions().map((s) => s.code)).toEqual(['BBBBBB', 'AAAAAA']);
    expect(listRecentSessions(['bai-3-chau-a']).map((s) => [s.code, s.lessonId])).toEqual([
      ['BBBBBB', 'bai-2-chau-au-my'],
      ['AAAAAA', 'bai-1-lien-xo'],
      ['CCCCCC', 'bai-3-chau-a']
    ]);
  });

  it(`keeps at most ${RECENT_MAX} sessions from the last ${RECENT_DAYS} days`, async () => {
    for (let i = 0; i < RECENT_MAX + 2; i += 1) {
      serve(created(`K${'ABCDEFGHJK'[i]}AAAA`));
      await openSession(`bai-${i}`);
    }
    expect(listRecentSessions()).toHaveLength(RECENT_MAX);
    const later = Date.now() + (RECENT_DAYS + 1) * 24 * 3_600_000;
    expect(listRecentSessions([], later)).toEqual([]);
  });

  it('reads the card with the teacher key and forgets a session the server no longer has', async () => {
    serve(created('AAAAAA'));
    await openSession('bai-1-lien-xo');
    const [recent] = listRecentSessions();
    const fetchMock = serve({ code: 'AAAAAA', lessonId: 'bai-1-lien-xo', devices: 2, attempts: 3, nodes: [] });
    expect((await fetchWeakness(recent)).devices).toBe(2);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)['X-Teacher-Key']).toBe('a'.repeat(32));
    serve({ error: 'not_found', message: 'Mã phiên không đúng hoặc đã hết hạn.' }, 404);
    await expect(fetchWeakness(recent)).rejects.toMatchObject({ status: 404 });
    expect(listRecentSessions(['bai-1-lien-xo'])).toEqual([]);
  });

  it('posting answers: sent, dropped when the session is gone, kept for a retry when offline', async () => {
    serve({ ok: true, stored: 1 });
    expect(await postAttempts('AAAAAA', 'b'.repeat(32), [{ nodeId: 'bai-1-lien-xo:q1', correct: true, latencyMs: 10 }])).toBe('sent');
    serve({ error: 'closed' }, 410);
    expect(await postAttempts('AAAAAA', 'b'.repeat(32), [{ nodeId: 'bai-1-lien-xo:q1', correct: true, latencyMs: 10 }])).toBe('drop');
    serve({ error: 'rate_limited' }, 429);
    expect(await postAttempts('AAAAAA', 'b'.repeat(32), [{ nodeId: 'bai-1-lien-xo:q1', correct: true, latencyMs: 10 }])).toBe('retry');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await postAttempts('AAAAAA', 'b'.repeat(32), [{ nodeId: 'bai-1-lien-xo:q1', correct: true, latencyMs: 10 }])).toBe('retry');
  });
});
