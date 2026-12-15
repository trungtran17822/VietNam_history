import type { LessonSummary, PracticeQuestion, PracticeStorageState } from '@schemas/index';

export interface RankDefinition {
  id: string;
  label: string;
  minXp: number;
  description: string;
}

export interface BadgeDefinition {
  id: string;
  title: string;
  description: string;
  icon: 'book' | 'layers' | 'flame' | 'trophy' | 'star' | 'shield' | 'check';
}

export const PRACTICE_RANKS: readonly RankDefinition[] = [
  { id: 'tap_su', label: 'Tập sự Sử học', minXp: 0, description: 'Khởi đầu hành trình khám phá Lịch sử 9' },
  { id: 'kham_pha', label: 'Khám phá Tư liệu', minXp: 80, description: 'Nắm vững các mốc sự kiện trọng tâm' },
  { id: 'can_ve', label: 'Chiến sĩ Cận vệ', minXp: 200, description: 'Ôn tập đều đặn và chủ động ghi nhớ' },
  { id: 'doi_truong', label: 'Đội trưởng Biên niên', minXp: 380, description: 'Thông thạo hệ thống chương trình SGK' },
  { id: 'kien_tuong', label: 'Kiện tướng Lịch sử', minXp: 650, description: 'Làm chủ toàn diện kiến thức & luyện đề' }
] as const;

export const PRACTICE_BADGES: readonly BadgeDefinition[] = [
  {
    id: 'first_summary',
    title: 'Mở trang Sử vàng',
    description: 'Hoàn thành đọc 1 bài tổng hợp kiến thức',
    icon: 'book'
  },
  {
    id: 'five_summaries',
    title: 'Đọc sâu hiểu rộng',
    description: 'Hoàn thành đọc 5 bài tổng hợp kiến thức',
    icon: 'layers'
  },
  {
    id: 'chapter_master',
    title: 'Chinh phục trọn chương',
    description: 'Đọc đủ 100% bài học trong ít nhất 1 chương SGK',
    icon: 'shield'
  },
  {
    id: 'streak_3',
    title: 'Bền bỉ 3 ngày',
    description: 'Duy trì chuỗi ôn tập 3 ngày liên tiếp',
    icon: 'flame'
  },
  {
    id: 'streak_7',
    title: 'Ngọn lửa 7 ngày',
    description: 'Duy trì chuỗi ôn tập 7 ngày liên tiếp',
    icon: 'star'
  },
  {
    id: 'perfect_score',
    title: 'Điểm 10 tuyệt đối',
    description: 'Đạt điểm 10/10 trong một đề luyện tập',
    icon: 'trophy'
  },
  {
    id: 'clean_mistakes',
    title: 'Sạch kho câu sai',
    description: 'Ôn lại và gỡ toàn bộ câu từng làm sai',
    icon: 'check'
  }
] as const;

/** Format local calendar date as YYYY-MM-DD without UTC drift. */
export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPreviousDateKey(date: Date): string {
  const prev = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  return toLocalDateKey(prev);
}

/** Update daily learning streak based on local calendar date. */
export function updateDailyStreak(
  streak: PracticeStorageState['engagement']['streak'],
  now: Date = new Date()
): PracticeStorageState['engagement']['streak'] {
  const todayKey = toLocalDateKey(now);
  if (streak.lastActiveDate === todayKey) {
    const current = Math.max(1, streak.current);
    return {
      current,
      longest: Math.max(streak.longest, current),
      lastActiveDate: todayKey
    };
  }
  const yesterdayKey = getPreviousDateKey(now);
  const nextCurrent = streak.lastActiveDate === yesterdayKey ? streak.current + 1 : 1;
  return {
    current: nextCurrent,
    longest: Math.max(streak.longest, nextCurrent),
    lastActiveDate: todayKey
  };
}

/** Resolve current rank and progress toward next rank from XP. */
export function resolveRankProgress(xp: number): {
  current: RankDefinition;
  next: RankDefinition | null;
  progressPercent: number;
  xpToNext: number;
} {
  let current = PRACTICE_RANKS[0];
  let next: RankDefinition | null = PRACTICE_RANKS[1] ?? null;

  for (let i = 0; i < PRACTICE_RANKS.length; i++) {
    if (xp >= PRACTICE_RANKS[i].minXp) {
      current = PRACTICE_RANKS[i];
      next = PRACTICE_RANKS[i + 1] ?? null;
    }
  }

  if (!next) {
    return { current, next: null, progressPercent: 100, xpToNext: 0 };
  }

  const span = Math.max(1, next.minXp - current.minXp);
  const gained = Math.max(0, xp - current.minXp);
  return {
    current,
    next,
    progressPercent: Math.min(100, Math.round((gained / span) * 100)),
    xpToNext: Math.max(0, next.minXp - xp)
  };
}

