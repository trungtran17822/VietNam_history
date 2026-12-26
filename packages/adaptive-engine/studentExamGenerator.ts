/**
 * Student Study Hub — 4-Milestone Offline Exam Generator (100% Grounded, Zero-Hallucination).
 * Generates exams up to 30 questions across 4 milestones (`quiz_15m`, `test_45m`, `midterm`, `final`)
 * using ONLY verified `CompiledLesson[]`, `CompiledAtlas`, `RubricBank`, and `KnowledgeGraph`.
 *
 * Key rules:
 *   - 40/60 Adaptive Mix: ~40% targets weak/decaying/lapsed FSRS nodes; ~60% covers selected scope evenly.
 *   - Cross-envelope deduplication via `excludeQuestionIds`.
 *   - Every question carries `sourceCitation` and `remediationDeepLink` (lesson/POV/Atlas).
 *   - Preserves Quần đảo Hoàng Sa (TP. Đà Nẵng) & Quần đảo Trường Sa (Tỉnh Khánh Hòa) sovereignty lock.
 */
import type {
  BloomLevel,
  CompiledAtlas,
  CompiledLesson,
  GraphDeepLink,
  KnowledgeGraph,
  RubricBank,
  RubricItem
} from '@schemas/index';
import type { FsrsReviewState, SubjectFilter } from './index';
import { FIRM_STABILITY_DAYS, computeRetrievability } from './index';
import { seedFrom, seededShuffle } from './shuffle';
import { buildGeographyQuestionsFromAtlas } from './geographyQuestions';

export type StudentExamMilestone = 'quiz_15m' | 'test_45m' | 'midterm' | 'final';
export type CompetencyAxis = 'chronology' | 'causality' | 'atlas' | 'essay';

export interface StudentExamPreset {
  id: StudentExamMilestone;
  label: string;
  shortLabel: string;
  durationMinutes: number;
  questionCount: number;
  shortAnswerCount: number;
  minGeographyCount: number;
  bloomRatio: { remember: number; understand: number; apply: number };
  description: string;
}

export const STUDENT_EXAM_PRESETS: Readonly<Record<StudentExamMilestone, StudentExamPreset>> = Object.freeze({
  quiz_15m: {
    id: 'quiz_15m',
    label: 'Kiểm tra 15 phút',
    shortLabel: '15 phút',
    durationMinutes: 15,
    questionCount: 15,
    shortAnswerCount: 0,
    minGeographyCount: 2,
    bloomRatio: { remember: 50, understand: 35, apply: 15 },
    description: '12–15 câu trắc nghiệm nhanh Lịch sử + đọc Atlat nhanh (50% Nhận biết / 35% Thông hiểu / 15% Vận dụng)'
  },
  test_45m: {
    id: 'test_45m',
    label: 'Kiểm tra 1 tiết (45 phút)',
    shortLabel: '1 tiết',
    durationMinutes: 45,
    questionCount: 26,
    shortAnswerCount: 2,
    minGeographyCount: 2,
    bloomRatio: { remember: 40, understand: 35, apply: 25 },
    description: '24–28 câu gồm trắc nghiệm Sử, đọc Atlat/Địa lý và 2 câu tự luận ngắn chấm Micro-Rubric (40/35/25)'
  },
  midterm: {
    id: 'midterm',
    label: 'Thi Giữa kỳ',
    shortLabel: 'Giữa kỳ',
    durationMinutes: 50,
    questionCount: 29,
    shortAnswerCount: 2,
    minGeographyCount: 3,
    bloomRatio: { remember: 35, understand: 35, apply: 30 },
    description: '28–30 câu liên môn Sử – Địa và tự luận ngắn SGK (35% Nhận biết / 35% Thông hiểu / 30% Vận dụng)'
  },
  final: {
    id: 'final',
    label: 'Thi Cuối kỳ',
    shortLabel: 'Cuối kỳ',
    durationMinutes: 60,
    questionCount: 30,
    shortAnswerCount: 3,
    minGeographyCount: 3,
    bloomRatio: { remember: 30, understand: 35, apply: 35 },
    description: '30 câu chuẩn cấu trúc: 24 trắc nghiệm Sử, 3 đọc Atlat/Biển đảo và 3 tự luận ngắn SGK (30/35/35)'
  }
});

export interface StudentExamOption {
  id: string;
  text: string;
  isCorrect: boolean;
  explanation: string;
}

