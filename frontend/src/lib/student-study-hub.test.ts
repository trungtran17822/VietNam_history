import { beforeEach, describe, expect, it } from 'vitest';
import rootSrc from '../routes/__root.tsx?raw';
import studentSrc from '../routes/student.tsx?raw';
import reviewSrc from '../routes/review.tsx?raw';
import {
  STUDY_HUB_TABS,
  buildPrimaryNavItems,
  countDueReviewCards,
  normalizeStudyHubTab,
  validateStudyHubSearch
} from './studyHubNav';
import {
  STUDENT_EXAM_PRESETS,
  buildDailyFiveMinMission,
  buildLessonCheatSheet,
  buildMasteryHeatmap,
  buildStudyFlashcards,
  buildTrapRadarCards,
  computeFourAxisCompetency,
  createDefaultRetentionState,
  generateStudentPracticeExam,
  updateRetentionStreakWithShield,
  type FsrsReviewState
} from '@packages/adaptive-engine/index';
import {
  MAX_STUDENT_EXAMS,
  createAndSaveStudentExam,
  loadStudyHubState,
  recordStudentExamAttempt,
  resetInMemoryStudyHubCache,
  saveStudyHubExamGoal
} from '@packages/offline-store/index';
import {
  getBundledLessonIds,
  loadCompiledAtlas,
  loadCompiledKnowledgeGraph,
  loadCompiledLesson,
  loadCompiledRubrics
} from '../data/contentLoader';

async function loadAllCompiledCurriculum() {
  const ids = getBundledLessonIds();
  const [lessons, atlas, graph, rubrics] = await Promise.all([
    Promise.all(ids.map((id) => loadCompiledLesson(id))),
    loadCompiledAtlas(),
    loadCompiledKnowledgeGraph(),
    loadCompiledRubrics()
  ]);
  return { lessons, atlas, graph, rubrics };
}

