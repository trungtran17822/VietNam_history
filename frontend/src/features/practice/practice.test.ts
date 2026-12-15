import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { MAX_SAVED_EXAMS, type LessonSummary, type PracticeQuestion } from '@schemas/index';
import { loadCompiledPracticeBank } from '../../data/contentLoader';
import {
  formatSecondsClock,
  generateExamQuestions,
  gradeExamAttempt
} from './examGenerator';
import {
  computeLessonMastery,
  computeOverallSummaryStats,
  resolveRankProgress,
  updateDailyStreak
} from './gamification';
import {
  PRACTICE_STORAGE_KEY,
  createDefaultPracticeState,
  createSavedExamSlot,
  deleteSavedExamSlot,
  loadPracticeState,
  recordExamAttempt,
  removeResolvedMistake,
  savePracticeState,
  toggleLessonReadStatus,
  toggleSummaryCardChecked
} from './practiceStore';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

const SAMPLE_SUMMARIES: LessonSummary[] = [
  {
    lessonId: 'bai-1-lien-xo',
    chapterId: 'c1',
    badgeCode: 'Bài 01',
    title: 'Bài 1. Nước Nga và Liên Xô',
    era: '1918–1945',
    overview: 'Tổng quan bài 1.',
    objectives: 'Mục tiêu bài 1.',
    textbookCitation: 'SGK Bài 1',
    status: 'draft_needs_hitl',
    cards: {
      context: { points: ['Bối cảnh 1'], sectionId: 'sec-1', sourceSection: 'Mục 1' },
      events: { points: ['Diễn biến 1'], sectionId: 'sec-1', sourceSection: 'Mục 1' },
      significance: { points: ['Ý nghĩa 1'], sectionId: 'sec-2', sourceSection: 'Mục 2' }
    },
    timelineHighlights: [],
    questionCount: 2
  },
  {
    lessonId: 'bai-2-chau-au-my',
    chapterId: 'c1',
    badgeCode: 'Bài 02',
    title: 'Bài 2. Châu Âu và nước Mỹ',
    era: '1918–1945',
    overview: 'Tổng quan bài 2.',
    objectives: 'Mục tiêu bài 2.',
    textbookCitation: 'SGK Bài 2',
    status: 'draft_needs_hitl',
    cards: {
      context: { points: ['Bối cảnh 2'], sectionId: 'sec-1', sourceSection: 'Mục 1' },
      events: { points: ['Diễn biến 2'], sectionId: 'sec-2', sourceSection: 'Mục 2' },
      significance: { points: ['Ý nghĩa 2'], sectionId: 'sec-4', sourceSection: 'Mục 4' }
    },
    timelineHighlights: [],
    questionCount: 0
  }
];

const SAMPLE_QUESTIONS: PracticeQuestion[] = [
  {
    id: 'bai-1-lien-xo:b1-q1',
    lessonId: 'bai-1-lien-xo',
    chapterId: 'c1',
    milestoneTag: '1tiet',
    bloomLevel: 'understand',
    difficultyLabel: 'Thông hiểu',
    prompt: 'Câu 1',
    options: [
      { id: 'a', text: 'A', explanation: 'Sai' },
      { id: 'b', text: 'B', explanation: 'Đúng' }
    ],
    correctOptionId: 'b',
    explanation: 'Đúng',
    sectionId: 'sec-1',
    sourceSection: 'Mục 1',
    textbookCitation: 'SGK Bài 1',
    status: 'draft_needs_hitl'
  },
  {
    id: 'bai-1-lien-xo:b1-q2',
    lessonId: 'bai-1-lien-xo',
    chapterId: 'c1',
    milestoneTag: '15p',
    bloomLevel: 'remember',
    difficultyLabel: 'Nhận biết',
    prompt: 'Câu 2',
    options: [
      { id: 'a', text: 'A', explanation: 'Đúng' },
      { id: 'b', text: 'B', explanation: 'Sai' }
    ],
    correctOptionId: 'a',
    explanation: 'Đúng',
    sectionId: 'sec-1',
    sourceSection: 'Mục 1',
    textbookCitation: 'SGK Bài 1',
    status: 'draft_needs_hitl'
  }
];

