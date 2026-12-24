// The 404 page's "did you mean" list: lessons whose id or title shares words with the path that was not found.
// UI-free and deterministic, so a mistyped or outdated lesson link still leads somewhere useful.
import { fold } from './text';

/** Path words that say nothing about which lesson was meant. */
const STOP_WORDS = new Set(['lesson', 'edit', 'preview', 'interactive', 'bai', 'hoc', 'classroom', 'html', 'index']);

const words = (value: string) =>
  fold(value)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 2);

function decode(path: string) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** Edit distance, capped: anything above `max` returns max + 1. */
function distance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const value = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    previous = row;
  }
  return previous[b.length];
}

/**
 * A query word matches a lesson word when equal, when one starts the other (3+ letters), or one typo apart (5+
 * letters: Vietnamese syllables are short and close, "dien" is one letter from "lien" and "tien").
 */
function matches(query: string, word: string) {
  if (query === word) return true;
  if (query.length >= 3 && word.length >= 3 && (word.startsWith(query) || query.startsWith(word))) return true;
  return query.length >= 5 && distance(query, word, 1) <= 1;
}

export interface LessonRef {
  id: string;
  title: string;
}

/**
 * Up to `limit` lessons that share at least half of the path's meaningful words with their id or title and come
 * close to the best match (within a third), best first; ties keep the given order. A path with no meaningful word
 * suggests nothing.
 */
export function suggestLessons<T extends LessonRef>(path: string, lessons: readonly T[], limit = 3): T[] {
  const query = [...new Set(words(decode(path)).filter((word) => !STOP_WORDS.has(word)))];
  if (query.length === 0) return [];
  const scored = lessons.map((lesson, order) => {
    const own = words(`${lesson.id} ${lesson.title}`);
    const hits = query.filter((word) => own.some((candidate) => matches(word, candidate))).length;
    return { lesson, order, score: hits / query.length };
  });
  const best = Math.max(0, ...scored.map((entry) => entry.score));
  return scored
    .filter((entry) => entry.score >= 0.5 && entry.score >= best - 1 / 3)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map((entry) => entry.lesson);
}

/** The lesson id in a `/lesson/<id>[/…]` path, if any. */
export function lessonIdOf(path: string): string | null {
  const match = /^\/lesson\/([^/?#]+)/.exec(path);
  return match ? decode(match[1]) : null;
}
