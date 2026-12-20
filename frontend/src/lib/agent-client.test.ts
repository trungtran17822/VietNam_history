import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentStreamError, buildAgentRequest, leadInFor, resetAgentAvailability, streamAgent, toUiAction, type AgentRequestInput } from './agent-client';
import { TEACHER_HELP_TOPICS } from './teacher-help';

const enc = new TextEncoder();
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

function streamOf(chunks: string[], { failAfter }: { failAfter?: number } = {}) {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      await Promise.resolve();
      if (failAfter !== undefined && i >= failAfter) return c.error(new Error('reset'));
      if (i < chunks.length) c.enqueue(enc.encode(chunks[i++]));
      else c.close();
    }
  });
}
const ok = (chunks: string[], opts?: { failAfter?: number }) => vi.fn(async () => new Response(streamOf(chunks, opts), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

const input = (over: Partial<AgentRequestInput> = {}): AgentRequestInput => ({
  question: 'Xoay sa bàn thế nào?',
  history: [],
  route: '/lesson/ngoc-hoi-ha-hoi-1789',
  lessons: [{ id: 'ngoc-hoi-ha-hoi-1789', title: 'Trận Ngọc Hồi', subtitle: 'Xuân Kỷ Dậu', era: 'Tây Sơn', sections: [{ title: 'Hành quân', timeLabel: '1789' }] }],
  topics: TEACHER_HELP_TOPICS,
  ...over
});

beforeEach(() => resetAgentAvailability());

describe('buildAgentRequest', () => {
  it('sends the question last, recent history before it, and a bounded context', () => {
    const history = Array.from({ length: 7 }, (_, i) => ({ question: `Hỏi ${i}`, reply: { intent: 'ai' as const, text: `**Đáp** ${i}`, actions: [], suggestions: [] } }));
    const req = buildAgentRequest(input({ history }));
    expect(req.messages.at(-1)).toEqual({ role: 'user', content: 'Xoay sa bàn thế nào?' });
    expect(req.messages).toHaveLength(4 * 2 + 1);
    expect(req.messages[1]).toEqual({ role: 'assistant', content: 'Đáp 3' }); // markdown marks removed
    expect(req.context.route).toBe('/lesson/ngoc-hoi-ha-hoi-1789');
    expect(req.context.topics.length).toBeGreaterThan(0);
    expect(req.context.topics.length).toBeLessThanOrEqual(5);
    expect(req.context.focus?.id).toBe('ngoc-hoi-ha-hoi-1789');
    expect(req.context.focus?.summary).toContain('Hành quân');
  });

  it('skips the greeting turn that has no question and sends no focus off a lesson page', () => {
    const req = buildAgentRequest(input({ route: '/teacher', history: [{ question: '', reply: { intent: 'greet', text: 'Chào thầy/cô', actions: [], suggestions: [] } }] }));
    expect(req.messages.map((m) => m.role)).toEqual(['assistant', 'user']);
    expect(req.context.focus).toBeNull();
  });

  it('never sends personal data: only ids, titles and help text', () => {
    const json = JSON.stringify(buildAgentRequest(input()));
    expect(json).not.toMatch(/teacher|class"|password|admin|clientId/i);
  });
});

describe('buildAgentRequest: grounding', () => {
  const long = 'Tây Sơn đánh hạ đồn Ngọc Hồi. '.repeat(30);
  const item = (i: number) => ({ kind: 'lesson' as const, id: `bai-${i}`, title: `Mục ${i}`, snippet: long });

  it('sends at most four excerpts of at most 300 characters', () => {
    const req = buildAgentRequest(input({ grounding: Array.from({ length: 7 }, (_, i) => item(i)) }));
    expect(req.context.grounding).toHaveLength(4);
    expect(req.context.grounding.every((g) => g.snippet.length <= 300)).toBe(true);
    expect(req.context.grounding[0]).toMatchObject({ kind: 'lesson', id: 'bai-0', title: 'Mục 0' });
  });

  it('is an empty list by default, so an app question carries no lesson text', () => {
    expect(buildAgentRequest(input()).context.grounding).toEqual([]);
  });

  it('stays well under the server body limit with a full context', () => {
    const lessons = Array.from({ length: 40 }, (_, i) => ({ id: `l-${i}`, title: `Bài ${i} `.repeat(10) }));
    const body = JSON.stringify(buildAgentRequest(input({ lessons, grounding: Array.from({ length: 4 }, (_, i) => item(i)) })));
    expect(new TextEncoder().encode(body).length).toBeLessThan(16 * 1024);
  });

  it('streamAgent posts the grounding to the server', async () => {
    const fetchImpl = ok([sse('delta', { t: 'Dạ' }), sse('done', {})]);
    await streamAgent(input({ grounding: [item(1)] }), { onText: () => {}, onAction: () => {} }, { fetchImpl: fetchImpl as unknown as typeof fetch, base: 'http://api.test' });
    const sent = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(sent.context.grounding[0].id).toBe('bai-1');
  });
});

describe('toUiAction', () => {
  it('maps server actions, turning a lesson into its route', () => {
    expect(toUiAction({ kind: 'navigate', to: '/atlas', label: 'Mở Atlas' })).toEqual({ kind: 'navigate', to: '/atlas', label: 'Mở Atlas' });
    expect(toUiAction({ kind: 'lesson', lessonId: 'a-b', label: 'Mở' })).toEqual({ kind: 'navigate', to: '/lesson/a-b', label: 'Mở' });
    expect(toUiAction({ kind: 'guide', topicId: 'scene-orbit', label: 'Xem' })).toEqual({ kind: 'guide', topicId: 'scene-orbit', label: 'Xem' });
    expect(toUiAction({ kind: 'rm-rf', label: 'x' })).toBeNull();
    expect(toUiAction(null)).toBeNull();
  });
});

describe('streamAgent', () => {
  it('delivers text piece by piece and the actions, returning the whole answer', async () => {
    const fetchImpl = ok([
      sse('delta', { t: 'Dạ, ' }), sse('delta', { t: 'em mở Atlas nhé.' }),
      sse('action', { kind: 'navigate', to: '/atlas', label: 'Mở Atlas' }),
      sse('done', { model: 'm' })
    ]);
    const pieces: string[] = [];
    const actions: unknown[] = [];
    const result = await streamAgent(input(), { onText: (t) => pieces.push(t), onAction: (a) => actions.push(a) }, { fetchImpl, base: 'http://api.test' });
    expect(pieces).toEqual(['Dạ, ', 'em mở Atlas nhé.']);
    expect(result.text).toBe('Dạ, em mở Atlas nhé.');
    expect(actions).toEqual([{ kind: 'navigate', to: '/atlas', label: 'Mở Atlas' }]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api.test/api/agent/chat');
    expect(JSON.parse(init.body as string).messages.at(-1).content).toBe('Xoay sa bàn thế nào?');
  });

  it('reassembles events split across network pieces', async () => {
    const wire = sse('delta', { t: 'Việt Nam' }) + sse('done', {});
    const fetchImpl = ok([wire.slice(0, 11), wire.slice(11, 30), wire.slice(30)]);
    const r = await streamAgent(input(), { onText() {}, onAction() {} }, { fetchImpl, base: 'http://x' });
    expect(r.text).toBe('Việt Nam');
  });

  it('503 means the assistant is off, and later questions do not even try the network', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: 'agent_unavailable', message: 'Chưa bật' }), { status: 503 }));
    await expect(streamAgent(input(), { onText() {}, onAction() {} }, { fetchImpl, base: 'http://x' })).rejects.toMatchObject({ reason: 'off' });
    await expect(streamAgent(input(), { onText() {}, onAction() {} }, { fetchImpl, base: 'http://x' })).rejects.toMatchObject({ reason: 'off' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('maps 429 to busy or rate, a refused connection to network, and an empty base to off', async () => {
    const tooMany = (error: string) => vi.fn(async () => new Response(JSON.stringify({ error, message: 'm' }), { status: 429 }));
    await expect(streamAgent(input(), { onText() {}, onAction() {} }, { fetchImpl: tooMany('rate_limited'), base: 'http://x' })).rejects.toMatchObject({ reason: 'rate' });
    await expect(streamAgent(input(), { onText() {}, onAction() {} }, { fetchImpl: tooMany('agent_busy'), base: 'http://x' })).rejects.toMatchObject({ reason: 'busy' });
    await expect(streamAgent(input(), { onText() {}, onAction() {} }, { fetchImpl: vi.fn(async () => { throw new TypeError('Failed to fetch'); }), base: 'http://x' })).rejects.toMatchObject({ reason: 'network' });
    await expect(streamAgent(input(), { onText() {}, onAction() {} }, { base: '' })).rejects.toMatchObject({ reason: 'off' });
  });

  it('a stream that breaks midway keeps what arrived up to that point and reports a network error', async () => {
    const fetchImpl = ok([sse('delta', { t: 'Em đang' }), sse('delta', { t: ' trả lời' })], { failAfter: 2 });
    const pieces: string[] = [];
    await expect(streamAgent(input(), { onText: (t) => pieces.push(t), onAction() {} }, { fetchImpl, base: 'http://x' })).rejects.toBeInstanceOf(AgentStreamError);
    expect(pieces.join('')).toBe('Em đang trả lời');
  });

  it('an error event from the server surfaces as an error', async () => {
    const fetchImpl = ok([sse('delta', { t: 'Em' }), sse('error', { message: 'Mất kết nối' })]);
    await expect(streamAgent(input(), { onText() {}, onAction() {} }, { fetchImpl, base: 'http://x' })).rejects.toMatchObject({ reason: 'error', message: 'Mất kết nối' });
  });

  it('stopping aborts the request and reports it as aborted, not as a failure', async () => {
    const ctrl = new AbortController();
    const fetchImpl = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const pending = streamAgent(input(), { onText() {}, onAction() {} }, { fetchImpl: fetchImpl as unknown as typeof fetch, base: 'http://x', signal: ctrl.signal });
    ctrl.abort();
    await expect(pending).rejects.toMatchObject({ reason: 'aborted' });
  });

  it('gives up when nothing arrives in time', async () => {
    const fetchImpl = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    await expect(streamAgent(input(), { onText() {}, onAction() {} }, { fetchImpl: fetchImpl as unknown as typeof fetch, base: 'http://x', firstByteTimeoutMs: 20 })).rejects.toMatchObject({ reason: 'network' });
  });
});

describe('leadInFor', () => {
  it('has words for an answer made only of actions, and none otherwise', () => {
    expect(leadInFor([{ kind: 'navigate', to: '/atlas', label: 'Mở Atlas' }])).toMatch(/thầy\/cô/);
    expect(leadInFor([])).toBe('');
  });
});
