import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

// public/sw.js is a plain script: run it against fake worker globals and send it fetch events.
const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://app.test';
const MANIFEST = `${ORIGIN}/compiled/tts-manifest.json`;
const PHOTO = `${ORIGIN}/landing/media/co-loa.webp`;
const CHUNK = `${ORIGIN}/assets/hero-BxY_12ab.js`;
const COMPILED = 'cham-su-compiled-v1';
const SHELL = 'cham-su-shell-v4';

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
  const caches = {
    open,
    match: async (r: Request) => [...stores.values()].find((store) => store.has(r.url))?.get(r.url)?.clone(),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name)
  };
  const handlers = new Map<string, (e: unknown) => void>();
  const self = { location: { origin: ORIGIN }, clients: { claim: async () => {} }, addEventListener: (type: string, fn: (e: unknown) => void) => handlers.set(type, fn) };
  new Function('self', 'caches', 'fetch', source)(self, caches, network);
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
  const store = async (url: string, body: string, cache = COMPILED) => (await open(cache)).put(new Request(url), new Response(body));
  const stored = async (url: string, cache = COMPILED) => (await (await open(cache)).match(new Request(url)))?.text();
  const activate = async () => {
    const work: Promise<unknown>[] = [];
    handlers.get('activate')!({ waitUntil: (p: Promise<unknown>) => work.push(p) });
    await Promise.all(work);
    return [...stores.keys()];
  };
  return { get, store, stored, activate };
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

describe('service worker: images and fonts from public/', () => {
  // The landing photos went from AI pictures to real photos under the same file names; a cache-first copy kept
  // showing the AI pictures to everyone who had opened the page before.
  it('shows an image replaced under the same name by the latest deploy', async () => {
    const sw = startWorker(async () => new Response('real photo'));
    await sw.store(PHOTO, 'ai picture', SHELL);
    const { text, settled } = await sw.get(PHOTO);
    expect(text).toBe('real photo');
    await settled();
    expect(await sw.stored(PHOTO, SHELL)).toBe('real photo');
  });

  it('answers from the stored copy when offline', async () => {
    const sw = startWorker(async () => { throw new TypeError('offline'); });
    await sw.store(PHOTO, 'stored photo', SHELL);
    expect((await sw.get(PHOTO)).text).toBe('stored photo');
  });

  it('keeps serving hashed build files from the cache: their name changes with their content', async () => {
    const network = vi.fn(async () => new Response('network'));
    const sw = startWorker(network);
    await sw.store(CHUNK, 'cached chunk', SHELL);
    expect((await sw.get(CHUNK)).text).toBe('cached chunk');
    expect(network).not.toHaveBeenCalled();
  });

  it('drops the old shell cache that held the AI pictures, and keeps the offline packs', async () => {
    const sw = startWorker(async () => new Response(''));
    await sw.store(PHOTO, 'ai picture', 'cham-su-shell-v3');
    await sw.store(MANIFEST, 'pack', COMPILED);
    await sw.store(PHOTO, 'real photo', SHELL);
    expect((await sw.activate()).sort()).toEqual([COMPILED, SHELL]);
  });
});