export interface StudentExamQuestion {
  id: string;
  fsrsNodeId: string;
  kind: 'multiple_choice' | 'short_answer';
  subject: 'history' | 'geography';
  axis: CompetencyAxis;
  lessonId: string;
  lessonTitle: string;
  bloomLevel: BloomLevel;
  prompt: string;
  options?: StudentExamOption[];
  correctOptionId?: string;
  explanation: string;
  rubric?: RubricItem;
  sourceCitation: string;
  remediationDeepLink: GraphDeepLink;
  targetedWeakness: boolean;
}

export interface GeneratedStudentExam {
  id: string;
  title: string;
  milestone: StudentExamMilestone;
  subjectFilter: SubjectFilter;
  lessonIds: string[];
  durationMinutes: number;
  createdAt: string;
  questions: StudentExamQuestion[];
  weaknessQuestionCount: number;
  coverageQuestionCount: number;
}

export interface GenerateStudentExamParams {
  milestone: StudentExamMilestone;
  subjectFilter?: SubjectFilter;
  lessons: readonly CompiledLesson[];
  selectedLessonIds?: readonly string[];
  atlas?: CompiledAtlas | null;
  rubrics?: RubricBank | null;
  graph?: KnowledgeGraph | null;
  fsrsCards?: Record<string, Partial<FsrsReviewState>>;
  excludeQuestionIds?: readonly string[];
  customTitle?: string;
  seed?: number;
  now?: Date;
}

function classifyHistoryAxis(prompt: string, bloomLevel: BloomLevel): CompetencyAxis {
  const p = prompt.toLowerCase();
  if (
    /trình tự|thời gian|năm nào|ngày nào|thời điểm|mốc|bắt đầu|kết thúc|thành lập/.test(p) ||
    bloomLevel === 'remember'
  ) {
    return 'chronology';
  }
  return 'causality';
}

function computeWeaknessUrgency(
  nodeId: string,
  fsrsCards: Record<string, Partial<FsrsReviewState>>,
  now: Date
): { isWeak: boolean; urgency: number } {
  const card = fsrsCards[nodeId];
  if (!card || (card.reps ?? 0) === 0) {
    return { isWeak: false, urgency: 10 };
  }
  const r = computeRetrievability(
    {
      stability: card.stability ?? 0.5,
      lastReviewedAt: card.lastReviewedAt ?? now.toISOString(),
      reps: card.reps ?? 0
    },
    now
  );
  const lapses = card.lapses ?? 0;
  const dueMs = card.nextReviewAt || card.dueAt ? Date.parse(card.nextReviewAt ?? card.dueAt!) : 0;
  const isOverdue = dueMs > 0 && dueMs <= now.getTime();
  // A past slip stops counting once the student has recalled the question over several days.
  const struggling = lapses > 0 && (card.stability ?? 0.5) < FIRM_STABILITY_DAYS;
  const isWeak = struggling || r < 0.72 || isOverdue;
  const urgency = (struggling ? 28 : 0) + (isOverdue ? 32 : 0) + Math.round((1 - r) * 40);
  return { isWeak, urgency };
}

/**
 * Derive strictly grounded timeline-year MCQs from `lesson.timeline[]` ONLY when a narrow
 * selected scope has fewer direct checkpoints than the preset's target count.
 * Uses only real years & events present in the compiled lessons (0% hallucination).
 */
function buildGroundedTimelineFallbackQuestions(
  scopedLessons: readonly CompiledLesson[],
  allLessons: readonly CompiledLesson[],
  seed: number
): StudentExamQuestion[] {
  const allYears = Array.from(
    new Set(
      allLessons
        .flatMap((l) => l.timeline ?? [])
        .map((t) => t.year.trim())
        .filter((y) => y.length >= 4 && y.length <= 24)
    )
  );
  if (allYears.length < 4) return [];

  const derived: StudentExamQuestion[] = [];
  for (const lesson of scopedLessons) {
    const firstSecId = (lesson.runtimeV2?.sections as Array<{ id?: string }> | undefined)?.[0]?.id;
    const citation = lesson.textbookSource?.citation || lesson.textbook;
    for (let i = 0; i < (lesson.timeline ?? []).length; i++) {
      const item = lesson.timeline[i];
      const correctYear = item.year.trim();
      if (!correctYear || !item.event?.trim()) continue;
      const distractors = seededShuffle(
        allYears.filter((y) => y !== correctYear),
        seed + i * 31 + lesson.id.length * 7
      ).slice(0, 3);
      if (distractors.length < 3) continue;

      const rawOptions: StudentExamOption[] = seededShuffle(
        [
          {
            id: `tl-${lesson.id}-${i}-ok`,
            text: correctYear,
            isCorrect: true,
            explanation: `Theo dòng thời gian chuẩn SGK (${citation}): ${correctYear} — ${item.event}.`
          },
          ...distractors.map((dy, di) => ({
            id: `tl-${lesson.id}-${i}-d${di}`,
            text: dy,
            isCorrect: false,
            explanation: `Mốc ${dy} không phải thời điểm của sự kiện này; mốc đúng theo SGK là ${correctYear}.`
          }))
        ],
        seed + i * 19
      );

      derived.push({
        id: `tl:${lesson.id}:${i}`,
        fsrsNodeId: `tl:${lesson.id}:${i}`,
        kind: 'multiple_choice',
        subject: 'history',
        axis: 'chronology',
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        bloomLevel: 'remember',
        prompt: `Theo dòng thời gian của "${lesson.title}", sự kiện "${item.event}" diễn ra vào mốc thời gian nào?`,
        options: rawOptions,
        correctOptionId: `tl-${lesson.id}-${i}-ok`,
        explanation: `Mốc ${correctYear}: ${item.event} (${citation}).`,
        sourceCitation: citation,
        remediationDeepLink: {
          targetType: 'lesson',
          id: lesson.id,
          sceneId: item.sectionId || firstSecId
        },
        targetedWeakness: false
      });
    }
  }
  return derived;
}

