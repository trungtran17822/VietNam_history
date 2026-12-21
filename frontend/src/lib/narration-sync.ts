/**
 * Keeps a scene on screen until its narration is finished.
 *
 * A scene has a minimum on-screen time (`minMs`, already divided by the playback rate). When the voice is on, the
 * scene also waits for the narrator to finish the line, so the player never moves to the next passage mid-sentence.
 * `capMs` is a safety net for a voice that never reports its end (some browser voices stop silently): past it the
 * scene moves on anyway.
 */
export type VoiceStatus = 'off' | 'pending' | 'done';

export type SceneClockInput = {
  elapsedMs: number;
  minMs: number;
  voice: VoiceStatus;
  /** 0..1 position in the narration track when known (pre-recorded audio), else null (browser voice). */
  voiceProgress: number | null;
};

export type SceneClock = { pct: number; done: boolean };

/** Longest wait for a narration past the scene's own time before the scene moves on regardless. */
export function narrationCapMs(minMs: number): number {
  return Math.max(minMs * 2.5, minMs + 20_000);
}

export function sceneClock({ elapsedMs, minMs, voice, voiceProgress }: SceneClockInput): SceneClock {
  const min = Math.max(1, minMs);
  const timePct = Math.min(100, (Math.max(0, elapsedMs) / min) * 100);
  if (voice !== 'pending') return { pct: timePct, done: elapsedMs >= min };
  if (elapsedMs >= narrationCapMs(min)) return { pct: 100, done: true };
  // The bar follows whichever is further behind; it never reaches the end before the narrator does.
  const voicePct = voiceProgress == null ? 99 : Math.min(99, Math.max(0, voiceProgress) * 100);
  return { pct: Math.min(timePct, voicePct), done: false };
}