describe('practice store & gamification', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { localStorage: storage }
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: originalWindow
    });
  });

  it('auto-marks lesson as read after checking all 3 cards and unlocks badges', () => {
    let state = createDefaultPracticeState();
    const day1 = new Date(2026, 11, 14, 10, 0, 0);

    state = toggleSummaryCardChecked(state, 'bai-1-lien-xo', 'context', SAMPLE_SUMMARIES, day1);
    expect(state.readLessons['bai-1-lien-xo'].isRead).toBe(false);
    expect(state.readLessons['bai-1-lien-xo'].checkedCards).toEqual(['context']);
    expect(state.engagement.streak.current).toBe(1);

    state = toggleSummaryCardChecked(state, 'bai-1-lien-xo', 'events', SAMPLE_SUMMARIES, day1);
    state = toggleSummaryCardChecked(state, 'bai-1-lien-xo', 'significance', SAMPLE_SUMMARIES, day1);

    expect(state.readLessons['bai-1-lien-xo'].isRead).toBe(true);
    expect(state.engagement.unlockedBadges).toContain('first_summary');
    expect(state.engagement.xp).toBe(30);

    // Completing second lesson finishes chapter c1 -> unlocks chapter_master
    state = toggleLessonReadStatus(state, 'bai-2-chau-au-my', SAMPLE_SUMMARIES, day1);
    expect(state.engagement.unlockedBadges).toContain('chapter_master');
  });

  it('tracks daily streaks across consecutive days and resets after a gap', () => {
    const day1 = new Date(2026, 11, 10, 9, 0, 0);
    const day2 = new Date(2026, 11, 11, 18, 0, 0);
    const day3 = new Date(2026, 11, 12, 8, 0, 0);
    const day5 = new Date(2026, 11, 14, 8, 0, 0);

    let streak = updateDailyStreak({ current: 0, longest: 0, lastActiveDate: null }, day1);
    expect(streak).toEqual({ current: 1, longest: 1, lastActiveDate: '2026-12-10' });

    // Same day stays 1
    streak = updateDailyStreak(streak, day1);
    expect(streak.current).toBe(1);

    streak = updateDailyStreak(streak, day2);
    streak = updateDailyStreak(streak, day3);
    expect(streak).toEqual({ current: 3, longest: 3, lastActiveDate: '2026-12-12' });

    // Missed day 4 -> current resets to 1, longest stays 3
    streak = updateDailyStreak(streak, day5);
    expect(streak).toEqual({ current: 1, longest: 3, lastActiveDate: '2026-12-14' });
  });

  it('computes per-lesson mastery accurately with and without bank questions', () => {
    let state = createDefaultPracticeState();
    state = toggleLessonReadStatus(state, 'bai-1-lien-xo', SAMPLE_SUMMARIES);
    state = toggleLessonReadStatus(state, 'bai-2-chau-au-my', SAMPLE_SUMMARIES);

    // bai-1 has 2 bank questions -> 60% from reading all 3 cards + 0% quiz = 60%
    const m1 = computeLessonMastery('bai-1-lien-xo', state, SAMPLE_QUESTIONS);
    expect(m1.percent).toBe(60);

    // bai-2 has 0 bank questions -> 100% from reading all 3 cards
    const m2 = computeLessonMastery('bai-2-chau-au-my', state, []);
    expect(m2.percent).toBe(100);

    const overall = computeOverallSummaryStats(SAMPLE_SUMMARIES, SAMPLE_QUESTIONS, state);
    expect(overall.readLessonsCount).toBe(2);
    expect(overall.averageMasteryPercent).toBe(80);
  });

  it('resolves rank progression and recovers cleanly from corrupted localStorage', () => {
    expect(resolveRankProgress(0).current.id).toBe('tap_su');
    expect(resolveRankProgress(200).current.id).toBe('can_ve');
    expect(resolveRankProgress(999).progressPercent).toBe(100);

    window.localStorage.setItem(PRACTICE_STORAGE_KEY, '{broken-json');
    expect(loadPracticeState()).toEqual(createDefaultPracticeState());

    const saved = savePracticeState(toggleLessonReadStatus(createDefaultPracticeState(), 'bai-1-lien-xo', SAMPLE_SUMMARIES));
    expect(loadPracticeState()).toEqual(saved);
  });

  it('generates unique exams across all 4 milestones from the compiled practice bank (<= 30 questions)', async () => {
    const bank = await loadCompiledPracticeBank();
    const allLessonIds = bank.lessonSummaries.map((s) => s.lessonId);

    const plan15 = generateExamQuestions(bank.questions, {
      milestoneTag: '15p',
      scopeLessonIds: allLessonIds,
      difficultyMix: 'balanced',
      rng: () => 0.42
    });
    expect(plan15.questionIds).toHaveLength(10);
    expect(new Set(plan15.questionIds).size).toBe(10);
    expect(plan15.durationSec).toBe(900);
    expect(plan15.matchedMilestoneCount).toBe(10);

    const plan1Tiet = generateExamQuestions(bank.questions, {
      milestoneTag: '1tiet',
      scopeLessonIds: allLessonIds,
      difficultyMix: 'basic',
      rng: () => 0.3
    });
    expect(plan1Tiet.questionIds).toHaveLength(20);
    expect(new Set(plan1Tiet.questionIds).size).toBe(20);

    const planCuoiKy = generateExamQuestions(bank.questions, {
      milestoneTag: 'cuoiky',
      scopeLessonIds: allLessonIds,
      difficultyMix: 'challenge',
      rng: () => 0.7
    });
    expect(planCuoiKy.questionIds).toHaveLength(30);
    expect(new Set(planCuoiKy.questionIds).size).toBe(30);
    expect(formatSecondsClock(planCuoiKy.durationSec)).toBe('45:00');
  });

  it('enforces max 5 saved exam slots, tracks best score, records mistakes and resolves them after 2 correct answers', () => {
    let state = createDefaultPracticeState();
    const createdIds: string[] = [];

    for (let i = 0; i < MAX_SAVED_EXAMS; i++) {
      const res = createSavedExamSlot(state, {
        name: `Đề mẫu ${i + 1}`,
        milestoneTag: '15p',
        durationSec: 900,
        difficultyMix: 'balanced',
        scopeLessonIds: ['bai-1-lien-xo'],
        questionIds: ['bai-1-lien-xo:b1-q1', 'bai-1-lien-xo:b1-q2']
      });
      expect(res.slot).not.toBeNull();
      state = res.state;
      createdIds.push(res.slot!.id);
    }
    expect(state.savedExams).toHaveLength(MAX_SAVED_EXAMS);

    // 6th slot must be rejected cleanly
    const sixth = createSavedExamSlot(state, {
      name: 'Đề thứ 6',
      milestoneTag: '15p',
      durationSec: 900,
      difficultyMix: 'balanced',
      scopeLessonIds: ['bai-1-lien-xo'],
      questionIds: ['bai-1-lien-xo:b1-q1']
    });
    expect(sixth.slot).toBeNull();
    expect(sixth.error).toContain('5/5');

    // Attempt 1: 1/2 correct (5.0/10) -> records 1 mistake
    const targetId = createdIds[0];
    const attempt1 = recordExamAttempt(
      state,
      {
        examId: targetId,
        questions: SAMPLE_QUESTIONS,
        answers: {
          'bai-1-lien-xo:b1-q1': 'b', // correct
          'bai-1-lien-xo:b1-q2': 'b' // wrong
        },
        durationUsedSec: 120
      },
      SAMPLE_SUMMARIES
    );
    expect(attempt1.score).toBe(5);
    expect(attempt1.isNewRecord).toBe(false);
    expect(attempt1.state.mistakeBank['bai-1-lien-xo:b1-q2'].resolved).toBe(false);
    expect(attempt1.state.mistakeBank['bai-1-lien-xo:b1-q2'].wrongCount).toBe(1);

    // Attempt 2: 2/2 correct (10.0/10) -> breaks record, unlocks perfect_score, consecutiveCorrect = 1
    const attempt2 = recordExamAttempt(
      attempt1.state,
      {
        examId: targetId,
        questions: SAMPLE_QUESTIONS,
        answers: {
          'bai-1-lien-xo:b1-q1': 'b',
          'bai-1-lien-xo:b1-q2': 'a'
        },
        durationUsedSec: 95
      },
      SAMPLE_SUMMARIES
    );
    expect(attempt2.score).toBe(10);
    expect(attempt2.isNewRecord).toBe(true);
    expect(attempt2.newlyUnlockedBadges).toContain('perfect_score');
    expect(attempt2.state.mistakeBank['bai-1-lien-xo:b1-q2'].consecutiveCorrect).toBe(1);
    expect(attempt2.state.mistakeBank['bai-1-lien-xo:b1-q2'].resolved).toBe(false);

    // Mistake review session: 2nd consecutive correct answer resolves mistake & unlocks clean_mistakes
    const reviewPass = recordExamAttempt(
      attempt2.state,
      {
        examId: null,
        questions: [SAMPLE_QUESTIONS[1]],
        answers: { 'bai-1-lien-xo:b1-q2': 'a' },
        durationUsedSec: 20,
        isMistakeReview: true
      },
      SAMPLE_SUMMARIES
    );
    expect(reviewPass.resolvedMistakeIds).toEqual(['bai-1-lien-xo:b1-q2']);
    expect(reviewPass.state.mistakeBank['bai-1-lien-xo:b1-q2'].resolved).toBe(true);
    expect(reviewPass.newlyUnlockedBadges).toContain('clean_mistakes');

    // Clean up resolved mistake & delete one saved slot
    let cleaned = removeResolvedMistake(reviewPass.state, 'bai-1-lien-xo:b1-q2');
    expect(cleaned.mistakeBank['bai-1-lien-xo:b1-q2']).toBeUndefined();
    cleaned = deleteSavedExamSlot(cleaned, targetId);
    expect(cleaned.savedExams).toHaveLength(MAX_SAVED_EXAMS - 1);

    // Verify grading helper
    const graded = gradeExamAttempt(SAMPLE_QUESTIONS, { 'bai-1-lien-xo:b1-q1': 'b' });
    expect(graded.correctCount).toBe(1);
    expect(graded.wrongQuestionIds).toEqual(['bai-1-lien-xo:b1-q2']);
  });
});
