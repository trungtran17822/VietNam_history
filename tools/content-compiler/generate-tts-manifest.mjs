#!/usr/bin/env node
/**
 * Procedural POV Offline TTS Manifest Generator (`tools/content-compiler/generate-tts-manifest.mjs`).
 * Scans all `proceduralPov` scenes in `content/compiled/lessons/*.json`, checks whether pre-compressed
 * OPUS 24kbps tracks exist in `frontend/public/audio/tts/<lessonId>/<sceneId>.opus`, and outputs
 * `content/compiled/tts-manifest.json` + exact ffmpeg PowerShell compression instructions.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BITRATE_KBPS, VOICE, collectNarration, normText, sha } from './tts-texts.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lessonsDir = path.join(rootDir, 'content', 'compiled', 'lessons');
const publicAudioDir = path.join(rootDir, 'frontend', 'public', 'audio', 'tts');
const outPath = path.join(rootDir, 'content', 'compiled', 'tts-manifest.json');
const indexPath = path.join(publicAudioDir, 'index.json'); // written by generate-tts-audio.mjs: text hash of each built track
const onDisk = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : { voice: '', tracks: {} };
const builtIndex = onDisk.voice === VOICE ? onDisk : { voice: VOICE, tracks: {} }; // tracks of another voice are not offered

const files = fs
  .readdirSync(lessonsDir)
  .filter((f) => f.endsWith('.json'))
  .sort();

const entries = [];

for (const file of files) {
  const lesson = JSON.parse(fs.readFileSync(path.join(lessonsDir, file), 'utf8'));
  const pov = lesson.proceduralPov;
  if (!pov || !Array.isArray(pov.scenes)) continue;

  for (let i = 0; i < pov.scenes.length; i++) {
    const scene = pov.scenes[i];
    const sub = pov.subtitles?.find((s) => s.sceneId === scene.id) ?? pov.subtitles?.[i];
    const spokenText = normText(`${scene.timeLabel}. ${sub?.text ?? scene.title}`);
    const textSha256 = sha(spokenText);
    const relAudioPath = `audio/tts/${lesson.id}/${scene.id}.opus`;
    const fullAudioPath = path.join(publicAudioDir, lesson.id, `${scene.id}.opus`);
    const available = fs.existsSync(fullAudioPath) && builtIndex.tracks?.[`${lesson.id}/${scene.id}.opus`] === textSha256; // a stale track (text changed) is not offered

    entries.push({
      lessonId: lesson.id,
      sceneId: scene.id,
      audioPath: relAudioPath,
      available,
      durationSec: scene.durationSec,
      textSha256,
      ffmpegCommand: `ffmpeg -y -i "raw_${lesson.id}_${scene.id}.wav" -c:a libopus -b:a ${BITRATE_KBPS}k -vbr on -application voip "frontend\\public\\audio\\tts\\${lesson.id}\\${scene.id}.opus"`
    });
  }
}

// Timeline-player lines are found by the hash of their exact text (the player's scene ids differ from the POV ones).
const { quick } = await collectNarration({ bundledOnly: false }); // every compiled lesson, as the audio builder records them (--all-lessons)
const texts = {};
for (const q of quick) {
  if (builtIndex.tracks?.[q.rel] === q.sha && fs.existsSync(path.join(publicAudioDir, q.rel))) texts[q.sha.slice(0, 16)] = `audio/tts/${q.rel}`;
}

const manifest = {
  schemaVersion: '1.0.0',
  format: 'opus',
  bitrateKbps: BITRATE_KBPS,
  totalScenes: entries.length,
  availableOpusTracks: entries.filter((e) => e.available).length,
  voice: VOICE,
  fallbackEngine: 'web-speech-vi',
  compressionNote: 'Giọng kể POV dựng sẵn bằng VieNeu-TTS v3 Turbo (giọng mẫu Thanh Bình, Apache-2.0, tác giả Phạm Nguyễn Ngọc Bảo), nén OPUS 16kbps mono (voip); câu chưa có tệp tự fallback sang Web Speech vi-VN (ưu tiên giọng NamMinh nếu trình duyệt có).',
  texts,
  entries
};

fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(
  `Generated content/compiled/tts-manifest.json (${entries.length} POV scenes, ${manifest.availableOpusTracks} OPUS tracks on disk, fallback=web-speech-vi).`
);
