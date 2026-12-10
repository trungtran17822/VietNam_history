#!/usr/bin/env node
/**
 * Zero-dependency Load Simulator (350–500 CCU) using native Node.js `fetch`.
 *
 * Usage:
 *   node scripts/load-sim.mjs --url=http://localhost:8080 --ccu=350
 *   node scripts/load-sim.mjs --url=https://vietnam-history-eight.vercel.app --ccu=500 --rounds=2
 *
 * Options:
 *   --url=<URL>          Target base URL (required unless --help)
 *   --ccu=<number>       Concurrent virtual users (default: 350, recommended 350..500)
 *   --rounds=<number>    Sequential waves per virtual user (default: 1)
 *   --paths=<csv>        Comma-separated paths to cycle (default: /,/classroom.html)
 *   --timeout=<ms>       Per-request timeout in ms (default: 15000)
 *   --help               Print usage and exit 0
 */
import { performance } from 'node:perf_hooks';

function printHelp() {
  console.log(`Chạm Sử Load Simulator (native Node fetch, 0 dependencies)
Usage:
  node scripts/load-sim.mjs --url=<target-url> [--ccu=350] [--rounds=1] [--paths=/,/classroom.html] [--timeout=15000]

Examples:
  node scripts/load-sim.mjs --url=http://localhost:8080 --ccu=350
  node scripts/load-sim.mjs --url=http://localhost:8080 --ccu=500 --rounds=2`);
}

function parseArgs(argv) {
  const args = {
    url: '',
    ccu: 350,
    rounds: 1,
    paths: ['/', '/classroom.html'],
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
    else if (key === '--ccu') args.ccu = Number(value);
    else if (key === '--rounds') args.rounds = Number(value);
    else if (key === '--timeout') args.timeout = Number(value);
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

async function fetchOnce(targetUrl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();
  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: { 'accept-encoding': 'gzip, deflate, br', 'cache-control': 'no-cache' }
    });
    const buf = await res.arrayBuffer();
    const latencyMs = performance.now() - started;
    return {
      ok: res.ok,
      status: res.status,
      bytes: buf.byteLength,
      latencyMs
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      bytes: 0,
      latencyMs: performance.now() - started,
      error: err?.name === 'AbortError' ? 'TIMEOUT' : err?.message || 'NETWORK_ERROR'
    };
  } finally {
    clearTimeout(timer);
  }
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
  try {
    // Validate base URL format early
    new URL(opts.url);
  } catch {
    console.error(`ERROR: Invalid --url value "${opts.url}"`);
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
  const totalRequests = opts.ccu * opts.rounds;
  console.log(
    `Starting load simulation: url=${base} ccu=${opts.ccu} rounds=${opts.rounds} totalRequests=${totalRequests}`
  );

  const latencies = [];
  let succeeded = 0;
  let failed = 0;
  let totalBytes = 0;
  const statusCounts = new Map();

  const wallStart = performance.now();

  const workers = Array.from({ length: opts.ccu }, async (_, userIdx) => {
    for (let r = 0; r < opts.rounds; r++) {
      const reqPath = opts.paths[(userIdx + r) % opts.paths.length];
      const fullUrl = `${base}${reqPath.startsWith('/') ? reqPath : `/${reqPath}`}`;
      const result = await fetchOnce(fullUrl, opts.timeout);
      latencies.push(result.latencyMs);
      totalBytes += result.bytes;
      const key = result.status ? String(result.status) : result.error || 'ERR';
      statusCounts.set(key, (statusCounts.get(key) ?? 0) + 1);
      if (result.ok) succeeded++;
      else failed++;
    }
  });

  await Promise.all(workers);

  const wallMs = performance.now() - wallStart;
  latencies.sort((a, b) => a - b);

  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);
  const max = latencies.length ? latencies[latencies.length - 1] : 0;
  const min = latencies.length ? latencies[0] : 0;
  const avg = latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0;
  const errorRate = totalRequests > 0 ? (failed / totalRequests) * 100 : 0;
  const totalMB = totalBytes / (1024 * 1024);
  const rps = wallMs > 0 ? (totalRequests / (wallMs / 1000)) : 0;

  console.log('\n=== Load Simulation Summary ===');
  console.log(`Target URL       : ${base}`);
  console.log(`Concurrency (CCU): ${opts.ccu}`);
  console.log(`Total Requests   : ${totalRequests} (ok: ${succeeded}, failed: ${failed})`);
  console.log(`Wall Time        : ${(wallMs / 1000).toFixed(2)} s (${rps.toFixed(1)} req/s)`);
  console.log(`Latency min/avg  : ${min.toFixed(1)} ms / ${avg.toFixed(1)} ms`);
  console.log(`Latency p50      : ${p50.toFixed(1)} ms`);
  console.log(`Latency p95      : ${p95.toFixed(1)} ms`);
  console.log(`Latency max      : ${max.toFixed(1)} ms`);
  console.log(`Error Rate       : ${errorRate.toFixed(2)}%`);
  console.log(`Total Transferred: ${totalMB.toFixed(2)} MB`);
  console.log(
    `Status Breakdown : ${[...statusCounts.entries()].map(([k, v]) => `${k}=${v}`).join(', ')}`
  );

  process.exit(errorRate > 5 ? 1 : 0);
}

main().catch((err) => {
  console.error('Load simulation fatal error:', err);
  process.exit(1);
});
