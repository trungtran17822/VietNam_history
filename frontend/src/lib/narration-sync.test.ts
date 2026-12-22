import { describe, expect, it } from 'vitest';
import { narrationCapMs, sceneClock } from './narration-sync';

describe('sceneClock', () => {
  it('moves on after the scene time when the voice is off', () => {
    expect(sceneClock({ elapsedMs: 4_000, minMs: 10_000, voice: 'off', voiceProgress: null })).toEqual({ pct: 40, done: false });
    expect(sceneClock({ elapsedMs: 10_000, minMs: 10_000, voice: 'off', voiceProgress: null }).done).toBe(true);
  });

  it('waits for a narration that is longer than the scene time', () => {
    const c = sceneClock({ elapsedMs: 12_000, minMs: 10_000, voice: 'pending', voiceProgress: 0.8 });
    expect(c.done).toBe(false);
    expect(c.pct).toBeCloseTo(80);
  });

  it('holds the bar below the end while a browser voice (no progress) is still speaking', () => {
    const c = sceneClock({ elapsedMs: 15_000, minMs: 10_000, voice: 'pending', voiceProgress: null });
    expect(c).toEqual({ pct: 99, done: false });
  });

  it('keeps the minimum scene time when the narration ends early', () => {
    expect(sceneClock({ elapsedMs: 6_000, minMs: 10_000, voice: 'done', voiceProgress: 1 })).toEqual({ pct: 60, done: false });
    expect(sceneClock({ elapsedMs: 10_000, minMs: 10_000, voice: 'done', voiceProgress: 1 }).done).toBe(true);
  });

  it('gives up on a voice that never reports its end', () => {
    const cap = narrationCapMs(10_000);
    expect(cap).toBe(30_000);
    expect(sceneClock({ elapsedMs: cap - 1, minMs: 10_000, voice: 'pending', voiceProgress: null }).done).toBe(false);
    expect(sceneClock({ elapsedMs: cap, minMs: 10_000, voice: 'pending', voiceProgress: null })).toEqual({ pct: 100, done: true });
  });
});
