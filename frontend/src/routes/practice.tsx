import { Link, createFileRoute } from '@tanstack/react-router';
import {
  AlertCircle,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Flame,
  Layers,
  Shield,
  Sparkles,
  Star,
  Trophy
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MAX_SAVED_EXAMS,
  type MilestoneTag,
  type PracticeBank,
  type PracticeQuestion,
  type PracticeStorageState,
  type SavedExamSlot
} from '@schemas/index';
import { isFeatureEnabled } from '../config/featureFlags';
import { loadCompiledPracticeBank } from '../data/contentLoader';
import { ExamBuilderTab, type StartExamRequest } from '../features/practice/ExamBuilderTab';
import { ExamRunnerView, type ActiveExamSession } from '../features/practice/ExamRunnerView';
import type { DifficultyMix } from '../features/practice/examGenerator';
import {
  PRACTICE_BADGES,
  computeOverallSummaryStats,
  resolveRankProgress,
  toLocalDateKey,
  type BadgeDefinition
} from '../features/practice/gamification';
import { useDirection, useIndicator } from '../lib/use-motion';
import { KnowledgeSummaryTab } from '../features/practice/KnowledgeSummaryTab';
import { MistakeVaultTab } from '../features/practice/MistakeVaultTab';
import {
  createSavedExamSlot,
  deleteSavedExamSlot,
  loadPracticeState,
  recordExamAttempt,
  removeResolvedMistake,
  savePracticeState,
  toggleLessonReadStatus,
  toggleSummaryCardChecked,
  type RecordAttemptOutcome,
  type SummaryCardKey
} from '../features/practice/practiceStore';

export const Route = createFileRoute('/practice')({ component: PracticeHubPage });

type HubTab = 'summary' | 'exams' | 'mistakes';
const HUB_TAB_ORDER: readonly HubTab[] = ['summary', 'exams', 'mistakes'];

function BadgeIcon({ kind, className }: { kind: BadgeDefinition['icon']; className?: string }) {
  switch (kind) {
    case 'book':
      return <BookOpen className={className} aria-hidden="true" />;
    case 'layers':
      return <Layers className={className} aria-hidden="true" />;
    case 'flame':
      return <Flame className={className} aria-hidden="true" />;
    case 'trophy':
      return <Trophy className={className} aria-hidden="true" />;
    case 'star':
      return <Star className={className} aria-hidden="true" />;
    case 'shield':
      return <Shield className={className} aria-hidden="true" />;
    case 'check':
      return <CheckCircle2 className={className} aria-hidden="true" />;
  }
}