describe('Student Study Hub — 4-Milestone Exam Generator, 5-Exam Quota & Retention', () => {
  beforeEach(() => {
    resetInMemoryStudyHubCache();
  });

  it('generates all 4 milestones with valid structure, 30 Qs for final, citations & deep links', async () => {
    const { lessons, atlas, graph, rubrics } = await loadAllCompiledCurriculum();
    const now = new Date('2026-12-14T10:00:00Z');

    // Seed a weak FSRS card to verify 40/60 weakness targeting
    const weakNodeId = 'bai-1-lien-xo:b1-q1';
    const fsrsCards: Record<string, Partial<FsrsReviewState>> = {
      [weakNodeId]: {
        nodeId: weakNodeId,
        stability: 0.4,
        difficulty: 7.2,
        reps: 2,
        lapses: 2,
        lastReviewedAt: '2026-12-01T00:00:00Z',
        nextReviewAt: '2026-12-02T00:00:00Z'
      }
    };

    const milestones = ['quiz_15m', 'test_45m', 'midterm', 'final'] as const;
    for (const m of milestones) {
      const preset = STUDENT_EXAM_PRESETS[m];
      const exam = generateStudentPracticeExam({
        milestone: m,
        subjectFilter: 'all',
        lessons,
        atlas,
        rubrics,
        graph,
        fsrsCards,
        seed: 2026 + preset.questionCount,
        now
      });

      expect(exam.questions.length, `${m} question count`).toBe(preset.questionCount);
      expect(new Set(exam.questions.map((q) => q.id)).size, `${m} unique questions`).toBe(exam.questions.length);

      const shortAnswers = exam.questions.filter((q) => q.kind === 'short_answer');
      const geoQuestions = exam.questions.filter((q) => q.subject === 'geography');
      expect(shortAnswers.length, `${m} short answers`).toBe(preset.shortAnswerCount);
      expect(geoQuestions.length, `${m} geography questions`).toBeGreaterThanOrEqual(preset.minGeographyCount);

      for (const q of exam.questions) {
        expect(q.sourceCitation.trim().length, `${q.id} sourceCitation`).toBeGreaterThan(0);
        expect(['lesson', 'atlas']).toContain(q.remediationDeepLink.targetType);
        expect(q.remediationDeepLink.id.trim().length, `${q.id} deepLink id`).toBeGreaterThan(0);
      }
    }

    // Final exam explicitly reaches 30 questions with History + Geography + Micro-Rubric
    const finalExam = generateStudentPracticeExam({
      milestone: 'final',
      subjectFilter: 'all',
      lessons,
      atlas,
      rubrics,
      graph,
      fsrsCards,
      seed: 999,
      now
    });
    expect(finalExam.questions).toHaveLength(30);
    expect(finalExam.questions.some((q) => q.fsrsNodeId === weakNodeId && q.targetedWeakness)).toBe(true);
  });

  it('hard-locks MAX 5 student exams (EXAM_QUOTA_REACHED on 6th), deduplicates, and supports unlimited retakes', async () => {
    const { lessons, atlas, graph, rubrics } = await loadAllCompiledCurriculum();
    const usedIds: string[] = [];
    let firstExamId = '';

    for (let i = 0; i < MAX_STUDENT_EXAMS; i++) {
      const gen = generateStudentPracticeExam({
        milestone: i === 4 ? 'final' : 'quiz_15m',
        subjectFilter: 'all',
        lessons,
        atlas,
        rubrics,
        graph,
        excludeQuestionIds: usedIds,
        seed: 500 + i * 71
      });
      if (i === 1) {
        // Verify cross-envelope deduplication keeps overlap low
        const overlap = gen.questions.filter((q) => usedIds.includes(q.id)).length;
        expect(overlap).toBe(0);
      }
      usedIds.push(...gen.questions.map((q) => q.id));

      const res = await createAndSaveStudentExam(gen, new Date('2026-12-14T10:00:00Z'));
      expect(res.ok).toBe(true);
      if (res.ok && i === 0) firstExamId = res.exam.id;
    }

    // 6th exam must be rejected with EXAM_QUOTA_REACHED
    const sixthGen = generateStudentPracticeExam({
      milestone: 'quiz_15m',
      lessons,
      atlas,
      rubrics,
      graph,
      seed: 9999
    });
    const sixthRes = await createAndSaveStudentExam(sixthGen, new Date('2026-12-14T10:05:00Z'));
    expect(sixthRes.ok).toBe(false);
    if (!sixthRes.ok) {
      expect(sixthRes.errorCode).toBe('EXAM_QUOTA_REACHED');
    }

    // Unlimited retakes on envelope #1 with score progression & Zero-PII check
    const axis1 = computeFourAxisCompetency(sixthGen.questions, {}, {});
    const after1 = await recordStudentExamAttempt(
      firstExamId,
      {
        mode: 'full',
        score: 6.5,
        correctCount: 10,
        totalCount: 15,
        durationSec: 420,
        axisScores: axis1,
        wrongQuestionIds: ['q1', 'q2'],
        mcAnswers: {},
        shortAnswers: {},
        shortAnswerScores: {}
      },
      new Date('2026-12-14T10:20:00Z')
    );
    const after2 = await recordStudentExamAttempt(
      firstExamId,
      {
        mode: 'full',
        score: 8.7,
        correctCount: 13,
        totalCount: 15,
        durationSec: 360,
        axisScores: { chronology: 90, causality: 85, atlas: 100, essay: 80 },
        wrongQuestionIds: [],
        mcAnswers: {},
        shortAnswers: {},
        shortAnswerScores: {},
        answeredSovereigntyCorrectly: true
      },
      new Date('2026-12-14T10:40:00Z')
    );

    const env = after2.savedExams.find((e) => e.id === firstExamId)!;
    expect(env.attempts).toHaveLength(2);
    expect(env.attempts[0].score).toBe(6.5);
    expect(env.attempts[1].score).toBe(8.7);
    expect(after1.savedExams).toHaveLength(MAX_STUDENT_EXAMS);
    expect(after2.retention.badges).toEqual(
      expect.arrayContaining(['first_envelope', 'score_8_plus', 'full_retake_gain', 'sovereignty_guardian'])
    );

    // Zero-PII verification: serialized state must never contain personal identifiers
    const serialized = JSON.stringify(await loadStudyHubState());
    expect(serialized).not.toMatch(/studentName|email|phone|address|ipAddress/i);
  });

  it('tracks FSRS Memory Decay, Streak + Weekly Freeze Shield, and Exam Countdown 5-min mission', async () => {
    const { lessons } = await loadAllCompiledCurriculum();
    const now = new Date(2026, 11, 14, 10, 0, 0);

    // Simulate a lesson reviewed 12 days ago with low stability -> decaying retrievability < 0.72
    const decayingMap: Record<string, Partial<FsrsReviewState>> = {
      'bai-1-lien-xo:b1-q1': {
        nodeId: 'bai-1-lien-xo:b1-q1',
        stability: 0.8,
        reps: 2,
        lapses: 1,
        lastReviewedAt: new Date(2026, 11, 2, 10, 0, 0).toISOString()
      }
    };
    const heatmap = buildMasteryHeatmap(lessons, decayingMap, now);
    const bai1 = heatmap.find((c) => c.lessonId === 'bai-1-lien-xo')!;
    expect(bai1.isDecaying).toBe(true);
    expect(bai1.statusLabel).toBe('Đang mờ dần');

    // Cheat-sheet extraction
    const cheat = buildLessonCheatSheet(lessons[0]);
    expect(cheat.length).toBeGreaterThan(0);
    expect(cheat[0].sourceCitation.length).toBeGreaterThan(0);

    // Streak + Weekly Freeze Shield protects 1 missed day (Dec 10 -> Dec 12)
    let ret = createDefaultRetentionState(new Date(2026, 11, 10, 9, 0, 0));
    ret = updateRetentionStreakWithShield(ret, new Date(2026, 11, 10, 9, 0, 0)).state;
    expect(ret.streakDays).toBe(1);
    const shielded = updateRetentionStreakWithShield(ret, new Date(2026, 11, 12, 9, 0, 0));
    expect(shielded.shieldConsumed).toBe(true);
    expect(shielded.state.streakDays).toBe(2);
    expect(shielded.state.freezeShieldAvailable).toBe(false);
    expect(shielded.state.badges).toContain('shield_keeper');

    // Exam countdown mission
    const goalState = await saveStudyHubExamGoal(
      { title: 'Thi Giữa kỳ Sử - Địa', milestone: 'midterm', targetDate: '2026-12-20' },
      now
    );
    const mission = buildDailyFiveMinMission(goalState.examGoal, heatmap, 6, 1, now);
    expect(mission.daysLeft).toBe(6);
    expect(mission.tasks.length).toBeGreaterThanOrEqual(2);
  });

  it('preserves 100% Hoàng Sa (TP. Đà Nẵng) & Trường Sa (Tỉnh Khánh Hòa) sovereignty facts', async () => {
    const { lessons, atlas, graph } = await loadAllCompiledCurriculum();
    const flashcards = buildStudyFlashcards(lessons, graph, atlas, {});
    const traps = buildTrapRadarCards(lessons, atlas);

    const hsCard = flashcards.find((c) => c.frontTitle === 'Quần đảo Hoàng Sa');
    const tsCard = flashcards.find((c) => c.frontTitle === 'Quần đảo Trường Sa');
    expect(hsCard?.backAnswer).toContain('Đà Nẵng');
    expect(tsCard?.backAnswer).toContain('Khánh Hòa');

    const sovTrap = traps.find((t) => t.id === 'trap-hoang-sa-vs-truong-sa');
    expect(sovTrap).toBeDefined();
    expect(sovTrap!.leftPoints.join(' ')).toContain('Đà Nẵng');
    expect(sovTrap!.rightPoints.join(' ')).toContain('Khánh Hòa');
  });

  it('consolidates student top navbar to 3 items without standalone Ôn tập 5 phút and provides 3 study hub tabs with URL sync', () => {
    const studentNav = buildPrimaryNavItems('student', {
      enableAdaptiveReview: true,
      enablePracticeHub: true,
      enableTeacherCopilot: true
    });

    expect(studentNav).toEqual([
      { to: '/student', label: 'Bài đã học' },
      { to: '/atlas', label: 'Atlas Việt Nam' },
      { to: '/review', label: 'Tổng hợp & Luyện đề' }
    ]);
    expect(studentNav.some((item) => /Ôn tập( nhanh)? 5 phút/i.test(item.label))).toBe(false);

    const teacherNav = buildPrimaryNavItems('teacher', {
      enableAdaptiveReview: true,
      enablePracticeHub: true,
      enableTeacherCopilot: true
    });
    expect(teacherNav.map((item) => item.label)).toEqual([
      'Quản lý bài giảng',
      'Atlas Việt Nam',
      'Tổng hợp & Luyện đề',
      'Trợ lý soạn bài',
      'Hướng dẫn'
    ]);

    // 3 horizontal peer tabs inside /review
    expect(STUDY_HUB_TABS.map((t) => ({ id: t.id, label: t.label }))).toEqual([
      { id: 'summary', label: 'Sổ tay kiến thức' },
      { id: 'quick', label: 'Ôn tập nhanh 5 phút' },
      { id: 'exams', label: 'Đấu trường 5 đề mẫu' }
    ]);

    // URL `?tab=` normalization & validation for smooth tab switching & deep-link return
    expect(normalizeStudyHubTab(undefined)).toBe('summary');
    expect(normalizeStudyHubTab('invalid')).toBe('summary');
    expect(normalizeStudyHubTab('summary')).toBe('summary');
    expect(normalizeStudyHubTab('quick')).toBe('quick');
    expect(normalizeStudyHubTab('exams')).toBe('exams');

    expect(validateStudyHubSearch({})).toEqual({});
    expect(validateStudyHubSearch({ tab: 'quick' })).toEqual({ tab: 'quick' });
    expect(validateStudyHubSearch({ tab: 'exams' })).toEqual({ tab: 'exams' });
    expect(validateStudyHubSearch({ tab: 'summary' })).toEqual({ tab: 'summary' });
    expect(validateStudyHubSearch({ tab: 'unknown' })).toEqual({});

    // Due badge count reflects FSRS due / decaying cards accurately
    const now = new Date('2026-12-15T12:00:00Z');
    expect(countDueReviewCards({}, now)).toBe(0);
    expect(
      countDueReviewCards(
        {
          fresh: {
            reps: 2,
            stability: 14,
            lastReviewedAt: '2026-12-15T10:00:00Z',
            dueAt: '2026-12-25T10:00:00Z'
          },
          overdue: {
            reps: 1,
            stability: 0.5,
            lastReviewedAt: '2026-12-10T10:00:00Z',
            dueAt: '2026-12-11T10:00:00Z'
          },
          decaying: {
            reps: 2,
            stability: 0.4,
            lastReviewedAt: '2026-12-12T10:00:00Z',
            dueAt: '2026-12-20T10:00:00Z'
          }
        },
        now
      )
    ).toBe(2);

    // Verify route sources keep navbar & student header deduplicated and zero backdrop-blur
    expect(rootSrc).not.toMatch(/Ôn tập 5 phút/);
    expect(rootSrc).toContain('buildPrimaryNavItems');
    expect(rootSrc).toContain('includeSearch: false');

    expect(studentSrc).not.toMatch(/Ôn tập nhanh 5 phút/);
    expect(studentSrc).toContain('to="/review"');
    expect(studentSrc).toContain('overflow-x-clip');

    const reviewCodeOnly = reviewSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(reviewSrc).toContain('validateSearch: validateStudyHubSearch');
    expect(reviewSrc).toContain('STUDY_HUB_TABS');
    expect(reviewSrc).toContain('Ôn nhanh 5 phút hôm nay');
    expect(reviewSrc).toContain('overflow-x-clip');
    expect(reviewCodeOnly).not.toMatch(/backdrop-blur|backdrop-filter/i);
  });
});
