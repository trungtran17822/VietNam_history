#!/usr/bin/env node
/**
 * Chạm Sử Local Classroom LAN Relay Server (Zero-Dependency Pure Node.js, Zero-PII).
 *
 * Features:
 * - Serves `frontend/dist/` and `content/compiled/` over local school Wi-Fi/LAN with optimal Cache-Control headers.
 * - `GET /relay-status`: Anonymous connected student metrics (no IP/name logging).
 * - `POST /api/telemetry/batch`: Validates strictly against Zero-PII `ClassAttemptTelemetrySchema`
 *   (ONLY classCode, anonymousSessionHash, nodeId, isCorrect, latencyMs, timestamp; rejects all PII).
 *   Stores in memory for 40–350 devices + atomic debounced JSON snapshot.
 * - `GET /api/teacher/weakness-summary?classCode=...`: Realtime Top 3 weakest knowledge nodes for a class.
 *
 * Usage:
 *   node tools/lan-relay/server.mjs [--port=4173] [--host=0.0.0.0]
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleQaRagRequest } from '../../api/qa-rag.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const distDir = path.join(rootDir, 'frontend', 'dist');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const dataDir = path.join(__dirname, '.data');
const snapshotPath = path.join(dataDir, 'telemetry-snapshot.json');

const ALLOWED_KEYS = new Set([
  'classCode',
  'anonymousSessionHash',
  'nodeId',
  'isCorrect',
  'latencyMs',
  'timestamp'
]);

const CLASS_CODE_RE = /^[A-Z0-9-]{4,16}$/;
const SESSION_HASH_RE = /^[a-f0-9]{16,64}$/;
const ACTIVE_WINDOW_MS = 15 * 60 * 1000;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const MAX_BATCH_ITEMS = 500;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

/** Strictly validate a single Zero-PII ClassAttemptTelemetry object. */
export function validateTelemetryRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return 'Record must be a JSON object';
  }
  const keys = Object.keys(record);
  if (keys.length !== ALLOWED_KEYS.size) {
    const extra = keys.filter((k) => !ALLOWED_KEYS.has(k));
    if (extra.length > 0) {
      return `Zero-PII violation: forbidden field(s) ${extra.join(', ')}`;
    }
    return 'Missing required telemetry field(s)';
  }
  for (const k of keys) {
    if (!ALLOWED_KEYS.has(k)) return `Zero-PII violation: forbidden field "${k}"`;
  }
  if (typeof record.classCode !== 'string' || !CLASS_CODE_RE.test(record.classCode)) {
    return 'Invalid classCode (expected 4-16 uppercase A-Z0-9-)';
  }
  if (typeof record.anonymousSessionHash !== 'string' || !SESSION_HASH_RE.test(record.anonymousSessionHash)) {
    return 'Invalid anonymousSessionHash (expected 16-64 lowercase hex)';
  }
  if (typeof record.nodeId !== 'string' || record.nodeId.length < 1 || record.nodeId.length > 120) {
    return 'Invalid nodeId';
  }
  if (typeof record.isCorrect !== 'boolean') {
    return 'isCorrect must be boolean';
  }
  if (
    typeof record.latencyMs !== 'number' ||
    !Number.isInteger(record.latencyMs) ||
    record.latencyMs < 0 ||
    record.latencyMs > 3600000
  ) {
    return 'latencyMs must be an integer between 0 and 3600000';
  }
  if (typeof record.timestamp !== 'string' || Number.isNaN(Date.parse(record.timestamp))) {
    return 'Invalid ISO timestamp';
  }
  return null;
}

/** In-memory telemetry store with safe debounced atomic JSON persistence. */
export class RelayStore {
  constructor(persistFile = snapshotPath) {
    this.persistFile = persistFile;
    this.records = [];
    this.activeSessions = new Map(); // anonymousSessionHash -> lastSeenMs
    this.persistTimer = null;
    this.loadSnapshot();
  }

