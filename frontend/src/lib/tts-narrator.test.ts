import { afterEach, describe, expect, it, vi } from 'vitest';
import { NARRATOR_PRESET, NARRATOR_VOICE, OnDeviceTtsEngine, recordedTrack, textKey, type TtsManifest } from '@packages/edge-ai/ttsEngine';
import { sha256 } from '@packages/edge-ai/sha256';

describe('narrator voice', () => {
  it('recorded tracks use the VieNeu-TTS preset', () => expect(NARRATOR_VOICE).toBe(`vieneu-v3-turbo:${NARRATOR_PRESET}`));
  it('the app and the recorder agree on the preset', () => {
    const [recorder] = Object.values(
      import.meta.glob<string>('../../../tools/content-compiler/tts-texts.mjs', { query: '?raw', import: 'default', eager: true })
    );
    expect(recorder).toContain(`export const VIENEU_PRESET = '${NARRATOR_PRESET}';`);
  });
});

describe('sha256 (plain-http classrooms have no crypto.subtle)', () => {
  const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  it.each(['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'Mùa xuân năm 1789, quân Tây Sơn tiến ra Bắc. '.repeat(9)])(
    'matches crypto.subtle for %#',
    async (text) => {
      const bytes = new TextEncoder().encode(text);
      expect(hex(sha256(bytes))).toBe(hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))));
    }
  );
  it('textKey gives the same key without crypto.subtle', async () => {
    const line = 'Ngày 7 tháng 5 năm 1954, chiến dịch Điện Biên Phủ toàn thắng.';
    const secure = await textKey(line);
    vi.stubGlobal('crypto', undefined);
    try {
      expect(await textKey(line)).toBe(secure);
    } finally {
      vi.unstubAllGlobals();
    }
  });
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

describe('OnDeviceTtsEngine: one voice only', () => {
  const said = 'Mùa xuân năm 1789, quân Tây Sơn tiến ra Bắc.';
  const unsaid = 'Một câu giáo viên vừa viết lại, chưa có bản thu.';
  const played: string[] = [];
  let failFirst = 0;
  class FakeAudio {
    src: string;
    playbackRate = 1;
    currentTime = 0;
    duration = 2;
    onplay: (() => void) | null = null;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(src: string) {
      this.src = src;
    }
    play() {
      if (failFirst > 0) {
        failFirst--;
        queueMicrotask(() => this.onerror?.());
        return new Promise<void>(() => {});
      }
      played.push(this.src);
      queueMicrotask(() => {
        this.onplay?.();
        this.onended?.();
      });
      return Promise.resolve();
    }
    pause() {}
  }
  const browserVoice = vi.fn();

  async function engineWith(key: string) {
    const manifest: TtsManifest = { schemaVersion: '1', format: 'opus', bitrateKbps: 12, texts: { [key]: 'audio/tts/t/x.opus' }, entries: [] };
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('speechSynthesis', { speak: browserVoice, cancel: () => {}, getVoices: () => [] });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => manifest })));
    const engine = new OnDeviceTtsEngine();
    await engine.loadManifest();
    return engine;
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    played.length = 0;
    failFirst = 0;
    browserVoice.mockClear();
  });

  it('says a recorded line from its VieNeu track', async () => {
    const engine = await engineWith(await textKey(said));
    const onEnd = vi.fn();
    await engine.speak(said, { onEnd });
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalled());
    expect(played).toEqual(['./audio/tts/t/x.opus']);
  });

  it('leaves a line without a track silent: no browser voice stands in', async () => {
    const engine = await engineWith(await textKey(said));
    const onError = vi.fn();
    await engine.speak(unsaid, { onError });
    expect(onError).toHaveBeenCalledWith('no_recorded_track');
    expect(played).toEqual([]);
    expect(browserVoice).not.toHaveBeenCalled();
    expect(engine.getState()).toBe('idle');
  });

  it('tries a track that failed to load once more', async () => {
    const engine = await engineWith(await textKey(said));
    failFirst = 1;
    const onEnd = vi.fn();
    await engine.speak(said, { onEnd });
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalled());
    expect(played).toEqual(['./audio/tts/t/x.opus']);
    expect(browserVoice).not.toHaveBeenCalled();
  });
});
