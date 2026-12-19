// Smooths a bursty text stream into an even, readable typing speed (UI-free, Vitest-tested).
// The network delivers text in uneven bursts; showing each burst as it lands looks jumpy. The pacer reveals the
// text at a steady pace, speeds up when it falls behind, and never lags more than about two seconds.

export const BASE_CHARS_PER_SECOND = 70;
export const CATCH_UP_AFTER_CHARS = 90;

/** How many characters of `target` should be visible after `dtMs` more milliseconds. */
export function pacedLength(shown: number, target: number, dtMs: number, finished = false): number {
  if (shown >= target) return target;
  const backlog = target - shown;
  let speed = BASE_CHARS_PER_SECOND;
  if (backlog > CATCH_UP_AFTER_CHARS) speed += (backlog - CATCH_UP_AFTER_CHARS) * 3; // ~2 s to clear any backlog
  if (finished) speed = Math.max(speed, 250 + backlog / 0.7); // the stream ended: do not keep the reader waiting
  const step = Math.max(1, Math.round((speed * Math.max(0, dtMs)) / 1000));
  return Math.min(target, shown + step);
}

/** Moves `index` off the middle of a surrogate pair (an emoji must never be cut in half). */
export function safeCut(text: string, index: number): number {
  if (index > 0 && index < text.length) {
    const prev = text.charCodeAt(index - 1);
    if (prev >= 0xd800 && prev <= 0xdbff) return index + 1;
  }
  return index;
}
