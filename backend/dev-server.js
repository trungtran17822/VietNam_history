// Local API server for development and Playwright: same handlers, in-memory store.
// Usage: node dev-server.js [port]   (default 8787; data is lost on exit)
import http from 'node:http';
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
import { handle } from './src/handlers.js';
import { MemoryStore } from './src/store.js';

globalThis.crypto ??= webcrypto; // Node 18 has no global Web Crypto

// Secrets for the teacher assistant: the environment, or backend/.dev.vars (git-ignored, same format wrangler reads).
function devVars() {
  try {
    const text = fs.readFileSync(new URL('./.dev.vars', import.meta.url), 'utf8');
    return Object.fromEntries(text.split('\n').map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\r]*)"?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  } catch {
    return {};
  }
}
const vars = devVars();
// An environment variable wins even when empty (OPENAI_API_KEY= turns the assistant off, which the E2E suite relies on).
const pick = (name) => (process.env[name] !== undefined ? process.env[name] : vars[name]);
const agent = { apiKey: pick('OPENAI_API_KEY'), model: pick('OPENAI_MODEL'), baseUrl: pick('OPENAI_BASE_URL') };

const port = Number(process.argv[2] || process.env.PORT || 8787);
const store = new MemoryStore();
const allowedOrigins = process.env.ALLOWED_ORIGINS || '*';
const teacherCodes = pick('TEACHER_CODES');

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(`http://localhost:${port}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body
    });
    const response = await handle(request, { store, allowedOrigins, teacherCodes, agent });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body) return res.end();
    // Stream chunk by chunk: the assistant's answer is server-sent events and must not wait for the last byte.
    res.on('close', () => response.body.cancel().catch(() => {}));
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read().catch(() => ({ done: true }));
      if (done) break;
      res.write(value);
    }
    res.end();
  })
  .listen(port, () => console.log(`class API (memory) on http://localhost:${port}; teacher assistant ${agent.apiKey ? 'ON' : 'OFF (no OPENAI_API_KEY)'}; teacher role ${teacherCodes ? 'LOCKED' : 'open'}`));
