// Client of the teacher assistant's streaming endpoint (POST /api/agent/chat, see backend/src/agent.js).
// UI-free and Vitest-tested. The browser never holds an AI key: the Worker does. Every failure is an
// `AgentStreamError` with a `reason`, and the popup then answers from the offline rules (`askAgent`) instead.
import { API_CONFIG } from './class-session';
import { plainText, type ChatTurn } from './assistant-chat';
import type { AgentAction } from './copilot-agent';
import { SseParser } from './sse';
import type { GroundingItem } from './assistant-router';
import { explainThreshold, ruleScore } from './copilot-agent';
import type { HelpTopic } from './teacher-help';

export type AgentFailure = 'off' | 'busy' | 'rate' | 'network' | 'aborted' | 'error';

export class AgentStreamError extends Error {
  constructor(readonly reason: AgentFailure, message: string) {
    super(message);
  }
}

export interface AgentLessonRef {
  id: string;
  title: string;
  subtitle?: string;
  era?: string;
  year?: string;
  sections?: readonly { id?: string; title: string; timeLabel?: string; narration?: string }[];
}

export interface AgentRequestInput {
  question: string;
  history: readonly Pick<ChatTurn, 'question' | 'reply'>[];
  route: string;
  lessons: readonly AgentLessonRef[];
  /** Help topics, the one for the current screen first. */
  topics: readonly HelpTopic[];
  /** Excerpts of the lessons that match the question (from the on-device index), so the AI answers from the lessons. */
  grounding?: readonly GroundingItem[];
}

export interface AgentWireRequest {
  messages: { role: 'user' | 'assistant'; content: string }[];
  context: {
    route: string;
    lessons: { id: string; title: string }[];
    topics: { id: string; title: string; summary: string }[];
    focus: { id: string; title: string; summary: string } | null;
    grounding: { kind: 'lesson' | 'atlas'; id: string; title: string; snippet: string }[];
  };
}

/** How many earlier question/answer pairs the model sees. */
export const HISTORY_PAIRS = 4;

export function lessonSummary(lesson: AgentLessonRef): string {
  const head = [lesson.subtitle, lesson.era && `Thời kỳ: ${lesson.era}`, lesson.year && `Năm: ${lesson.year}`].filter(Boolean).join('. ');
  const stages = (lesson.sections ?? []).map((s) => `${s.timeLabel ? s.timeLabel + ' ' : ''}${s.title}`).join('; ');
  return `${head}${head && stages ? '. ' : ''}${stages ? `Các giai đoạn: ${stages}.` : ''}`.slice(0, 900);
}

/** At most this many lesson excerpts, each cut to this length, go to the AI with a question. */
export const GROUNDING_MAX = 4;
export const GROUNDING_SNIPPET_CHARS = 300;

export function buildAgentRequest({ question, history, route, lessons, topics, grounding = [] }: AgentRequestInput): AgentWireRequest {
  const messages: AgentWireRequest['messages'] = [];
  for (const turn of history.slice(-HISTORY_PAIRS)) {
    if (turn.question) messages.push({ role: 'user', content: turn.question });
    messages.push({ role: 'assistant', content: plainText(turn.reply.text) });
  }
  messages.push({ role: 'user', content: question });

  const onScreen = topics.find((t) => t.route && t.route === route);
  const picked = [...new Map([...(onScreen ? [onScreen] : []), ...topics.filter((t) => ruleScore(t, question) >= explainThreshold(question)).slice(0, 4)].map((t) => [t.id, t])).values()].slice(0, 5);
  const lessonId = route.match(/^\/lesson\/([^/]+)/)?.[1];
  const focus = lessonId ? lessons.find((l) => l.id === lessonId) : undefined;
  return {
    messages,
    context: {
      route,
      lessons: lessons.slice(0, 40).map((l) => ({ id: l.id, title: l.title })),
      topics: picked.map((t) => ({ id: t.id, title: t.title, summary: `${t.purpose} ${t.steps.join(' ')}` })),
      focus: focus ? { id: focus.id, title: focus.title, summary: lessonSummary(focus) } : null,
      grounding: grounding.slice(0, GROUNDING_MAX).map((g) => ({ kind: g.kind, id: g.id, title: g.title.slice(0, 120), snippet: g.snippet.slice(0, GROUNDING_SNIPPET_CHARS) }))
    }
  };
}

/** A server action as an action the popup can run (a lesson is just a route). */
export function toUiAction(wire: unknown): AgentAction | null {
  const a = wire as Record<string, unknown> | null;
  if (!a || typeof a.label !== 'string') return null;
  if (a.kind === 'navigate' && typeof a.to === 'string') return { kind: 'navigate', to: a.to, label: a.label };
  if (a.kind === 'lesson' && typeof a.lessonId === 'string') return { kind: 'navigate', to: `/lesson/${a.lessonId}`, label: a.label };
  if (a.kind === 'guide' && typeof a.topicId === 'string') return { kind: 'guide', topicId: a.topicId, label: a.label };
  return null;
}

export interface AgentHandlers {
  onText: (piece: string) => void;
  onAction: (action: AgentAction) => void;
}

