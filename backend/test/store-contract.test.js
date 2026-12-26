// The same class-session scenarios against both stores: MemoryStore (tests, dev server) and D1Store, which
// runs here on SQLite (node:sqlite) with every migration applied, so its SQL is exercised before a deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { handle, purgeExpired, MAX_ANSWERS, MAX_ATTEMPTS_PER_DEVICE, MAX_LATENCY_MS, RETENTION_MS } from '../src/handlers.js';
import { D1Store, MemoryStore } from '../src/store.js';

globalThis.crypto ??= webcrypto;

let sqlite = null;
try {
  sqlite = await import('node:sqlite'); // Node 22.5+; CI runs Node 24
} catch {
  /* older Node: the D1 half is skipped */
}

// The subset of the D1 binding API that D1Store uses, on a synchronous SQLite database.
class D1OnSqlite {
  constructor() {
    this.db = new sqlite.DatabaseSync(':memory:');
    const dir = new URL('../migrations/', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) this.db.exec(readFileSync(new URL(file, dir), 'utf8'));
  }
  prepare(sql) {
    const db = this.db;
    const reads = /^\s*(select|with)\b/i.test(sql);
    // Like D1, every result carries both `results` and `meta.changes`.
    const exec = (params) =>
      reads
        ? { results: db.prepare(sql).all(...params).map((r) => ({ ...r })), meta: { changes: 0 } }
        : { results: [], meta: { changes: Number(db.prepare(sql).run(...params).changes) } };
    const statement = (params) => ({
      bind: (...p) => statement(p),
      exec: () => exec(params),
      run: async () => exec(params),
      all: async () => exec(params),
      first: async () => {
        const row = db.prepare(sql).get(...params);
        return row ? { ...row } : null;
      }
    });
    return statement([]);
  }
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const out = statements.map((s) => s.exec());
      this.db.exec('COMMIT');
      return out;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

const stores = [['MemoryStore', () => new MemoryStore()]];
if (sqlite) stores.push(['D1Store (SQLite)', () => new D1Store(new D1OnSqlite())]);

function setup(makeStore) {
  const clock = { t: Date.UTC(2026, 11, 24, 2, 0, 0) };
  const ctx = { store: makeStore(), now: () => clock.t };
  const call = async (method, path, { body, key } = {}) => {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (key) headers['X-Teacher-Key'] = key;
    const res = await handle(new Request(`http://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), ctx);
    return { status: res.status, data: res.status === 204 ? null : await res.json() };
  };
  const open = async () => (await call('POST', '/api/sessions', { body: { lessonId: 'bai-1-lien-xo' } })).data;
  return { ctx, clock, call, open };
}

const client = (i) => `${String(i).padStart(8, '0')}-c0de-4c0d-8c0d-c0dec0dec0de`;
const a = (q, correct, latencyMs = 4000) => ({ nodeId: `bai-1-lien-xo:${q}`, correct, latencyMs });

for (const [name, makeStore] of stores) {
  test(`${name}: answers, choices and the summary round-trip`, async () => {
    const { call, open } = setup(makeStore);
    const s = await open();
    assert.equal((await call('PUT', `/api/sessions/${s.code}/answers/${client(1)}`, { body: { choices: { q1: 'a' }, ratings: { interest: 4 } } })).status, 200);
    assert.equal((await call('PUT', `/api/sessions/${s.code}/answers/${client(1)}`, { body: { durationSec: 90 } })).status, 200);
    assert.equal((await call('PUT', `/api/sessions/${s.code}/answers/${client(2)}`, { body: { choices: { q1: 'b' } } })).status, 200);
    const sum = (await call('GET', `/api/sessions/${s.code}/summary`, { key: s.teacherKey })).data;
    assert.equal(sum.count, 2);
    assert.deepEqual(sum.distribution, { q1: { a: 1, b: 1 } });
    assert.deepEqual(sum.ratings.interest, { n: 1, avg: 4 });
  });

  test(`${name}: the first answer per device and question counts; the card ranks by share of wrong answers`, async () => {
    const { call, open } = setup(makeStore);
    const s = await open();
    const post = (i, attempts) => call('POST', `/api/sessions/${s.code}/attempts/${client(i)}`, { body: { attempts } });
    assert.deepEqual((await post(1, [a('q1', false, 8000), a('q2', true), a('q3', true)])).data, { ok: true, stored: 3 });
    // A second pick on q1 (after the feedback) is not a recall: ignored. q4 is new.
    assert.deepEqual((await post(1, [a('q1', true), a('q4', false)])).data, { ok: true, stored: 1 });
    await post(2, [a('q1', false, 12000), a('q2', false), a('q3', true)]);
    await post(3, [a('q1', true, 4000), a('q2', true), a('q3', true), a('q3', false)]);
    const w = (await call('GET', `/api/sessions/${s.code}/weakness`, { key: s.teacherKey })).data;
    assert.equal(w.code, s.code);
    assert.equal(w.lessonId, 'bai-1-lien-xo');
    assert.equal(w.devices, 3);
    assert.equal(w.attempts, 10);
    assert.deepEqual(w.nodes.map((n) => [n.nodeId.split(':')[1], n.attempts, n.wrong, n.errorRate]), [
      ['q4', 1, 1, 100],
      ['q1', 3, 2, 66.7],
      ['q2', 3, 1, 33.3],
      ['q3', 3, 0, 0]
    ]);
    assert.equal(w.nodes[1].avgLatencyMs, 8000);
    assert.ok(!JSON.stringify(w).includes(client(1)), 'the card never shows a device id');
  });

  test(`${name}: answer times are clamped; devices and answers per device are capped`, async () => {
    const { ctx, call, open } = setup(makeStore);
    const s = await open();
    const post = (i, attempts) => call('POST', `/api/sessions/${s.code}/attempts/${client(i)}`, { body: { attempts } });
    await post(1, [a('slow', true, 3 * 60 * 60 * 1000)]);
    assert.equal((await ctx.store.attemptTotals(s.code)).nodes[0].avgLatencyMs, MAX_LATENCY_MS);
    for (let i = 2; i <= MAX_ANSWERS; i += 1) await post(i, [a('q1', true)]);
    assert.deepEqual((await post(MAX_ANSWERS + 1, [a('q1', false)])).data, { ok: true, stored: 0 }, 'a device past the cap is not stored');
    assert.equal((await post(1, [a('q2', false)])).data.stored, 1, 'a known device still can');
    const big = await open();
    for (let n = 0; n < MAX_ATTEMPTS_PER_DEVICE; n += 20) {
      const batch = Array.from({ length: 20 }, (_, j) => a(`q${n + j}`, true));
      await call('POST', `/api/sessions/${big.code}/attempts/${client(1)}`, { body: { attempts: batch } });
    }
    const more = await call('POST', `/api/sessions/${big.code}/attempts/${client(1)}`, { body: { attempts: [a('extra', true)] } });
    assert.equal(more.data.stored, 0);
    assert.equal((await ctx.store.attemptTotals(big.code)).nodes.length, MAX_ATTEMPTS_PER_DEVICE);
  });

  test(`${name}: deleting or purging a session removes its answers too`, async () => {
    const { ctx, clock, call, open } = setup(makeStore);
    const s = await open();
    await call('POST', `/api/sessions/${s.code}/attempts/${client(1)}`, { body: { attempts: [a('q1', false)] } });
    await call('PUT', `/api/sessions/${s.code}/answers/${client(1)}`, { body: { durationSec: 5 } });
    assert.equal((await call('DELETE', `/api/sessions/${s.code}`, { key: s.teacherKey })).status, 204);
    assert.deepEqual(await ctx.store.attemptTotals(s.code), { devices: 0, nodes: [] });
    const old = await open();
    await call('POST', `/api/sessions/${old.code}/attempts/${client(2)}`, { body: { attempts: [a('q1', true)] } });
    clock.t += RETENTION_MS + 1000;
    assert.equal(await purgeExpired(ctx.store, clock.t), 1);
    assert.deepEqual(await ctx.store.attemptTotals(old.code), { devices: 0, nodes: [] });
    assert.equal((await ctx.store.listAnswers(old.code)).length, 0);
  });

  test(`${name}: a sent lesson can be replaced, leaves with its session, and goes when the session expires`, async () => {
    const { ctx, clock, call, open } = setup(makeStore);
    const lesson = (title) => ({ schemaVersion: 2, id: 'bai-1-lien-xo', title, sections: [], questions: [] });
    const send = (s, title) => call('PUT', `/api/sessions/${s.code}/lesson`, { body: lesson(title), key: s.teacherKey });
    const s = await open();
    await send(s, 'Bản 1');
    clock.t += 1000;
    await send(s, 'Bản 2 “sửa”');
    assert.equal((await call('GET', `/api/sessions/${s.code}/lesson`)).data.title, 'Bản 2 “sửa”');
    assert.equal((await call('GET', `/api/sessions/${s.code}`)).data.lessonSentAt, clock.t);
    await call('DELETE', `/api/sessions/${s.code}`, { key: s.teacherKey });
    assert.equal(await ctx.store.getLesson(s.code), null);

    const expired = await open();
    await send(expired, 'Hết hạn');
    clock.t = expired.expiresAt;
    const running = await open();
    await send(running, 'Đang mở');
    assert.equal(await purgeExpired(ctx.store, clock.t), 0, 'the session row stays for the teacher');
    assert.equal(await ctx.store.getLesson(expired.code), null);
    assert.ok(await ctx.store.getLesson(running.code));
    assert.equal((await call('GET', `/api/sessions/${expired.code}/summary`, { key: expired.teacherKey })).status, 200);
  });

  test(`${name}: feedback is kept for the retention window only`, async () => {
    const { ctx, clock, call } = setup(makeStore);
    const report = { role: 'teacher', kind: 'typo', lessonId: 'bai-1-lien-xo', message: 'Sai dấu ở đoạn 3', detail: null };
    assert.equal((await call('POST', '/api/feedback', { body: report })).status, 201);
    assert.equal(await ctx.store.purgeFeedback(clock.t), 0);
    clock.t += RETENTION_MS + 1000;
    assert.equal((await call('POST', '/api/feedback', { body: { role: 'student', kind: 'confusing' } })).status, 201);
    assert.equal(await ctx.store.purgeFeedback(clock.t - RETENTION_MS), 1);
  });
}
