#!/usr/bin/env node
/**
 * Zero-dependency Load Simulator (40–500 CCU) using native Node.js `http`/`https` + `zlib`.
 *
 * Profiles:
 *   --profile=basic      (default, backward-compatible) GET cycle over `--paths`
 *   --profile=classroom  Realistic classroom session per virtual student:
 *                          (1) GET /index.html (Accept-Encoding: gzip)
 *                          (2) GET /compiled/lessons/<id>.json + /compiled/atlas.json + /compiled/semantic-index.json
 *                          (3) POST /api/telemetry/batch (strict Zero-PII payload)
 *                          (4) Periodic GET /api/teacher/weakness-summary?classCode=9A1
 *                        Reports per-step p50/p95/max latency, compressed vs uncompressed MB,
 *                        error rate, and effective Wi-Fi throughput (Mbps).
 *
 * Usage:
 *   node scripts/load-sim.mjs --url=http://localhost:4173 --ccu=350
 *   node scripts/load-sim.mjs --url=http://localhost:4173 --ccu=100 --profile=classroom
 */
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';

const CLASSROOM_LESSONS = [
  { id: 'bai-1-lien-xo', nodeId: 'bai-1-lien-xo:b1-q1' },
  { id: 'bai-2-chau-au-my', nodeId: 'bai-2-chau-au-my:b2-q1' },
  { id: 'bai-3-chau-a', nodeId: 'bai-3-chau-a:b3-q1' },
  { id: 'bai-4-chien-tranh-the-gioi-2', nodeId: 'bai-4-chien-tranh-the-gioi-2:b4-q1' }
];

function printHelp() {
  console.log(`Chạm Sử Load Simulator (native Node http/https/zlib, 0 dependencies)
Usage:
  node scripts/load-sim.mjs --url=<target-url> [--profile=basic|classroom] [--ccu=350] [--rounds=1] [--paths=/,/classroom.html] [--class-code=9A1] [--timeout=15000]

Examples:
  node scripts/load-sim.mjs --url=http://localhost:4173 --ccu=350
  node scripts/load-sim.mjs --url=http://localhost:4173 --ccu=100 --profile=classroom
  node scripts/load-sim.mjs --url=http://localhost:4173 --ccu=350 --profile=classroom --rounds=2`);
}

function parseArgs(argv) {
  const args = {
    url: '',
    profile: 'basic',
    ccu: 350,
    rounds: 1,
    paths: ['/', '/classroom.html'],
    classCode: '9A1',
    timeout: 15000,
    help: false
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
      continue;
    }
    const eqIdx = token.indexOf('=');
    const key = eqIdx >= 0 ? token.slice(0, eqIdx) : token;
    const value = eqIdx >= 0 ? token.slice(eqIdx + 1) : argv[++i];

    if (key === '--url') args.url = value ?? '';
    else if (key === '--profile' && value) args.profile = value.toLowerCase();
    else if (key === '--ccu') args.ccu = Number(value);
    else if (key === '--rounds') args.rounds = Number(value);
    else if (key === '--timeout') args.timeout = Number(value);
    else if (key === '--class-code' && value) args.classCode = value.toUpperCase();
    else if (key === '--paths' && value) {
      args.paths = value
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
    }
  }
  return args;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function createStepStats(label) {
  return {
    label,
    latencies: [],
    ok: 0,
    failed: 0,
    wireBytes: 0,
    rawBytes: 0,
    statusCounts: new Map()
  };
}

function recordResult(bucket, result) {
  bucket.latencies.push(result.latencyMs);
  bucket.wireBytes += result.wireBytes;
  bucket.rawBytes += result.rawBytes;
  const key = result.status ? String(result.status) : result.error || 'ERR';
  bucket.statusCounts.set(key, (bucket.statusCounts.get(key) ?? 0) + 1);
  if (result.ok) bucket.ok++;
  else bucket.failed++;
}

function decompressLength(buf, contentEncoding) {
  if (!buf.byteLength) return 0;
  const enc = (contentEncoding || '').toLowerCase().trim();
  try {
    if (enc === 'gzip') return zlib.gunzipSync(buf).byteLength;
    if (enc === 'br') return zlib.brotliDecompressSync(buf).byteLength;
    if (enc === 'deflate') return zlib.inflateSync(buf).byteLength;
  } catch {
    return buf.byteLength;
  }
  return buf.byteLength;
}

