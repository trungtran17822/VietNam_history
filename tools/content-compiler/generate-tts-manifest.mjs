#!/usr/bin/env node
/**
 * Offline narration manifest (`content/compiled/tts-manifest.json`), read by `packages/edge-ai/ttsEngine.ts`.
 *  - `entries`: one per Procedural POV scene (40-minute wording), found by lesson + scene id; `textSha256` lets the
 *    browser check that the track says the line it is about to narrate.
 *  - `texts`: every other recorded line (Cinema POV "Nhanh", timeline quick and 40-minute), found by the first
 *    16 hex digits of the SHA-256 of its text.
 * Only tracks built for the current voice and bitrate (`frontend/public/audio/tts/index.json`) are offered.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BITRATE_KBPS, VOICE, collectNarration, povText, sha } from './tts-texts.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lessonsDir = path.join(rootDir, 'content', 'compiled', 'lessons');
const publicAudioDir = path.join(rootDir, 'frontend', 'public', 'audio', 'tts');
const outPath = path.join(rootDir, 'content', 'compiled', 'tts-manifest.json');
const indexPath = path.join(publicAudioDir, 'index.json'); // written by generate-tts-audio.mjs: text hash of each built track
const onDisk = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : { voice: '', tracks: {} };
// tracks of another voice or bitrate are not offered
const builtIndex = onDisk.voice === VOICE && onDisk.bitrateKbps === BITRATE_KBPS ? onDisk : { voice: VOICE, tracks: {} };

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
    const spokenText = povText(pov, scene, i);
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

// Every other line is found by the hash of its exact text (the timeline player's scene ids differ from the POV ones).
const { lines } = await collectNarration(); // every compiled lesson, as the audio builder records them
const texts = {};
for (const q of lines) {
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
  compressionNote: `Mọi lời kể của bài học (Cinema POV cả hai nhịp, trục thời gian chế độ nhanh và tiết học 40 phút) dựng sẵn bằng VieNeu-TTS v3 Turbo (giọng mẫu Thanh Bình, Apache-2.0, tác giả Phạm Nguyễn Ngọc Bảo), nén OPUS ${BITRATE_KBPS}kbps mono (voip); câu chưa có tệp mới dùng giọng tiếng Việt của trình duyệt.`,
  texts,
  entries
};

fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(
  `Generated content/compiled/tts-manifest.json (${entries.length} POV scenes, ${manifest.availableOpusTracks} OPUS tracks on disk, fallback=web-speech-vi).`
);
