#!/usr/bin/env node
/**
 * Procedural POV Offline TTS Manifest Generator (`tools/content-compiler/generate-tts-manifest.mjs`).
 * Scans all `proceduralPov` scenes in `content/compiled/lessons/*.json`, checks whether pre-compressed
 * OPUS 24kbps tracks exist in `frontend/public/audio/tts/<lessonId>/<sceneId>.opus`, and outputs
 * `content/compiled/tts-manifest.json` + exact ffmpeg PowerShell compression instructions.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lessonsDir = path.join(rootDir, 'content', 'compiled', 'lessons');
const publicAudioDir = path.join(rootDir, 'frontend', 'public', 'audio', 'tts');
const outPath = path.join(rootDir, 'content', 'compiled', 'tts-manifest.json');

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
    const spokenText = `${scene.timeLabel}. ${sub?.text ?? scene.title}`.normalize('NFC');
    const textSha256 = crypto.createHash('sha256').update(spokenText, 'utf8').digest('hex');
    const relAudioPath = `audio/tts/${lesson.id}/${scene.id}.opus`;
    const fullAudioPath = path.join(publicAudioDir, lesson.id, `${scene.id}.opus`);
    const available = fs.existsSync(fullAudioPath);

    entries.push({
      lessonId: lesson.id,
      sceneId: scene.id,
      audioPath: relAudioPath,
      available,
      durationSec: scene.durationSec,
      textSha256,
      ffmpegCommand: `ffmpeg -y -i "raw_${lesson.id}_${scene.id}.wav" -c:a libopus -b:a 24k -vbr on -application voip "frontend\\public\\audio\\tts\\${lesson.id}\\${scene.id}.opus"`
    });
  }
}

const manifest = {
  schemaVersion: '1.0.0',
  format: 'opus',
  bitrateKbps: 24,
  totalScenes: entries.length,
  availableOpusTracks: entries.filter((e) => e.available).length,
  fallbackEngine: 'web-speech-vi',
  compressionNote: 'Nén audio giọng đọc sang OPUS 24kbps (mono, voip) để giảm dung lượng ~180 KB/phút; trình duyệt tự fallback sang Web Speech vi-VN nếu tệp chưa có.',
  entries
};

fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(
  `Generated content/compiled/tts-manifest.json (${entries.length} POV scenes, ${manifest.availableOpusTracks} OPUS tracks on disk, fallback=web-speech-vi).`
);
