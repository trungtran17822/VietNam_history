// End-to-end smoke test against a running API (wrangler dev, or the deployed Worker).
// Usage: node backend/scripts/smoke.mjs <base-url> [origin]
// Opens a session, sends a burst of MAX_ANSWERS + 10 new devices at once, checks the cap,
// partial updates, the 304 summary path, review attempts and the weakness report, CSV and CORS,
// then deletes the session.
// SMOKE_BUILD=<commit>: first wait until the API answers with that build. Cloudflare keeps serving the previous
// Worker for a moment after a deploy, and testing that one failed a good release.
const base = (process.argv[2] || 'http://localhost:8787').replace(/\/$/, '');
const origin = process.argv[3] || 'https://example.vercel.app';
const MAX = 60;

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`);
  if (!ok) failures += 1;
}

async function call(method, path, { body, key, headers = {} } = {}) {
  const h = { Origin: origin, ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (key) h['X-Teacher-Key'] = key;
  const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const type = res.headers.get('Content-Type') || '';
  const data = res.status === 204 || res.status === 304 ? null : type.includes('json') ? await res.json() : await res.text();
  return { status: res.status, headers: res.headers, data };
}

const build = process.env.SMOKE_BUILD;
if (build) {
  const deadline = Date.now() + 60_000;
  let hits = 0; // several in a row: right after a deploy, old and new answers can alternate
  while (hits < 5 && Date.now() < deadline) {
    const r = await call('GET', '/api/health').catch(() => null);
    hits = r?.data?.build === build ? hits + 1 : 0;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  check('the new build is being served', hits >= 5, build.slice(0, 7));
  if (failures) process.exit(1);
}

const health = await call('GET', '/api/health');
check('health', health.status === 200);
check('CORS echoes allowed origin', health.headers.get('Access-Control-Allow-Origin') === origin);

// With TEACHER_CODES set on the Worker, opening a session needs one of them: SMOKE_TEACHER_CODE=… node …/smoke.mjs
const teacherCode = process.env.SMOKE_TEACHER_CODE;
const lock = await call('GET', '/api/teacher/lock');
check('teacher lock state', lock.status === 200, lock.data.locked ? 'locked' : 'open');
if (lock.data.locked && !teacherCode) {
  const refused = await call('POST', '/api/sessions', { body: { lessonId: 'ngoc-hoi-ha-hoi-1789' } });
  check('a session without a teacher code is refused', refused.status === 403);
  console.log('The teacher role is locked: set SMOKE_TEACHER_CODE to run the class session checks. They were SKIPPED.');
  process.exit(failures ? 1 : 0);
}
const opened = await call('POST', '/api/sessions', { body: { lessonId: 'ngoc-hoi-ha-hoi-1789' }, headers: teacherCode ? { 'X-Teacher-Code': teacherCode } : {} });
check('open session', opened.status === 201, opened.data && opened.data.code);
const { code, teacherKey } = opened.data;
const answer = (id) => `/api/sessions/${code}/answers/${id}`;
const summaryUrl = `/api/sessions/${code}/summary`;

const sent = { schemaVersion: 2, id: 'ngoc-hoi-ha-hoi-1789', title: 'Smoke', sections: [], questions: [] };
const put = await call('PUT', `/api/sessions/${code}/lesson`, { body: sent, key: teacherKey });
const got = await call('GET', `/api/sessions/${code}/lesson`);
check('the sent lesson comes back', put.status === 200 && got.data.title === 'Smoke');

const t0 = Date.now();
const ids = Array.from({ length: MAX + 10 }, (_, i) => `smoke-${String(i).padStart(4, '0')}`);
const burst = await Promise.all(
  ids.map((id, i) =>
    call('PUT', answer(id), {
      body: { choices: { direction: i % 2 ? 'frontal_allout' : 'flanking_multidirectional' }, durationSec: i }
    })
  )
);
const ms = Date.now() - t0;
const ok200 = burst.filter((r) => r.status === 200).length;
const full409 = burst.filter((r) => r.status === 409).length;
check(`burst of ${MAX + 10} concurrent new devices`, ok200 === MAX && full409 === 10, `${ok200}×200, ${full409}×409, ${ms} ms`);
// Which devices got in is a race; later steps use two that did.
const [inA, inB] = ids.filter((_, i) => burst[i].status === 200);

const first = await call('GET', summaryUrl, { key: teacherKey });
check('summary count is capped', first.data.count === MAX, String(first.data.count));
const etag = first.headers.get('ETag');
check('summary has an ETag', Boolean(etag), etag);
const same = await call('GET', summaryUrl, { key: teacherKey, headers: { 'If-None-Match': etag } });
check('unchanged summary answers 304', same.status === 304);

await call('PUT', answer(inA), { body: { ratings: { interest: 5 } } });
await call('PUT', answer(inA), { body: { ratings: { again: 4 } } });
const after = await call('GET', summaryUrl, { key: teacherKey, headers: { 'If-None-Match': etag } });
check('summary changes after an update', after.status === 200);
check('partial updates merge', after.data.ratings.interest.avg === 5 && after.data.ratings.again.avg === 4 && after.data.count === MAX);
const upd = await call('PUT', answer(inB), { body: { durationSec: 1 } });
check('existing device can update when full', upd.status === 200, `${upd.status} ${JSON.stringify(upd.data)}`);

const attempt = (id) => `/api/sessions/${code}/attempts/${id}`;
const weaknessUrl = `/api/sessions/${code}/weakness`;
const node = 'ngoc-hoi-ha-hoi-1789:q1';
const a1 = await call('POST', attempt(inA), { body: { attempts: [{ nodeId: node, correct: false, latencyMs: 4000 }] } });
check('review attempt stored', a1.status === 200 && a1.data.stored === 1, `${a1.status} ${JSON.stringify(a1.data)}`);
const again = await call('POST', attempt(inA), { body: { attempts: [{ nodeId: node, correct: true, latencyMs: 1000 }] } });
check('only the first answer counts', again.status === 200 && again.data.stored === 0);
await call('POST', attempt(inB), { body: { attempts: [{ nodeId: node, correct: true, latencyMs: 2000 }] } });
const named = await call('POST', attempt(inB), { body: { attempts: [{ nodeId: node, correct: true, latencyMs: 1, name: 'x' }] } });
check('attempt with an extra field is refused', named.status === 400);
check('weakness needs the teacher key', (await call('GET', weaknessUrl)).status === 403);
const weak = await call('GET', weaknessUrl, { key: teacherKey });
const top = weak.data && weak.data.nodes && weak.data.nodes[0];
check('weakness ranks the question', weak.status === 200 && weak.data.devices === 2 && top && top.wrong === 1 && top.errorRate === 50, JSON.stringify(weak.data));

const csv = await call('GET', `/api/sessions/${code}/export.csv`, { key: teacherKey });
const rows = csv.data.trim().split('\r\n');
check('CSV has one row per device, no client ids', rows.length === MAX + 1 && !csv.data.includes('smoke-'));

check('delete', (await call('DELETE', `/api/sessions/${code}`, { key: teacherKey })).status === 204);
check('deleted code is gone', (await call('GET', `/api/sessions/${code}`)).status === 404);

console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
