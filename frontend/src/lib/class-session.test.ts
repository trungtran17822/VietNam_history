import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassSessionError, getJoined, join, joinByCode, normalizeCode } from './class-session';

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
