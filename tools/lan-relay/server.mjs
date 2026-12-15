#!/usr/bin/env node
/**
 * Chạm Sử Local Classroom LAN Relay Server (Zero-Dependency Pure Node.js, Zero-PII).
 *
 * Features:
 * - Serves `frontend/dist/` and `content/compiled/` over local school Wi-Fi/LAN with optimal Cache-Control headers.
 * - Instant `zlib` Brotli (`br`) / `gzip` compression + RAM static file cache for text/JSON/SVG/GLB/GLTF assets
 *   (65–75%+ Wi-Fi bandwidth reduction for 40–350 concurrent students).
 * - Optional HTTPS LAN mode (`--https --cert=<path> --key=<path>`, mkcert-compatible) for full PWA Service Worker
 *   on mobile devices; defaults cleanly to HTTP when omitted.
 * - `GET /teacher-qr`: Offline projector-ready SVG QR code page (`#0A2920` & white) pointing to LAN IP with live
 *   connected student counter polling `/relay-status`.
 * - `GET /relay-status`: Anonymous connected student metrics (no IP/name logging).
 * - `POST /api/telemetry/batch`: Validates strictly against Zero-PII `ClassAttemptTelemetrySchema`.
 * - `GET /api/teacher/weakness-summary?classCode=...`: Realtime Top 3 weakest knowledge nodes for a class.
 * - `POST /api/qa-rag`: Local Tier 2 Semantic Cache + Tier 3 Strict Grounded RAG over LAN.
 *
 * Usage:
 *   node tools/lan-relay/server.mjs [--port=4173] [--host=0.0.0.0] [--https --cert=cert.pem --key=key.pem]
 */
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { handleQaRagRequest } from '../../api/qa-rag.mjs';
import { renderQrSvg } from './qr.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const distDir = path.join(rootDir, 'frontend', 'dist');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const dataDir = path.join(__dirname, '.data');
const snapshotPath = path.join(dataDir, 'telemetry-snapshot.json');
const deviceBenchmarksDir = path.join(rootDir, 'docs', 'device-benchmarks');

const FORBIDDEN_PII_KEYS = new Set([
  'name',
  'studentName',
  'fullName',
  'email',
  'studentEmail',
  'phone',
  'ip',
  'ipAddress',
  'studentId',
  'cookie',
  'deviceId'
]);

const ALLOWED_KEYS = new Set([
  'classCode',
  'anonymousSessionHash',
  'nodeId',
  'isCorrect',
  'latencyMs',
  'timestamp'
]);

const CLASS_CODE_RE = /^[A-Z0-9-]{3,16}$/;
const SESSION_HASH_RE = /^[a-f0-9]{16,64}$/;
const ACTIVE_WINDOW_MS = 15 * 60 * 1000;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const MAX_BATCH_ITEMS = 500;
const MAX_STATIC_CACHE_TOTAL_BYTES = 128 * 1024 * 1024; // 128 MB RAM cap
const MAX_SINGLE_CACHED_FILE_BYTES = 15 * 1024 * 1024; // 15 MB per file cap

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

const COMPRESSIBLE_EXTS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.svg',
  '.glb',
  '.gltf'
]);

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
    return 'Invalid classCode (expected 3-16 uppercase A-Z0-9-)';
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

