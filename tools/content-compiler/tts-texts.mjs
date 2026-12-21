/**
 * Collects every line the app narrates, so the offline builder and the manifest agree on file names.
 *  - `pov`: Procedural POV scenes of each compiled lesson (spoken as "<timeLabel>. <subtitle>"), keyed by lesson + scene id.
 *  - `quick`: the first-person lines of the timeline player in its quick mode (`resolveLessonPovScript(lesson, 'quick')`),
 *    keyed by the SHA-256 of the exact text (the player's scene ids do not match the POV ones).
 * The 40-minute mode is NOT pre-recorded (hours of audio per lesson); it uses the browser voice fallback.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** VieNeu-TTS v3 Turbo preset of the narrator (Northern, male, storytelling). Mirrors `NARRATOR_PRESET` in ttsEngine.ts. */
export const VIENEU_PRESET = 'Thanh Bình';
/** Voice id written to `index.json` and the manifest; a change makes every track stale. */
export const VOICE = `vieneu-v3-turbo:${VIENEU_PRESET}`;
export const BITRATE_KBPS = 16; // speech at 16 kbps mono OPUS (voip) is clear and keeps `dist/` under its ceiling
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const lessonsDir = path.join(rootDir, 'content', 'compiled', 'lessons');
export const audioDir = path.join(rootDir, 'frontend', 'public', 'audio', 'tts');
export const sha = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');
/** Same normalisation as the browser (`ttsEngine.textKey`). */
export const normText = (t) => String(t).normalize('NFC').trim();

export function povText(pov, scene, i) {
  const sub = pov.subtitles?.find((s) => s.sceneId === scene.id) ?? pov.subtitles?.[i];
  return normText(`${scene.timeLabel}. ${sub?.text ?? scene.title}`);
}

async function loadPovScriptModule() {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root: path.join(rootDir, 'frontend'), configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true },
    resolve: { alias: { '@schemas': path.join(rootDir, 'schemas'), '@packages': path.join(rootDir, 'packages') } },
  });
  const mod = await vite.ssrLoadModule('/src/lib/pov-script.ts');
  return { mod, close: () => vite.close() };
}

/** @returns {Promise<{povs: {lessonId,sceneId,text,sha,rel}[], quick: {lessonId,text,sha,rel}[]}>} */
export const bundledIds = () => new Set(fs.readdirSync(path.join(rootDir, 'frontend', 'src', 'content', 'lessons')).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')));

/**
 * `bundledOnly` (default): only the lessons shipped inside the app (`frontend/src/content/lessons`). Recording all 31
 * compiled lessons is ~34 MB at 24 kbps and would break the 35 MB `dist/` ceiling (scripts/bundle-budget.mjs).
 */
export async function collectNarration({ only = '', bundledOnly = true } = {}) {
  const bundled = bundledOnly ? bundledIds() : null;
  const povs = [], quick = [], seen = new Set();
  let script = null;
  try { script = await loadPovScriptModule(); } catch (e) { console.warn(`  (timeline lines skipped: ${String(e.message).split('\n')[0]})`); }
  for (const file of fs.readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).sort()) {
    const lesson = JSON.parse(fs.readFileSync(path.join(lessonsDir, file), 'utf8'));
    if (only && lesson.id !== only) continue;
    if (bundled && !bundled.has(lesson.id)) continue;
    const pov = lesson.proceduralPov;
    if (pov && Array.isArray(pov.scenes)) {
      pov.scenes.forEach((scene, i) => {
        const text = povText(pov, scene, i);
        povs.push({ lessonId: lesson.id, sceneId: scene.id, text, sha: sha(text), rel: `${lesson.id}/${scene.id}.opus` });
      });
    }
    const rt = lesson.runtimeV2;
    if (script && rt && Array.isArray(rt.sections)) {
      try {
        for (const sc of script.mod.resolveLessonPovScript(rt, 'quick').scenes) {
          const text = normText(sc.firstPersonLine || '');
          if (!text) continue;
          const h = sha(text);
          if (seen.has(h)) continue;
          seen.add(h);
          quick.push({ lessonId: lesson.id, text, sha: h, rel: `t/${h.slice(0, 16)}.opus` });
        }
      } catch (e) { console.warn(`  (${lesson.id}: no timeline script: ${String(e.message).split('\n')[0]})`); }
    }
  }
  await script?.close();
  return { povs, quick };
}