export function generateStudentPracticeExam(params: GenerateStudentExamParams): GeneratedStudentExam {
  const now = params.now ?? new Date();
  const preset = STUDENT_EXAM_PRESETS[params.milestone];
  const subjectFilter: SubjectFilter = params.subjectFilter ?? 'all';
  const fsrsCards = params.fsrsCards ?? {};
  const excluded = new Set(params.excludeQuestionIds ?? []);
  const seed = params.seed ?? (now.getTime() & 0x7fffffff);

  const selectedIds = params.selectedLessonIds && params.selectedLessonIds.length > 0
    ? new Set(params.selectedLessonIds)
    : null;

  const scopedLessons = selectedIds
    ? params.lessons.filter((l) => selectedIds.has(l.id))
    : [...params.lessons];
  const effectiveLessons = scopedLessons.length > 0 ? scopedLessons : [...params.lessons];
  const lessonById = new Map(params.lessons.map((l) => [l.id, l]));

  // 1. Build History MC pool from compiled checkpoints
  const historyMcPool: StudentExamQuestion[] = [];
  if (subjectFilter === 'all' || subjectFilter === 'history') {
    for (const lesson of effectiveLessons) {
      const citation = lesson.textbookSource?.citation || lesson.textbook;
      const fallbackSceneId = (lesson.runtimeV2?.sections as Array<{ id?: string }> | undefined)?.[0]?.id;
      for (const cp of lesson.checkpoints ?? []) {
        if (cp.type !== 'multiple_choice' || !cp.options || cp.options.length < 2) continue;
        const correctOpt = cp.options.find((o) => o.isCorrect);
        if (!correctOpt) continue;
        const fsrsNodeId = `${lesson.id}:${cp.id}`;
        historyMcPool.push({
          id: `mc:${lesson.id}:${cp.id}`,
          fsrsNodeId,
          kind: 'multiple_choice',
          subject: 'history',
          axis: classifyHistoryAxis(cp.prompt, cp.bloomLevel),
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          bloomLevel: cp.bloomLevel,
          prompt: cp.prompt,
          options: cp.options.map((o) => ({
            id: o.id,
            text: o.text,
            isCorrect: o.isCorrect,
            explanation: o.explanation
          })),
          correctOptionId: correctOpt.id,
          explanation: correctOpt.explanation || `Xem lại mục kiến thức trong ${citation}.`,
          sourceCitation: citation,
          remediationDeepLink: {
            targetType: 'lesson',
            id: lesson.id,
            sceneId: cp.sectionId || fallbackSceneId
          },
          targetedWeakness: false
        });
      }
    }
  }

  // 2. Build Geography / Atlas MC pool (includes Hoàng Sa & Trường Sa sovereignty lock)
  const geoMcPool: StudentExamQuestion[] = [];
  if ((subjectFilter === 'all' || subjectFilter === 'geography') && params.atlas) {
    const seeds = buildGeographyQuestionsFromAtlas(params.atlas);
    for (const g of seeds) {
      const correctOpt = g.options.find((o) => o.isCorrect);
      if (!correctOpt) continue;
      geoMcPool.push({
        id: `geo:${g.nodeId}`,
        fsrsNodeId: g.nodeId,
        kind: 'multiple_choice',
        subject: 'geography',
        axis: 'atlas',
        lessonId: g.lessonId,
        lessonTitle: g.lessonTitle,
        bloomLevel: g.bloomLevel,
        prompt: g.prompt,
        options: g.options.map((o) => ({
          id: o.id,
          text: o.text,
          isCorrect: o.isCorrect,
          explanation: o.explanation
        })),
        correctOptionId: correctOpt.id,
        explanation: correctOpt.explanation,
        sourceCitation: 'Atlas Việt Nam · Dữ liệu biên dịch chuẩn SGK Địa lí 9 (Chân trời sáng tạo)',
        remediationDeepLink: g.deepLink,
        targetedWeakness: false
      });
    }
  }

  // 3. Build Short-Answer Micro-Rubric pool
  const rubricPool: StudentExamQuestion[] = [];
  const allRubrics = params.rubrics?.rubrics ?? [];
  if (preset.shortAnswerCount > 0 && allRubrics.length > 0 && subjectFilter !== 'geography') {
    const scopedRubrics = selectedIds
      ? allRubrics.filter((r) => selectedIds.has(r.lessonId))
      : allRubrics;
    const sourceRubrics = scopedRubrics.length > 0 ? scopedRubrics : allRubrics;
    for (const r of sourceRubrics) {
      const lesson = lessonById.get(r.lessonId);
      const citation = lesson?.textbookSource?.citation || lesson?.textbook || `SGK Lịch sử 9 (${r.lessonId})`;
      const firstSec = (lesson?.runtimeV2?.sections as Array<{ id?: string }> | undefined)?.[0]?.id;
      rubricPool.push({
        id: `rubric:${r.id}`,
        fsrsNodeId: `rubric:${r.id}`,
        kind: 'short_answer',
        subject: 'history',
        axis: 'essay',
        lessonId: r.lessonId,
        lessonTitle: lesson?.title ?? r.lessonId,
        bloomLevel: 'apply',
        prompt: r.prompt,
        explanation: `Các ý cốt lõi chuẩn SGK: ${r.rubricNodes.map((n) => n.concept).join('; ')}.`,
        rubric: r,
        sourceCitation: citation,
        remediationDeepLink: {
          targetType: 'lesson',
          id: r.lessonId,
          sceneId: firstSec
        },
        targetedWeakness: false
      });
    }
  }

  // Separate fresh (not in previous envelopes) vs previously seen
  const sortWithDedupAndWeakness = (pool: readonly StudentExamQuestion[], preferWeak: boolean, salt: number) => {
    const shuffled = seededShuffle(pool, seed + salt);
    return shuffled
      .map((q) => {
        const { isWeak, urgency } = computeWeaknessUrgency(q.fsrsNodeId, fsrsCards, now);
        const dupPenalty = excluded.has(q.id) ? -200 : 0;
        const weakScore = preferWeak ? (isWeak ? 100 + urgency : urgency) : (isWeak ? 10 : 25);
        return { q, isWeak, rank: dupPenalty + weakScore };
      })
      .sort((a, b) => b.rank - a.rank);
  };

  const picked: StudentExamQuestion[] = [];
  const pickedIds = new Set<string>();

  const pushQuestion = (q: StudentExamQuestion, targetedWeakness: boolean): boolean => {
    if (picked.length >= preset.questionCount || pickedIds.has(q.id)) return false;
    pickedIds.add(q.id);
    picked.push({ ...q, targetedWeakness });
    return true;
  };

  // Step A: Reserve short-answer Micro-Rubric slots first (placed at end of exam)
  const shortAnswerTarget = subjectFilter === 'geography' ? 0 : Math.min(preset.shortAnswerCount, rubricPool.length);
  const pickedShortAnswers: StudentExamQuestion[] = [];
  for (const item of sortWithDedupAndWeakness(rubricPool, true, 11)) {
    if (pickedShortAnswers.length >= shortAnswerTarget) break;
    if (pickedIds.has(item.q.id)) continue;
    pickedIds.add(item.q.id);
    pickedShortAnswers.push({ ...item.q, targetedWeakness: item.isWeak });
  }

  const mcTarget = preset.questionCount - pickedShortAnswers.length;
  const weaknessMcTarget = Math.round(mcTarget * 0.4);
  let weaknessPicked = 0;

  // Step B: Guarantee Geography/Atlas slots when subjectFilter === 'all' or 'geography'
  const geoTarget =
    subjectFilter === 'geography'
      ? Math.min(mcTarget, geoMcPool.length)
      : subjectFilter === 'all'
        ? Math.min(preset.minGeographyCount, geoMcPool.length)
        : 0;

  let geoPicked = 0;
  for (const item of sortWithDedupAndWeakness(geoMcPool, true, 23)) {
    if (geoPicked >= geoTarget || picked.length >= mcTarget) break;
    const isWeakSlot = item.isWeak && weaknessPicked < weaknessMcTarget;
    if (pushQuestion(item.q, isWeakSlot)) {
      geoPicked++;
      if (isWeakSlot) weaknessPicked++;
    }
  }

  // Step C: Fill ~40% weakness-targeted MCQs from history/geo pool
  const combinedMcPool = subjectFilter === 'geography' ? geoMcPool : [...historyMcPool, ...geoMcPool];
  for (const item of sortWithDedupAndWeakness(combinedMcPool, true, 37)) {
    if (weaknessPicked >= weaknessMcTarget || picked.length >= mcTarget) break;
    if (!item.isWeak) continue;
    if (pushQuestion(item.q, true)) {
      weaknessPicked++;
    }
  }

  // Step D: Fill remaining ~60% respecting Bloom targets and spreading across lessons
  const bloomTotal = preset.bloomRatio.remember + preset.bloomRatio.understand + preset.bloomRatio.apply;
  const targetByBloom: Record<BloomLevel, number> = {
    remember: Math.round((mcTarget * preset.bloomRatio.remember) / bloomTotal),
    understand: Math.round((mcTarget * preset.bloomRatio.understand) / bloomTotal),
    apply: Math.max(0, mcTarget - Math.round((mcTarget * preset.bloomRatio.remember) / bloomTotal) - Math.round((mcTarget * preset.bloomRatio.understand) / bloomTotal))
  };

  const countBloom = (b: BloomLevel) => picked.filter((q) => q.bloomLevel === b).length;
  const countLesson = (lid: string) => picked.filter((q) => q.lessonId === lid).length;

  const pickByBloom = (bloom: BloomLevel, salt: number) => {
    const candidates = sortWithDedupAndWeakness(
      combinedMcPool.filter((q) => q.bloomLevel === bloom),
      false,
      salt
    ).sort((a, b) => {
      const dupA = excluded.has(a.q.id) ? 1 : 0;
      const dupB = excluded.has(b.q.id) ? 1 : 0;
      if (dupA !== dupB) return dupA - dupB;
      return countLesson(a.q.lessonId) - countLesson(b.q.lessonId);
    });

    for (const item of candidates) {
      if (picked.length >= mcTarget || countBloom(bloom) >= targetByBloom[bloom]) break;
      pushQuestion(item.q, false);
    }
  };

  pickByBloom('remember', 41);
  pickByBloom('understand', 53);
  pickByBloom('apply', 67);

  // Step E: Fill any remaining MC slots from combined pool
  for (const item of sortWithDedupAndWeakness(combinedMcPool, false, 79)) {
    if (picked.length >= mcTarget) break;
    pushQuestion(item.q, false);
  }

  // Step F: If narrow scope still has fewer than mcTarget questions, supplement from grounded timeline facts
  if (picked.length < mcTarget && subjectFilter !== 'geography') {
    const timelinePool = buildGroundedTimelineFallbackQuestions(effectiveLessons, params.lessons, seed);
    for (const item of sortWithDedupAndWeakness(timelinePool, false, 97)) {
      if (picked.length >= mcTarget) break;
      pushQuestion(item.q, false);
    }
  }

  // Final order: shuffled MCQs first, then Short-Answer Micro-Rubric questions
  // Options are reordered too: in the lessons the right answer sits first in half of the questions.
  const finalQuestions = [...seededShuffle(picked, seed + 131), ...pickedShortAnswers].map((q) => ({
    ...q,
    options: q.options && seededShuffle(q.options, seed ^ seedFrom(q.id))
  }));
  const weaknessQuestionCount = finalQuestions.filter((q) => q.targetedWeakness).length;

  const defaultTitle =
    params.customTitle?.trim() ||
    `${preset.label} · ${
      subjectFilter === 'geography'
        ? 'Địa lí & Atlat'
        : effectiveLessons.length >= params.lessons.length
          ? 'Tổng hợp lớp 9'
          : `${effectiveLessons.length} bài trọng tâm`
    }`;

  return {
    id: `stu-exam-${now.getTime().toString(36)}-${(seed % 46656).toString(36)}`,
    title: defaultTitle,
    milestone: params.milestone,
    subjectFilter,
    lessonIds: effectiveLessons.map((l) => l.id),
    durationMinutes: preset.durationMinutes,
    createdAt: now.toISOString(),
    questions: finalQuestions,
    weaknessQuestionCount,
    coverageQuestionCount: finalQuestions.length - weaknessQuestionCount
  };
}