/** Strictly validate Zero-PII Real-Device Benchmark payload for `POST /api/benchmark/submit`. */
export function validateBenchmarkReport(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return 'Benchmark payload must be a JSON object';
  }
  const hasForbiddenKey = (obj) => {
    if (!obj || typeof obj !== 'object') return null;
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN_PII_KEYS.has(k)) return k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const nested = hasForbiddenKey(v);
        if (nested) return nested;
      }
    }
    return null;
  };
  const piiKey = hasForbiddenKey(report);
  if (piiKey) return `Zero-PII violation: forbidden field "${piiKey}"`;
  if (report.zeroPii !== true) return 'Benchmark payload must declare zeroPii: true';
  if (typeof report.timestamp !== 'string' || Number.isNaN(Date.parse(report.timestamp))) {
    return 'Invalid ISO timestamp';
  }
  const tier = report.hardware?.detectedTier;
  if (tier !== 1 && tier !== 2 && tier !== 3) {
    return 'hardware.detectedTier must be 1, 2, or 3';
  }
  if (!report.phases || typeof report.phases !== 'object') {
    return 'Missing benchmark phases metrics';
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

/**
 * In-memory static file & compressed buffer cache (LRU-evicting at 128 MB).
 * Cuts repeated disk I/O and CPU compression to ~0ms when 40–350 students load concurrently.
 */
class StaticCompressionCache {
  constructor(maxBytes = MAX_STATIC_CACHE_TOTAL_BYTES) {
    this.maxBytes = maxBytes;
    this.entries = new Map(); // filePath -> { mtimeMs, size, raw, gzip?, br?, memBytes }
    this.totalBytes = 0;
  }

  evictIfNeeded(incomingBytes) {
    while (this.totalBytes + incomingBytes > this.maxBytes && this.entries.size > 0) {
      const oldestKey = this.entries.keys().next().value;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      this.totalBytes -= oldest?.memBytes ?? 0;
    }
  }

  getBuffer(filePath, stat, encoding) {
    if (stat.size > MAX_SINGLE_CACHED_FILE_BYTES) {
      return null; // Stream large files directly without occupying RAM
    }

    let entry = this.entries.get(filePath);
    if (!entry || entry.mtimeMs !== stat.mtimeMs || entry.size !== stat.size) {
      if (entry) {
        this.totalBytes -= entry.memBytes;
        this.entries.delete(filePath);
      }
      const raw = fs.readFileSync(filePath);
      this.evictIfNeeded(raw.byteLength);
      entry = { mtimeMs: stat.mtimeMs, size: stat.size, raw, gzip: null, br: null, memBytes: raw.byteLength };
      this.entries.set(filePath, entry);
      this.totalBytes += entry.memBytes;
    } else {
      // Refresh LRU order
      this.entries.delete(filePath);
      this.entries.set(filePath, entry);
    }

    if (encoding === 'br') {
      if (!entry.br) {
        entry.br = zlib.brotliCompressSync(entry.raw, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 }
        });
        entry.memBytes += entry.br.byteLength;
        this.totalBytes += entry.br.byteLength;
        this.evictIfNeeded(0);
      }
      return entry.br;
    }

    if (encoding === 'gzip') {
      if (!entry.gzip) {
        entry.gzip = zlib.gzipSync(entry.raw, { level: 6 });
        entry.memBytes += entry.gzip.byteLength;
        this.totalBytes += entry.gzip.byteLength;
        this.evictIfNeeded(0);
      }
      return entry.gzip;
    }

    return entry.raw;
  }

  getStats() {
    return {
      cachedFiles: this.entries.size,
      cachedMB: Number((this.totalBytes / (1024 * 1024)).toFixed(2))
    };
  }
}

export function negotiateEncoding(acceptEncodingHeader) {
  if (!acceptEncodingHeader || typeof acceptEncodingHeader !== 'string') return null;
  const header = acceptEncodingHeader.toLowerCase();
  const hasEncoding = (token) => {
    const match = header.match(new RegExp(`(?:^|,|\\s)${token}(?:\\s*;\\s*q=([0-9.]+))?`));
    if (!match) return false;
    return match[1] === undefined || Number(match[1]) > 0;
  };
  if (hasEncoding('br')) return 'br';
  if (hasEncoding('gzip')) return 'gzip';
  return null;
}

