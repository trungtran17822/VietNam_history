/**
 * Collects every line the app narrates, so the offline builder and the manifest agree on file names: the timeline
 * player's first-person lines in both its quick and its 40-minute mode (`resolveLessonPovScript(lesson, 'quick' |
 * 'class40m')`), each keyed by the SHA-256 of its exact text (`t/<hash>.opus`). `TimelinePlayer` is the only narrator
 * (the Procedural POV player and its scene recordings were removed on 2026-12-24); a line without a track stays silent.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** VieNeu-TTS v3 Turbo preset of the narrator (Northern, male, storytelling). Mirrors `NARRATOR_PRESET` in ttsEngine.ts. */
export const VIENEU_PRESET = 'Thanh Bình';
/**
 * Sampling temperature of the recordings. VieNeu samples every line afresh, and at the SDK default (0.8) the narrator
 * drifted from line to line (pitch spread 12 Hz over repeats of the same lines, speaker similarity down to 0.79). At 0.3
 * the spread is 4 Hz and the similarity at least 0.81, with the same intonation range and no babbling (2026-12-24).
 */
export const VIENEU_TEMPERATURE = 0.3;
/** Voice id written to `index.json` and the manifest; a change makes every track stale. Mirrors `NARRATOR_VOICE`. */
export const VOICE = `vieneu-v3-turbo:${VIENEU_PRESET}@t${VIENEU_TEMPERATURE}`;
export const BITRATE_KBPS = 12; // speech at 12 kbps mono OPUS (voip) stays clear; every lesson in both modes is ~60 MB
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const lessonsDir = path.join(rootDir, 'content', 'compiled', 'lessons');
export const audioDir = path.join(rootDir, 'frontend', 'public', 'audio', 'tts');
export const sha = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');
/** Same normalisation as the browser (`ttsEngine.textKey`). */
export const normText = (t) => String(t).normalize('NFC').trim();

async function loadPovScriptModule() {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root: path.join(rootDir, 'frontend'), configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true },
    resolve: { alias: { '@schemas': path.join(rootDir, 'schemas'), '@packages': path.join(rootDir, 'packages') } },
  });
  const mod = await vite.ssrLoadModule('/src/lib/pov-script.ts');
  const timeline = await vite.ssrLoadModule('/src/lib/timeline.ts');
  return { mod, timeline, close: () => vite.close() };
}

export const bundledIds = () => new Set(fs.readdirSync(path.join(rootDir, 'frontend', 'src', 'content', 'lessons')).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')));

/**
 * @param {{ only?: string, bundledOnly?: boolean }} opts `bundledOnly`: only the lessons shipped inside the app
 *   (`frontend/src/content/lessons`); the default records every compiled lesson.
 * @returns {Promise<{lines: {lessonId,text,sha,rel}[], complete: boolean}>} `complete`: every lesson's script resolved
 *   (only then may a builder delete the tracks no line uses).
 */
export async function collectNarration({ only = '', bundledOnly = false } = {}) {
  const bundled = bundledOnly ? bundledIds() : null;
  const lines = [], seen = new Set();
  const addLine = (lessonId, raw) => {
    const text = normText(raw || '');
    if (!text) return;
    const h = sha(text);
    if (seen.has(h)) return;
    seen.add(h);
    lines.push({ lessonId, text, sha: h, rel: `t/${h.slice(0, 16)}.opus` });
  };
  let complete = true;
  const script = await loadPovScriptModule(); // without it there is nothing to say: fail loudly
  for (const file of fs.readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).sort()) {
    const lesson = JSON.parse(fs.readFileSync(path.join(lessonsDir, file), 'utf8'));
    if (only && lesson.id !== only) continue;
    if (bundled && !bundled.has(lesson.id)) continue;
    const rt = lesson.runtimeV2;
    if (rt && Array.isArray(rt.sections)) {
      for (const mode of ['quick', 'class40m']) {
        try {
          const steps = script.timeline.timelineSteps(rt);
          script.mod.resolveLessonPovScript(rt, mode).scenes.forEach((sc, i) => addLine(lesson.id, sc.firstPersonLine || steps[i]?.text));
        } catch (e) { complete = false; console.warn(`  (${lesson.id}: no ${mode} timeline script: ${String(e.message).split('\n')[0]})`); }
      }
    }
  }
  await script.close();
  return { lines, complete };
}
