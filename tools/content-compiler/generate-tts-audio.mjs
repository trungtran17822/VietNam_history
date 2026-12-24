#!/usr/bin/env node
/**
 * Offline narration builder: synthesises every line the lessons narrate (see `tts-texts.mjs`: the timeline player's
 * lines in quick and 40-minute mode) with VieNeu-TTS v3 Turbo (preset voice `VIENEU_PRESET`, `VIENEU_TEMPERATURE`) and
 * compresses it to OPUS `BITRATE_KBPS` mono (voip) into `frontend/public/audio/tts/t/<hash>.opus`, found by the hash of
 * its text. These recordings are the app's only narrator voice (`packages/edge-ai/ttsEngine.ts`).
 *
 * Needs: `pip install vieneu` in a Python environment (VIENEU_PYTHON=/path/to/python, default `python3`) and `ffmpeg`.
 *   node tools/content-compiler/generate-tts-audio.mjs [--force] [--bundled-only] [--lesson <id>] [--procs 2]
 *        [--precision fp32|int8]
 * A track is rebuilt only when its text, the voice or the bitrate changed (`frontend/public/audio/tts/index.json`).
 * A full run (no `--lesson`, no `--bundled-only`) also deletes the tracks no line says any more, so a rewritten lesson
 * leaves no orphan recordings behind. Afterwards run `node tools/content-compiler/generate-tts-manifest.mjs`.
 */
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { BITRATE_KBPS, VIENEU_PRESET, VIENEU_TEMPERATURE, VOICE, audioDir, collectNarration } from './tts-texts.mjs';
export { VOICE };

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.join(audioDir, 'index.json');

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const force = flag('force');
const only = opt('lesson', '');
const procs = Math.max(1, Math.min(4, Number(opt('procs', '2'))));
const precision = opt('precision', 'fp32');
const python = process.env.VIENEU_PYTHON || 'python3';

const readIndex = () => (fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : { voice: VOICE, bitrateKbps: BITRATE_KBPS, tracks: {} });
const current = (ix) => ix.voice === VOICE && ix.bitrateKbps === BITRATE_KBPS;
const index = readIndex();
if (!current(index)) index.tracks = {}; // another voice or bitrate: every track is stale
const mine = {}; // tracks this run built
function save() {
  const disk = readIndex(); // another run may have added tracks meanwhile
  const tracks = { ...(current(disk) ? disk.tracks : {}), ...mine };
  fs.mkdirSync(audioDir, { recursive: true });
  fs.writeFileSync(indexPath, JSON.stringify({ voice: VOICE, bitrateKbps: BITRATE_KBPS, tracks: Object.fromEntries(Object.entries(tracks).sort()) }, null, 1) + '\n');
}

const { lines, complete } = await collectNarration({ only, bundledOnly: flag('bundled-only') });

// Full run: delete the recordings no line says any more (a rewritten line, a removed lesson). Never on a partial run, and
// never when a lesson's script failed to resolve (its lines would look unused).
if (!only && !flag('bundled-only') && complete && lines.length) {
  const keep = new Set(lines.map((l) => l.rel));
  const opus = fs.existsSync(audioDir) ? fs.readdirSync(audioDir, { recursive: true }).filter((f) => f.endsWith('.opus')) : [];
  let pruned = 0;
  for (const rel of opus) {
    const posix = rel.split(path.sep).join('/');
    if (!keep.has(posix)) { fs.rmSync(path.join(audioDir, rel)); pruned++; }
  }
  for (const rel of Object.keys(index.tracks)) if (!keep.has(rel)) delete index.tracks[rel];
  for (const dir of fs.existsSync(audioDir) ? fs.readdirSync(audioDir, { withFileTypes: true }) : []) {
    const abs = path.join(audioDir, dir.name);
    if (dir.isDirectory() && fs.readdirSync(abs).length === 0) fs.rmdirSync(abs);
  }
  fs.writeFileSync(indexPath, JSON.stringify({ voice: VOICE, bitrateKbps: BITRATE_KBPS, tracks: Object.fromEntries(Object.entries(index.tracks).sort()) }, null, 1) + '\n');
  if (pruned) console.log(`Deleted ${pruned} recording(s) no line says any more.`);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vieneu-'));
const jobs = [];
for (const t of lines) {
  const out = path.join(audioDir, t.rel);
  if (!force && index.tracks[t.rel] === t.sha && fs.existsSync(out)) continue;
  jobs.push({ text: t.text, rel: t.rel, out, sha: t.sha, wav: path.join(tmp, `${jobs.length}.wav`) });
}
console.log(`VieNeu-TTS narration: ${jobs.length} track(s) to build (voice ${VIENEU_PRESET}, temperature ${VIENEU_TEMPERATURE}, ${procs} process(es), ${precision}).`);
if (!jobs.length) { fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0); }

const jobsFile = path.join(tmp, 'jobs.json');
fs.writeFileSync(jobsFile, JSON.stringify(jobs.map(({ text, wav }) => ({ text, wav }))));

let done = 0, failed = 0;
const startedAt = Date.now();
async function compress(j) {
  try {
    fs.mkdirSync(path.dirname(j.out), { recursive: true });
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', j.wav, '-ac', '1', '-ar', '48000', '-af', 'apad=pad_dur=0.25', '-c:a', 'libopus', '-b:a', `${BITRATE_KBPS}k`, '-vbr', 'on', '-application', 'voip', j.out]);
    mine[j.rel] = j.sha;
    done++;
  } catch (e) {
    failed++;
    console.error(`  FAILED ${j.rel}: ffmpeg ${String(e.message || e).split('\n')[0]}`);
  } finally {
    fs.rmSync(j.wav, { force: true });
  }
  const n = done + failed;
  if (n % 10 === 0 || n === jobs.length) {
    save();
    const per = (Date.now() - startedAt) / 1000 / n;
    console.log(`  ${n}/${jobs.length} (${Math.round(per * (jobs.length - n) / 60)} min left)`);
  }
}

const threads = String(Math.max(1, Math.floor(os.cpus().length / procs)));
const pending = [];
await Promise.all(
  Array.from({ length: procs }, (_, k) =>
    new Promise((resolve, reject) => {
      const child = spawn(python, [path.join(here, 'vieneu_synth.py'), jobsFile, '--voice', VIENEU_PRESET, '--temperature', String(VIENEU_TEMPERATURE), '--precision', precision, '--shard', `${k}/${procs}`], {
        stdio: ['ignore', 'pipe', 'inherit'],
        env: { ...process.env, OMP_NUM_THREADS: threads, PYTHONIOENCODING: 'utf-8' }
      });
      readline.createInterface({ input: child.stdout }).on('line', (l) => {
        let msg;
        try { msg = JSON.parse(l); } catch { return; } // the SDK's own log lines
        const j = jobs[msg.i];
        if (!j) return;
        if (msg.ok) pending.push(compress(j));
        else { failed++; console.error(`  FAILED ${j.rel}: ${msg.error}`); }
      });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`vieneu_synth.py exited with ${code}`))));
    })
  )
).catch((e) => { console.error(String(e.message || e)); failed++; });
await Promise.all(pending);
save();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Built ${done}, failed ${failed}.`);
process.exit(failed ? 1 : 0);
