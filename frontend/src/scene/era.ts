// Which set of props and units a lesson's sand table uses. Pure: no three.js, no DOM.
import type { Scene } from '../lib/lesson-schema';

export type EraKit = 'premodern' | 'ww2' | 'indochina' | 'vietnam';
export type EraLesson = { year?: string | undefined; era?: string | undefined; simulation?: { scene?: Pick<Scene, 'kit'> | undefined } | undefined };

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50 };

/** "XVIII" -> 18 (centuries only need I, V, X, L). NaN when it is not a numeral. */
function roman(text: string): number {
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    const v = ROMAN[text[i]!];
    if (!v) return NaN;
    total += v < (ROMAN[text[i + 1] ?? ''] ?? 0) ? -v : v;
  }
  return total;
}

/** First 3-4 digit number in a text ("Năm Đinh Mùi (1427)" -> 1427), else undefined. */
const yearIn = (text?: string) => {
  const m = text?.match(/(?<!\d)\d{3,4}(?!\d)/);
  return m ? Number(m[0]) : undefined;
};

/** "Thế kỉ XVIII", "TK 18" -> a year in the middle of that century (1750). */
function centuryYear(text?: string): number | undefined {
  const m = text?.match(/(?:th[eế]\s*k[iỉỷy]|tk)\s*\.?\s*([ivxl]+|\d{1,2})(?![\p{L}\d])/iu);
  if (!m) return undefined;
  const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : roman(m[1]!.toUpperCase());
  if (!Number.isFinite(n) || n < 1) return undefined;
  return n === 20 ? 1925 : (n - 1) * 100 + 50;
}

/** The year a lesson is about, when its text names one. */
export function lessonYear(lesson: Pick<EraLesson, 'year' | 'era'>): number | undefined {
  return yearIn(lesson.year) ?? yearIn(lesson.era) ?? centuryYear(lesson.year) ?? centuryYear(lesson.era);
}

// ponytail: "Thế kỉ XX" alone is read as its first half (1925: ww2 kit); "Thế kỉ XXI" and later are 'vietnam'.
export function eraKit(lesson: EraLesson): EraKit {
  const set = lesson.simulation?.scene?.kit;
  if (set) return set;
  const year = lessonYear(lesson);
  if (year === undefined || year < 1900) return 'premodern';
  if (year <= 1945) return 'ww2';
  if (year <= 1954) return 'indochina';
  return 'vietnam';
}