  loadSnapshot() {
    if (!this.persistFile || !fs.existsSync(this.persistFile)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.persistFile, 'utf8'));
      if (Array.isArray(parsed?.records)) {
        for (const r of parsed.records) {
          if (!validateTelemetryRecord(r)) this.records.push(r);
        }
      }
    } catch {
      // Ignore corrupt prior snapshot; start fresh cleanly
    }
  }

  ingestBatch(items) {
    const now = Date.now();
    for (const item of items) {
      this.records.push(item);
      this.activeSessions.set(item.anonymousSessionHash, now);
    }
    this.schedulePersist();
  }

  schedulePersist() {
    if (!this.persistFile || this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flushSnapshotSync();
    }, 800);
    this.persistTimer.unref?.();
  }

  flushSnapshotSync() {
    if (!this.persistFile) return;
    try {
      fs.mkdirSync(path.dirname(this.persistFile), { recursive: true });
      const tmp = `${this.persistFile}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ updatedAt: new Date().toISOString(), zeroPii: true, records: this.records }, null, 2) + '\n',
        'utf8'
      );
      fs.renameSync(tmp, this.persistFile);
    } catch {
      // Non-fatal persistence failure; in-memory classroom state stays live
    }
  }

  getConnectedCount() {
    const cutoff = Date.now() - ACTIVE_WINDOW_MS;
    for (const [hash, ts] of this.activeSessions.entries()) {
      if (ts < cutoff) this.activeSessions.delete(hash);
    }
    return this.activeSessions.size;
  }

  getActiveClasses() {
    return [...new Set(this.records.map((r) => r.classCode))].sort();
  }

  getWeaknessSummary(classCode) {
    const filtered = classCode
      ? this.records.filter((r) => r.classCode === classCode.toUpperCase())
      : this.records;

    const byNode = new Map();
    const classStudents = new Set();

    for (const r of filtered) {
      classStudents.add(r.anonymousSessionHash);
      let stat = byNode.get(r.nodeId);
      if (!stat) {
        stat = { nodeId: r.nodeId, totalAttempts: 0, wrongCount: 0, latencySum: 0, students: new Set() };
        byNode.set(r.nodeId, stat);
      }
      stat.totalAttempts++;
      if (!r.isCorrect) stat.wrongCount++;
      stat.latencySum += r.latencyMs;
      stat.students.add(r.anonymousSessionHash);
    }

    const ranked = [...byNode.values()]
      .map((s) => ({
        nodeId: s.nodeId,
        totalAttempts: s.totalAttempts,
        wrongCount: s.wrongCount,
        errorRate: Number(((s.wrongCount / Math.max(1, s.totalAttempts)) * 100).toFixed(1)),
        avgLatencyMs: Math.round(s.latencySum / Math.max(1, s.totalAttempts)),
        uniqueStudents: s.students.size
      }))
      .sort((a, b) => b.errorRate - a.errorRate || b.wrongCount - a.wrongCount || b.avgLatencyMs - a.avgLatencyMs);

    return {
      classCode: classCode ? classCode.toUpperCase() : 'ALL',
      zeroPii: true,
      totalAttempts: filtered.length,
      uniqueAnonymousStudents: classStudents.size,
      topWeaknesses: ranked.slice(0, 3)
    };
  }
}

function getLanAddresses(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const iface of list ?? []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

function sendJson(res, statusCode, payload, cacheControl = 'no-store') {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': cacheControl,
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function resolveSafeFile(baseDir, relPath) {
  const decoded = decodeURIComponent(relPath.split('?')[0]);
  const normalized = path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = path.resolve(baseDir, normalized);
  if (!full.startsWith(path.resolve(baseDir))) return null;
  return full;
}

function cacheHeaderFor(pathname) {
  if (/^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(js|css)$/.test(pathname)) {
    return 'public, max-age=31536000, immutable';
  }
  if (pathname.endsWith('manifest-checksums.json') || pathname.endsWith('.html') || pathname === '/') {
    return 'no-cache';
  }
  if (pathname.startsWith('/compiled/') || pathname.startsWith('/content/compiled/')) {
    return 'public, max-age=300';
  }
  if (/\.(woff2?|webp|png|jpg|svg)$/.test(pathname)) {
    return 'public, max-age=86400';
  }
  return 'public, max-age=60';
}

export function createRelayServer(options = {}) {
  const store = options.store ?? new RelayStore(options.snapshotPath ?? snapshotPath);
  const startedAt = Date.now();
  const port = options.port ?? Number(process.env.PORT || 4173);

  return http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'content-type'
      });
      res.end();
      return;
    }

    // 1. GET /relay-status
    if (method === 'GET' && pathname === '/relay-status') {
      sendJson(res, 200, {
        status: 'ok',
        zeroPii: true,
        connectedStudents: store.getConnectedCount(),
        activeClasses: store.getActiveClasses(),
        totalTelemetryEvents: store.records.length,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        lanUrls: getLanAddresses(port),
        distReady: fs.existsSync(distDir),
        compiledReady: fs.existsSync(compiledDir)
      });
      return;
    }

    // 2. POST /api/telemetry/batch
    if (method === 'POST' && pathname === '/api/telemetry/batch') {
      try {
        const raw = await readBody(req);
        const parsed = JSON.parse(raw);
        const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.attempts) ? parsed.attempts : [parsed];
        if (items.length === 0 || items.length > MAX_BATCH_ITEMS) {
          sendJson(res, 400, { error: `Batch must contain 1..${MAX_BATCH_ITEMS} telemetry records` });
          return;
        }
        for (let i = 0; i < items.length; i++) {
          const err = validateTelemetryRecord(items[i]);
          if (err) {
            sendJson(res, 400, { error: `Item[${i}]: ${err}` });
            return;
          }
        }
        store.ingestBatch(items);
        sendJson(res, 202, {
          accepted: items.length,
          connectedStudents: store.getConnectedCount(),
          totalTelemetryEvents: store.records.length
        });
      } catch (err) {
        const code = err?.statusCode === 413 ? 413 : 400;
        sendJson(res, code, { error: err?.message || 'Invalid JSON batch' });
      }
      return;
    }

    // 3. GET /api/teacher/weakness-summary?classCode=...
    if (method === 'GET' && pathname === '/api/teacher/weakness-summary') {
      const classCode = url.searchParams.get('classCode')?.trim() ?? '';
      if (classCode && !CLASS_CODE_RE.test(classCode.toUpperCase())) {
        sendJson(res, 400, { error: 'Invalid classCode format' });
        return;
      }
      sendJson(res, 200, store.getWeaknessSummary(classCode));
      return;
    }

    // 3B. POST /api/qa-rag (Tier 2 Semantic Cache + Tier 3 Strict Grounded RAG over local LAN)
    if (method === 'POST' && pathname === '/api/qa-rag') {
      try {
        const raw = await readBody(req);
        const webReq = new Request(`http://localhost${pathname}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: raw
        });
        const webRes = await handleQaRagRequest(webReq);
        const text = await webRes.text();
        res.writeHead(webRes.status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          'access-control-allow-origin': '*'
        });
        res.end(text);
      } catch (err) {
        sendJson(res, err?.statusCode === 413 ? 413 : 400, { error: err?.message || 'QA RAG error' });
      }
      return;
    }

    // 4. Static serving: /content/compiled/* or /compiled/* -> content/compiled/, else frontend/dist/
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method Not Allowed' });
      return;
    }

    let targetFile = null;
    if (pathname.startsWith('/content/compiled/')) {
      targetFile = resolveSafeFile(compiledDir, pathname.slice('/content/compiled/'.length));
    } else if (pathname.startsWith('/compiled/')) {
      targetFile = resolveSafeFile(compiledDir, pathname.slice('/compiled/'.length));
    } else {
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      targetFile = resolveSafeFile(distDir, rel);
    }

    if (!targetFile || !fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const ext = path.extname(targetFile).toLowerCase();
    const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
    const stat = fs.statSync(targetFile);
    res.writeHead(200, {
      'content-type': mime,
      'content-length': stat.size,
      'cache-control': cacheHeaderFor(pathname),
      'access-control-allow-origin': '*'
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(targetFile).pipe(res);
  });
}

function parseCliArgs(argv) {
  let port = Number(process.env.PORT || 4173);
  let host = process.env.HOST || '0.0.0.0';
  for (const arg of argv) {
    if (arg.startsWith('--port=')) port = Number(arg.slice('--port='.length));
    else if (arg.startsWith('--host=')) host = arg.slice('--host='.length);
  }
  return { port, host };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { port, host } = parseCliArgs(process.argv.slice(2));
  const server = createRelayServer({ port });
  server.listen(port, host, () => {
    console.log(`Chạm Sử LAN Classroom Relay (Zero-PII) listening on http://${host}:${port}`);
    for (const u of getLanAddresses(port)) {
      console.log(`  LAN URL: ${u}/classroom.html`);
    }
    console.log(`  Status : http://localhost:${port}/relay-status`);
  });
}
