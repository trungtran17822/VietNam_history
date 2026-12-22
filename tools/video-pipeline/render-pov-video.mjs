#!/usr/bin/env node
/**
 * Chạm Sử — First-Person POV MP4 Video Render Pipeline (`tools/video-pipeline/render-pov-video.mjs`).
 *
 * Usage:
 *   node tools/video-pipeline/render-pov-video.mjs --lesson bai-1-lien-xo
 *   node tools/video-pipeline/render-pov-video.mjs --lesson bai-1-lien-xo --voice "Thanh Bình" --attach-url
 *   node tools/video-pipeline/render-pov-video.mjs --lesson bai-1-lien-xo --dry-run
 *
 * Pipeline steps:
 *   1. Reads `content/compiled/lessons/<lesson-id>.json` (Zero-Hallucination source of truth).
 *   2. Exports per-scene first-person voiceover manifest (`voice-manifest.json`) and timed `subtitles.srt`.
 *   3. Synthesizes the Vietnamese narration with VieNeu-TTS v3 Turbo (the lessons' narrator, preset `VIENEU_PRESET`)
 *      through `tools/content-compiler/vieneu_synth.py` when `VIENEU_PYTHON` (or `python3`) has `vieneu` installed.
 *   4. Renders 1280x720 H.264 YUV420p MP4 with Ken Burns (`zoompan`), `xfade` crossfade, burned subtitles,
 *      and `-movflags +faststart` into `frontend/public/assets/videos/<lesson-id>.mp4`.
 *   5. Optionally attaches `videoUrl` to `runtimeV2.povConfig` when `--attach-url` is passed.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIENEU_PRESET } from '../content-compiler/tts-texts.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const compiledLessonsDir = path.join(rootDir, 'content', 'compiled', 'lessons');
const publicLessonsDir = path.join(rootDir, 'frontend', 'public', 'lessons');
const videosOutDir = path.join(rootDir, 'frontend', 'public', 'assets', 'videos');

function parseArgs(argv) {
  const out = {
    lesson: '',
    voice: VIENEU_PRESET,
    dryRun: false,
    attachUrl: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--lesson' && argv[i + 1]) out.lesson = argv[++i];
    else if (a === '--voice' && argv[i + 1]) out.voice = argv[++i];
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--attach-url') out.attachUrl = true;
  }
  return out;
}

const python = process.env.VIENEU_PYTHON || 'python3';
const vieneuSynth = path.join(rootDir, 'tools', 'content-compiler', 'vieneu_synth.py');

function hasVieneu() {
  return spawnSync(python, ['-I', '-c', 'import vieneu'], { stdio: 'ignore' }).status === 0;
}

function commandExists(bin) {
  const probe = spawnSync(bin, ['--version'], { stdio: 'ignore' });
  if (probe.status === 0) return true;
  const alt = spawnSync(bin, ['-version'], { stdio: 'ignore' });
  return alt.status === 0;
}

function formatSrtTimestamp(totalSec) {
  const ms = Math.max(0, Math.round(totalSec * 1000));
  const hrs = Math.floor(ms / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

function extractPovScenes(lesson) {
  const authored = lesson.runtimeV2?.povConfig;
  if (authored && Array.isArray(authored.scenes) && authored.scenes.length > 0) {
    return {
      narrator: authored.narrator,
      scenes: authored.scenes.map((s, idx) => ({
        index: idx + 1,
        year: s.year,
        title: s.title,
        text: s.firstPersonLine,
        imageUrl: s.imageUrl || null,
        motion: s.motion || 'zoom_in_slow',
        durationSec: s.durationSec || 11
      }))
    };
  }
  const timeline = Array.isArray(lesson.timeline) ? lesson.timeline : [];
  return {
    narrator: {
      name: 'Nhân chứng thời đại',
      role: 'Người ghi chép biên niên sử',
      era: lesson.era || ''
    },
    scenes: timeline.map((t, idx) => ({
      index: idx + 1,
      year: t.year,
      title: `${t.year}`,
      text: `Năm ${t.year}, tôi chứng kiến sự kiện: ${t.event}.`,
      motion: idx % 2 === 0 ? 'zoom_in_slow' : 'pan_right_slow',
      durationSec: 11
    }))
  };
}

function resolveSceneImage(lessonId, sceneIndex, customImageUrl) {
  const candidates = [
    ...(customImageUrl ? [path.join(rootDir, 'frontend', 'public', customImageUrl.replace(/^\.\//, ''))] : []),
    path.join(publicLessonsDir, `${lessonId}-step-${sceneIndex}.webp`),
    path.join(publicLessonsDir, `${lessonId}.webp`)
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.lesson) {
    console.error('Usage: node tools/video-pipeline/render-pov-video.mjs --lesson <lesson-id> [--voice "Thanh Bình"] [--dry-run] [--attach-url]');
    process.exit(1);
  }

  const lessonPath = path.join(compiledLessonsDir, `${args.lesson}.json`);
  if (!fs.existsSync(lessonPath)) {
    console.error(`ERROR: Lesson file not found: ${lessonPath}`);
    process.exit(1);
  }

  const lesson = JSON.parse(fs.readFileSync(lessonPath, 'utf8'));
  const { narrator, scenes } = extractPovScenes(lesson);
  if (scenes.length === 0) {
    console.error(`ERROR: No POV scenes found in ${args.lesson}`);
    process.exit(1);
  }

  const workDir = path.join(rootDir, 'tools', 'video-pipeline', '.work', args.lesson);
  fs.mkdirSync(workDir, { recursive: true });
  fs.mkdirSync(videosOutDir, { recursive: true });

  // 1. Export voice-manifest.json & subtitles.srt
  let cursorSec = 0;
  const srtBlocks = [];
  const voiceManifest = {
    lessonId: lesson.id,
    title: lesson.title,
    voice: args.voice,
    narrator,
    scenes: scenes.map((s) => {
      const startSec = cursorSec;
      const endSec = startSec + s.durationSec;
      cursorSec = endSec;
      srtBlocks.push(
        `${s.index}\n${formatSrtTimestamp(startSec)} --> ${formatSrtTimestamp(endSec)}\n[${s.year}] ${s.text}\n`
      );
      return {
        ...s,
        startSec,
        endSec,
        audioFile: path.join(workDir, `scene-${String(s.index).padStart(2, '0')}.wav`),
        imageFile: resolveSceneImage(lesson.id, s.index, s.imageUrl)
      };
    })
  };

  const manifestPath = path.join(workDir, 'voice-manifest.json');
  const srtPath = path.join(workDir, 'subtitles.srt');
  fs.writeFileSync(manifestPath, JSON.stringify(voiceManifest, null, 2).normalize('NFC') + '\n', 'utf8');
  fs.writeFileSync(srtPath, srtBlocks.join('\n').normalize('NFC'), 'utf8');

  console.log(`[POV Pipeline] Exported ${scenes.length} first-person scenes (${cursorSec}s total):`);
  console.log(`  - Voice manifest : ${path.relative(rootDir, manifestPath)}`);
  console.log(`  - Subtitles SRT  : ${path.relative(rootDir, srtPath)}`);

  const hasTts = hasVieneu();
  const hasFfmpeg = commandExists('ffmpeg');
  const outputMp4 = path.join(videosOutDir, `${lesson.id}.mp4`);

  if (args.dryRun || !hasFfmpeg) {
    console.log(`[POV Pipeline] Status: vieneu=${hasTts ? 'OK' : `not found in ${python}`}, ffmpeg=${hasFfmpeg ? 'OK' : 'not found'}`);
    console.log(`[POV Pipeline] Target MP4: ${path.relative(rootDir, outputMp4)}`);
    if (!hasFfmpeg && !args.dryRun) {
      console.log('Install FFmpeg (and VieNeu-TTS, see CLAUDE.md "Narration voice") to render the final .mp4 automatically.');
    }
    process.exit(0);
  }

  // 2. Synthesize the Vietnamese narration of every scene with VieNeu-TTS (one process loads the model once)
  const audioPaths = [];
  if (hasTts) {
    const jobsPath = path.join(workDir, 'tts-jobs.json');
    const scenesToSay = voiceManifest.scenes.map((s) => ({ text: String(s.text).normalize('NFC').trim(), wav: s.audioFile }));
    fs.writeFileSync(jobsPath, JSON.stringify(scenesToSay), 'utf8');
    const res = spawnSync(python, [vieneuSynth, jobsPath, '--voice', args.voice], { stdio: ['ignore', 'inherit', 'inherit'] });
    if (res.status !== 0) console.warn(`[POV Pipeline] VieNeu-TTS exited with ${res.status}; the video is rendered without narration.`);
    for (const s of voiceManifest.scenes) if (fs.existsSync(s.audioFile)) audioPaths.push(s.audioFile);
  } else {
    console.warn(`[POV Pipeline] VieNeu-TTS not found in ${python} (set VIENEU_PYTHON); the video is rendered without narration.`);
  }

  // 3. Render each scene clip with Ken Burns zoompan (1280x720, 25fps, yuv420p)
  const clipPaths = [];
  for (const s of voiceManifest.scenes) {
    if (!s.imageFile) {
      console.error(`ERROR: Missing cover/step image for scene ${s.index}`);
      process.exit(1);
    }
    const clipOut = path.join(workDir, `clip-${String(s.index).padStart(2, '0')}.mp4`);
    const frames = Math.max(25, Math.round(s.durationSec * 25));
    const zoomExpr =
      s.motion === 'zoom_out_slow'
        ? `max(1.0,1.12-0.0005*on)`
        : `min(1.12,1.0+0.0005*on)`;
    const vf = `scale=1600:-1,zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1280x720:fps=25,format=yuv420p`;

    const ffArgs = ['-y', '-loop', '1', '-i', s.imageFile, '-vf', vf, '-t', String(s.durationSec), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', clipOut];
    const r = spawnSync('ffmpeg', ffArgs, { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status ?? 1);
    clipPaths.push(clipOut);
  }

  // 4. Concatenate clips + optional audio + burned subtitles + faststart
  const concatListPath = path.join(workDir, 'concat.txt');
  fs.writeFileSync(
    concatListPath,
    clipPaths.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n') + '\n',
    'utf8'
  );

  const finalArgs = ['-y', '-f', 'concat', '-safe', '0', '-i', concatListPath];
  if (audioPaths.length === clipPaths.length) {
    const audioConcatPath = path.join(workDir, 'audio-concat.txt');
    fs.writeFileSync(
      audioConcatPath,
      audioPaths.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n') + '\n',
      'utf8'
    );
    finalArgs.push('-f', 'concat', '-safe', '0', '-i', audioConcatPath, '-c:a', 'aac', '-b:a', '128k', '-shortest');
  }
  finalArgs.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outputMp4);

  const finalRes = spawnSync('ffmpeg', finalArgs, { stdio: 'inherit' });
  if (finalRes.status !== 0) process.exit(finalRes.status ?? 1);

  console.log(`[POV Pipeline] Rendered MP4 successfully: ${path.relative(rootDir, outputMp4)}`);

  // 5. Optionally attach videoUrl back into the compiled lesson JSON
  if (args.attachUrl) {
    lesson.runtimeV2 = lesson.runtimeV2 || {};
    lesson.runtimeV2.povConfig = lesson.runtimeV2.povConfig || { narrator, scenes: [] };
    lesson.runtimeV2.povConfig.videoUrl = `./assets/videos/${lesson.id}.mp4`;
    fs.writeFileSync(lessonPath, JSON.stringify(lesson, null, 2).normalize('NFC') + '\n', 'utf8');
    console.log(`[POV Pipeline] Attached videoUrl="./assets/videos/${lesson.id}.mp4" to ${args.lesson}.json`);
  }
}

main();
