// Composed and decomposed Vietnamese diacritics must never mix: everything that enters storage or
// the UI from data, files or inputs goes through here (NFC).
export function nfc<T>(value: T): T {
  if (typeof value === 'string') return value.normalize('NFC') as T;
  if (Array.isArray(value)) return value.map(nfc) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) out[key.normalize('NFC')] = nfc(v);
    return out as T;
  }
  return value;
}

/**
 * `JSON.parse` with every string and key in NFC: the same result as `nfc(JSON.parse(raw))`, in one native pass.
 * The JS walk of `nfc` cost ~100 ms per read of the 2.9 MB lesson store on a slow PC (CPU ×4), and the store is
 * read on every lesson and atlas page. Normalising the JSON text first is equivalent because NFC never merges
 * across a quote or a structural character; it can differ only right after a backslash escape (`\n` + U+0301
 * would compose into an invalid `\ń`) or for a mark written as `\uXXXX`, so text with either takes the old path.
 */
export function parseJsonNfc<T>(raw: string): T {
  if (/\\u|\\[^u]\p{M}/u.test(raw)) return nfc(JSON.parse(raw) as T);
  return JSON.parse(raw.normalize('NFC')) as T;
}

/** Lowercase, accents removed, đ → d: for search that ignores diacritics. */
export function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
}

/** Local date as YYYY-MM-DD (not UTC: a lesson dated today must be visible today in Vietnam). */
export function today(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
