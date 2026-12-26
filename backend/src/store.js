// Storage for class sessions and anonymous answers.
// D1Store is used on Cloudflare; MemoryStore backs the tests and dev-server.js.
// Both expose the same methods and return plain objects in the same shape.

const ANSWER_COLUMNS =
  'client_id, choices, duration_sec, rating_interest, rating_visualize, rating_again, updated_at';

function rowToAnswer(row) {
  return {
    clientId: row.client_id,
    choices: JSON.parse(row.choices || '{}'),
    durationSec: row.duration_sec ?? null,
    ratings: {
      interest: row.rating_interest ?? null,
      visualize: row.rating_visualize ?? null,
      again: row.rating_again ?? null
    },
    updatedAt: row.updated_at
  };
}

function rowToSession(row) {
  return {
    code: row.code,
    lessonId: row.lesson_id,
    teacherKeyHash: row.teacher_key_hash,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    version: row.version ?? 0,
    lessonSentAt: row.lesson_sent_at ?? null
  };
}

export class D1Store {
  constructor(db) {
    this.db = db;
  }

  // Returns false when the code is already taken.
  async createSession(s) {
    const res = await this.db
      .prepare(
        'INSERT OR IGNORE INTO sessions (code, lesson_id, teacher_key_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(s.code, s.lessonId, s.teacherKeyHash, s.createdAt, s.expiresAt)
      .run();
    return res.meta.changes === 1;
  }

  async getSession(code) {
    const row = await this.db.prepare('SELECT * FROM sessions WHERE code = ?').bind(code).first();
    return row ? rowToSession(row) : null;
  }

  // Inserts or merges one device's answer in a single statement, so the MAX_ANSWERS cap holds
  // under concurrent submits. `patch` holds only the fields being changed (handlers validate it).
  // Returns false when this is a new device and the session already has `max` answers.
  // Triggers in migrations/0002 bump sessions.version on every insert or update.
  async saveAnswer(code, clientId, patch, updatedAt, max) {
    const r = patch.ratings || {};
    const res = await this.db
      .prepare(
        `INSERT INTO answers (session_code, ${ANSWER_COLUMNS})
         SELECT ?1, ?2, COALESCE(?3, '{}'), ?4, ?5, ?6, ?7, ?8
         WHERE EXISTS (SELECT 1 FROM answers WHERE session_code = ?1 AND client_id = ?2)
            OR (SELECT COUNT(*) FROM answers WHERE session_code = ?1) < ?9
         ON CONFLICT (session_code, client_id) DO UPDATE SET
           choices = COALESCE(?3, choices),
           duration_sec = COALESCE(?4, duration_sec),
           rating_interest = CASE WHEN ?10 THEN ?5 ELSE rating_interest END,
           rating_visualize = CASE WHEN ?11 THEN ?6 ELSE rating_visualize END,
           rating_again = CASE WHEN ?12 THEN ?7 ELSE rating_again END,
           updated_at = ?8`
      )
      .bind(
        code,
        clientId,
        patch.choices ? JSON.stringify(patch.choices) : null,
        patch.durationSec ?? null,
        r.interest ?? null,
        r.visualize ?? null,
        r.again ?? null,
        updatedAt,
        max,
        'interest' in r ? 1 : 0,
        'visualize' in r ? 1 : 0,
        'again' in r ? 1 : 0
      )
      .run();
    return res.meta.changes > 0;
  }

  async listAnswers(code) {
    const { results } = await this.db
      .prepare(`SELECT ${ANSWER_COLUMNS} FROM answers WHERE session_code = ? ORDER BY rowid`)
      .bind(code)
      .all();
    return results.map(rowToAnswer);
  }

  // Stores one device's question answers in a single statement; an answer the device already gave to a
  // question is kept (INSERT OR IGNORE: the first pick is the real recall). A new device is refused once the
  // session has `maxDevices` of them, and a device stops at `maxPerDevice` answers. SQLite reads the cap
  // subqueries before inserting, so one request can pass a cap by its own size at most (soft caps).
  // Returns how many answers were stored.
  async saveAttempts(code, clientId, attempts, createdAt, maxDevices, maxPerDevice) {
    const rows = JSON.stringify(attempts.map((a) => ({ n: a.nodeId, c: a.correct ? 1 : 0, l: a.latencyMs })));
    const res = await this.db
      .prepare(
        `INSERT OR IGNORE INTO attempts (session_code, client_id, node_id, correct, latency_ms, created_at)
         SELECT ?1, ?2, json_extract(value, '$.n'), json_extract(value, '$.c'), json_extract(value, '$.l'), ?4
         FROM json_each(?3)
         WHERE (EXISTS (SELECT 1 FROM attempts WHERE session_code = ?1 AND client_id = ?2)
                OR (SELECT COUNT(DISTINCT client_id) FROM attempts WHERE session_code = ?1) < ?5)
           AND (SELECT COUNT(*) FROM attempts WHERE session_code = ?1 AND client_id = ?2) < ?6`
      )
      .bind(code, clientId, rows, createdAt, maxDevices, maxPerDevice)
      .run();
    return res.meta.changes;
  }

  // Per question: answers, wrong answers and the mean answer time; plus the number of devices.
  async attemptTotals(code) {
    const [nodes, devices] = await this.db.batch([
      this.db
        .prepare(
          `SELECT node_id, COUNT(*) AS attempts, SUM(1 - correct) AS wrong, CAST(ROUND(AVG(latency_ms)) AS INTEGER) AS avg_latency_ms
           FROM attempts WHERE session_code = ? GROUP BY node_id`
        )
        .bind(code),
      this.db.prepare('SELECT COUNT(DISTINCT client_id) AS n FROM attempts WHERE session_code = ?').bind(code)
    ]);
    return {
      devices: devices.results[0]?.n ?? 0,
      nodes: nodes.results.map((r) => ({ nodeId: r.node_id, attempts: r.attempts, wrong: r.wrong, avgLatencyMs: r.avg_latency_ms }))
    };
  }

  // The lesson the teacher sent with the code (JSON text). Sending again replaces it.
  async saveLesson(code, body, sentAt) {
    await this.db.batch([
      this.db
        .prepare('INSERT INTO session_lessons (session_code, body, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (session_code) DO UPDATE SET body = ?2, updated_at = ?3')
        .bind(code, body, sentAt),
      this.db.prepare('UPDATE sessions SET lesson_sent_at = ? WHERE code = ?').bind(sentAt, code)
    ]);
  }

  async getLesson(code) {
    const row = await this.db.prepare('SELECT body FROM session_lessons WHERE session_code = ?').bind(code).first();
    return row ? row.body : null;
  }

  // Lessons are only served while their session is open, so they go as soon as it has expired.
  async purgeLessons(now) {
    const res = await this.db
      .prepare('DELETE FROM session_lessons WHERE session_code IN (SELECT code FROM sessions WHERE expires_at <= ?)')
      .bind(now)
      .run();
    return res.meta.changes;
  }

  async addFeedback(f) {
    await this.db
      .prepare('INSERT INTO feedback (created_at, role, kind, lesson_id, message, detail) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(f.createdAt, f.role, f.kind, f.lessonId, f.message, f.detail)
      .run();
  }

  async purgeFeedback(ts) {
    const res = await this.db.prepare('DELETE FROM feedback WHERE created_at < ?').bind(ts).run();
    return res.meta.changes;
  }

  async deleteSession(code) {
    await this.db.batch([
      this.db.prepare('DELETE FROM session_lessons WHERE session_code = ?').bind(code),
      this.db.prepare('DELETE FROM attempts WHERE session_code = ?').bind(code),
      this.db.prepare('DELETE FROM answers WHERE session_code = ?').bind(code),
      this.db.prepare('DELETE FROM sessions WHERE code = ?').bind(code)
    ]);
  }

  // Deletes sessions created before `ts` (and their answers). Returns the number removed.
  async purgeBefore(ts) {
    const old = 'SELECT code FROM sessions WHERE created_at < ?';
    const results = await this.db.batch([
      this.db.prepare(`DELETE FROM session_lessons WHERE session_code IN (${old})`).bind(ts),
      this.db.prepare(`DELETE FROM attempts WHERE session_code IN (${old})`).bind(ts),
      this.db.prepare(`DELETE FROM answers WHERE session_code IN (${old})`).bind(ts),
      this.db.prepare('DELETE FROM sessions WHERE created_at < ?').bind(ts)
    ]);
    return results.at(-1).meta.changes;
  }
}

export class MemoryStore {
  constructor() {
    this.sessions = new Map();
    this.answers = new Map(); // code -> Map(clientId -> answer), insertion-ordered
    this.lessons = new Map(); // code -> JSON text
    this.feedback = [];
    this.attempts = new Map(); // code -> Map(clientId -> Map(nodeId -> { correct, latencyMs, createdAt }))
  }

  async createSession(s) {
    if (this.sessions.has(s.code)) return false;
    this.sessions.set(s.code, { ...s, version: 0, lessonSentAt: null });
    this.answers.set(s.code, new Map());
    this.attempts.set(s.code, new Map());
    return true;
  }

  async getSession(code) {
    const s = this.sessions.get(code);
    return s ? { ...s } : null;
  }

  async saveAnswer(code, clientId, patch, updatedAt, max) {
    const answers = this.answers.get(code);
    const base = answers.get(clientId);
    if (!base && answers.size >= max) return false;
    const prev = base || { choices: {}, durationSec: null, ratings: { interest: null, visualize: null, again: null } };
    answers.set(clientId, {
      clientId,
      choices: structuredClone(patch.choices ?? prev.choices),
      durationSec: patch.durationSec ?? prev.durationSec,
      ratings: { ...prev.ratings, ...(patch.ratings || {}) },
      updatedAt
    });
    this.sessions.get(code).version += 1;
    return true;
  }

  async listAnswers(code) {
    return [...(this.answers.get(code)?.values() ?? [])].map((a) => structuredClone(a));
  }

  async saveAttempts(code, clientId, attempts, createdAt, maxDevices, maxPerDevice) {
    const byClient = this.attempts.get(code);
    const mine = byClient.get(clientId);
    if (!mine && byClient.size >= maxDevices) return 0;
    if (mine && mine.size >= maxPerDevice) return 0;
    const target = mine ?? new Map();
    let stored = 0;
    for (const a of attempts) {
      if (target.has(a.nodeId)) continue;
      target.set(a.nodeId, { correct: Boolean(a.correct), latencyMs: a.latencyMs, createdAt });
      stored += 1;
    }
    if (!mine && stored) byClient.set(clientId, target);
    return stored;
  }

  async attemptTotals(code) {
    const byClient = this.attempts.get(code) ?? new Map();
    const nodes = new Map();
    for (const answers of byClient.values()) {
      for (const [nodeId, a] of answers) {
        const n = nodes.get(nodeId) ?? { nodeId, attempts: 0, wrong: 0, latency: 0 };
        n.attempts += 1;
        n.wrong += a.correct ? 0 : 1;
        n.latency += a.latencyMs;
        nodes.set(nodeId, n);
      }
    }
    return {
      devices: byClient.size,
      nodes: [...nodes.values()].map(({ latency, ...n }) => ({ ...n, avgLatencyMs: Math.round(latency / n.attempts) }))
    };
  }

  async saveLesson(code, body, sentAt) {
    this.lessons.set(code, body);
    this.sessions.get(code).lessonSentAt = sentAt;
  }

  async getLesson(code) {
    return this.lessons.get(code) ?? null;
  }

  async purgeLessons(now) {
    let n = 0;
    for (const code of [...this.lessons.keys()]) {
      if (this.sessions.get(code).expiresAt <= now && this.lessons.delete(code)) n += 1;
    }
    return n;
  }

  async addFeedback(f) {
    this.feedback.push({ ...f });
  }

  async purgeFeedback(ts) {
    const before = this.feedback.length;
    this.feedback = this.feedback.filter((f) => f.createdAt >= ts);
    return before - this.feedback.length;
  }

  async deleteSession(code) {
    this.sessions.delete(code);
    this.lessons.delete(code);
    this.answers.delete(code);
    this.attempts.delete(code);
  }

  async purgeBefore(ts) {
    let n = 0;
    for (const [code, s] of this.sessions) {
      if (s.createdAt < ts) {
        await this.deleteSession(code);
        n += 1;
      }
    }
    return n;
  }
}
