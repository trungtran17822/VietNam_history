// Class session API (contract: specs/001-classroom-sim-demo/contracts/api.md).
// `handle(request, ctx)` takes a standard Request and returns a Response, so the same code runs
// on Cloudflare Workers (index.js) and in Node (dev-server.js, tests).
// ctx = { store, now?: () => number, allowedOrigins?: string, teacherCodes?: string, agent?: { apiKey, model?, fetchImpl? } }
// `teacherCodes` (comma-separated) locks the teacher role: opening a class session then needs one of the codes.
// `agent` switches on the teacher assistant (POST /api/agent/chat, streaming; see agent.js). Without a key it answers 503.
import { agentChat, agentErrorResponse, agentOverBudget, AGENT } from './agent.js';

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const RETENTION_MS = 180 * 24 * 60 * 60 * 1000;
export const MAX_ANSWERS = 60;
export const MAX_BODY_BYTES = 4096;
// CS-04: a per-IP request budget, so one client (a script, a stuck tab) cannot flood the Worker or D1.
// It lives in the Worker isolate's memory: per instance, reset on deploy, and never stored anywhere.
// A whole class shares one school NAT address, so the budget is generous: 40-45 students polling a summary
// every 3 s is ~900 requests a minute from one IP.
export const RATE_LIMIT = { windowMs: 60 * 1000, max: 1200 };
export const MAX_DURATION_SEC = 7200;
// Question answers for the teacher's "cần củng cố" card: a batch per request (it must fit MAX_BODY_BYTES), a cap
// per device, and answer times clamped so a tab left open does not skew the mean.
export const MAX_ATTEMPTS_PER_REQUEST = 20;
export const MAX_ATTEMPTS_PER_DEVICE = 400;
export const MAX_LATENCY_MS = 10 * 60 * 1000;
// The card lists the questions with the highest share of wrong answers; this many at most.
export const WEAKNESS_LIMIT = 50;
// The lesson a teacher sends with the code: the largest bundled one is 155 KB, and D1 takes at most 2 MB per row.
export const MAX_LESSON_BYTES = 512 * 1024;
// Sending lessons and reporting errors each have their own, smaller budget per address.
export const LESSON_LIMIT = { windowMs: 10 * 60 * 1000, max: 60 };
export const FEEDBACK_LIMIT = { windowMs: 10 * 60 * 1000, max: 120 };
// A shorter code never matches: at RATE_LIMIT requests a minute, 8 random characters cannot be guessed. There is no
// separate limit on wrong codes, because a class shares the teacher's address and could use it to lock them out.
export const MIN_TEACHER_CODE = 8;
export const MAX_FEEDBACK_TEXT = 500;
export const MAX_FEEDBACK_DETAIL = 400;
export const FEEDBACK_KINDS = ['wrong_fact', 'typo', 'media', 'confusing', 'broken', 'idea', 'other'];
const RATING_KEYS = ['interest', 'visualize', 'again'];

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const LESSON_RE = /^[a-z0-9-]{1,64}$/;
const CLIENT_RE = /^[A-Za-z0-9-]{8,64}$/;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{6}$`);
const KEY_RE = /^[0-9a-f]{32}$/;
// `<lessonId>:<questionId>`, the node id the review schedule uses (adaptive-engine `checkpointNodeId`).
const NODE_RE = /^[a-z0-9-]{1,64}:[A-Za-z0-9_-]{1,64}$/;

const MESSAGES = {
  bad_request: 'Dữ liệu gửi lên không hợp lệ.',
  forbidden: 'Không có quyền xem phiên này.',
  not_found: 'Mã phiên không đúng hoặc đã hết hạn.',
  closed: 'Mã phiên không đúng hoặc đã hết hạn.',
  full: 'Phiên đã đủ số lượng.',
  too_large: 'Dữ liệu gửi lên quá lớn.',
  method_not_allowed: 'Phương thức không được hỗ trợ.',
  server_error: 'Máy chủ lớp học đang gặp sự cố.',
  rate_limited: 'Bạn thao tác quá nhanh. Chờ một lát rồi thử lại.',
  no_lesson: 'Lớp này dùng bài có sẵn trong ứng dụng.',
  private_fields: 'Bài gửi cho lớp không được kèm tên giáo viên, tên lớp hay ghi chú riêng.',
  teacher_code: 'Mã giáo viên không đúng hoặc đã đổi.',
  contact_info: 'Bỏ email và số điện thoại ra khỏi góp ý rồi gửi lại. Góp ý là ẩn danh.'
};
const STATUS = {
  bad_request: 400,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  full: 409,
  closed: 410,
  too_large: 413,
  server_error: 500,
  rate_limited: 429,
  no_lesson: 404,
  private_fields: 400,
  teacher_code: 403,
  contact_info: 400
};

class ApiError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function randomString(alphabet, length) {
  // Rejection sampling keeps the distribution uniform.
  const out = [];
  const limit = 256 - (256 % alphabet.length);
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const b of bytes) {
      if (b < limit && out.length < length) out.push(alphabet[b % alphabet.length]);
    }
  }
  return out.join('');
}

function randomHex(bytes) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

async function readText(request, maxBytes) {
  if (Number(request.headers.get('Content-Length') || 0) > maxBytes) throw new ApiError('too_large');
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw new ApiError('too_large');
  return text;
}

async function readJson(request) {
  const text = await readText(request, MAX_BODY_BYTES);
  try {
    const body = JSON.parse(text || '{}');
    if (!isPlainObject(body)) throw new Error('not an object');
    return body;
  } catch {
    throw new ApiError('bad_request');
  }
}

function parseChoices(raw) {
  if (!isPlainObject(raw)) throw new ApiError('bad_request');
  const entries = Object.entries(raw);
  if (entries.length > 10) throw new ApiError('bad_request');
  for (const [k, v] of entries) {
    if (!ID_RE.test(k) || typeof v !== 'string' || !ID_RE.test(v)) throw new ApiError('bad_request');
  }
  return Object.fromEntries(entries);
}

function parseRatings(raw) {
  if (!isPlainObject(raw)) throw new ApiError('bad_request');
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!RATING_KEYS.includes(k)) throw new ApiError('bad_request');
    if (v === null) {
      out[k] = null;
      continue;
    }
    if (!Number.isInteger(v) || v < 1 || v > 5) throw new ApiError('bad_request');
    out[k] = v;
  }
  return out;
}

// Only these three fields per answer: anything else (a name, a free-text answer) is refused, not dropped.
function parseAttempts(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ATTEMPTS_PER_REQUEST) throw new ApiError('bad_request');
  return raw.map((a) => {
    if (!isPlainObject(a) || Object.keys(a).some((k) => !['nodeId', 'correct', 'latencyMs'].includes(k))) throw new ApiError('bad_request');
    if (typeof a.nodeId !== 'string' || !NODE_RE.test(a.nodeId) || typeof a.correct !== 'boolean') throw new ApiError('bad_request');
    if (!Number.isInteger(a.latencyMs) || a.latencyMs < 0) throw new ApiError('bad_request');
    return { nodeId: a.nodeId, correct: a.correct, latencyMs: Math.min(a.latencyMs, MAX_LATENCY_MS) };
  });
}

function parseDuration(raw) {
  if (!Number.isInteger(raw) || raw < 0) throw new ApiError('bad_request');
  return Math.min(raw, MAX_DURATION_SEC);
}

// The lesson itself is validated by the student's browser against the full schema before it is shown; here it only
// has to be this session's lesson and free of the fields that say who the teacher or the class is.
function checkLesson(text, session) {
  let lesson;
  try {
    lesson = JSON.parse(text);
  } catch {
    throw new ApiError('bad_request');
  }
  if (!isPlainObject(lesson) || lesson.schemaVersion !== 2 || lesson.id !== session.lessonId) throw new ApiError('bad_request');
  if (typeof lesson.title !== 'string' || !Array.isArray(lesson.sections) || !Array.isArray(lesson.questions)) throw new ApiError('bad_request');
  if (['teacher', 'class', 'privateNotes', 'sourceReview', 'aiEditPrompt'].some((k) => lesson[k])) throw new ApiError('private_fields');
}

const CONTACT_RE = /[^\s@]+@[^\s@]+\.[^\s@]+|(?<!\d)(?:\+?84|0)(?:[\s.-]?\d){9}(?!\d)/;

function parseFeedback(body) {
  if (Object.keys(body).some((k) => !['role', 'kind', 'lessonId', 'message', 'detail'].includes(k))) throw new ApiError('bad_request');
  const { role, kind, lessonId = null, message = null, detail = null } = body;
  if (!['teacher', 'student'].includes(role) || !FEEDBACK_KINDS.includes(kind)) throw new ApiError('bad_request');
  if (lessonId !== null && (typeof lessonId !== 'string' || !LESSON_RE.test(lessonId))) throw new ApiError('bad_request');
  // Students never type anything here: a free-text box invites names, and some of them are children.
  if (message !== null && (role !== 'teacher' || typeof message !== 'string' || message.length > MAX_FEEDBACK_TEXT)) throw new ApiError('bad_request');
  if (detail !== null && (typeof detail !== 'string' || detail.length > MAX_FEEDBACK_DETAIL)) throw new ApiError('bad_request');
  if (CONTACT_RE.test(message ?? '') || CONTACT_RE.test(detail ?? '')) throw new ApiError('contact_info');
  return { role, kind, lessonId, message: message?.trim() || null, detail: detail?.trim() || null };
}

// ---- teacher role lock -------------------------------------------------------

const normalizeTeacherCode = (code) => String(code ?? '').toUpperCase().replace(/[\s-]/g, '');
const teacherCodes = (ctx) => String(ctx.teacherCodes || '').split(',').map(normalizeTeacherCode).filter(Boolean);

async function knowsTeacherCode(ctx, code) {
  const given = normalizeTeacherCode(code);
  if (given.length < MIN_TEACHER_CODE) return false;
  const hash = await sha256Hex(given);
  for (const known of teacherCodes(ctx)) if (timingSafeEqual(await sha256Hex(known), hash)) return true;
  return false;
}

async function loadSession(store, code) {
  if (!CODE_RE.test(code)) throw new ApiError('not_found');
  const session = await store.getSession(code);
  if (!session) throw new ApiError('not_found');
  return session;
}

async function requireTeacher(request, session) {
  const key = request.headers.get('X-Teacher-Key') || '';
  if (!KEY_RE.test(key) || !timingSafeEqual(await sha256Hex(key), session.teacherKeyHash)) {
    throw new ApiError('forbidden');
  }
}

// Weak comparison (RFC 9110 §13.1.2): Cloudflare marks ETags weak (W/"…") when it compresses
// a response, and the browser sends that form back.
function etagMatches(header, etag) {
  if (!header) return false;
  return header.split(',').some((t) => t.trim().replace(/^W\//, '') === etag);
}

function publicSession(session, now) {
  return { code: session.code, lessonId: session.lessonId, expiresAt: session.expiresAt, open: now < session.expiresAt };
}

function summarize(session, answers, now) {
  const distribution = {};
  const sums = Object.fromEntries(RATING_KEYS.map((k) => [k, { n: 0, total: 0 }]));
  let updatedAt = session.createdAt;
  for (const a of answers) {
    for (const [variable, option] of Object.entries(a.choices)) {
      distribution[variable] ??= {};
      distribution[variable][option] = (distribution[variable][option] || 0) + 1;
    }
    for (const k of RATING_KEYS) {
      if (a.ratings[k] != null) {
        sums[k].n += 1;
        sums[k].total += a.ratings[k];
      }
    }
    updatedAt = Math.max(updatedAt, a.updatedAt);
  }
  const ratings = Object.fromEntries(
    RATING_KEYS.map((k) => [k, { n: sums[k].n, avg: sums[k].n ? Math.round((sums[k].total / sums[k].n) * 10) / 10 : null }])
  );
  return { ...publicSession(session, now), count: answers.length, distribution, ratings, updatedAt };
}

// Questions ranked by their share of wrong answers (ties: more wrong answers first, then the slower one).
export function weaknessReport(session, totals) {
  const nodes = totals.nodes
    .map((n) => ({ ...n, errorRate: Math.round((n.wrong / Math.max(1, n.attempts)) * 1000) / 10 }))
    .sort((a, b) => b.errorRate - a.errorRate || b.wrong - a.wrong || b.avgLatencyMs - a.avgLatencyMs || a.nodeId.localeCompare(b.nodeId))
    .slice(0, WEAKNESS_LIMIT);
  return {
    code: session.code,
    lessonId: session.lessonId,
    devices: totals.devices,
    attempts: totals.nodes.reduce((sum, n) => sum + n.attempts, 0),
    nodes
  };
}

function csvCell(value) {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(session, answers) {
  const variables = [...new Set(answers.flatMap((a) => Object.keys(a.choices)))].sort();
  const header = [
    'session_code',
    'lesson_id',
    'anonymous_id',
    ...variables,
    'duration_sec',
    'rating_interest',
    'rating_visualize',
    'rating_again',
    'updated_at_iso'
  ];
  const rows = answers.map((a, i) => [
    session.code,
    session.lessonId,
    `A${String(i + 1).padStart(2, '0')}`,
    ...variables.map((v) => a.choices[v] ?? ''),
    a.durationSec,
    a.ratings.interest,
    a.ratings.visualize,
    a.ratings.again,
    new Date(a.updatedAt).toISOString()
  ]);
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ---- endpoints -------------------------------------------------------------

async function createSession(request, ctx) {
  const { store, now } = ctx;
  const body = await readJson(request);
  if (typeof body.lessonId !== 'string' || !LESSON_RE.test(body.lessonId)) throw new ApiError('bad_request');
  if (teacherCodes(ctx).length && !(await knowsTeacherCode(ctx, request.headers.get('X-Teacher-Code')))) throw new ApiError('teacher_code');
  const teacherKey = randomHex(16);
  const teacherKeyHash = await sha256Hex(teacherKey);
  const createdAt = now();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const session = {
      code: randomString(CODE_ALPHABET, 6),
      lessonId: body.lessonId,
      teacherKeyHash,
      createdAt,
      expiresAt: createdAt + SESSION_TTL_MS
    };
    if (await store.createSession(session)) {
      return json(201, { code: session.code, teacherKey, lessonId: session.lessonId, expiresAt: session.expiresAt });
    }
  }
  throw new ApiError('server_error');
}

async function unlockTeacher(request, ctx) {
  const body = await readJson(request);
  if (typeof body.code !== 'string') throw new ApiError('bad_request');
  if (teacherCodes(ctx).length && !(await knowsTeacherCode(ctx, body.code))) throw new ApiError('teacher_code');
  return json(200, { ok: true });
}

async function putLesson(request, { store, now }, code) {
  const session = await loadSession(store, code);
  await requireTeacher(request, session);
  const t = now();
  if (t >= session.expiresAt) throw new ApiError('closed');
  if (lessonOverBudget(request, t)) throw new ApiError('rate_limited');
  const text = await readText(request, MAX_LESSON_BYTES);
  checkLesson(text, session);
  await store.saveLesson(code, text, t);
  return json(200, { ok: true, lessonSentAt: t });
}

async function getLesson({ store, now }, code) {
  const session = await loadSession(store, code);
  if (now() >= session.expiresAt) throw new ApiError('closed');
  const text = session.lessonSentAt === null ? null : await store.getLesson(code);
  if (text === null) throw new ApiError('no_lesson');
  return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

async function postFeedback(request, { store, now }) {
  const feedback = parseFeedback(await readJson(request));
  const t = now();
  if (feedbackOverBudget(request, t)) throw new ApiError('rate_limited');
  await store.addFeedback({ ...feedback, createdAt: t });
  return json(201, { ok: true });
}

async function putAnswer(request, { store, now }, code, clientId) {
  if (!CLIENT_RE.test(clientId)) throw new ApiError('bad_request');
  const body = await readJson(request);
  const session = await loadSession(store, code);
  const t = now();
  if (t >= session.expiresAt) throw new ApiError('closed');

  const patch = {};
  if ('choices' in body) patch.choices = parseChoices(body.choices);
  if ('durationSec' in body) patch.durationSec = parseDuration(body.durationSec);
  if ('ratings' in body) patch.ratings = parseRatings(body.ratings);
  if (!Object.keys(patch).length) throw new ApiError('bad_request');

  if (!(await store.saveAnswer(code, clientId, patch, t, MAX_ANSWERS))) throw new ApiError('full');
  return json(200, { ok: true });
}

async function postAttempts(request, { store, now }, code, clientId) {
  if (!CLIENT_RE.test(clientId)) throw new ApiError('bad_request');
  const body = await readJson(request);
  const attempts = parseAttempts(body.attempts);
  const session = await loadSession(store, code);
  const t = now();
  if (t >= session.expiresAt) throw new ApiError('closed');
  // A device past a cap gets 200 with stored 0: it must not retry, and it learns nothing about the others.
  const stored = await store.saveAttempts(code, clientId, attempts, t, MAX_ANSWERS, MAX_ATTEMPTS_PER_DEVICE);
  return json(200, { ok: true, stored });
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
}

function errorResponse(code) {
  return json(STATUS[code] || 500, { error: code, message: MESSAGES[code] || MESSAGES.server_error });
}

async function route(request, ctx) {
  const { pathname } = new URL(request.url);
  const parts = pathname.split('/').filter(Boolean); // ['api', 'sessions', code, ...]
  const method = request.method;
  if (parts[0] !== 'api') throw new ApiError('not_found');

  if (parts.length === 2 && parts[1] === 'health') {
    if (method !== 'GET') throw new ApiError('method_not_allowed');
    return json(200, { ok: true, ...(ctx.build && { build: ctx.build }) });
  }
  if (parts[1] === 'agent') {
    if (parts.length === 3 && parts[2] === 'health') {
      if (method !== 'GET') throw new ApiError('method_not_allowed');
      return json(200, { enabled: Boolean(ctx.agent && ctx.agent.apiKey), model: (ctx.agent && ctx.agent.model) || AGENT.defaultModel });
    }
    if (parts.length === 3 && parts[2] === 'chat') {
      if (method !== 'POST') throw new ApiError('method_not_allowed');
      if (agentOverBudget(request, ctx.now())) return agentErrorResponse('rate_limited');
      return agentChat(request, ctx.agent || {});
    }
    throw new ApiError('not_found');
  }
  if (parts[1] === 'teacher' && parts.length === 3) {
    if (parts[2] === 'lock') {
      if (method !== 'GET') throw new ApiError('method_not_allowed');
      return json(200, { locked: teacherCodes(ctx).length > 0 });
    }
    if (parts[2] === 'unlock') {
      if (method !== 'POST') throw new ApiError('method_not_allowed');
      return unlockTeacher(request, ctx);
    }
  }
  if (parts[1] === 'feedback' && parts.length === 2) {
    if (method !== 'POST') throw new ApiError('method_not_allowed');
    return postFeedback(request, ctx);
  }
  if (parts[1] !== 'sessions') throw new ApiError('not_found');

  if (parts.length === 2) {
    if (method !== 'POST') throw new ApiError('method_not_allowed');
    return createSession(request, ctx);
  }

  const code = (parts[2] || '').toUpperCase();
  if (parts.length === 3) {
    if (method === 'GET') {
      const session = await loadSession(ctx.store, code);
      return json(200, { ...publicSession(session, ctx.now()), lessonSentAt: session.lessonSentAt });
    }
    if (method === 'DELETE') {
      const session = await loadSession(ctx.store, code);
      await requireTeacher(request, session);
      await ctx.store.deleteSession(code);
      return new Response(null, { status: 204 });
    }
    throw new ApiError('method_not_allowed');
  }
  if (parts.length === 4 && parts[3] === 'lesson') {
    if (method === 'GET') return getLesson(ctx, code);
    if (method === 'PUT') return putLesson(request, ctx, code);
    throw new ApiError('method_not_allowed');
  }
  if (parts.length === 5 && parts[3] === 'answers') {
    if (method !== 'PUT') throw new ApiError('method_not_allowed');
    return putAnswer(request, ctx, code, parts[4]);
  }
  if (parts.length === 5 && parts[3] === 'attempts') {
    if (method !== 'POST') throw new ApiError('method_not_allowed');
    return postAttempts(request, ctx, code, parts[4]);
  }
  if (parts.length === 4 && parts[3] === 'weakness') {
    if (method !== 'GET') throw new ApiError('method_not_allowed');
    const session = await loadSession(ctx.store, code);
    await requireTeacher(request, session);
    return json(200, weaknessReport(session, await ctx.store.attemptTotals(code)));
  }
  if (parts.length === 4 && (parts[3] === 'summary' || parts[3] === 'export.csv')) {
    if (method !== 'GET') throw new ApiError('method_not_allowed');
    const session = await loadSession(ctx.store, code);
    await requireTeacher(request, session);
    if (parts[3] === 'summary') {
      // The teacher polls every few seconds; most polls change nothing. The ETag comes from the
      // session row (version bumps on every answer write), so a 304 costs no answer reads.
      const now = ctx.now();
      const etag = `"v${session.version}-${now < session.expiresAt ? 1 : 0}"`;
      if (etagMatches(request.headers.get('If-None-Match'), etag)) return new Response(null, { status: 304, headers: { ETag: etag } });
      return json(200, summarize(session, await ctx.store.listAnswers(code), now), { ETag: etag });
    }
    const answers = await ctx.store.listAnswers(code);
    return new Response(toCsv(session, answers), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="phien-${code}.csv"`
      }
    });
  }
  throw new ApiError('not_found');
}

