// Turns a bursty text stream into calm, readable typing (UI-free, Vitest-tested).
// The model delivers text in fast, uneven bursts; showing each burst as it lands reads like a pop-up, not a reply.
// The pacer reveals the text at a steady typing pace, pauses briefly after punctuation like a person would, and
// only speeds up gently when it trails far behind (never more than about MAX_LAG_SECONDS of reading).
// The view keeps `shown` as a float, so slow speeds work at any frame rate (no "at least one character per frame").

/** Calm typing speed, in characters per second (a 300-character answer takes about 7 s). */
export const BASE_CHARS_PER_SECOND = 45;
/** When more than this many seconds of text wait to be shown, the pace rises so the backlog clears in about this time. */
export const MAX_LAG_SECONDS = 4;
/** The "thinking" bubble stays at least this long, so the reply never pops in before the teacher sees it coming. */
export const MIN_THINKING_MS = 700;

const SENTENCE_END = new Set(['.', '!', '?', '…', '\n']);
const CLAUSE_END = new Set([',', ';', ':']);

/**
 * How much of `target` characters should be visible after `dtMs` more milliseconds (a float: floor it to slice).
 * `previous` is the last character already shown: after a sentence or clause end the next one comes a little later.
 */
export function pacedLength(shown: number, target: number, dtMs: number, previous = ''): number {
  if (shown >= target) return target;
  const backlog = target - shown;
  let speed = Math.max(BASE_CHARS_PER_SECOND, backlog / MAX_LAG_SECONDS);
  if (SENTENCE_END.has(previous)) speed *= 0.2; // ≈ 110 ms pause
  else if (CLAUSE_END.has(previous)) speed *= 0.45; // ≈ 50 ms pause
  return Math.min(target, shown + (speed * Math.max(0, dtMs)) / 1000);
}

/** Moves `index` off the middle of a surrogate pair (an emoji must never be cut in half). */
export function safeCut(text: string, index: number): number {
  if (index > 0 && index < text.length) {
    const prev = text.charCodeAt(index - 1);
    if (prev >= 0xd800 && prev <= 0xdbff) return index + 1;
  }
  return index;
}
