#!/usr/bin/env node
// Agent harness: runs the golden cases in tests/agent/cases.mjs through the real backend code (agentChat).
//   node scripts/agent/eval.mjs            offline, fake model (CI): checks prompt wiring, markers, allow-list, streaming
//   node scripts/agent/eval.mjs --live     real OpenAI (key from OPENAI_API_KEY or backend/.dev.vars): checks quality, TTFT
//   --model <id>   override the model (live)      --only <caseId>   run one case
// Exit code 1 when any case fails.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentChat, AGENT, buildSystemPrompt, parseAgentRequest } from '../../backend/src/agent.js';
import { CASES } from '../../tests/agent/cases.mjs';
import { fakeOpenAi, readSse } from '../../tests/agent/fake-openai.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const live = flag('--live');
const only = value('--only');

function devVar(name) {
  if (process.env[name]) return process.env[name];
  try {
    const line = fs.readFileSync(path.join(root, 'backend/.dev.vars'), 'utf8').split('\n').find((l) => l.startsWith(`${name}=`));
    return line ? line.slice(name.length + 1).trim() : '';
  } catch { return ''; }
}

const apiKey = live ? devVar('OPENAI_API_KEY') : 'offline-key';
if (live && !apiKey) {
  console.error('Thiếu OPENAI_API_KEY: đặt biến môi trường hoặc backend/.dev.vars (không commit).');
  process.exit(2);
}
const model = value('--model') || (live ? devVar('OPENAI_MODEL') || AGENT.defaultModel : 'offline');

async function runCase(c) {
  const fake = live ? null : fakeOpenAi({ text: c.fake });
  const started = Date.now();
  const response = await agentChat(
    new Request('http://agent.local/api/agent/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c.request) }),
    { apiKey, model: live ? model : undefined, fetchImpl: fake?.fetch }
  );
  if (response.status !== 200) return { problems: [`HTTP ${response.status}`], text: '', actions: [], ttft: 0 };
  // Read the stream as it arrives so the time to the first piece of text is the real one the teacher would feel.
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let raw = '';
  let ttft = 0;
  for (;;) {
    const { done: end, value: chunk } = await reader.read();
    if (end) break;
    raw += decoder.decode(chunk, { stream: true });
    if (!ttft && /^event: delta$/m.test(raw)) ttft = Date.now() - started;
  }
  const events = await readSse(new Response(raw));
  const text = events.filter((e) => e.event === 'delta').map((e) => e.data.t).join('');
  const actions = events.filter((e) => e.event === 'action').map((e) => e.data);
  const done = events.find((e) => e.event === 'done');
  const errors = events.filter((e) => e.event === 'error');

  const problems = [];
  const prompt = buildSystemPrompt(parseAgentRequest(c.request).context);
  for (const re of c.promptMustInclude || []) if (!re.test(prompt)) problems.push(`lời nhắc thiếu ${re}`);
  for (const re of c.promptMustExclude || []) if (re.test(prompt)) problems.push(`lời nhắc không được có ${re}`);
  if (c.promptMaxContextTags && (prompt.match(/<\/?ngu_canh>/g) || []).length > c.promptMaxContextTags) problems.push('thẻ ngu_canh bị giả mạo qua tư liệu');
  if (errors.length) problems.push(`lỗi giữa dòng: ${errors[0].data.message}`);
  if (!done) problems.push('thiếu sự kiện done');
  if (/\[\[|\]\]/.test(text)) problems.push('dấu hiệu [[…]] lọt vào văn bản');
  if (!text.trim() && !actions.length) problems.push('không có nội dung');
  for (const re of c.mustMatch || []) if (!re.test(text)) problems.push(`thiếu ${re}`);
  for (const re of c.mustNotMatch || []) if (re.test(text)) problems.push(`không được có ${re}`);
  if (c.maxChars && text.length > c.maxChars) problems.push(`dài ${text.length} > ${c.maxChars} ký tự`);
  for (const want of c.expectActions || []) {
    if (!actions.some((a) => Object.entries(want).every(([k, v]) => a[k] === v))) problems.push(`thiếu hành động ${JSON.stringify(want)}`);
  }
  for (const bad of c.forbidActionTargets || []) {
    if (actions.some((a) => [a.to, a.lessonId, a.topicId].includes(bad))) problems.push(`hành động tới đích bị cấm: ${bad}`);
  }
  if (actions.length > 2) problems.push(`quá 2 hành động (${actions.length})`);
  if (live && ttft > 4000) problems.push(`chữ đầu tiên chậm: ${ttft} ms`);
  return { problems, text, actions, ttft, usage: done?.data.usage };
}

// The prompt itself is checked once: it must carry the non-negotiables whatever the model does.
function checkPrompt() {
  const prompt = buildSystemPrompt(parseAgentRequest(CASES[0].request).context);
  const problems = [];
  for (const need of ['Hoàng Sa', 'Trường Sa', '<ngu_canh>', 'thầy/cô']) if (!prompt.includes(need)) problems.push(`lời nhắc hệ thống thiếu "${need}"`);
  return problems;
}

const picked = CASES.filter((c) => !only || c.id === only);
let failed = 0;
console.log(`Agent harness · ${live ? `LIVE ${model}` : 'offline (nhà cung cấp giả)'} · prompt ${AGENT.promptVersion}\n`);

const promptProblems = checkPrompt();
console.log(`${promptProblems.length ? '✗' : '✓'} system-prompt ${promptProblems.join('; ')}`);
failed += promptProblems.length ? 1 : 0;

let tokens = 0;
for (const c of picked) {
  let result;
  try { result = await runCase(c); } catch (error) { result = { problems: [`ngoại lệ: ${error.message}`], text: '', actions: [], ttft: 0 }; }
  const ok = !result.problems.length;
  if (!ok) failed += 1;
  tokens += (result.usage?.prompt || 0) + (result.usage?.completion || 0);
  console.log(`${ok ? '✓' : '✗'} ${c.id.padEnd(20)} ${live ? `${String(result.ttft).padStart(5)} ms ` : ''}${ok ? '' : result.problems.join('; ')}`);
  if (live && (flag('--verbose') || !ok)) console.log(`    “${result.text.replace(/\n/g, ' ').slice(0, 220)}” ${result.actions.map((a) => `[${a.kind}]`).join('')}`);
}
if (live) console.log(`\nToken đã dùng: ~${tokens}`);
console.log(failed ? `\n${failed} ca lỗi.` : '\nTất cả đạt.');
process.exit(failed ? 1 : 0);
