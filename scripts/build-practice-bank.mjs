#!/usr/bin/env node
/**
 * Deterministic, Zero-Hallucination Practice Bank Builder.
 * Generates `content/compiled/practice-bank.json` strictly from compiled lessons
 * in `content/compiled/lessons/*.json`.
 *
 * Produces:
 *   1. `lessonSummaries[]` — Bối cảnh – Diễn biến – Ý nghĩa cards for all 31 compiled lessons,
 *      extracted verbatim from `runtimeV2.sections`, `runtimeV2.keyNotes`, `fallback2D.summary`,
 *      and `timeline`.
 *   2. `questions[]` — 40 curated multiple-choice questions covering all Grade-9 SGK chapters
 *      and key heritage lessons, balanced across Bloom levels (Nhận biết / Thông hiểu / Vận dụng)
 *      and milestones (`15p`, `1tiet`, `giuaky`, `cuoiky`). Every prompt, option, explanation,
 *      and `sourceSection` is pulled verbatim from the source lesson JSON.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const lessonsDir = path.join(compiledDir, 'lessons');
const outPath = path.join(compiledDir, 'practice-bank.json');

const DIFFICULTY_LABEL_BY_BLOOM = {
  remember: 'Nhận biết',
  understand: 'Thông hiểu',
  apply: 'Vận dụng'
};

// 40 curated questions (15 Nhận biết, 15 Thông hiểu, 10 Vận dụng; 10 per milestoneTag)
// Every entry references an existing (lessonId, checkpointId) in content/compiled/lessons/*.json.
const CURATED_QUESTIONS = [
  // --- 15p (10 câu: 6 Nhận biết, 4 Thông hiểu) ---
  { lessonId: 'bai-1-lien-xo', checkpointId: 'b1-q2', milestoneTag: '15p' },
  { lessonId: 'bai-2-chau-au-my', checkpointId: 'b2-q3', milestoneTag: '15p' },
  { lessonId: 'bai-3-chau-a', checkpointId: 'b3-q3', milestoneTag: '15p' },
  { lessonId: 'bai-4-chien-tranh-the-gioi-2', checkpointId: 'b4-q4', milestoneTag: '15p' },
  { lessonId: 'bai-5-phong-trao-1918-1930', checkpointId: 'b5-q3', milestoneTag: '15p' },
  { lessonId: 'bai-6-nguyen-ai-quoc-thanh-lap-dang', checkpointId: 'b6-q1', milestoneTag: '15p' },
  { lessonId: 'bai-7-phong-trao-1930-1939', checkpointId: 'b7-q1', milestoneTag: '15p' },
  { lessonId: 'bai-8-cach-mang-thang-tam-1945', checkpointId: 'b8-q3', milestoneTag: '15p' },
  { lessonId: 'bai-9-chien-tranh-lanh', checkpointId: 'b9-q1', milestoneTag: '15p' },
  { lessonId: 'bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946', checkpointId: 'b14-q4', milestoneTag: '15p' },

  // --- 1tiet (10 câu: 4 Nhận biết, 4 Thông hiểu, 2 Vận dụng) ---
  { lessonId: 'bai-1-lien-xo', checkpointId: 'b1-q1', milestoneTag: '1tiet' },
  { lessonId: 'bai-4-chien-tranh-the-gioi-2', checkpointId: 'b4-q6', milestoneTag: '1tiet' },
  { lessonId: 'bai-5-phong-trao-1918-1930', checkpointId: 'b5-q6', milestoneTag: '1tiet' },
  { lessonId: 'bai-6-nguyen-ai-quoc-thanh-lap-dang', checkpointId: 'b6-q6', milestoneTag: '1tiet' },
  { lessonId: 'bai-10-lien-xo-dong-au-1945-1991', checkpointId: 'b10-q1', milestoneTag: '1tiet' },
  { lessonId: 'bai-11-my-tay-au-1945-1991', checkpointId: 'b11-q2', milestoneTag: '1tiet' },
  { lessonId: 'bai-12-my-la-tinh-1945-1991', checkpointId: 'b12-q3', milestoneTag: '1tiet' },
  { lessonId: 'bai-13-chau-a-1945-1991', checkpointId: 'b13-q1', milestoneTag: '1tiet' },
  { lessonId: 'bai-15-khang-chien-chong-phap-1946-1950', checkpointId: 'b15-q5', milestoneTag: '1tiet' },
  { lessonId: 'bai-16-khang-chien-chong-phap-1951-1954', checkpointId: 'b16-q5', milestoneTag: '1tiet' },

  // --- giuaky (10 câu: 3 Nhận biết, 3 Thông hiểu, 4 Vận dụng) ---
  { lessonId: 'bai-7-phong-trao-1930-1939', checkpointId: 'b7-q6', milestoneTag: 'giuaky' },
  { lessonId: 'bai-8-cach-mang-thang-tam-1945', checkpointId: 'b8-q6', milestoneTag: 'giuaky' },
  { lessonId: 'bai-9-chien-tranh-lanh', checkpointId: 'b9-q6', milestoneTag: 'giuaky' },
  { lessonId: 'bai-11-my-tay-au-1945-1991', checkpointId: 'b11-q6', milestoneTag: 'giuaky' },
  { lessonId: 'bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946', checkpointId: 'b14-q2', milestoneTag: 'giuaky' },
  { lessonId: 'bai-15-khang-chien-chong-phap-1946-1950', checkpointId: 'b15-q2', milestoneTag: 'giuaky' },
  { lessonId: 'bai-16-khang-chien-chong-phap-1951-1954', checkpointId: 'b16-q3', milestoneTag: 'giuaky' },
  { lessonId: 'bai-17-viet-nam-1954-1965', checkpointId: 'b17-q3', milestoneTag: 'giuaky' },
  { lessonId: 'bai-18-viet-nam-1965-1975', checkpointId: 'b18-q3', milestoneTag: 'giuaky' },
  { lessonId: 'dien-bien-phu-1954', checkpointId: 'dbp-q1', milestoneTag: 'giuaky' },

  // --- cuoiky (10 câu: 2 Nhận biết, 4 Thông hiểu, 4 Vận dụng) ---
  { lessonId: 'bai-10-lien-xo-dong-au-1945-1991', checkpointId: 'b10-q6', milestoneTag: 'cuoiky' },
  { lessonId: 'bai-13-chau-a-1945-1991', checkpointId: 'b13-q6', milestoneTag: 'cuoiky' },
  { lessonId: 'bai-18-viet-nam-1965-1975', checkpointId: 'b18-q4', milestoneTag: 'cuoiky' },
  { lessonId: 'bai-19-viet-nam-1976-1991', checkpointId: 'b19-q5', milestoneTag: 'cuoiky' },
  { lessonId: 'bai-20-trat-tu-the-gioi-moi-1991-nay', checkpointId: 'b20-q4', milestoneTag: 'cuoiky' },
  { lessonId: 'bai-21-nga-my-1991-nay', checkpointId: 'b21-q4', milestoneTag: 'cuoiky' },
  { lessonId: 'bai-22-chau-a-1991-nay', checkpointId: 'b22-q4', milestoneTag: 'cuoiky' },
  { lessonId: 'bai-23-cong-cuoc-doi-moi-1991-nay', checkpointId: 'b23-q3', milestoneTag: 'cuoiky' },
  { lessonId: 'bai-24-cach-mang-khkt-toan-cau-hoa', checkpointId: 'b24-q5', milestoneTag: 'cuoiky' },
  { lessonId: 'chu-de-3-chu-quyen-bien-dong', checkpointId: 'cd3-q3', milestoneTag: 'cuoiky' }
];

function nfc(text) {
  return String(text ?? '').trim().normalize('NFC');
}

function compareLessonIds(a, b) {
  const rank = (id) => {
    const bai = /^bai-(\d+)-/.exec(id);
    if (bai) return [0, Number(bai[1]), id];
    const cd = /^chu-de-(\d+)-/.exec(id);
    if (cd) return [1, Number(cd[1]), id];
    return [2, 0, id];
  };
  const ra = rank(a);
  const rb = rank(b);
  if (ra[0] !== rb[0]) return ra[0] - rb[0];
  if (ra[1] !== rb[1]) return ra[1] - rb[1];
  return ra[2].localeCompare(rb[2]);
}

function getChapterId(lessonId) {
  const bai = /^bai-(\d+)-/.exec(lessonId);
  if (bai) {
    const num = Number(bai[1]);
    if (num <= 4) return 'c1';
    if (num <= 8) return 'c2';
    if (num <= 13) return 'c3';
    if (num <= 19) return 'c4';
    return 'c5';
  }
  return 'heritage';
}

function getBadgeCode(lessonId) {
  const bai = /^bai-(\d+)-/.exec(lessonId);
  if (bai) return `Bài ${String(Number(bai[1])).padStart(2, '0')}`;
  const cd = /^chu-de-(\d+)-/.exec(lessonId);
  if (cd) return `Chủ đề ${cd[1]}`;
  return 'Di sản 3D';
}

function splitKeyNotesIntoThreeCards(keyNotes, fallbackSummary) {
  const clean = keyNotes.map(nfc).filter(Boolean);
  if (clean.length === 0) {
    const fb = nfc(fallbackSummary);
    return { context: [fb], events: [fb], significance: [fb] };
  }
  if (clean.length === 1) {
    return { context: [clean[0]], events: [clean[0]], significance: [clean[0]] };
  }
  if (clean.length === 2) {
    return { context: [clean[0]], events: [clean[0], clean[1]], significance: [clean[1]] };
  }
  if (clean.length <= 5) {
    return {
      context: clean.slice(0, 1),
      events: clean.slice(1, clean.length - 1),
      significance: clean.slice(clean.length - 1)
    };
  }
  // 6..8 keyNotes: 2 context, middle events, 2 significance
  return {
    context: clean.slice(0, 2),
    events: clean.slice(2, clean.length - 2),
    significance: clean.slice(clean.length - 2)
  };
}

function loadAllCompiledLessons() {
  if (!fs.existsSync(lessonsDir)) {
    throw new Error(`Missing compiled lessons directory: ${lessonsDir}`);
  }
  const files = fs
    .readdirSync(lessonsDir)
    .filter((f) => f.endsWith('.json'))
    .sort((a, b) => compareLessonIds(a.replace(/\.json$/, ''), b.replace(/\.json$/, '')));

  const lessons = new Map();
  for (const file of files) {
    const full = path.join(lessonsDir, file);
    const data = JSON.parse(fs.readFileSync(full, 'utf8'));
    lessons.set(data.id, data);
  }
  return lessons;
}

function buildPracticeBank() {
  const lessonsMap = loadAllCompiledLessons();

  // 1. Extract curated 40 questions strictly from compiled lessons
  const questions = [];
  const seenQuestionIds = new Set();
  const questionCountByLesson = new Map();

  for (const spec of CURATED_QUESTIONS) {
    const lesson = lessonsMap.get(spec.lessonId);
    if (!lesson) {
      throw new Error(`Curated question references missing lesson: "${spec.lessonId}"`);
    }
    const checkpoint = (lesson.checkpoints ?? []).find(
      (c) => c.id === spec.checkpointId && c.type === 'multiple_choice'
    );
    if (!checkpoint) {
      throw new Error(
        `Curated question references missing multiple_choice checkpoint "${spec.checkpointId}" in "${spec.lessonId}"`
      );
    }

    const sections = Array.isArray(lesson.runtimeV2?.sections) ? lesson.runtimeV2.sections : [];
    const matchedSection = sections.find((s) => s.id === checkpoint.sectionId);
    if (!checkpoint.sectionId || !matchedSection || !matchedSection.title) {
      throw new Error(
        `Checkpoint "${spec.lessonId}:${spec.checkpointId}" is missing a valid sectionId/sourceSection`
      );
    }

    const options = Array.isArray(checkpoint.options) ? checkpoint.options : [];
    const correctOptions = options.filter((o) => o.isCorrect);
    if (correctOptions.length !== 1) {
      throw new Error(
        `Checkpoint "${spec.lessonId}:${spec.checkpointId}" must have exactly 1 correct option (found ${correctOptions.length})`
      );
    }
    const correctOpt = correctOptions[0];
    const explanation = nfc(correctOpt.explanation);
    if (!explanation) {
      throw new Error(`Checkpoint "${spec.lessonId}:${spec.checkpointId}" has empty explanation`);
    }

    const difficultyLabel = DIFFICULTY_LABEL_BY_BLOOM[checkpoint.bloomLevel];
    if (!difficultyLabel) {
      throw new Error(
        `Unsupported bloomLevel "${checkpoint.bloomLevel}" on "${spec.lessonId}:${spec.checkpointId}"`
      );
    }

    const qId = `${lesson.id}:${checkpoint.id}`;
    if (seenQuestionIds.has(qId)) {
      throw new Error(`Duplicate curated question id: "${qId}"`);
    }
    seenQuestionIds.add(qId);

    questions.push({
      id: qId,
      lessonId: lesson.id,
      chapterId: getChapterId(lesson.id),
      milestoneTag: spec.milestoneTag,
      bloomLevel: checkpoint.bloomLevel,
      difficultyLabel: nfc(difficultyLabel),
      prompt: nfc(checkpoint.prompt),
      options: options.map((o) => ({
        id: nfc(o.id),
        text: nfc(o.text),
        explanation: nfc(o.explanation)
      })),
      correctOptionId: nfc(correctOpt.id),
      explanation,
      sectionId: nfc(checkpoint.sectionId),
      sourceSection: nfc(matchedSection.title),
      textbookCitation: nfc(lesson.textbookSource?.citation || lesson.textbook),
      status: checkpoint.status ?? lesson.status ?? 'draft_needs_hitl'
    });

    questionCountByLesson.set(lesson.id, (questionCountByLesson.get(lesson.id) ?? 0) + 1);
  }

  // 2. Extract Bối cảnh – Diễn biến – Ý nghĩa summaries for all compiled lessons
  const lessonSummaries = [];
  for (const lesson of lessonsMap.values()) {
    const sections = Array.isArray(lesson.runtimeV2?.sections) ? lesson.runtimeV2.sections : [];
    if (sections.length === 0) {
      throw new Error(`Lesson "${lesson.id}" has no runtimeV2.sections`);
    }
    const keyNotes = Array.isArray(lesson.runtimeV2?.keyNotes) ? lesson.runtimeV2.keyNotes : [];
    const overview = nfc(lesson.fallback2D?.summary || lesson.runtimeV2?.objectives || lesson.title);
    const objectives = nfc(lesson.runtimeV2?.objectives || overview);
    const split = splitKeyNotesIntoThreeCards(keyNotes, overview);

    const firstSection = sections[0];
    const lastSection = sections[sections.length - 1];
    const middleSections = sections.length > 2 ? sections.slice(1, -1) : sections;
    const primaryEventSection = middleSections[0] ?? firstSection;

    const timelineHighlights = (lesson.timeline ?? []).slice(0, 6).map((item) => ({
      year: nfc(item.year),
      event: nfc(item.event)
    }));

    lessonSummaries.push({
      lessonId: lesson.id,
      chapterId: getChapterId(lesson.id),
      badgeCode: nfc(getBadgeCode(lesson.id)),
      title: nfc(lesson.title),
      era: nfc(lesson.era),
      overview,
      objectives,
      textbookCitation: nfc(lesson.textbookSource?.citation || lesson.textbook),
      status: lesson.status ?? 'draft_needs_hitl',
      cards: {
        context: {
          points: split.context,
          sectionId: nfc(firstSection.id),
          sourceSection: nfc(firstSection.title)
        },
        events: {
          points: split.events,
          sectionId: nfc(primaryEventSection.id),
          sectionIds: middleSections.map((s) => nfc(s.id)),
          sourceSection: middleSections.map((s) => nfc(s.title)).join(' · ')
        },
        significance: {
          points: split.significance,
          sectionId: nfc(lastSection.id),
          sourceSection: nfc(lastSection.title)
        }
      },
      timelineHighlights,
      questionCount: questionCountByLesson.get(lesson.id) ?? 0
    });
  }

  return {
    schemaVersion: '1.0.0',
    generatedAt: '2026-12-14T00:00:00.000Z',
    lessonSummaries,
    questions
  };
}

const bank = buildPracticeBank();
const serialized = JSON.stringify(bank, null, 2).normalize('NFC') + '\n';
fs.writeFileSync(outPath, serialized, 'utf8');

// Print summary stats
const byBloom = { remember: 0, understand: 0, apply: 0 };
const byMilestone = { '15p': 0, '1tiet': 0, giuaky: 0, cuoiky: 0 };
for (const q of bank.questions) {
  byBloom[q.bloomLevel]++;
  byMilestone[q.milestoneTag]++;
}
const kb = (Buffer.byteLength(serialized, 'utf8') / 1024).toFixed(2);
console.log(
  `Generated ${path.relative(rootDir, outPath)} (${kb} KB): ` +
    `${bank.lessonSummaries.length} lesson summaries, ${bank.questions.length} curated questions ` +
    `[Nhận biết=${byBloom.remember}, Thông hiểu=${byBloom.understand}, Vận dụng=${byBloom.apply}] ` +
    `[15p=${byMilestone['15p']}, 1tiet=${byMilestone['1tiet']}, giuaky=${byMilestone.giuaky}, cuoiky=${byMilestone.cuoiky}].`
);