/** Evaluate all unlocked badge IDs from current practice state and curriculum summaries. */
export function evaluateUnlockedBadges(
  state: PracticeStorageState,
  summaries: readonly LessonSummary[]
): string[] {
  const unlocked = new Set(state.engagement.unlockedBadges);

  const readIds = new Set(
    Object.entries(state.readLessons)
      .filter(([, entry]) => entry.isRead)
      .map(([lessonId]) => lessonId)
  );

  if (readIds.size >= 1) unlocked.add('first_summary');
  if (readIds.size >= 5) unlocked.add('five_summaries');

  // Check whether any curriculum chapter is 100% read
  const byChapter = new Map<string, string[]>();
  for (const s of summaries) {
    const list = byChapter.get(s.chapterId) ?? [];
    list.push(s.lessonId);
    byChapter.set(s.chapterId, list);
  }
  for (const lessonIds of byChapter.values()) {
    if (lessonIds.length > 0 && lessonIds.every((id) => readIds.has(id))) {
      unlocked.add('chapter_master');
      break;
    }
  }

  if (state.engagement.streak.longest >= 3 || state.engagement.streak.current >= 3) {
    unlocked.add('streak_3');
  }
  if (state.engagement.streak.longest >= 7 || state.engagement.streak.current >= 7) {
    unlocked.add('streak_7');
  }

  if (state.savedExams.some((exam) => exam.bestScore !== null && exam.bestScore >= 10)) {
    unlocked.add('perfect_score');
  }

  const mistakeEntries = Object.values(state.mistakeBank);
  if (mistakeEntries.length > 0 && mistakeEntries.every((m) => m.resolved)) {
    unlocked.add('clean_mistakes');
  }

  return PRACTICE_BADGES.map((b) => b.id).filter((id) => unlocked.has(id));
}

/**
 * Compute per-lesson mastery percentage (0..100).
 * - Reading cards (Bối cảnh / Diễn biến / Ý nghĩa):
 *   - 60% weight when the lesson has practice questions in the bank, or 100% when no bank questions exist yet.
 * - Practice question accuracy (40% weight when bank questions exist):
 *   - Count of lesson questions answered correctly in saved exam attempts and not unresolved in mistakeBank.
 */
export function computeLessonMastery(
  lessonId: string,
  state: PracticeStorageState,
  lessonQuestions: readonly PracticeQuestion[]
): {
  percent: number;
  checkedCount: number;
  isRead: boolean;
  masteredQuestions: number;
  totalQuestions: number;
} {
  const readEntry = state.readLessons[lessonId];
  const checkedCount = readEntry?.isRead ? 3 : Math.min(3, readEntry?.checkedCards?.length ?? 0);
  const isRead = Boolean(readEntry?.isRead);
  const totalQuestions = lessonQuestions.length;

  if (totalQuestions === 0) {
    return {
      percent: Math.round((checkedCount / 3) * 100),
      checkedCount,
      isRead,
      masteredQuestions: 0,
      totalQuestions: 0
    };
  }

  // Collect correctly answered questions across saved exam attempts
  const correctlyAnswered = new Set<string>();
  const questionById = new Map(lessonQuestions.map((q) => [q.id, q]));

  for (const exam of state.savedExams) {
    const answers = exam.lastAttempt?.answers;
    if (!answers) continue;
    for (const [qId, chosenId] of Object.entries(answers)) {
      const q = questionById.get(qId);
      if (q && q.correctOptionId === chosenId) {
        correctlyAnswered.add(qId);
      }
    }
  }

  // Subtract unresolved mistakes so mastery stays honest
  for (const q of lessonQuestions) {
    const mistake = state.mistakeBank[q.id];
    if (mistake && !mistake.resolved) {
      correctlyAnswered.delete(q.id);
    } else if (mistake && mistake.resolved) {
      correctlyAnswered.add(q.id);
    }
  }

  const readScore = (checkedCount / 3) * 60;
  const quizScore = (correctlyAnswered.size / totalQuestions) * 40;
  return {
    percent: Math.min(100, Math.round(readScore + quizScore)),
    checkedCount,
    isRead,
    masteredQuestions: correctlyAnswered.size,
    totalQuestions
  };
}

/** Aggregate overall mastery and reading completion across all lessons. */
export function computeOverallSummaryStats(
  summaries: readonly LessonSummary[],
  questions: readonly PracticeQuestion[],
  state: PracticeStorageState
): {
  totalLessons: number;
  readLessonsCount: number;
  averageMasteryPercent: number;
  unresolvedMistakesCount: number;
} {
  if (summaries.length === 0) {
    return {
      totalLessons: 0,
      readLessonsCount: 0,
      averageMasteryPercent: 0,
      unresolvedMistakesCount: 0
    };
  }

  const byLesson = new Map<string, PracticeQuestion[]>();
  for (const q of questions) {
    const list = byLesson.get(q.lessonId) ?? [];
    list.push(q);
    byLesson.set(q.lessonId, list);
  }

  let readCount = 0;
  let masterySum = 0;
  for (const s of summaries) {
    const m = computeLessonMastery(s.lessonId, state, byLesson.get(s.lessonId) ?? []);
    if (m.isRead) readCount++;
    masterySum += m.percent;
  }

  const unresolvedMistakesCount = Object.values(state.mistakeBank).filter((m) => !m.resolved).length;

  return {
    totalLessons: summaries.length,
    readLessonsCount: readCount,
    averageMasteryPercent: Math.round(masterySum / summaries.length),
    unresolvedMistakesCount
  };
}