export function getLanAddresses(port, protocol = 'http') {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const iface of list ?? []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`${protocol}://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderTeacherQrHtml({ protocol, port, lanUrls, selectedUrl }) {
  const targetUrl = selectedUrl || lanUrls[0] || `${protocol}://localhost:${port}`;
  const qrSvg = renderQrSvg(targetUrl, { darkColor: '#0A2920', lightColor: '#FFFFFF', sizePx: 340 });
  const altButtons = lanUrls
    .map((u) => {
      const active = u === targetUrl;
      return `<a href="/teacher-qr?target=${encodeURIComponent(u)}" class="ip-chip${active ? ' active' : ''}">${escapeHtml(u)}</a>`;
    })
    .join('');

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Chạm Sử — Mã QR Vào Lớp Học LAN</title>
  <style>
    :root {
      --forest: #0A2920;
      --forest-mid: #134436;
      --gold: #C59B47;
      --paper: #F7F9F8;
      --ink: #0D1F19;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: linear-gradient(160deg, var(--forest) 0%, #071d17 100%);
      color: #FFFFFF;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .board {
      width: 100%;
      max-width: 960px;
      background: #FFFFFF;
      color: var(--ink);
      border-radius: 24px;
      border: 3px solid var(--gold);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
      overflow: hidden;
    }
    .header {
      background: var(--forest);
      color: #FFFFFF;
      padding: 22px 32px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      font-size: 1.5rem;
      font-weight: 800;
      letter-spacing: 0.02em;
    }
    .brand span { color: var(--gold); }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.12);
      border: 1px solid rgba(197, 155, 71, 0.6);
      font-size: 0.85rem;
      font-weight: 600;
    }
    .dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #4ADE80;
    }
    .grid {
      display: grid;
      grid-template-columns: minmax(300px, 390px) 1fr;
      gap: 32px;
      padding: 32px;
      align-items: center;
    }
    @media (max-width: 780px) {
      .grid { grid-template-columns: 1fr; padding: 20px; }
    }
    .qr-card {
      background: var(--paper);
      border: 2px solid rgba(10, 41, 32, 0.15);
      border-radius: 20px;
      padding: 20px;
      text-align: center;
    }
    .qr-frame {
      background: #FFFFFF;
      border-radius: 14px;
      padding: 12px;
      display: inline-block;
      box-shadow: 0 6px 20px rgba(10, 41, 32, 0.1);
    }
    .qr-frame svg {
      display: block;
      width: 100%;
      max-width: 340px;
      height: auto;
    }
    .url-box {
      margin-top: 14px;
      padding: 10px 14px;
      border-radius: 10px;
      background: var(--forest);
      color: #FFFFFF;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 1.05rem;
      font-weight: 700;
      word-break: break-all;
    }
    .info h1 {
      margin: 0 0 10px;
      font-size: 1.75rem;
      color: var(--forest);
      line-height: 1.25;
    }
    .lead {
      margin: 0 0 20px;
      color: #355046;
      font-size: 1rem;
      line-height: 1.5;
    }
    .metrics {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 20px;
    }
    .metric {
      background: var(--paper);
      border: 1px solid rgba(10, 41, 32, 0.14);
      border-radius: 14px;
      padding: 16px;
    }
    .metric-label {
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #46665B;
      font-weight: 700;
    }
    .metric-value {
      margin-top: 6px;
      font-size: 2.2rem;
      font-weight: 800;
      color: var(--forest);
      font-variant-numeric: tabular-nums;
    }
    .metric-sub {
      margin-top: 4px;
      font-size: 0.82rem;
      color: #4A695E;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 10px 0 20px;
    }
    .ip-chip {
      text-decoration: none;
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 0.82rem;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      border: 1px solid rgba(10, 41, 32, 0.25);
      color: var(--forest);
      background: #FFFFFF;
    }
    .ip-chip.active {
      background: var(--forest);
      color: #FFFFFF;
      border-color: var(--forest);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 11px 18px;
      border-radius: 10px;
      font-weight: 700;
      font-size: 0.92rem;
      text-decoration: none;
      border: 2px solid var(--forest);
      cursor: pointer;
    }
    .btn-primary { background: var(--forest); color: #FFFFFF; }
    .btn-secondary { background: #FFFFFF; color: var(--forest); }
    .footer-note {
      margin-top: 16px;
      font-size: 0.82rem;
      color: #4A695E;
    }
  </style>
</head>
<body>
  <main class="board">
    <header class="header">
      <div class="brand">CHẠM SỬ <span>· LAN RELAY</span></div>
      <div class="pill"><span class="dot" aria-hidden="true"></span>${escapeHtml(protocol.toUpperCase())} · Nén Brotli/Gzip · Zero-PII · 100% Ngoại tuyến</div>
    </header>
    <section class="grid">
      <div class="qr-card">
        <div class="qr-frame">${qrSvg}</div>
        <div class="url-box" id="lan-url">${escapeHtml(targetUrl)}</div>
      </div>
      <div class="info">
        <h1>Quét mã QR để vào lớp học Chạm Sử</h1>
        <p class="lead">
          Học sinh kết nối cùng mạng Wi-Fi phòng học, mở Camera trên điện thoại/iPad để quét mã QR bên trái
          (hoặc gõ địa chỉ xanh đậm vào trình duyệt). Không cần Internet.
        </p>

        <div class="metrics">
          <div class="metric">
            <div class="metric-label">Học sinh đã kết nối</div>
            <div class="metric-value" id="connected-count">0</div>
            <div class="metric-sub" id="status-sync">Đang cập nhật từ /relay-status…</div>
          </div>
          <div class="metric">
            <div class="metric-label">Lượt tương tác ẩn danh</div>
            <div class="metric-value" id="telemetry-count">0</div>
            <div class="metric-sub" id="active-classes">Chưa có mã lớp hoạt động</div>
          </div>
        </div>

        ${lanUrls.length > 1 ? `<div class="metric-label">Chọn địa chỉ mạng LAN khác trên máy giáo viên</div><div class="chips">${altButtons}</div>` : ''}

        <div class="actions">
          <a class="btn btn-primary" href="/classroom.html">Mở giao diện Lớp học</a>
          <a class="btn btn-secondary" href="/classroom.html#/copilot">Mở Teacher Co-Pilot</a>
          <a class="btn btn-secondary" href="/relay-status" target="_blank" rel="noreferrer">Xem /relay-status</a>
        </div>
        <p class="footer-note">
          Cam kết Zero-PII: không lưu họ tên, email hay địa chỉ IP học sinh. Chế độ HTTP LAN tự động kích hoạt
          <strong>LAN Offline (IndexedDB)</strong> + SHA-256 Pure-JS trên điện thoại.
        </p>
      </div>
    </section>
  </main>
  <script>
    (function pollRelayStatus() {
      const countEl = document.getElementById('connected-count');
      const telEl = document.getElementById('telemetry-count');
      const clsEl = document.getElementById('active-classes');
      const syncEl = document.getElementById('status-sync');

      async function refresh() {
        try {
          const res = await fetch('/relay-status', { cache: 'no-store' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const data = await res.json();
          countEl.textContent = String(data.connectedStudents ?? 0);
          telEl.textContent = String(data.totalTelemetryEvents ?? 0);
          const classes = Array.isArray(data.activeClasses) ? data.activeClasses : [];
          clsEl.textContent = classes.length ? 'Lớp: ' + classes.join(', ') : 'Chưa có mã lớp hoạt động';
          syncEl.textContent = 'Đồng bộ lúc ' + new Date().toLocaleTimeString('vi-VN');
        } catch {
          syncEl.textContent = 'Mất kết nối tạm thời với /relay-status';
        }
      }
      refresh();
      setInterval(refresh, 2000);
    })();
  </script>
</body>
</html>`;
}

function sendCompressedBuffer(req, res, statusCode, bodyBuf, contentType, cacheControl, extraHeaders = {}) {
  const encoding = bodyBuf.byteLength >= 256 ? negotiateEncoding(req.headers['accept-encoding']) : null;
  let out = bodyBuf;
  const headers = {
    'content-type': contentType,
    'cache-control': cacheControl,
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    vary: 'Accept-Encoding',
    ...extraHeaders
  };

  if (encoding === 'br') {
    out = zlib.brotliCompressSync(bodyBuf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } });
    headers['content-encoding'] = 'br';
  } else if (encoding === 'gzip') {
    out = zlib.gzipSync(bodyBuf, { level: 6 });
    headers['content-encoding'] = 'gzip';
  }

  headers['content-length'] = out.byteLength;
  res.writeHead(statusCode, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(out);
}

function sendJson(req, res, statusCode, payload, cacheControl = 'no-store') {
  const buf = Buffer.from(JSON.stringify(payload), 'utf8');
  sendCompressedBuffer(req, res, statusCode, buf, 'application/json; charset=utf-8', cacheControl);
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
  if (/\.(woff2?|webp|png|jpg|svg|glb|gltf)$/.test(pathname)) {
    return 'public, max-age=86400';
  }
  return 'public, max-age=60';
}

export function createRelayServer(options = {}) {
  const store = options.store ?? new RelayStore(options.snapshotPath ?? snapshotPath);
  const benchmarkDir = options.benchmarkDir ?? deviceBenchmarksDir;
  const collectedBenchmarks = [];
  const staticCache = new StaticCompressionCache();
  const startedAt = Date.now();
  const port = options.port ?? Number(process.env.PORT || 4173);
  const useHttps = Boolean(options.https);
  const protocol = useHttps ? 'https' : 'http';

  const requestHandler = async (req, res) => {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', `${protocol}://localhost`);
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

    // 0. GET /teacher-qr — Offline SVG QR Code projector page
    if ((method === 'GET' || method === 'HEAD') && pathname === '/teacher-qr') {
      const lanUrls = getLanAddresses(port, protocol);
      const requested = url.searchParams.get('target');
      const selectedUrl = requested && lanUrls.includes(requested) ? requested : lanUrls[0] || `${protocol}://localhost:${port}`;
      const html = renderTeacherQrHtml({ protocol, port, lanUrls, selectedUrl });
      sendCompressedBuffer(req, res, 200, Buffer.from(html, 'utf8'), 'text/html; charset=utf-8', 'no-store');
      return;
    }

    // 1. GET /relay-status
    if ((method === 'GET' || method === 'HEAD') && pathname === '/relay-status') {
      const lanUrls = getLanAddresses(port, protocol);
      sendJson(req, res, 200, {
        status: 'ok',
        protocol,
        zeroPii: true,
        connectedStudents: store.getConnectedCount(),
        activeClasses: store.getActiveClasses(),
        totalTelemetryEvents: store.records.length,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        lanUrls,
        teacherQrUrl: `${protocol}://localhost:${port}/teacher-qr`,
        compression: {
          enabled: true,
          encodings: ['br', 'gzip'],
          ...staticCache.getStats()
        },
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
          sendJson(req, res, 400, { error: `Batch must contain 1..${MAX_BATCH_ITEMS} telemetry records` });
          return;
        }
        for (let i = 0; i < items.length; i++) {
          const err = validateTelemetryRecord(items[i]);
          if (err) {
            sendJson(req, res, 400, { error: `Item[${i}]: ${err}` });
            return;
          }
        }
        store.ingestBatch(items);
        sendJson(req, res, 202, {
          accepted: items.length,
          connectedStudents: store.getConnectedCount(),
          totalTelemetryEvents: store.records.length
        });
      } catch (err) {
        const code = err?.statusCode === 413 ? 413 : 400;
        sendJson(req, res, code, { error: err?.message || 'Invalid JSON batch' });
      }
      return;
    }

    // 3. GET /api/teacher/weakness-summary?classCode=...
    if ((method === 'GET' || method === 'HEAD') && pathname === '/api/teacher/weakness-summary') {
      const classCode = url.searchParams.get('classCode')?.trim() ?? '';
      if (classCode && !CLASS_CODE_RE.test(classCode.toUpperCase())) {
        sendJson(req, res, 400, { error: 'Invalid classCode format' });
        return;
      }
      sendJson(req, res, 200, store.getWeaknessSummary(classCode));
      return;
    }

    // 3B. POST /api/qa-rag (Tier 2 Semantic Cache + Tier 3 Strict Grounded RAG over local LAN)
    if (method === 'POST' && pathname === '/api/qa-rag') {
      try {
        const raw = await readBody(req);
        const webReq = new Request(`${protocol}://localhost${pathname}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: raw
        });
        const webRes = await handleQaRagRequest(webReq);
        const text = await webRes.text();
        sendCompressedBuffer(req, res, webRes.status, Buffer.from(text, 'utf8'), 'application/json; charset=utf-8', 'no-store');
      } catch (err) {
        sendJson(req, res, err?.statusCode === 413 ? 413 : 400, { error: err?.message || 'QA RAG error' });
      }
      return;
    }

    // 3C. POST /api/benchmark/submit (Zero-PII real-device telemetry collector from ?bench=1)
    if (method === 'POST' && pathname === '/api/benchmark/submit') {
      try {
        const raw = await readBody(req);
        const report = JSON.parse(raw);
        const err = validateBenchmarkReport(report);
        if (err) {
          sendJson(req, res, 400, { error: err });
          return;
        }
        const safeTs = report.timestamp.replace(/[:.]/g, '-').replace(/[^A-Za-z0-9-]/g, '');
        const fileName = `${safeTs}-tier${report.hardware.detectedTier}.json`;
        let persisted = false;
        try {
          fs.mkdirSync(benchmarkDir, { recursive: true });
          fs.writeFileSync(path.join(benchmarkDir, fileName), JSON.stringify(report, null, 2) + '\n', 'utf8');
          persisted = true;
        } catch {
          // Read-only environment: keep in-memory gracefully
        }
        collectedBenchmarks.push({
          fileName,
          timestamp: report.timestamp,
          tier: report.hardware.detectedTier,
          userAgentSummary: String(report.userAgentSummary ?? 'Unknown').slice(0, 80),
          avgFps: report.phases?.renderLoop?.avgFps ?? null,
          edgeAiP95Ms: report.phases?.edgeAiWorker?.queryP95Ms ?? null,
          persisted
        });
        sendJson(req, res, 201, {
          ok: true,
          zeroPii: true,
          savedAs: persisted ? `docs/device-benchmarks/${fileName}` : 'memory-only',
          totalCollected: collectedBenchmarks.length
        });
      } catch (err) {
        const code = err?.statusCode === 413 ? 413 : 400;
        sendJson(req, res, code, { error: err?.message || 'Invalid benchmark report JSON' });
      }
      return;
    }

    // 3D. GET /api/benchmark/list (List collected Zero-PII device benchmark reports)
    if ((method === 'GET' || method === 'HEAD') && pathname === '/api/benchmark/list') {
      const fromDisk = [];
      if (fs.existsSync(benchmarkDir)) {
        for (const f of fs.readdirSync(benchmarkDir).filter((n) => n.endsWith('.json')).sort()) {
          try {
            const parsed = JSON.parse(fs.readFileSync(path.join(benchmarkDir, f), 'utf8'));
            fromDisk.push({
              fileName: f,
              timestamp: parsed.timestamp,
              tier: parsed.hardware?.detectedTier ?? null,
              userAgentSummary: parsed.userAgentSummary ?? 'Unknown',
              avgFps: parsed.phases?.renderLoop?.avgFps ?? null,
              edgeAiP95Ms: parsed.phases?.edgeAiWorker?.queryP95Ms ?? null
            });
          } catch {
            // Skip malformed file
          }
        }
      }
      const seen = new Set(fromDisk.map((x) => x.fileName));
      const merged = [...fromDisk, ...collectedBenchmarks.filter((x) => !seen.has(x.fileName))];
      sendJson(req, res, 200, {
        zeroPii: true,
        count: merged.length,
        devices: merged
      });
      return;
    }

    // 4. Static serving: /content/compiled/* or /compiled/* -> content/compiled/, else frontend/dist/
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(req, res, 405, { error: 'Method Not Allowed' });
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

    if (!targetFile || !fs.existsSync(targetFile)) {
      sendJson(req, res, 404, { error: 'Not Found' });
      return;
    }
    const stat = fs.statSync(targetFile);
    if (!stat.isFile()) {
      sendJson(req, res, 404, { error: 'Not Found' });
      return;
    }

    const ext = path.extname(targetFile).toLowerCase();
    const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
    const cacheControl = cacheHeaderFor(pathname);
    const shouldCompress = COMPRESSIBLE_EXTS.has(ext) && stat.size >= 256;
    const encoding = shouldCompress ? negotiateEncoding(req.headers['accept-encoding']) : null;

    const cachedBuf = staticCache.getBuffer(targetFile, stat, encoding);
    if (cachedBuf) {
      const headers = {
        'content-type': mime,
        'content-length': cachedBuf.byteLength,
        'cache-control': cacheControl,
        'access-control-allow-origin': '*',
        vary: 'Accept-Encoding'
      };
      if (encoding) headers['content-encoding'] = encoding;
      res.writeHead(200, headers);
      if (method === 'HEAD') {
        res.end();
        return;
      }
      res.end(cachedBuf);
      return;
    }

    // Large file streaming fallback (> 15 MB)
    const headers = {
      'content-type': mime,
      'cache-control': cacheControl,
      'access-control-allow-origin': '*',
      vary: 'Accept-Encoding'
    };
    if (encoding) {
      headers['content-encoding'] = encoding;
      res.writeHead(200, headers);
      if (method === 'HEAD') {
        res.end();
        return;
      }
      const compressor =
        encoding === 'br'
          ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
          : zlib.createGzip({ level: 6 });
      fs.createReadStream(targetFile).pipe(compressor).pipe(res);
      return;
    }

    headers['content-length'] = stat.size;
    res.writeHead(200, headers);
    if (method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(targetFile).pipe(res);
  };

  if (useHttps) {
    if (!options.cert || !options.key) {
      throw new Error('Chế độ --https yêu cầu truyền đầy đủ --cert=<đường-dẫn-cert> và --key=<đường-dẫn-key>');
    }
    const certPath = path.resolve(options.cert);
    const keyPath = path.resolve(options.key);
    if (!fs.existsSync(certPath)) throw new Error(`Không tìm thấy tệp chứng chỉ TLS: ${certPath}`);
    if (!fs.existsSync(keyPath)) throw new Error(`Không tìm thấy tệp khóa bí mật TLS: ${keyPath}`);
    return https.createServer(
      {
        cert: fs.readFileSync(certPath),
        key: fs.readFileSync(keyPath)
      },
      requestHandler
    );
  }

  return http.createServer(requestHandler);
}

export function parseCliArgs(argv) {
  let port = Number(process.env.PORT || 4173);
  let host = process.env.HOST || '0.0.0.0';
  let useHttps = false;
  let cert = '';
  let key = '';
  for (const arg of argv) {
    if (arg.startsWith('--port=')) port = Number(arg.slice('--port='.length));
    else if (arg.startsWith('--host=')) host = arg.slice('--host='.length);
    else if (arg === '--https') useHttps = true;
    else if (arg.startsWith('--cert=')) cert = arg.slice('--cert='.length);
    else if (arg.startsWith('--key=')) key = arg.slice('--key='.length);
  }
  return { port, host, https: useHttps, cert, key };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  const protocol = cli.https ? 'https' : 'http';
  const server = createRelayServer(cli);
  server.listen(cli.port, cli.host, () => {
    const lanUrls = getLanAddresses(cli.port, protocol);
    console.log(
      `Chạm Sử LAN Classroom Relay (Zero-PII · Brotli/Gzip RAM Cache) listening on ${protocol}://${cli.host}:${cli.port}`
    );
    for (const u of lanUrls) {
      console.log(`  LAN URL    : ${u}`);
      console.log(`  Classroom  : ${u}/classroom.html`);
    }
    console.log(`  Teacher QR : ${protocol}://localhost:${cli.port}/teacher-qr`);
    console.log(`  Status     : ${protocol}://localhost:${cli.port}/relay-status`);
  });
}
