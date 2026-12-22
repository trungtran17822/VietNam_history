import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

// public/sw.js is a plain script: run it against fake worker globals and send it fetch events.
const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://app.test';
const MANIFEST = `${ORIGIN}/compiled/tts-manifest.json`;

function startWorker(network: () => Promise<Response>) {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (r: Request) => store.get(r.url)?.clone(),
      put: async (r: Request, res: Response) => void store.set(r.url, res)
    };
  };
  const handlers = new Map<string, (e: unknown) => void>();
  const self = { location: { origin: ORIGIN }, addEventListener: (type: string, fn: (e: unknown) => void) => handlers.set(type, fn) };
  new Function('self', 'caches', 'fetch', source)(self, { open, match: async () => undefined }, network);
  const get = async (url: string) => {
    let answer: Promise<Response> | undefined;
    const work: Promise<unknown>[] = [];
    handlers.get('fetch')!({
      request: new Request(url),
      respondWith: (r: Promise<Response>) => { answer = r; },
      waitUntil: (p: Promise<unknown>) => work.push(p)
    });
    return { text: await (await answer!).text(), settled: () => Promise.all(work) };
  };
  const store = async (url: string, body: string) => (await open('cham-su-compiled-v1')).put(new Request(url), new Response(body));
  const stored = async (url: string) => (await (await open('cham-su-compiled-v1')).match(new Request(url)))?.text();
  return { get, store, stored };
}

describe('service worker: /compiled/* content', () => {
  afterEach(() => vi.useRealTimers());

  it('serves the newly deployed narration manifest, not the copy of an earlier visit', async () => {
    const sw = startWorker(async () => new Response('new'));
    await sw.store(MANIFEST, 'old');
    expect((await sw.get(MANIFEST)).text).toBe('new');
    expect(await sw.stored(MANIFEST)).toBe('new');
  });

  it('answers from the stored copy when offline or when the server fails', async () => {
    const offline = startWorker(async () => { throw new TypeError('offline'); });
    await offline.store(MANIFEST, 'old');
    expect((await offline.get(MANIFEST)).text).toBe('old');
    const broken = startWorker(async () => new Response('oops', { status: 500 }));
    await broken.store(MANIFEST, 'old');
    expect((await broken.get(MANIFEST)).text).toBe('old');
    expect(await broken.stored(MANIFEST)).toBe('old');
  });

  it('does not keep a lesson waiting on a slow network, and still refreshes the copy', async () => {
    vi.useFakeTimers();
    const sw = startWorker(() => new Promise((resolve) => setTimeout(() => resolve(new Response('new')), 10_000)));
    await sw.store(MANIFEST, 'old');
    const answer = sw.get(MANIFEST);
    await vi.advanceTimersByTimeAsync(4_000);
    const { text, settled } = await answer;
    expect(text).toBe('old');
    await vi.advanceTimersByTimeAsync(6_000);
    await settled();
    expect(await sw.stored(MANIFEST)).toBe('new');
  });
});
