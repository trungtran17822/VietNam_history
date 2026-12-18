#!/usr/bin/env node
/**
 * Offline narration builder: synthesises every Procedural POV scene and every quick-mode timeline line with the Edge TTS voice
 * `vi-VN-NamMinhNeural` (male, Vietnamese) and compresses it to OPUS 16 kbps mono (voip) into
 * `frontend/public/audio/tts/<lessonId>/<sceneId>.opus`. The browser plays these files first (Tier 1 of
 * `packages/edge-ai/ttsEngine.ts`), so students need no network voice service and the edge cost stays ~$0.
 *
 * Needs: `pip install edge-tts` (or EDGE_TTS_BIN=/path/to/edge-tts) and `ffmpeg` on PATH.
 *   node tools/content-compiler/generate-tts-audio.mjs [--force] [--all-lessons] [--lesson <id>] [--concurrency 4]
 * A track is rebuilt only when its text hash changed (hashes live in `frontend/public/audio/tts/index.json`).
 * Afterwards run `node tools/content-compiler/generate-tts-manifest.mjs` (it marks the tracks `available`).
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
import { BITRATE_KBPS, VOICE, audioDir, collectNarration } from './tts-texts.mjs';
export { VOICE };

const indexPath = path.join(audioDir, 'index.json');

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const force = flag('force');
const only = opt('lesson', '');
const kind = opt('kind', 'all'); // pov | quick | all: two runs can share one index (it is merged on save)
const concurrency = Math.max(1, Math.min(8, Number(opt('concurrency', '4'))));
const edgeBin = process.env.EDGE_TTS_BIN || 'edge-tts';

async function synth(text, outFile) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));
  const mp3 = path.join(tmp, 'in.mp3'), txt = path.join(tmp, 'in.txt');
  try {
    fs.writeFileSync(txt, text, 'utf8');
    let lastErr;
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        await run(edgeBin, ['--voice', VOICE, '--file', txt, '--write-media', mp3], { timeout: 90_000 });
        if (fs.statSync(mp3).size > 500) break;
        throw new Error('empty audio');
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 1500 * attempt));
        if (attempt === 5) throw lastErr;
      }
    }
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp3, '-ac', '1', '-c:a', 'libopus', '-b:a', `${BITRATE_KBPS}k`, '-vbr', 'on', '-application', 'voip', outFile]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const readIndex = () => (fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : { voice: VOICE, tracks: {} });
const index = readIndex();
if (index.voice !== VOICE) { index.voice = VOICE; index.tracks = {}; } // another voice: everything is stale
const mine = {}; // tracks this run built
function save() {
  const disk = readIndex(); // another run may have added tracks meanwhile
  const tracks = { ...(disk.voice === VOICE ? disk.tracks : {}), ...mine };
  fs.mkdirSync(audioDir, { recursive: true });
  fs.writeFileSync(indexPath, JSON.stringify({ voice: VOICE, tracks: Object.fromEntries(Object.entries(tracks).sort()) }, null, 1) + '\n');
}

const { povs, quick } = await collectNarration({ only, bundledOnly: !flag('all-lessons') });
const jobs = [];
for (const t of [...(kind === 'quick' ? [] : povs), ...(kind === 'pov' ? [] : quick)]) {
  const out = path.join(audioDir, t.rel);
  if (!force && index.tracks[t.rel] === t.sha && fs.existsSync(out)) continue;
  jobs.push({ text: t.text, rel: t.rel, out, sha: t.sha });
}

console.log(`NamMinh narration: ${jobs.length} track(s) to build (voice ${VOICE}, concurrency ${concurrency}).`);
let done = 0, failed = 0;
async function worker() {
  while (jobs.length) {
    const j = jobs.shift();
    try {
      await synth(j.text, j.out);
      mine[j.rel] = j.sha;
      done++;
    } catch (e) {
      failed++;
      console.error(`  FAILED ${j.rel}: ${String(e.message || e).split('\n')[0]}`);
    }
    if ((done + failed) % 10 === 0) { save(); console.log(`  ${done + failed} done`); }
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
save();
console.log(`Built ${done}, failed ${failed}.`);
process.exit(failed ? 1 : 0);