function PracticeHubPage() {
  const hubEnabled = isFeatureEnabled('enablePracticeHub');
  const [activeTab, setActiveTab] = useState<HubTab>('summary');
  const hubTabsRef = useIndicator<HTMLDivElement>(activeTab);
  const hubDir = useDirection(HUB_TAB_ORDER.indexOf(activeTab));
  const [bank, setBank] = useState<PracticeBank | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [practiceState, setPracticeState] = useState<PracticeStorageState>(() => loadPracticeState());
  const [activeSession, setActiveSession] = useState<ActiveExamSession | null>(null);
  const [sessionCounter, setSessionCounter] = useState(0);

  useEffect(() => {
    if (!hubEnabled) return;
    let alive = true;
    setLoading(true);
    setError(null);
    loadCompiledPracticeBank()
      .then((loaded) => {
        if (!alive) return;
        setBank(loaded);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu tổng hợp kiến thức.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [hubEnabled]);

  const summaries = bank?.lessonSummaries ?? [];
  const questions = bank?.questions ?? [];

  const questionMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const resolveQuestionsByIds = useCallback(
    (ids: readonly string[]): PracticeQuestion[] =>
      ids.map((id) => questionMap.get(id)).filter((q): q is PracticeQuestion => Boolean(q)),
    [questionMap]
  );

  const overallStats = useMemo(
    () => computeOverallSummaryStats(summaries, questions, practiceState),
    [summaries, questions, practiceState]
  );

  const rankInfo = useMemo(
    () => resolveRankProgress(practiceState.engagement.xp),
    [practiceState.engagement.xp]
  );

  const unlockedSet = useMemo(
    () => new Set(practiceState.engagement.unlockedBadges),
    [practiceState.engagement.unlockedBadges]
  );

  const studiedToday = practiceState.engagement.streak.lastActiveDate === toLocalDateKey();

  const handleToggleCard = (lessonId: string, cardKey: SummaryCardKey) => {
    setPracticeState((prev) => savePracticeState(toggleSummaryCardChecked(prev, lessonId, cardKey, summaries)));
  };

  const handleToggleLessonRead = (lessonId: string) => {
    setPracticeState((prev) => savePracticeState(toggleLessonReadStatus(prev, lessonId, summaries)));
  };

  const launchSession = useCallback((nextSession: ActiveExamSession) => {
    if (nextSession.questions.length === 0) return;
    setActiveSession(nextSession);
    setSessionCounter((c) => c + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleCreateAndStartSlot = (input: {
    name: string;
    milestoneTag: MilestoneTag;
    durationSec: number;
    difficultyMix: DifficultyMix;
    scopeLessonIds: string[];
    questionIds: string[];
  }) => {
    const res = createSavedExamSlot(practiceState, input);
    if (!res.slot) return;
    const saved = savePracticeState(res.state);
    setPracticeState(saved);
    launchSession({
      examSlotId: res.slot.id,
      title: res.slot.name,
      milestoneTag: res.slot.milestoneTag,
      durationSec: res.slot.durationSec,
      questions: resolveQuestionsByIds(res.slot.questionIds),
      mode: 'exam'
    });
  };

  const handleStartTransientExam = (req: StartExamRequest) => {
    launchSession({
      examSlotId: null,
      title: req.title,
      milestoneTag: req.milestoneTag,
      durationSec: req.durationSec,
      questions: resolveQuestionsByIds(req.questionIds),
      mode: req.mode,
      initialAnswers: req.initialAnswers,
      initialDurationUsedSec: req.initialDurationUsedSec
    });
  };

  const handleStartSavedExam = (slot: SavedExamSlot, mode: 'exam' | 'review_last') => {
    launchSession({
      examSlotId: slot.id,
      title: slot.name,
      milestoneTag: slot.milestoneTag,
      durationSec: slot.durationSec,
      questions: resolveQuestionsByIds(slot.questionIds),
      mode,
      initialAnswers: mode === 'review_last' ? slot.lastAttempt?.answers : undefined,
      initialDurationUsedSec: mode === 'review_last' ? slot.lastAttempt?.durationUsedSec : 0
    });
  };

  const handleDeleteSlot = (examId: string) => {
    setPracticeState((prev) => savePracticeState(deleteSavedExamSlot(prev, examId)));
  };

  const handleStartMistakeReview = (questionIds: string[], title: string) => {
    const resolved = resolveQuestionsByIds(questionIds);
    if (resolved.length === 0) return;
    launchSession({
      examSlotId: null,
      title,
      milestoneTag: '15p',
      durationSec: Math.max(300, resolved.length * 60),
      questions: resolved,
      mode: 'mistake_review'
    });
  };

  const handleRemoveResolvedMistake = (questionId: string) => {
    setPracticeState((prev) => savePracticeState(removeResolvedMistake(prev, questionId)));
  };

  const handleSubmitAttempt = useCallback(
    (payload: {
      examId: string | null;
      questions: readonly PracticeQuestion[];
      answers: Record<string, string>;
      durationUsedSec: number;
      isMistakeReview: boolean;
    }): RecordAttemptOutcome => {
      const current = loadPracticeState();
      const outcome = recordExamAttempt(current, payload, summaries);
      const saved = savePracticeState(outcome.state);
      setPracticeState(saved);
      return { ...outcome, state: saved };
    },
    [summaries]
  );

  if (!hubEnabled) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10">
        <p className="rounded-2xl border border-[#CDBF9F] bg-white p-6 text-center text-sm text-[#6B6256]">
          Tính năng Tổng hợp Kiến thức &amp; Luyện Đề đang tắt qua Feature Flag (`enablePracticeHub=0`).
        </p>
      </main>
    );
  }

  // Dedicated focus view while taking or reviewing an exam
  if (activeSession) {
    return (
      <main id="view-practice-runner" className="app-view active mx-auto max-w-6xl px-3 pb-14 pt-6 sm:px-4 sm:pt-8">
        <ExamRunnerView
          key={sessionCounter}
          session={activeSession}
          summaries={summaries}
          onSubmitAttempt={handleSubmitAttempt}
          onExit={() => setActiveSession(null)}
          onRetake={() =>
            launchSession({
              ...activeSession,
              mode: activeSession.mode === 'mistake_review' ? 'mistake_review' : 'exam',
              initialAnswers: undefined,
              initialDurationUsedSec: 0
            })
          }
          onReviewWrongQuestions={(wrongIds) =>
            handleStartMistakeReview(wrongIds, `Ôn lại ${wrongIds.length} câu vừa sai`)
          }
        />
      </main>
    );
  }

  return (
    <main id="view-practice-hub" className="app-view active mx-auto max-w-6xl px-3 pb-14 pt-6 sm:px-4 sm:pt-8">
      {/* Museum Deep-Forest Hero & Gamification Strip */}
      <section
        aria-label="Tổng quan tiến độ, chuỗi ngày ôn tập và huy hiệu"
        className="overflow-hidden rounded-3xl bg-[#0A2920] p-5 text-white shadow-md sm:p-7"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#E6C77A]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Lịch sử 9 · Chân trời sáng tạo · Lưu cục bộ
            </p>
            <h1 className="mt-1.5 font-heading text-2xl font-bold leading-tight text-white sm:text-3xl">
              Tổng hợp Kiến thức &amp; Luyện Đề
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-white/80">
              Ôn gọn trọng tâm Bối cảnh – Diễn biến – Ý nghĩa của từng bài học, tạo bộ đề mẫu theo 4 mốc kiểm tra và giữ chuỗi ôn tập mỗi ngày.
            </p>
          </div>
          <Link
            to="/review"
            search={{ tab: 'quick' }}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-[#E6C77A]/50 bg-white/10 px-4 py-2 text-xs font-semibold text-[#E6C77A] no-underline transition-colors hover:bg-[#E6C77A] hover:text-[#0A2920]"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            Ôn tập nhanh 5 phút
          </Link>
        </div>

        {/* 3 Core Stat Cards: Overall Mastery, Daily Streak, Rank & XP */}
        <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          {/* Overall Mastery */}
          <div className="rounded-2xl border border-white/15 bg-white/8 p-4">
            <div className="flex items-center justify-between text-xs text-white/80">
              <span>Tiến độ thông thạo</span>
              <span className="font-body text-base font-bold tabular-nums text-[#E6C77A]">
                {overallStats.averageMasteryPercent}%
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-[#E6C77A] transition-all duration-300"
                style={{ width: `${overallStats.averageMasteryPercent}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-white/75">
              Đã đọc <strong className="tabular-nums text-white">{overallStats.readLessonsCount}</strong> /{' '}
              <span className="tabular-nums">{overallStats.totalLessons}</span> bài tổng hợp
            </p>
          </div>

          {/* Daily Streak */}
          <div className="rounded-2xl border border-white/15 bg-white/8 p-4">
            <div className="flex items-center justify-between text-xs text-white/80">
              <span>Chuỗi ngày ôn tập</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  studiedToday ? 'bg-[#E6C77A] text-[#0A2920]' : 'bg-white/15 text-white/80'
                }`}
              >
                {studiedToday ? 'Đã ôn hôm nay' : 'Chưa ôn hôm nay'}
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <Flame
                className={`h-6 w-6 shrink-0 ${
                  practiceState.engagement.streak.current > 0 ? 'text-[#E6C77A]' : 'text-white/40'
                }`}
                aria-hidden="true"
              />
              <span className="font-body text-2xl font-bold tabular-nums text-white">
                {practiceState.engagement.streak.current} ngày
              </span>
            </div>
            <p className="mt-1.5 text-xs text-white/75">
              Kỷ lục cao nhất: <strong className="tabular-nums text-white">{practiceState.engagement.streak.longest} ngày</strong>
            </p>
          </div>

          {/* Rank & XP */}
          <div className="rounded-2xl border border-white/15 bg-white/8 p-4">
            <div className="flex items-center justify-between gap-2 text-xs text-white/80">
              <span className="inline-flex items-center gap-1.5 truncate">
                <Award className="h-4 w-4 shrink-0 text-[#E6C77A]" aria-hidden="true" />
                <span>Quân hàm hiện tại</span>
              </span>
              <span className="shrink-0 font-body font-bold tabular-nums text-[#E6C77A]">
                {practiceState.engagement.xp} XP
              </span>
            </div>
            <p className="mt-1.5 truncate font-heading text-lg font-bold text-white">{rankInfo.current.label}</p>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-[#E6C77A] transition-all duration-300"
                style={{ width: `${rankInfo.progressPercent}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-white/75">
              {rankInfo.next
                ? `Còn ${rankInfo.xpToNext} XP để lên ${rankInfo.next.label}`
                : 'Đã đạt bậc cao nhất của Chạm Sử'}
            </p>
          </div>
        </div>

        {/* Badges Shelf */}
        <div className="mt-4 rounded-2xl border border-white/12 bg-black/15 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#E6C77A]">
              Huy hiệu đạt được ({unlockedSet.size}/{PRACTICE_BADGES.length})
            </h2>
            <span className="text-[11px] text-white/70">Đọc thẻ kiến thức &amp; luyện đề để mở khoá</span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {PRACTICE_BADGES.map((badge) => {
              const unlocked = unlockedSet.has(badge.id);
              return (
                <div
                  key={badge.id}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
                    unlocked
                      ? 'border-[#E6C77A]/60 bg-[#E6C77A]/15 text-white'
                      : 'border-white/10 bg-white/5 text-white/80'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      unlocked ? 'bg-[#E6C77A] text-[#0A2920]' : 'bg-white/10 text-white/50'
                    }`}
                  >
                    <BadgeIcon kind={badge.icon} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className={`truncate text-xs font-bold ${unlocked ? 'text-white' : 'text-white/70'}`}>
                      {badge.title}
                    </p>
                    <p className="line-clamp-2 text-[11px]">{badge.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Return-Rate Reminder Banner for Unresolved Mistakes */}
      {!loading && overallStats.unresolvedMistakesCount > 0 && activeTab !== 'mistakes' && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C99A63] bg-[#F3E1C9]/70 px-4 py-3 text-xs text-[#4D2C12]">
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#9E2A22]" aria-hidden="true" />
            <span>
              Bạn đang có <strong>{overallStats.unresolvedMistakesCount} câu từng làm sai</strong> trong Kho câu sai — ôn lại ngay để giữ vững kiến thức!
            </span>
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('mistakes')}
            className="min-h-[38px] rounded-xl bg-[#0A2920] px-3.5 py-1.5 font-semibold text-white hover:bg-[#144234]"
          >
            Mở Kho câu sai
          </button>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div
        ref={hubTabsRef}
        className="seg-tabs ind-host ind-pill mt-5 flex flex-wrap items-center gap-2 border-b border-[#CDBF9F] pb-3"
        role="tablist"
        aria-label="Chuyển khu vực ôn tập"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'summary'}
          onClick={() => setActiveTab('summary')}
          className={`seg-item inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors sm:text-sm ${
            activeTab === 'summary'
              ? 'bg-[#0A2920] text-white shadow-sm'
              : 'border border-transparent bg-transparent text-[#0A2920] hover:bg-[#0A2920]/[0.07]'
          }`}
        >
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          <span>Tổng hợp Kiến thức</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
              activeTab === 'summary' ? 'bg-white/20 text-[#E6C77A]' : 'bg-[#F7F2E7] text-[#0A2920]'
            }`}
          >
            {overallStats.readLessonsCount}/{overallStats.totalLessons}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'exams'}
          onClick={() => setActiveTab('exams')}
          className={`seg-item inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors sm:text-sm ${
            activeTab === 'exams'
              ? 'bg-[#0A2920] text-white shadow-sm'
              : 'border border-transparent bg-transparent text-[#0A2920] hover:bg-[#0A2920]/[0.07]'
          }`}
        >
          <ClipboardList className="h-4 w-4" aria-hidden="true" />
          <span>Luyện Đề Mẫu</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
              activeTab === 'exams' ? 'bg-white/20 text-[#E6C77A]' : 'bg-[#F7F2E7] text-[#0A2920]'
            }`}
          >
            {practiceState.savedExams.length}/{MAX_SAVED_EXAMS}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'mistakes'}
          onClick={() => setActiveTab('mistakes')}
          className={`seg-item inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors sm:text-sm ${
            activeTab === 'mistakes'
              ? 'bg-[#0A2920] text-white shadow-sm'
              : 'border border-transparent bg-transparent text-[#0A2920] hover:bg-[#0A2920]/[0.07]'
          }`}
        >
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <span>Ôn lại câu sai</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
              activeTab === 'mistakes'
                ? 'bg-white/20 text-[#E6C77A]'
                : overallStats.unresolvedMistakesCount > 0
                  ? 'bg-[#FBF0E8] text-[#9E2A22]'
                  : 'bg-[#F7F2E7] text-[#0A2920]'
            }`}
          >
            {overallStats.unresolvedMistakesCount}
          </span>
        </button>
      </div>

      {/* Main Content Area */}
      <div key={activeTab} className="panel-swap mt-5" data-dir={hubDir}>
        {loading ? (
          <div className="rounded-2xl border border-[#CDBF9F] bg-white p-10 text-center text-sm text-[#6B6256]">
            Đang tải dữ liệu tổng hợp kiến thức &amp; ngân hàng câu hỏi…
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-[#9E2A22]/35 bg-[#FFF6F2] p-6 text-center text-sm text-[#9E2A22]">
            {error}
          </div>
        ) : activeTab === 'summary' ? (
          <KnowledgeSummaryTab
            summaries={summaries}
            questions={questions}
            state={practiceState}
            onToggleCard={handleToggleCard}
            onToggleLessonRead={handleToggleLessonRead}
          />
        ) : activeTab === 'exams' ? (
          <ExamBuilderTab
            summaries={summaries}
            questions={questions}
            state={practiceState}
            onCreateAndStartSlot={handleCreateAndStartSlot}
            onStartTransientExam={handleStartTransientExam}
            onStartSavedExam={handleStartSavedExam}
            onDeleteSlot={handleDeleteSlot}
          />
        ) : (
          <MistakeVaultTab
            summaries={summaries}
            questions={questions}
            state={practiceState}
            onStartMistakeReview={handleStartMistakeReview}
            onRemoveResolvedMistake={handleRemoveResolvedMistake}
          />
        )}
      </div>
    </main>
  );
}