export interface AgentResult {
  text: string;
  actions: AgentAction[];
}

export interface StreamOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  base?: string;
  /** Give up when nothing at all arrives for this long. */
  firstByteTimeoutMs?: number;
}

// After the server says the assistant is off, stop asking for a while: every question would just wait on a refusal.
let offUntil = 0;
export const resetAgentAvailability = () => { offUntil = 0; };

const FRIENDLY: Record<AgentFailure, string> = {
  off: 'Trợ lý AI chưa bật, em tra cứu trong các bài học trên máy nhé.',
  busy: 'Trợ lý AI đang hơi bận, em tra cứu trong các bài học trên máy nhé.',
  rate: 'Thầy/cô hỏi nhanh quá, em xin phép tra cứu trong bài học trên máy một lúc.',
  network: 'Chưa kết nối được tới trợ lý AI, em tra cứu trong các bài học trên máy nhé.',
  aborted: 'Đã dừng.',
  error: 'Trợ lý AI gặp trục trặc, em tra cứu trong các bài học trên máy nhé.'
};

export async function streamAgent(input: AgentRequestInput, handlers: AgentHandlers, options: StreamOptions = {}): Promise<AgentResult> {
  const base = options.base ?? API_CONFIG.apiBase;
  if (!base) throw new AgentStreamError('off', FRIENDLY.off);
  if (Date.now() < offUntil) throw new AgentStreamError('off', FRIENDLY.off);
  const doFetch = options.fetchImpl ?? fetch;

  const inner = new AbortController();
  const outer = options.signal;
  const onOuterAbort = () => inner.abort();
  if (outer?.aborted) throw new AgentStreamError('aborted', FRIENDLY.aborted);
  outer?.addEventListener('abort', onOuterAbort);
  let timedOut = false;
  let timer = setTimeout(() => { timedOut = true; inner.abort(); }, options.firstByteTimeoutMs ?? 20000);

  const result: AgentResult = { text: '', actions: [] };
  try {
    let response: Response;
    try {
      response = await doFetch(`${base}/api/agent/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildAgentRequest(input)),
        signal: inner.signal
      });
    } catch {
      throw fail(outer?.aborted ? 'aborted' : 'network');
    }
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (response.status === 503) offUntil = Date.now() + 10 * 60 * 1000;
      const reason: AgentFailure = response.status === 503 ? 'off' : body?.error === 'rate_limited' ? 'rate' : response.status === 429 ? 'busy' : 'error';
      throw new AgentStreamError(reason, body?.message || FRIENDLY[reason]);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parser = new SseParser();
    let finished = false;
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        throw fail(outer?.aborted ? 'aborted' : 'network');
      }
      clearTimeout(timer);
      timer = setTimeout(() => { timedOut = true; inner.abort(); }, 30000); // a stall in the middle of an answer
      if (chunk.done) break;
      for (const { event, data } of parser.push(decoder.decode(chunk.value, { stream: true }))) {
        if (event === 'delta' && typeof (data as { t?: unknown })?.t === 'string') {
          const t = (data as { t: string }).t;
          result.text += t;
          handlers.onText(t);
        } else if (event === 'action') {
          const action = toUiAction(data);
          if (action) {
            result.actions.push(action);
            handlers.onAction(action);
          }
        } else if (event === 'error') {
          throw new AgentStreamError('error', (data as { message?: string })?.message || FRIENDLY.error);
        } else if (event === 'done') {
          finished = true;
        }
      }
    }
    if (!finished && !result.text && !result.actions.length) throw new AgentStreamError('error', FRIENDLY.error);
    return result;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  }

  function fail(reason: AgentFailure) {
    return new AgentStreamError(timedOut ? 'network' : reason, FRIENDLY[timedOut ? 'network' : reason]);
  }
}

/** A friendly lead-in for an answer that arrived as actions only (the model sometimes just points the way). */
export const leadInFor = (actions: readonly AgentAction[]) =>
  actions.length ? `Dạ, em chuẩn bị sẵn lối đi ở bên dưới cho thầy/cô nhé.` : '';

export const failureMessage = (reason: AgentFailure) => FRIENDLY[reason];

// One cheap GET tells the popup whether the AI is on, so its header never claims more than the server can do.
let health: { at: number; enabled: boolean } | null = null;
export async function checkAgentHealth(options: { fetchImpl?: typeof fetch; base?: string; now?: number } = {}): Promise<boolean> {
  const base = options.base ?? API_CONFIG.apiBase;
  const now = options.now ?? Date.now();
  if (!base) return false;
  if (health && now - health.at < 5 * 60 * 1000) return health.enabled;
  try {
    const res = await (options.fetchImpl ?? fetch)(`${base}/api/agent/health`, { signal: AbortSignal.timeout(5000) });
    const body = res.ok ? ((await res.json()) as { enabled?: boolean }) : null;
    health = { at: now, enabled: body?.enabled === true };
  } catch {
    return false; // offline now: do not remember it, the next open asks again
  }
  return health.enabled;
}
export const resetAgentHealth = () => { health = null; };
