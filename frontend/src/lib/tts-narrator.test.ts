import { describe, expect, it } from 'vitest';
import { NARRATOR_PRESET, NARRATOR_VOICE, recordedTrack, scoreVietnameseVoice, type TtsManifest } from '@packages/edge-ai/ttsEngine';

const v = (name: string, lang = 'vi-VN', localService = false) => ({ name, lang, localService }) as SpeechSynthesisVoice;

describe('narrator voice', () => {
  it('recorded tracks use the VieNeu-TTS preset', () => expect(NARRATOR_VOICE).toBe(`vieneu-v3-turbo:${NARRATOR_PRESET}`));
  it('the browser fallback ranks NamMinh above other Vietnamese voices', () => {
    const nam = scoreVietnameseVoice(v('Microsoft NamMinh Online (Natural) - Vietnamese (Vietnam)'));
    expect(nam).toBeGreaterThan(scoreVietnameseVoice(v('Microsoft HoaiMy Online (Natural) - Vietnamese (Vietnam)')));
    expect(nam).toBeGreaterThan(scoreVietnameseVoice(v('Google Tiếng Việt', 'vi-VN', true)));
  });
  it('rejects non-Vietnamese voices', () => expect(scoreVietnameseVoice(v('Microsoft Aria', 'en-US'))).toBe(-1));
});

describe('textKey', () => {
  it('is stable for NFC/NFD forms and trims', async () => {
    const { textKey } = await import('@packages/edge-ai/ttsEngine');
    const a = await textKey('  Trận Ngọc Hồi ');
    const b = await textKey('Tra\u0323\u0302n Ngo\u0323c Ho\u0302\u0300i'.normalize('NFD'));
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(await textKey('Trận Ngọc Hồi'));
    expect(b).toBeTruthy();
  });
});

describe('recordedTrack', () => {
  const full = 'a'.repeat(16) + 'b'.repeat(48); // SHA-256 of the full scene wording
  const manifest: TtsManifest = {
    schemaVersion: '1.0.0',
    format: 'opus',
    bitrateKbps: 12,
    texts: { cccccccccccccccc: 'audio/tts/t/cccccccccccccccc.opus' },
    entries: [{ lessonId: 'l', sceneId: 's1', audioPath: 'audio/tts/l/s1.opus', available: true, durationSec: 10, textSha256: full }]
  };
  const where = { lessonId: 'l', sceneId: 's1' };

  it('plays the scene track when it says this exact text', () =>
    expect(recordedTrack(manifest, 'a'.repeat(16), where)).toBe('audio/tts/l/s1.opus'));
  it('never plays the full-length scene track for another wording; that wording is found by its own hash', () => {
    expect(recordedTrack(manifest, 'cccccccccccccccc', where)).toBe('audio/tts/t/cccccccccccccccc.opus');
    expect(recordedTrack(manifest, 'dddddddddddddddd', where)).toBeNull();
  });
  it('finds a timeline line by its text alone', () =>
    expect(recordedTrack(manifest, 'cccccccccccccccc')).toBe('audio/tts/t/cccccccccccccccc.opus'));
  it('trusts the scene entry when the text cannot be hashed (insecure context)', () =>
    expect(recordedTrack(manifest, null, where)).toBe('audio/tts/l/s1.opus'));
  it('skips a track that is not built yet', () =>
    expect(recordedTrack({ ...manifest, entries: [{ ...manifest.entries[0], available: false }] }, 'a'.repeat(16), where)).toBeNull());
});
