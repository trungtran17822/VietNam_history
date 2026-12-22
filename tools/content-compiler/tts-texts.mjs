/**
 * Collects every line the app narrates, so the offline builder and the manifest agree on file names.
 *  - `povs`: Procedural POV scenes of each compiled lesson in the full (40-minute) wording ("<timeLabel>. <subtitle>"),
 *    keyed by lesson + scene id (`<lessonId>/<sceneId>.opus`).
 *  - `lines`: every other line, keyed by the SHA-256 of its exact text (`t/<hash>.opus`): the Cinema POV "Nhanh" wording
 *    ("<timeLabel>. <quickSummaryNarration>"), and the timeline player's first-person lines in both its quick and its
 *    40-minute mode (`resolveLessonPovScript(lesson, 'quick' | 'class40m')`).
 * Everything the lessons say is recorded; the browser voice is only a fallback for a track that is missing or stale.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** VieNeu-TTS v3 Turbo preset of the narrator (Northern, male, storytelling). Mirrors `NARRATOR_PRESET` in ttsEngine.ts. */
export const VIENEU_PRESET = 'Thanh Bình';
/** Voice id written to `index.json` and the manifest; a change makes every track stale. */
export const VOICE = `vieneu-v3-turbo:${VIENEU_PRESET}`;
export const BITRATE_KBPS = 12; // speech at 12 kbps mono OPUS (voip) stays clear; every lesson in both modes is ~60 MB
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const lessonsDir = path.join(rootDir, 'content', 'compiled', 'lessons');
export const audioDir = path.join(rootDir, 'frontend', 'public', 'audio', 'tts');
export const sha = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');
/** Same normalisation as the browser (`ttsEngine.textKey`). */
export const normText = (t) => String(t).normalize('NFC').trim();

const subtitleOf = (pov, scene, i) => pov.subtitles?.find((s) => s.sceneId === scene.id) ?? pov.subtitles?.[i];

/** What `ProceduralPovPlayer` says in its 40-minute mode (the default). */
export function povText(pov, scene, i) {
  return normText(`${scene.timeLabel}. ${subtitleOf(pov, scene, i)?.text || scene.title || ''}`);
}

/** What `ProceduralPovPlayer` says in its "Nhanh" mode. */
export function povQuickText(pov, scene, i) {
  return normText(`${scene.timeLabel}. ${scene.quickSummaryNarration || subtitleOf(pov, scene, i)?.text || scene.title || ''}`);
}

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
 * @returns {Promise<{povs: {lessonId,sceneId,text,sha,rel}[], lines: {lessonId,text,sha,rel}[]}>}
 */
export async function collectNarration({ only = '', bundledOnly = false } = {}) {
  const bundled = bundledOnly ? bundledIds() : null;
  const povs = [], lines = [], seen = new Set();
  const addLine = (lessonId, raw) => {
    const text = normText(raw || '');
    if (!text) return;
    const h = sha(text);
    if (seen.has(h)) return;
    seen.add(h);
    lines.push({ lessonId, text, sha: h, rel: `t/${h.slice(0, 16)}.opus` });
  };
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
        seen.add(sha(text)); // found by lesson + scene id: no second copy under t/
        povs.push({ lessonId: lesson.id, sceneId: scene.id, text, sha: sha(text), rel: `${lesson.id}/${scene.id}.opus` });
      });
      pov.scenes.forEach((scene, i) => addLine(lesson.id, povQuickText(pov, scene, i)));
    }
    const rt = lesson.runtimeV2;
    if (script && rt && Array.isArray(rt.sections)) {
      for (const mode of ['quick', 'class40m']) {
        try {
          const steps = script.timeline.timelineSteps(rt);
          script.mod.resolveLessonPovScript(rt, mode).scenes.forEach((sc, i) => addLine(lesson.id, sc.firstPersonLine || steps[i]?.text));
        } catch (e) { console.warn(`  (${lesson.id}: no ${mode} timeline script: ${String(e.message).split('\n')[0]})`); }
      }
    }
  }
  await script?.close();
  return { povs, lines };
}
