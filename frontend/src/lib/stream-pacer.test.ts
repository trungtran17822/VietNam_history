import { describe, expect, it } from 'vitest';
import { BASE_CHARS_PER_SECOND, pacedLength, safeCut } from './stream-pacer';

describe('pacedLength', () => {
  it('reveals at a steady pace when the stream is ahead', () => {
    const next = pacedLength(0, 80, 100); // a small backlog: plain pace, 100 ms
    expect(next).toBe(Math.round(BASE_CHARS_PER_SECOND * 0.1));
  });

  it('never passes what has arrived and never goes backwards', () => {
    expect(pacedLength(5, 8, 5000)).toBe(8);
    expect(pacedLength(8, 8, 16)).toBe(8);
    expect(pacedLength(9, 8, 16)).toBe(8);
  });

  it('speeds up on a big backlog and clears it in about two seconds', () => {
    let shown = 0;
    let ms = 0;
    while (shown < 600 && ms < 10000) {
      shown = pacedLength(shown, 600, 16);
      ms += 16;
    }
    expect(ms).toBeLessThan(2600);
  });

  it('hurries once the stream has ended', () => {
    let shown = 0;
    let ms = 0;
    while (shown < 300 && ms < 10000) {
      shown = pacedLength(shown, 300, 16, true);
      ms += 16;
    }
    expect(ms).toBeLessThan(1200);
  });

  it('always makes progress, even for a tiny time step', () => {
    expect(pacedLength(0, 10, 1)).toBe(1);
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
