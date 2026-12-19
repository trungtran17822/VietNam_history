import { describe, expect, it } from 'vitest';
import { BASE_CHARS_PER_SECOND, MAX_LAG_SECONDS, pacedLength, safeCut } from './stream-pacer';

/** Reveals `text` (all of it already arrived) frame by frame, like the view does; returns the time it took in ms. */
function revealTime(text: string, frameMs = 16) {
  let shown = 0;
  let ms = 0;
  while (shown < text.length && ms < 60000) {
    shown = pacedLength(shown, text.length, frameMs, text[Math.floor(shown) - 1] ?? '');
    ms += frameMs;
  }
  return ms;
}

describe('pacedLength', () => {
  it('types at a calm, steady pace (fractional, not one character per frame)', () => {
    const next = pacedLength(0, 80, 100);
    expect(next).toBeCloseTo(BASE_CHARS_PER_SECOND * 0.1, 5);
    expect(pacedLength(0, 80, 16)).toBeLessThan(1); // 60 fps must not mean 60 characters per second
  });

  it('never passes what has arrived and never goes backwards', () => {
    expect(pacedLength(5, 8, 5000)).toBe(8);
    expect(pacedLength(8, 8, 16)).toBe(8);
    expect(pacedLength(9, 8, 16)).toBe(8);
    expect(pacedLength(3, 8, 0)).toBe(3);
  });

  it('a short answer reads like typing, not a pop-up', () => {
    const answer = 'Dạ, thầy/cô bấm vào nút Atlas ở thanh trên cùng để mở bản đồ Việt Nam ạ. '.repeat(3); // ≈ 220 chars
    const ms = revealTime(answer);
    expect(ms).toBeGreaterThan(4000);
    expect(ms).toBeLessThan(8000);
  });

  it('pauses briefly after punctuation', () => {
    const plain = pacedLength(10, 100, 100, 'a');
    expect(pacedLength(10, 100, 100, '.') - 10).toBeLessThan((plain - 10) / 3);
    expect(pacedLength(10, 100, 100, ',') - 10).toBeLessThan(plain - 10);
  });

  it('speeds up gently on a big backlog, so a long answer never trails for long', () => {
    expect(pacedLength(0, 1000, 1000)).toBeCloseTo(1000 / MAX_LAG_SECONDS, 5);
    const ms = revealTime('x'.repeat(900));
    expect(ms).toBeLessThan(13000); // ≈ 4·ln(900/180) + 180/45 ≈ 10.4 s
  });
});

describe('safeCut', () => {
  it('does not cut an emoji in half', () => {
    const text = 'Chào 😊 nhé';
    const mid = text.indexOf('😊') + 1; // between the two UTF-16 halves
    expect(safeCut(text, mid)).toBe(mid + 1);
    expect(safeCut(text, 3)).toBe(3);
  });
});