function corsHeaders(request, allowedOrigins) {
  const origin = request.headers.get('Origin');
  const allowed = (allowedOrigins || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // Entries may use one leading wildcard label, e.g. https://*.vercel.app
  const matches = (pattern) =>
    pattern === '*' ||
    pattern === origin ||
    (pattern.includes('*') &&
      new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace('*', '[a-z0-9-]+')}$`).test(origin));
  if (!origin || !allowed.some(matches)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Teacher-Key, X-Teacher-Code, If-None-Match',
    'Access-Control-Expose-Headers': 'Content-Disposition, ETag',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

export async function handle(request, ctx) {
  const fullCtx = { now: Date.now, ...ctx };
  const cors = corsHeaders(request, ctx.allowedOrigins);
  let response;
  if (request.method === 'OPTIONS') {
    response = new Response(null, { status: 204 });
  } else {
    try {
      if (overBudget(request, fullCtx.now())) throw new ApiError('rate_limited');
      response = await route(request, fullCtx);
    } catch (err) {
      if (!(err instanceof ApiError)) console.error('handler error', err && err.message);
      response = errorResponse(err instanceof ApiError ? err.code : 'server_error');
    }
  }
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(response.body, { status: response.status, headers });
}

// Sliding window per client address: at most `max` requests in `windowMs`. The map is pruned once it is large, so
// it cannot grow past the number of clients seen in one window.
function makeBudget({ windowMs, max }) {
  const hits = new Map();
  return (request, now = Date.now()) => {
    const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'local';
    const since = now - windowMs;
    const recent = (hits.get(ip) || []).filter((t) => t > since);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 5000) for (const [key, times] of hits) if (!times.some((t) => t > since)) hits.delete(key);
    return recent.length > max;
  };
}
export const overBudget = makeBudget(RATE_LIMIT);
const lessonOverBudget = makeBudget(LESSON_LIMIT);
const feedbackOverBudget = makeBudget(FEEDBACK_LIMIT);

export async function purgeExpired(store, now = Date.now()) {
  await store.purgeLessons(now);
  await store.purgeFeedback(now - RETENTION_MS);
  return store.purgeBefore(now - RETENTION_MS);
}
