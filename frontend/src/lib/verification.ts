// CS-02: the Verification Gate. Before a lesson may be published, its content is checked against what the
// lesson itself claims to be grounded in: every stage needs a cited source, a source link must be HTTPS, a
// quote nobody has read must say so, the years and dates the text uses must appear in the lesson's own
// source material, and the sea-island sovereignty places (Hoàng Sa, Trường Sa) must be named correctly.
//
// This is a client-side guard, not a knowledge graph: it catches the mistakes a teacher or an AI draft
// makes most often (an uncited stage, an invented year, a sovereignty place written wrong). It never
// rewrites content; it returns a list of Vietnamese findings the editor shows and blocks on.
//
// Pure (no DOM, no storage): tested in verification.test.ts. The textbook audit (scripts/check-lesson-
// grounding.mjs) is the offline, deeper counterpart for the bundled SGK lessons.
import type { Lesson, Section } from './lesson-schema';

export type Finding = {
  /** Where the problem is, in words the teacher reads ("Giai đoạn 2", "Nguồn của giai đoạn 1"). */
  where: string;
  /** What is wrong. */
  message: string;
  /** 'error' blocks publishing; 'warning' is shown but does not block. */
  level: 'error' | 'warning';
};

/** The quote placeholder that means "nobody has read this yet" (see CLAUDE.md). */
export const UNREAD_QUOTE_NOTE = 'Cần bổ sung trích dẫn nguyên văn';

/** Sea-island places whose name must be written exactly (sovereignty content). */
const SOVEREIGNTY = [
  { correct: 'Hoàng Sa', wrong: ['Hoang Sa', 'Hoàng sa', 'hoàng sa', 'Paracel', 'Tây Sa'] },
  { correct: 'Trường Sa', wrong: ['Truong Sa', 'Trường sa', 'trường sa', 'Spratly', 'Nam Sa'] }
];

/** The sovereignty names, as they must be written. */
export const SOVEREIGNTY_NAMES = SOVEREIGNTY.map((s) => s.correct);

/** Years and dates in a text: 4-digit years, d-m-yyyy and d-m dates. */
export function yearsIn(text: string): string[] {
  const years = text.match(/(?<!\d)(1[0-9]{3}|20[0-9]{2})(?!\d)/g) ?? [];
  const dates = text.match(/\b\d{1,2}-\d{1,2}(?:-\d{4})?\b/g) ?? [];
  return [...new Set([...years, ...dates])];
}

/**
 * The years and dates a text uses that its source corpus does not contain. A range ("1918–1945") and a
 * date ("13-3-1954") are checked as a whole and by their parts, so a corpus that names the range covers it.
 */
export function ungroundedYears(text: string, corpus: string): string[] {
  const missing: string[] = [];
  for (const token of yearsIn(text)) {
    if (corpus.includes(token)) continue;
    const parts = token.split(/[-–—]/).filter(Boolean);
    if (parts.length > 1 && parts.every((p) => corpus.includes(p))) continue;
    missing.push(token);
  }
  return missing;
}

/** All the strings of a lesson that carry historical claims (not ids, plan fields or coefficients). */
function claimStrings(lesson: Lesson): string[] {
  const out: string[] = [];
  const push = (v: unknown) => {
    if (typeof v === 'string' && v.trim()) out.push(v);
  };
  push(lesson.title);
  push(lesson.subtitle);
  push(lesson.era);
  push(lesson.year);
  push(lesson.objectives);
  push(lesson.focusQuestion);
  push(lesson.introSummary);
  for (const s of lesson.sections) {
    push(s.title);
    push(s.narration);
    push(s.caption);
    push(s.timeLabel);
    push(s.source?.quote);
    push(s.source?.note);
  }
  for (const n of lesson.keyNotes) push(n);
  for (const q of lesson.questions) {
    push(q.text);
    for (const o of q.options ?? []) {
      push(o.text);
      push(o.explanation);
    }
    push(q.guide);
  }
  for (const e of lesson.timeline ?? []) {
    push(e.year);
    push(e.event);
  }
  return out;
}

