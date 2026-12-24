#!/usr/bin/env node
/**
 * Offline narration manifest (`content/compiled/tts-manifest.json`), read by `packages/edge-ai/ttsEngine.ts`:
 * `texts` maps the first 16 hex digits of the SHA-256 of each narrated line (timeline player, quick and 40-minute
 * mode) to its recording. Only tracks built for the current voice and bitrate (`frontend/public/audio/tts/index.json`)
 * whose file is on disk are offered; a line without one stays silent in the app (there is no second voice).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BITRATE_KBPS, VIENEU_PRESET, VOICE, collectNarration } from './tts-texts.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const publicAudioDir = path.join(rootDir, 'frontend', 'public', 'audio', 'tts');
const outPath = path.join(rootDir, 'content', 'compiled', 'tts-manifest.json');
const indexPath = path.join(publicAudioDir, 'index.json'); // written by generate-tts-audio.mjs: text hash of each built track
const onDisk = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : { voice: '', tracks: {} };
// tracks of another voice or bitrate are not offered
const builtIndex = onDisk.voice === VOICE && onDisk.bitrateKbps === BITRATE_KBPS ? onDisk : { voice: VOICE, tracks: {} };

const { lines } = await collectNarration(); // every compiled lesson, as the audio builder records them
const texts = {};
let missing = 0;
for (const q of lines) {
  if (builtIndex.tracks?.[q.rel] === q.sha && fs.existsSync(path.join(publicAudioDir, q.rel))) texts[q.sha.slice(0, 16)] = `audio/tts/${q.rel}`;
  else missing++;
}

const manifest = {
  schemaVersion: '2.0.0',
  format: 'opus',
  bitrateKbps: BITRATE_KBPS,
  voice: VOICE,
  compressionNote: `Mọi lời kể của bài học (trục thời gian, chế độ nhanh và tiết học 40 phút) dựng sẵn bằng VieNeu-TTS v3 Turbo (giọng mẫu ${VIENEU_PRESET}, Apache-2.0, tác giả Phạm Nguyễn Ngọc Bảo), nén OPUS ${BITRATE_KBPS}kbps mono (voip). Đây là giọng kể duy nhất; câu chưa có bản thu thì im lặng.`,
  texts
};

fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Generated content/compiled/tts-manifest.json (${Object.keys(texts).length} recorded lines, ${missing} without a track).`);
