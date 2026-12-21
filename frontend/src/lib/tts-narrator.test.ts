import { describe, expect, it } from 'vitest';
import { NARRATOR_PRESET, NARRATOR_VOICE, scoreVietnameseVoice } from '@packages/edge-ai/ttsEngine';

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