function requestOnce(targetUrl, options) {
  const { method = 'GET', headers = {}, body = null, timeoutMs = 15000, agent } = options;
  const parsed = new URL(targetUrl);
  const client = parsed.protocol === 'https:' ? https : http;
  const started = performance.now();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (resObj) => {
      if (settled) return;
      settled = true;
      resolve(resObj);
    };

    const reqHeaders = { ...headers };
    let bodyBuf = null;
    if (body !== null && body !== undefined) {
      bodyBuf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
      reqHeaders['content-length'] = bodyBuf.byteLength;
    }

    const req = client.request(
      parsed,
      {
        method,
        headers: reqHeaders,
        agent,
        timeout: timeoutMs,
        rejectUnauthorized: false
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const wireBuf = Buffer.concat(chunks);
          const latencyMs = performance.now() - started;
          const status = res.statusCode ?? 0;
          const enc = String(res.headers['content-encoding'] || '');
          const wireBytes = wireBuf.byteLength;
          const rawBytes = decompressLength(wireBuf, enc);
          finish({
            ok: status >= 200 && status < 300,
            status,
            encoding: enc || 'identity',
            wireBytes,
            rawBytes,
            latencyMs
          });
        });
        res.on('error', (err) => {
          finish({
            ok: false,
            status: 0,
            encoding: 'none',
            wireBytes: 0,
            rawBytes: 0,
            latencyMs: performance.now() - started,
            error: err?.code || err?.message || 'RES_ERROR'
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(Object.assign(new Error('TIMEOUT'), { code: 'TIMEOUT' }));
    });

    req.on('error', (err) => {
      finish({
        ok: false,
        status: 0,
        encoding: 'none',
        wireBytes: 0,
        rawBytes: 0,
        latencyMs: performance.now() - started,
        error: err?.code === 'TIMEOUT' ? 'TIMEOUT' : err?.code || err?.message || 'NETWORK_ERROR'
      });
    });

    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function summarizeBucket(bucket) {
  const sorted = [...bucket.latencies].sort((a, b) => a - b);
  const total = bucket.ok + bucket.failed;
  const p50 = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const max = sorted.length ? sorted[sorted.length - 1] : 0;
  const min = sorted.length ? sorted[0] : 0;
  const avg = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
  const errorRate = total > 0 ? (bucket.failed / total) * 100 : 0;
  const wireMB = bucket.wireBytes / (1024 * 1024);
  const rawMB = bucket.rawBytes / (1024 * 1024);
  const savedPct = bucket.rawBytes > 0 ? ((1 - bucket.wireBytes / bucket.rawBytes) * 100) : 0;
  return { total, ok: bucket.ok, failed: bucket.failed, min, avg, p50, p95, max, errorRate, wireMB, rawMB, savedPct };
}

function makeAnonymousSessionHash(userIdx) {
  return crypto.createHash('sha256').update(`cham-su-load-sim-student-${userIdx}`).digest('hex').slice(0, 32);
}

async function runBasicProfile(opts, base, agent) {
  const bucket = createStepStats('basic');
  const wallStart = performance.now();

  const workers = Array.from({ length: opts.ccu }, async (_, userIdx) => {
    for (let r = 0; r < opts.rounds; r++) {
      const reqPath = opts.paths[(userIdx + r) % opts.paths.length];
      const fullUrl = `${base}${reqPath.startsWith('/') ? reqPath : `/${reqPath}`}`;
      const result = await requestOnce(fullUrl, {
        method: 'GET',
        headers: { 'accept-encoding': 'gzip, deflate, br', 'cache-control': 'no-cache' },
        timeoutMs: opts.timeout,
        agent
      });
      recordResult(bucket, result);
    }
  });

  await Promise.all(workers);
  const wallMs = performance.now() - wallStart;
  const s = summarizeBucket(bucket);
  const rps = wallMs > 0 ? s.total / (wallMs / 1000) : 0;
  const throughputMbps = wallMs > 0 ? (bucket.wireBytes * 8) / (wallMs / 1000) / 1_000_000 : 0;

  console.log('\n=== Load Simulation Summary (profile=basic) ===');
  console.log(`Target URL       : ${base}`);
  console.log(`Concurrency (CCU): ${opts.ccu}`);
  console.log(`Total Requests   : ${s.total} (ok: ${s.ok}, failed: ${s.failed})`);
  console.log(`Wall Time        : ${(wallMs / 1000).toFixed(2)} s (${rps.toFixed(1)} req/s)`);
  console.log(`Latency min/avg  : ${s.min.toFixed(1)} ms / ${s.avg.toFixed(1)} ms`);
  console.log(`Latency p50      : ${s.p50.toFixed(1)} ms`);
  console.log(`Latency p95      : ${s.p95.toFixed(1)} ms`);
  console.log(`Latency max      : ${s.max.toFixed(1)} ms`);
  console.log(`Error Rate       : ${s.errorRate.toFixed(2)}%`);
  console.log(
    `Transferred      : ${s.wireMB.toFixed(2)} MB compressed / ${s.rawMB.toFixed(2)} MB uncompressed (tiết kiệm ${s.savedPct.toFixed(1)}%)`
  );
  console.log(`Throughput       : ${throughputMbps.toFixed(2)} Mbps`);
  console.log(
    `Status Breakdown : ${[...bucket.statusCounts.entries()].map(([k, v]) => `${k}=${v}`).join(', ')}`
  );

  return s.errorRate;
}

async function runClassroomProfile(opts, base, agent) {
  const steps = {
    indexHtml: createStepStats('1. GET /index.html (gzip)'),
    lessonJson: createStepStats('2a. GET /compiled/lessons/*.json'),
    atlasJson: createStepStats('2b. GET /compiled/atlas.json'),
    semanticJson: createStepStats('2c. GET /compiled/semantic-index.json'),
    telemetryPost: createStepStats('3. POST /api/telemetry/batch'),
    teacherSummary: createStepStats(`4. GET /api/teacher/weakness-summary?classCode=${opts.classCode}`)
  };
  const overall = createStepStats('OVERALL');
  const wallStart = performance.now();

  const pushBoth = (stepBucket, result) => {
    recordResult(stepBucket, result);
    recordResult(overall, result);
  };

  const teacherPollStride = Math.max(1, Math.min(10, Math.floor(opts.ccu / 4) || 1));

  const workers = Array.from({ length: opts.ccu }, async (_, userIdx) => {
    const sessionHash = makeAnonymousSessionHash(userIdx);
    const lesson = CLASSROOM_LESSONS[userIdx % CLASSROOM_LESSONS.length];

    for (let r = 0; r < opts.rounds; r++) {
      // (1) Tải index.html có Accept-Encoding: gzip
      pushBoth(
        steps.indexHtml,
        await requestOnce(`${base}/index.html`, {
          method: 'GET',
          headers: { 'accept-encoding': 'gzip', 'cache-control': 'no-cache' },
          timeoutMs: opts.timeout,
          agent
        })
      );

      // (2) Tải gói bài học JSON + atlas.json + semantic-index.json
      pushBoth(
        steps.lessonJson,
        await requestOnce(`${base}/compiled/lessons/${lesson.id}.json`, {
          method: 'GET',
          headers: { 'accept-encoding': 'gzip' },
          timeoutMs: opts.timeout,
          agent
        })
      );
      pushBoth(
        steps.atlasJson,
        await requestOnce(`${base}/compiled/atlas.json`, {
          method: 'GET',
          headers: { 'accept-encoding': 'gzip' },
          timeoutMs: opts.timeout,
          agent
        })
      );
      pushBoth(
        steps.semanticJson,
        await requestOnce(`${base}/compiled/semantic-index.json`, {
          method: 'GET',
          headers: { 'accept-encoding': 'gzip' },
          timeoutMs: opts.timeout,
          agent
        })
      );

      // (3) Gửi POST /api/telemetry/batch (Zero-PII hợp lệ)
      const telemetryPayload = JSON.stringify({
        attempts: [
          {
            classCode: opts.classCode,
            anonymousSessionHash: sessionHash,
            nodeId: lesson.nodeId,
            isCorrect: (userIdx + r) % 3 !== 0,
            latencyMs: 1200 + ((userIdx * 173 + r * 97) % 4500),
            timestamp: new Date().toISOString()
          }
        ]
      });
      pushBoth(
        steps.telemetryPost,
        await requestOnce(`${base}/api/telemetry/batch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip' },
          body: telemetryPayload,
          timeoutMs: opts.timeout,
          agent
        })
      );

      // (4) Định kỳ gọi GET /api/teacher/weakness-summary?classCode=...
      if (userIdx % teacherPollStride === 0) {
        pushBoth(
          steps.teacherSummary,
          await requestOnce(`${base}/api/teacher/weakness-summary?classCode=${encodeURIComponent(opts.classCode)}`, {
            method: 'GET',
            headers: { 'accept-encoding': 'gzip' },
            timeoutMs: opts.timeout,
            agent
          })
        );
      }
    }
  });

  await Promise.all(workers);
  const wallMs = performance.now() - wallStart;
  const wallSec = Math.max(0.001, wallMs / 1000);
  const all = summarizeBucket(overall);
  const rps = all.total / wallSec;
  const effectiveMbps = (overall.wireBytes * 8) / wallSec / 1_000_000;
  const estWifi50s = (overall.wireBytes * 8) / (50 * 1_000_000);
  const estWifi100s = (overall.wireBytes * 8) / (100 * 1_000_000);

  console.log('\n=== Classroom Realistic Load Simulation Summary (profile=classroom) ===');
  console.log(`Target URL          : ${base}`);
  console.log(`Concurrency (CCU)   : ${opts.ccu} students × ${opts.rounds} round(s) (classCode=${opts.classCode})`);
  console.log(`Total Requests      : ${all.total} (ok: ${all.ok}, failed: ${all.failed})`);
  console.log(`Wall Time           : ${wallSec.toFixed(2)} s (${rps.toFixed(1)} req/s)`);
  console.log(`Overall Latency     : p50=${all.p50.toFixed(1)} ms | p95=${all.p95.toFixed(1)} ms | max=${all.max.toFixed(1)} ms`);
  console.log(`Overall Error Rate  : ${all.errorRate.toFixed(2)}%`);
  console.log(
    `Total Transferred   : ${all.wireMB.toFixed(2)} MB (compressed) vs ${all.rawMB.toFixed(2)} MB (uncompressed) — saved ${all.savedPct.toFixed(1)}%`
  );
  console.log(
    `Wi-Fi Throughput    : ${effectiveMbps.toFixed(2)} Mbps thực tế (ước tính thời gian tải toàn lớp trên AP 50 Mbps: ~${estWifi50s.toFixed(1)}s | AP 100 Mbps: ~${estWifi100s.toFixed(1)}s)`
  );
  console.log(
    `Status Breakdown    : ${[...overall.statusCounts.entries()].map(([k, v]) => `${k}=${v}`).join(', ')}`
  );

  console.log('\n--- Per-Step Breakdown ---');
  for (const bucket of Object.values(steps)) {
    const st = summarizeBucket(bucket);
    console.log(
      `  ${bucket.label.padEnd(46)} | ok=${String(st.ok).padStart(4)}/${String(st.total).padEnd(4)} | p50=${st.p50.toFixed(1).padStart(6)}ms | p95=${st.p95.toFixed(1).padStart(6)}ms | max=${st.max.toFixed(1).padStart(6)}ms | ${st.wireMB.toFixed(2)}MB/${st.rawMB.toFixed(2)}MB (-${st.savedPct.toFixed(0)}%) | err=${st.errorRate.toFixed(1)}%`
    );
  }

  return all.errorRate;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }
  if (!opts.url) {
    console.error('ERROR: --url is required.\n');
    printHelp();
    process.exit(1);
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(opts.url);
  } catch {
    console.error(`ERROR: Invalid --url value "${opts.url}"`);
    process.exit(1);
  }
  if (opts.profile !== 'basic' && opts.profile !== 'classroom') {
    console.error(`ERROR: --profile must be "basic" or "classroom" (got "${opts.profile}")`);
    process.exit(1);
  }
  if (!Number.isInteger(opts.ccu) || opts.ccu < 1 || opts.ccu > 2000) {
    console.error(`ERROR: --ccu must be an integer between 1 and 2000 (got ${opts.ccu})`);
    process.exit(1);
  }
  if (!Number.isInteger(opts.rounds) || opts.rounds < 1 || opts.rounds > 50) {
    console.error(`ERROR: --rounds must be an integer between 1 and 50 (got ${opts.rounds})`);
    process.exit(1);
  }

  const base = opts.url.replace(/\/+$/, '');
  const maxSockets = Math.max(512, opts.ccu);
  const agent =
    parsedUrl.protocol === 'https:'
      ? new https.Agent({ keepAlive: true, maxSockets })
      : new http.Agent({ keepAlive: true, maxSockets });

  console.log(
    `Starting load simulation: profile=${opts.profile} url=${base} ccu=${opts.ccu} rounds=${opts.rounds}`
  );

  try {
    const errorRate =
      opts.profile === 'classroom'
        ? await runClassroomProfile(opts, base, agent)
        : await runBasicProfile(opts, base, agent);
    process.exit(errorRate > 5 ? 1 : 0);
  } finally {
    agent.destroy();
  }
}

main().catch((err) => {
  console.error('Load simulation fatal error:', err);
  process.exit(1);
});