/** The text a lesson's own sources support: every cited book/chapter/quote/note, joined. */
function sourceCorpus(lesson: Lesson): string {
  return lesson.sections
    .flatMap((s) => [s.source?.book, s.source?.chapter, s.source?.quote, s.source?.note, s.source?.publisher])
    .filter((v): v is string => Boolean(v))
    .join(' ');
}

/**
 * The findings for a lesson about to be published. Empty when it may go out.
 * `opts.requireSources` (default false) makes a stage with no cited source an error; by default it is a
 * warning, because a blank lesson the teacher is still writing legitimately has none yet. `opts.strictYears`
 * (default false) makes an ungrounded year block publishing: true for an intake draft, where the teacher's
 * supplied text is the whole corpus; a bundled lesson's short quotes cannot contain every year its narration
 * paraphrases from the full book, so there it is a warning the teacher reads and confirms.
 */
export function verificationFindings(lesson: Lesson, opts: { requireSources?: boolean; strictYears?: boolean } = {}): Finding[] {
  const requireSources = opts.requireSources ?? false;
  const strictYears = opts.strictYears ?? false;
  const findings: Finding[] = [];
  const sections: Section[] = lesson.sections;

  if (!sections.length) {
    findings.push({ where: 'Bài học', message: 'Bài chưa có giai đoạn diễn biến nào: hãy thêm ít nhất một giai đoạn trước khi phát hành.', level: 'error' });
  }

  // 1. Every stage cites a source (a warning unless requireSources), and its link is HTTPS.
  sections.forEach((s, i) => {
    const where = `Giai đoạn ${i + 1} (“${s.title || 'chưa đặt tên'}”)`;
    if (!s.source?.book?.trim()) {
      findings.push({ where, message: 'Chưa ghi nguồn tư liệu (tài liệu / sách giáo khoa) cho giai đoạn này.', level: requireSources ? 'error' : 'warning' });
    }
    const url = s.source?.url?.trim();
    if (url && !/^https:\/\//i.test(url)) {
      findings.push({ where: `${where} · nguồn`, message: 'Liên kết nguồn phải bắt đầu bằng https://.', level: 'error' });
    }
    // 2. A quote nobody has read must say so (never a silent empty quote).
    if (s.source && s.source.quote !== undefined && !s.source.quote.trim() && !(s.source.note ?? '').includes(UNREAD_QUOTE_NOTE)) {
      findings.push({ where: `${where} · trích dẫn`, message: `Trích dẫn đang để trống: hãy dán nguyên văn, hoặc ghi chú “${UNREAD_QUOTE_NOTE}”.`, level: 'error' });
    }
  });

  // 3. Years and dates in the claims must appear in the lesson's own source material.
  const corpus = sourceCorpus(lesson);
  if (corpus.trim()) {
    const missing = ungroundedYears(claimStrings(lesson).join(' '), corpus);
    if (missing.length) {
      findings.push({
        where: 'Niên đại',
        message: `Năm/ngày chưa thấy trong nguồn của bài: ${missing.join(', ')}. Hãy đối chiếu lại hoặc bổ sung nguồn.`,
        level: strictYears ? 'error' : 'warning'
      });
    }
  }

  // 4. Sovereignty places are written exactly (a word-boundary match, so "thị trường sau" never trips it).
  const all = claimStrings(lesson).join(' ');
  for (const { correct, wrong } of SOVEREIGNTY) {
    const hit = wrong.find((w) => new RegExp(`(?<!\\p{L})${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'u').test(all));
    if (hit) findings.push({ where: 'Chủ quyền biển đảo', message: `Tên “${hit}” phải viết là “${correct}”.`, level: 'error' });
  }

  // 5. Warnings: a stage with no narration, and a lesson with no questions.
  sections.forEach((s, i) => {
    if (!s.narration?.trim()) findings.push({ where: `Giai đoạn ${i + 1}`, message: 'Chưa có lời dẫn cho giai đoạn này.', level: 'warning' });
  });
  if (!lesson.questions.length) findings.push({ where: 'Câu hỏi', message: 'Bài chưa có câu hỏi nào cho học sinh.', level: 'warning' });

  return findings;
}

/** True when nothing blocks publishing (warnings alone do not). */
export const canPublish = (findings: Finding[]) => !findings.some((f) => f.level === 'error');
