/**
 * Quick Review 5 phút (`#/review`) — Client-side FSRS Adaptive Review + Edge-AI Worker Semantic Lookup.
 * - Up to 5 questions: due ones first, then new ones from the lessons the student has studied. May be none today.
 * - A missed question is asked once more at the end of the session, after its explanation (not scored).
 * - Persists updated FSRS state in `packages/offline-store` and enqueues Zero-PII telemetry.
 * - On wrong answers, renders an instant Deep-Link Remediation button ("Xem lại trên Sa bàn / Atlas").
 * - Displays per-topic mastery progress & wakes Dedicated Edge-AI Worker lazily (auto-terminates after 90s idle).
 */
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Flame, Shield, Sparkles } from 'lucide-react';
import type { CompiledAtlas, CompiledLesson, GraphDeepLink, KnowledgeGraph, RubricBank } from '@schemas/index';
import { isFeatureEnabled } from '../config/featureFlags';
import {
  getBundledLessonIds,
  loadCompiledAtlas,
  loadCompiledKnowledgeGraph,
  loadCompiledLesson,
  loadCompiledRubrics
} from '../data/contentLoader';
import { ratingForAnswer, recordExamAnswers, saveReview, studiedLessonIds } from '../lib/lesson-mastery';
import { saveLessonProgress } from '../lib/storage';
import {
  MAX_STUDENT_EXAMS,
  createAndSaveStudentExam,
  createEmptyStudyHubState,
  getAllFsrsCards,
  loadStudyHubState,
  recordStudentExamAttempt,
  recordStudyHubActivity,
  saveStudyHubExamGoal,
  type FsrsCardState,
  type SavedStudentExamEnvelope,
  type StudentStudyHubState
} from '@packages/offline-store/index';
import {
  buildDailyFiveMinMission,
  buildMasteryHeatmap,
  buildStudyFlashcards,
  generateQuickReviewSession,
  nextReviewAt,
  type ExamGoalConfig,
  type GeneratedStudentExam,
  type QuickReviewQuestion,
  type StudentExamMilestone,
  type SubjectFilter
} from '@packages/adaptive-engine/index';
import { workerClient } from '@packages/edge-ai/workerClient';
import type { SemanticHit } from '@packages/edge-ai/hybridScorer';
import {
  STUDY_HUB_TABS,
  clearRemediationReturnTab,
  countDueReviewCards,
  normalizeStudyHubTab,
  saveRemediationReturnTab,
  validateStudyHubSearch,
  type StudyHubTab
} from '../lib/studyHubNav';
import { Icon } from '../components/ui';
import { useIndicator } from '../lib/use-motion';

const LazyKnowledgeSummaryPanel = lazy(() =>
  import('../components/study-hub/KnowledgeSummaryPanel').then((m) => ({ default: m.KnowledgeSummaryPanel }))
);
const LazyExamArenaPanel = lazy(() =>
  import('../components/study-hub/ExamArenaPanel').then((m) => ({ default: m.ExamArenaPanel }))
);
const LazyExamRunnerModal = lazy(() =>
  import('../components/study-hub/ExamRunnerModal').then((m) => ({ default: m.ExamRunnerModal }))
);

type SessionQuestion = QuickReviewQuestion & { retry?: boolean };

const DAY_MS = 86_400_000;

/** "hôm nay", "ngày mai", "sau 5 ngày": calendar days, as a student counts them. */
function inDays(at: Date, now: Date = new Date()): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(at) - midnight(now)) / DAY_MS);
  return days <= 0 ? 'hôm nay' : days === 1 ? 'ngày mai' : `sau ${days} ngày`;
}

/** One line that tells the student why this question is here. */
function whyAsked(q: SessionQuestion): string {
  if (q.retry) return 'Hỏi lại câu em vừa sai';
  if (q.reason === 'new') return q.subject === 'geography' ? 'Câu mới từ Atlas' : 'Câu mới';
  const when = q.reason === 'due' ? 'Đến hạn ôn' : 'Ôn sớm';
  return q.lapses > 0 ? `${when} · Từng sai ${q.lapses} lần` : when;
}

export const Route = createFileRoute('/review')({
  validateSearch: validateStudyHubSearch,
  component: QuickReviewPage
});

function QuickReviewPage() {
  const navigate = useNavigate();
  const { tab: searchTab } = Route.useSearch();
  const adaptiveEnabled = isFeatureEnabled('enableAdaptiveReview');
  const practiceHubEnabled = isFeatureEnabled('enablePracticeHub');
  const studyHubEnabled = adaptiveEnabled || practiceHubEnabled;
  const edgeAiEnabled = isFeatureEnabled('enableEdgeAiWorker');

  const [loading, setLoading] = useState(true);
  const [hubTab, setHubTab] = useState<StudyHubTab>(() => normalizeStudyHubTab(searchTab));
  const hubTabsRef = useIndicator<HTMLDivElement>(hubTab);
  const [subject, setSubject] = useState<SubjectFilter>('all');
  const [lessons, setLessons] = useState<CompiledLesson[]>([]);
  const [atlas, setAtlas] = useState<CompiledAtlas | null>(null);
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  const [rubrics, setRubrics] = useState<RubricBank | null>(null);
  const [hubState, setHubState] = useState<StudentStudyHubState>(() => createEmptyStudyHubState());
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalTitle, setGoalTitle] = useState('Thi Giữa kỳ Lịch sử & Địa lý 9');
  const [goalMilestone, setGoalMilestone] = useState<StudentExamMilestone>('midterm');
  const [goalDate, setGoalDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [runningExam, setRunningExam] = useState<{
    envelope: SavedStudentExamEnvelope;
    mode: 'full' | 'wrong_only';
    runKey: number;
  } | null>(null);
  const [fsrsCards, setFsrsCards] = useState<Record<string, FsrsCardState>>({});
  const [questions, setQuestions] = useState<SessionQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [pickedOptionId, setPickedOptionId] = useState<string | null>(null);
  const [results, setResults] = useState<Array<{ question: SessionQuestion; isCorrect: boolean }>>([]);
  // The card as it was before the current answer, so "Em đoán" can rate the answer again from there.
  const cardBeforeRef = useRef<FsrsCardState | null>(null);
  const [guessed, setGuessed] = useState(false);
  // Read once per session: it parses the whole lesson store, too slow to repeat after every answer.
  const [studied, setStudied] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [semanticHits, setSemanticHits] = useState<SemanticHit[]>([]);
  const [searchLatency, setSearchLatency] = useState<number | null>(null);
  // Search runs on every keystroke and answers can arrive out of order (Worker start-up): only the
  // latest query may write the results.
  const searchSeq = useRef(0);
  const questionStartRef = useRef<number>(Date.now());

  const loadSession = async (nextSubject: SubjectFilter = subject) => {
    setLoading(true);
    try {
      const ids = getBundledLessonIds();
      const [loadedLessons, loadedAtlas, loadedGraph, loadedRubrics, storedCards, loadedHub] = await Promise.all([
        lessons.length ? Promise.resolve(lessons) : Promise.all(ids.map((id) => loadCompiledLesson(id))),
        atlas ? Promise.resolve(atlas) : loadCompiledAtlas(),
        graph ? Promise.resolve(graph) : loadCompiledKnowledgeGraph(),
        rubrics ? Promise.resolve(rubrics) : loadCompiledRubrics(),
        getAllFsrsCards(),
        loadStudyHubState()
      ]);
      const cardMap: Record<string, FsrsCardState> = {};
      for (const c of storedCards) cardMap[c.nodeId] = c;
      const studiedIds = studiedLessonIds(cardMap);
      setStudied(studiedIds);
      const session = generateQuickReviewSession(
        { fsrsCards: cardMap },
        loadedGraph,
        5,
        loadedLessons,
        new Date(),
        { subject: nextSubject, atlas: loadedAtlas, studiedLessonIds: studiedIds }
      );
      setLessons(loadedLessons);
      setAtlas(loadedAtlas);
      setGraph(loadedGraph);
      setRubrics(loadedRubrics);
      setHubState(loadedHub);
      if (loadedHub.examGoal) {
        setGoalTitle(loadedHub.examGoal.title);
        setGoalMilestone(loadedHub.examGoal.milestone);
        setGoalDate(loadedHub.examGoal.targetDate);
      }
      setFsrsCards(cardMap);
      setQuestions(session);
      setQIndex(0);
      setPickedOptionId(null);
      setGuessed(false);
      setResults([]);
      questionStartRef.current = Date.now();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setHubTab(normalizeStudyHubTab(searchTab));
    clearRemediationReturnTab();
  }, [searchTab]);

  useEffect(() => {
    if (!studyHubEnabled) return;
    workerClient.configure({ indexUrl: `${import.meta.env.BASE_URL}compiled/semantic-index.json` });
    void loadSession();
  }, [studyHubEnabled]);

  const handleSelectTab = (nextTab: StudyHubTab) => {
    setHubTab(nextTab);
    setRunningExam(null);
    void navigate({
      to: '/review',
      search: { tab: nextTab },
      replace: true,
      resetScroll: false
    });
  };

  const currentQuestion = questions[qIndex] ?? null;
  const finished = !loading && questions.length > 0 && qIndex >= questions.length;
  const scored = results.filter((r) => !r.question.retry);
  const missed = scored.filter((r) => !r.isCorrect);
  const nextReview = useMemo(() => nextReviewAt(fsrsCards), [fsrsCards]);

  const pickedOption = useMemo(
    () => currentQuestion?.options.find((o) => o.id === pickedOptionId) ?? null,
    [currentQuestion, pickedOptionId]
  );

  const handleChooseOption = async (optionId: string) => {
    if (!currentQuestion || pickedOptionId) return;
    setPickedOptionId(optionId);
    const chosen = currentQuestion.options.find((o) => o.id === optionId);
    const isCorrect = Boolean(chosen?.isCorrect);
    const latencyMs = Math.max(0, Math.min(3600000, Date.now() - questionStartRef.current));

    const question = currentQuestion;
    cardBeforeRef.current = fsrsCards[question.nodeId] ?? null;
    setResults((prevRes) => [...prevRes, { question, isCorrect }]);
    if (!isCorrect && !question.retry) {
      // Same knowledge, options in another order: the student has to recall it, not the position.
      setQuestions((list) => [...list, { ...question, options: [...question.options].reverse(), retry: true }]);
    }
    const storedCard = await saveReview(question.nodeId, ratingForAnswer(isCorrect), new Date(), cardBeforeRef.current);
    setFsrsCards((prevMap) => ({ ...prevMap, [storedCard.nodeId]: storedCard }));
    try {
      const { state: updatedHub } = await recordStudyHubActivity();
      setHubState(updatedHub);
    } catch {
      // Offline / private storage safe fallback
    }

    // The class's anonymous answers (a joined class session, or the LAN relay): lib/class-telemetry.ts.
    // A retry comes right after the explanation, so it says nothing about what the class knows.
    if (question.retry) return;
    void import('../lib/class-telemetry').then((m) =>
      m.recordClassAttempt({ nodeId: question.nodeId, isCorrect, latencyMs })
    );
  };

  // A right answer by luck is not knowledge: rate it Hard, so the question comes back in a day, not in three.
  const handleGuessed = async () => {
    if (!currentQuestion || guessed) return;
    setGuessed(true);
    const card = await saveReview(currentQuestion.nodeId, 2, new Date(), cardBeforeRef.current);
    setFsrsCards((prevMap) => ({ ...prevMap, [card.nodeId]: card }));
  };

  const handleNext = () => {
    setPickedOptionId(null);
    setGuessed(false);
    setQIndex((i) => i + 1);
    questionStartRef.current = Date.now();
  };

  const openRemediationDeepLink = (q: QuickReviewQuestion) => {
    openGraphDeepLink(q.deepLink);
  };

  const openGraphDeepLink = (link: GraphDeepLink) => {
    saveRemediationReturnTab(hubTab);
    if (link.targetType === 'atlas') {
      void navigate({ to: '/atlas', search: { place: link.id } });
      return;
    }
    const targetLesson = lessons.find((l) => l.id === link.id);
    const sections = (targetLesson?.runtimeV2?.sections as Array<{ id: string }> | undefined) ?? [];
    const targetChapter = link.sceneId
      ? Math.max(0, sections.findIndex((s) => s.id === link.sceneId))
      : 0;
    const progressRatio = sections.length > 1 ? targetChapter / (sections.length - 1) : 0;
    saveLessonProgress(link.id, { progress: progressRatio, chapter: targetChapter });
    void navigate({ to: '/lesson/$id', params: { id: link.id } });
  };

  const heatmap = useMemo(() => buildMasteryHeatmap(lessons, fsrsCards), [lessons, fsrsCards]);
  const topicMastery = useMemo(
    () => heatmap.filter((c) => c.reviewedCount > 0).sort((a, b) => a.masteryPercent - b.masteryPercent).slice(0, 6),
    [heatmap]
  );
  const dueCount = useMemo(() => countDueReviewCards(fsrsCards), [fsrsCards]);
  const dueFlashcardCount = useMemo(
    () => buildStudyFlashcards(lessons, graph, atlas, fsrsCards).filter((c) => c.isDue).length,
    [lessons, graph, atlas, fsrsCards]
  );
  const dailyMission = useMemo(
    () => buildDailyFiveMinMission(hubState.examGoal, heatmap.filter((c) => studied.includes(c.lessonId)), dueFlashcardCount, hubState.savedExams.length),
    [hubState.examGoal, heatmap, studied, dueFlashcardCount, hubState.savedExams.length]
  );
  const topStripMissions = useMemo(() => {
    const summaryTask =
      dailyMission.tasks.find((t) => t.id === 'mission-refresh-lesson') ??
      dailyMission.tasks.find((t) => t.actionTab === 'summary');
    const examTask = dailyMission.tasks.find((t) => t.actionTab === 'exams');
    return [
      {
        id: 'mission-quick-5m',
        label: 'Ôn nhanh 5 phút hôm nay',
        detail:
          dueCount > 0
            ? `${dueCount} câu đến hạn, sai thì xem lại đúng đoạn bài`
            : 'Câu sắp quên và câu mới từ bài em đã học',
        actionTab: 'quick' as StudyHubTab
      },
      ...(summaryTask ? [summaryTask] : []),
      ...(examTask ? [examTask] : [])
    ];
  }, [dailyMission.tasks, dueCount]);

  const handleRateFlashcard = async (nodeId: string, remembered: boolean) => {
    const stored = await saveReview(nodeId, ratingForAnswer(remembered), new Date(), fsrsCards[nodeId] ?? null);
    setFsrsCards((m) => ({ ...m, [stored.nodeId]: stored }));
    const { state: updatedHub } = await recordStudyHubActivity();
    setHubState(updatedHub);
  };

  const handleCreateEnvelope = async (generated: GeneratedStudentExam) => {
    const res = await createAndSaveStudentExam(generated);
    setHubState(res.state);
    if (!res.ok) return { ok: false, message: res.message };
    return { ok: true };
  };

  const handleSaveGoal = async () => {
    const goal: ExamGoalConfig = {
      title: goalTitle.trim() || 'Kỳ kiểm tra Lịch sử & Địa lý 9',
      milestone: goalMilestone,
      targetDate: goalDate
    };
    const next = await saveStudyHubExamGoal(goal);
    setHubState(next);
    setEditingGoal(false);
  };

  const handleSemanticSearch = async (value: string) => {
    setSearchQuery(value);
    const seq = ++searchSeq.current;
    if (!edgeAiEnabled || value.trim().length < 2) {
      setSemanticHits([]);
      setSearchLatency(null);
      return;
    }
    try {
      const res = await workerClient.querySemantic(value.trim(), 4);
      if (seq !== searchSeq.current) return;
      setSemanticHits(res.hits);
      setSearchLatency(res.latencyMs);
    } catch {
      if (seq !== searchSeq.current) return;
      setSemanticHits([]);
      setSearchLatency(null);
    }
  };

  if (!studyHubEnabled) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10">
        <p className="rounded-xl border border-rule bg-card p-6 text-center muted">
          Tính năng Ôn luyện đang tắt qua Feature Flag (`enableAdaptiveReview=0`).
        </p>
      </main>
    );
  }

  const usedExamsCount = Math.max(hubState.savedExams.length, hubState.totalExamsCreatedCount);

  return (
    <main id="view-quick-review" className="app-view active mx-auto max-w-5xl overflow-x-clip px-4 pb-14 pt-8">
      {/* Retention Top Strip (Heritage #0A2920 + #C8A96A, Zero backdrop-blur) */}
      <section
        aria-label="Thanh đỉnh Trạm Ôn Thi Di Sản"
        className="no-print mb-6 rounded-3xl border border-[#C8A96A]/65 bg-[#0A2920] p-4 text-[#F7F3EA] shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-heading text-2xl font-bold text-white sm:text-3xl">Ôn luyện</h1>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[#E6DAC2]">
              <Sparkles className="h-3.5 w-3.5 text-[#C8A96A]" aria-hidden="true" />
              Dùng được cả khi không có mạng
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#C8A96A]/60 bg-white/10 px-3 py-1 font-body font-bold text-[#E6C77A]">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              Chuỗi {hubState.retention.streakDays} ngày học
            </span>
            <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/20 bg-white/8 px-3 py-1 font-semibold text-white">
              <Shield className="h-3.5 w-3.5 text-[#C8A96A]" aria-hidden="true" />
              {hubState.retention.freezeShieldAvailable ? 'Còn lượt nghỉ giữ chuỗi' : 'Đã dùng lượt nghỉ tuần này'}
            </span>
            <span className="inline-flex min-h-[38px] items-center rounded-full border border-[#C8A96A]/60 bg-[#C8A96A]/20 px-3 py-1 font-body font-bold text-white">
              Đã mở {usedExamsCount}/{MAX_STUDENT_EXAMS} đề mẫu
            </span>
          </div>
        </div>

        {/* Exam Countdown & 5-Min Mission */}
        <div className="mt-4 rounded-2xl border border-white/15 bg-black/15 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#E6C77A]">
              <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
              {dailyMission.goalLabel}
            </span>
            <button
              type="button"
              onClick={() => setEditingGoal((v) => !v)}
              className="min-h-[44px] rounded-lg border border-[#C8A96A]/55 bg-white/10 px-3 py-1 text-xs font-semibold text-white hover:bg-white/20"
            >
              {editingGoal ? 'Đóng' : 'Đặt ngày kiểm tra'}
            </button>
          </div>

          {editingGoal && (
            <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-white/15 bg-white/10 p-3 sm:grid-cols-4">
              <input
                type="text"
                value={goalTitle}
                onChange={(e) => setGoalTitle(e.target.value)}
                aria-label="Tên kỳ kiểm tra"
                placeholder="VD: Thi Giữa kỳ Sử - Địa"
                className="min-h-[44px] rounded-lg border border-white/25 bg-white px-3 text-xs text-[#2A2622] sm:col-span-2"
              />
              <input
                type="date"
                value={goalDate}
                onChange={(e) => setGoalDate(e.target.value)}
                aria-label="Ngày thi mục tiêu"
                className="min-h-[44px] rounded-lg border border-white/25 bg-white px-3 text-xs text-[#2A2622]"
              />
              <button
                type="button"
                onClick={() => void handleSaveGoal()}
                className="min-h-[44px] rounded-lg bg-[#C8A96A] px-3 text-xs font-bold text-[#0A2920] hover:bg-[#d8bc82]"
              >
                Lưu mục tiêu
              </button>
            </div>
          )}

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {topStripMissions.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => handleSelectTab(task.actionTab)}
                className="flex min-h-[44px] flex-col items-start rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-left transition-colors hover:border-[#C8A96A]"
              >
                <span className="text-xs font-bold text-white">{task.label}</span>
                <span className="mt-0.5 line-clamp-1 text-[11px] text-white/75">{task.detail}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Study Hub Mode Switcher Tabs (3 horizontal peer tabs, >= 44px touch targets, 360px safe) */}
      <div
        ref={hubTabsRef}
        className="seg-tabs ind-host ind-pill no-print mb-5 flex max-w-full items-center gap-2 overflow-x-auto border-b border-[#C8A96A]/55 pb-3"
        role="tablist"
        aria-label="Khu vực Tổng hợp và Luyện đề"
      >
        {STUDY_HUB_TABS.map((tab) => {
          const active = hubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`study-hub-tab-${tab.id}`}
              aria-selected={active}
              data-hub-tab={tab.id}
              onClick={() => handleSelectTab(tab.id)}
              className={`seg-item inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-bold transition-colors sm:text-sm ${
                active
                  ? 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A] shadow-sm'
                  : 'border-transparent bg-transparent text-[#0A2920] hover:bg-[#0A2920]/[0.07]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.id === 'quick' && dueCount > 0 && (
                <span
                  aria-label={`${dueCount} câu đến hạn ôn`}
                  className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 font-body text-[11px] font-bold tabular-nums ${
                    active ? 'bg-[#C8A96A] text-[#0A2920]' : 'bg-[#0A2920] text-[#E6C77A]'
                  }`}
                >
                  {dueCount}
                </span>
              )}
              {tab.id === 'exams' && (
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 font-body text-[11px] font-bold tabular-nums ${
                    active ? 'bg-white/15 text-[#E6C77A]' : 'bg-[#0A2920]/10 text-[#0A2920]'
                  }`}
                >
                  {usedExamsCount}/{MAX_STUDENT_EXAMS}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Exam Runner View (Lazy) */}
      {runningExam ? (
        <Suspense fallback={<div className="rounded-2xl border border-[#C8A96A] bg-[#F7F3EA] p-8 text-center text-sm text-[#0A2920]">Đang mở phòng thi…</div>}>
          <LazyExamRunnerModal
            key={`${runningExam.envelope.id}-${runningExam.mode}-${runningExam.runKey}`}
            envelope={runningExam.envelope}
            mode={runningExam.mode}
            unlockedBadges={hubState.retention.badges}
            onCompleteAttempt={async (res) => {
              const updated = await recordStudentExamAttempt(runningExam.envelope.id, res);
              setHubState(updated);
              if (res.mode === 'full') {
                const cards = await recordExamAnswers(runningExam.envelope.questions, res.mcAnswers);
                setFsrsCards((m) => ({ ...m, ...Object.fromEntries(cards.map((c) => [c.nodeId, c])) }));
              }
              const refreshedEnv = updated.savedExams.find((e) => e.id === runningExam.envelope.id);
              if (refreshedEnv) {
                setRunningExam((prev) => (prev ? { ...prev, envelope: refreshedEnv } : null));
              }
              return updated.retention.badges;
            }}
            onOpenDeepLink={openGraphDeepLink}
            onExit={() => setRunningExam(null)}
            onSwitchMode={(nextMode) =>
              setRunningExam((prev) =>
                prev ? { ...prev, mode: nextMode, runKey: prev.runKey + 1 } : null
              )
            }
          />
        </Suspense>
      ) : hubTab === 'summary' ? (
        <Suspense fallback={<div className="rounded-2xl border border-[#C8A96A] bg-[#F7F3EA] p-8 text-center text-sm text-[#0A2920]">Đang tải Sổ tay Kiến thức…</div>}>
          <LazyKnowledgeSummaryPanel
            lessons={lessons}
            atlas={atlas}
            graph={graph}
            fsrsCards={fsrsCards}
            onRateFlashcard={handleRateFlashcard}
            onOpenDeepLink={openGraphDeepLink}
          />
        </Suspense>
      ) : hubTab === 'exams' ? (
        <Suspense fallback={<div className="rounded-2xl border border-[#C8A96A] bg-[#F7F3EA] p-8 text-center text-sm text-[#0A2920]">Đang tải Đấu trường 5 Đề mẫu…</div>}>
          <LazyExamArenaPanel
            lessons={lessons}
            atlas={atlas}
            rubrics={rubrics}
            graph={graph}
            fsrsCards={fsrsCards}
            hubState={hubState}
            onCreateEnvelope={handleCreateEnvelope}
            onLaunchEnvelope={(envelope, mode) =>
              setRunningExam({ envelope, mode, runKey: Date.now() })
            }
          />
        </Suspense>
      ) : !adaptiveEnabled ? (
        <div className="rounded-2xl border border-[#C8A96A]/65 bg-[#F7F3EA] p-6 text-center text-sm text-[#0A2920]">
          Tính năng Ôn tập nhanh 5 phút đang tắt qua Feature Flag (<code>enableAdaptiveReview=0</code>).
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-heading text-2xl font-bold text-[#0A2920]">Ôn nhanh 5 phút</h2>
              <p className="mt-1 text-sm muted">
                Câu em sắp quên được hỏi trước, rồi đến câu mới từ bài em đã học. Câu sai được hỏi lại ngay cuối phiên.
              </p>
            </div>
          </div>

      {/* Subject Filter: Tất cả / Lịch sử / Địa lý (44px touch targets) */}
      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Lọc môn ôn tập">
        {(
          [
            ['all', 'Tất cả (Lịch sử & Địa lí)'],
            ['history', 'Lịch sử'],
            ['geography', 'Địa lí 9 (Atlas & Biển đảo)']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={subject === id}
            onClick={() => {
              setSubject(id);
              void loadSession(id);
            }}
            className={`min-h-[44px] rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
              subject === id
                ? 'border-[#0A2920] bg-[#0A2920] text-white'
                : 'border-[#0A2920]/30 bg-white text-[#0A2920] hover:bg-[#0A2920]/5'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Offline Edge-AI Worker Semantic Lookup (Int8 Index < 15ms) */}
      {edgeAiEnabled && (
        <section className="mt-5 rounded-xl border border-[#0A2920]/20 bg-white p-4 shadow-sm" aria-label="Tra cứu tri thức nhanh bằng Edge-AI Worker">
          <label htmlFor="review-semantic-q" className="text-xs font-semibold text-[#0A2920]">
            Tra cứu nhanh kiến thức (chạy ngay trên máy)
          </label>
          <div className="relative mt-2">
            <Icon name="search" className="icon pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
            <input
              id="review-semantic-q"
              type="search"
              value={searchQuery}
              onChange={(e) => void handleSemanticSearch(e.target.value)}
              placeholder="Ví dụ: Chính sách kinh tế mới NEP, Xta-lin-grát, Quần đảo Hoàng Sa…"
              className="field !pl-9"
            />
          </div>
          {searchLatency !== null && (
            <p className="mt-1.5 text-[11px] muted">
              Trả kết quả trong <strong className="text-[#0A2920]">{searchLatency} ms</strong> (Hybrid BM25 + Bi-gram + Int8 Cosine)
            </p>
          )}
          {semanticHits.length > 0 && (
            <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {semanticHits.map((hit) => (
                <li key={hit.id} className="rounded-lg border border-[#0A2920]/15 bg-[#F7F2E7]/70 p-3">
                  <p className="text-xs font-bold text-[#0A2920]">{hit.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs muted">{hit.snippet}</p>
                  <div className="mt-2">
                    {hit.deepLink.targetType === 'atlas' ? (
                      <Link
                        to="/atlas"
                        search={{ place: hit.deepLink.id }}
                        onClick={() => saveRemediationReturnTab(hubTab)}
                        className="text-xs font-semibold text-[#0A2920] underline"
                      >
                        Mở trên Atlas Việt Nam →
                      </Link>
                    ) : (
                      <Link
                        to="/lesson/$id"
                        params={{ id: hit.deepLink.id }}
                        onClick={() => saveRemediationReturnTab(hubTab)}
                        className="text-xs font-semibold text-[#0A2920] underline"
                      >
                        Mở bài giảng liên quan →
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Main 5-Question FSRS Review Card */}
      <section className="mt-6 rounded-2xl border-2 border-[#0A2920]/20 bg-white p-6 shadow-sm">
        {loading ? (
          <p className="py-8 text-center text-sm muted">Đang tải phiên ôn tập…</p>
        ) : finished ? (
          <div className="py-4 text-center">
            <h2 className="font-heading text-2xl font-bold text-[#0A2920]">
              Em nhớ đúng {scored.length - missed.length}/{scored.length} câu
            </h2>
            {missed.length > 0 && (
              <div className="mx-auto mt-4 max-w-xl text-left">
                <p className="text-sm font-semibold text-[#0A2920]">Nên xem lại:</p>
                <ul className="mt-2 grid gap-2">
                  {missed.map(({ question: q }) => (
                    <li key={q.nodeId}>
                      <button
                        type="button"
                        className="min-h-[44px] w-full rounded-lg border border-[#0A2920]/20 bg-[#F7F2E7]/50 px-4 py-2.5 text-left text-sm text-ink hover:border-[#0A2920]"
                        onClick={() => openRemediationDeepLink(q)}
                      >
                        {q.prompt} <span className="font-semibold text-[#0A2920]">Mở {q.deepLink.targetType === 'atlas' ? 'Atlas' : 'đoạn bài'} →</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {nextReview && <p className="mt-3 text-sm muted">Lần ôn tới: {inDays(nextReview)}. Kết quả được lưu trên máy này.</p>}
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                className="rounded-lg bg-[#0A2920] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#144234]"
                onClick={() => void loadSession()}
              >
                Ôn tiếp
              </button>
              <Link to="/atlas" className="btn btn-secondary no-underline">
                Khám phá Atlas Việt Nam
              </Link>
            </div>
          </div>
        ) : currentQuestion ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-[#0A2920] px-3 py-1 font-bold text-white">
                  Câu {qIndex + 1} / {questions.length}
                </span>
                <span className="rounded-full border border-[#0A2920]/30 bg-[#F7F2E7] px-2.5 py-1 font-bold text-[#0A2920]">
                  {currentQuestion.subject === 'geography' ? 'Địa lí' : 'Lịch sử'}
                </span>
              </div>
              <span className="font-medium text-[#0A2920]">{currentQuestion.lessonTitle}</span>
              <span className="muted" data-review-reason>{whyAsked(currentQuestion)}</span>
            </div>

            <h2 className="mt-4 font-heading text-xl font-bold leading-snug text-ink">
              {currentQuestion.prompt}
            </h2>

            <div className="mt-4 grid gap-3">
              {currentQuestion.options.map((opt) => {
                const chosen = pickedOptionId === opt.id;
                const revealed = Boolean(pickedOptionId);
                let style = 'border-[#0A2920]/20 bg-[#F7F2E7]/45 text-ink hover:border-[#0A2920]';
                if (revealed && opt.isCorrect) {
                  style = 'border-emerald-700 bg-emerald-50 text-emerald-950 font-semibold';
                } else if (revealed && chosen && !opt.isCorrect) {
                  style = 'border-[#9E2A22] bg-[#fbf0e8] text-[#9E2A22]';
                }
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={revealed}
                    data-review-option={opt.id}
                    onClick={() => void handleChooseOption(opt.id)}
                    className={`min-h-[48px] w-full rounded-xl border-2 px-4 py-3 text-left text-sm transition-colors ${style}`}
                  >
                    {opt.text}
                  </button>
                );
              })}
            </div>

            {pickedOption && (
              <div
                className={`mt-5 rounded-xl border p-4 ${
                  pickedOption.isCorrect
                    ? 'border-emerald-700/40 bg-emerald-50 text-emerald-950'
                    : 'border-[#9E2A22]/40 bg-[#fbf0e8] text-ink'
                }`}
              >
                <p className="text-sm font-bold">
                  {pickedOption.isCorrect
                    ? guessed
                      ? 'Đúng, nhưng em đoán: câu này sẽ được hỏi lại sớm.'
                      : 'Chính xác!'
                    : currentQuestion.retry
                      ? 'Vẫn chưa đúng. Em xem lại đoạn bài, lần ôn tới sẽ có lại câu này.'
                      : 'Chưa đúng. Cuối phiên em sẽ được hỏi lại câu này.'}
                </p>
                {pickedOption.explanation && <p className="mt-1 text-sm leading-relaxed">{pickedOption.explanation}</p>}

                {/* Deep-link chữa lỗi ngay khi chọn sai */}
                {!pickedOption.isCorrect && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="min-h-[44px] rounded-lg bg-[#0A2920] px-4 py-2 text-xs font-semibold text-white hover:bg-[#144234]"
                      onClick={() => openRemediationDeepLink(currentQuestion)}
                    >
                      {currentQuestion.deepLink.targetType === 'atlas'
                        ? 'Xem lại trên Atlas Việt Nam →'
                        : 'Xem lại đoạn bài này →'}
                    </button>
                    {currentQuestion.atlasLink && currentQuestion.deepLink.targetType !== 'atlas' && (
                      <Link
                        to="/atlas"
                        search={{ place: currentQuestion.atlasLink.id }}
                        onClick={() => saveRemediationReturnTab(hubTab)}
                        className="inline-flex min-h-[44px] items-center rounded-lg border border-[#0A2920] bg-white px-4 py-2 text-xs font-semibold text-[#0A2920] no-underline hover:bg-[#0A2920] hover:text-white"
                      >
                        Xem lại trên Atlas Việt Nam →
                      </Link>
                    )}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                  {pickedOption.isCorrect && !currentQuestion.retry && !guessed && (
                    <button
                      type="button"
                      className="min-h-[44px] rounded-lg border border-emerald-700/50 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:border-emerald-700"
                      onClick={() => void handleGuessed()}
                      data-review-guessed
                    >
                      Em đoán câu này
                    </button>
                  )}
                  <button
                    type="button"
                    className="min-h-[44px] rounded-lg bg-[#0A2920] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#144234]"
                    onClick={handleNext}
                  >
                    {qIndex + 1 < questions.length ? 'Câu tiếp theo →' : 'Xem kết quả'}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="py-6 text-center" data-review-done>
            <h2 className="font-heading text-2xl font-bold text-[#0A2920]">Hôm nay em ôn xong rồi</h2>
            <p className="mt-2 text-sm muted">
              {nextReview ? `Câu tiếp theo đến hạn ${inDays(nextReview)}. ` : ''}Nghỉ giữa các lần ôn giúp em nhớ lâu hơn. Em có thể học bài mới hoặc làm thử một đề.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Link to="/student" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0A2920] px-4 py-2.5 text-sm font-semibold text-white no-underline hover:bg-[#144234]">
                Chọn bài học
              </Link>
              <button type="button" className="btn btn-secondary" onClick={() => handleSelectTab('exams')}>
                Luyện đề
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Mastery of the lessons reviewed so far, weakest first */}
      {topicMastery.length > 0 && (
        <section className="mt-6 rounded-xl border border-[#0A2920]/20 bg-white p-5 shadow-sm" aria-label="Mức nắm bài">
          <h2 className="font-heading text-lg font-bold text-[#0A2920]">Mức nắm bài</h2>
          <p className="mt-1 text-xs muted">Một câu chỉ được tính là vững khi em nhớ đúng ở nhiều ngày khác nhau.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {topicMastery.map((topic) => (
              <div key={topic.lessonId} className="min-w-0 rounded-lg border border-[#0A2920]/15 bg-[#F7F2E7]/50 p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <Link to="/lesson/$id" params={{ id: topic.lessonId }} className="truncate font-semibold text-[#0A2920] no-underline hover:underline">
                    {topic.title}
                  </Link>
                  <span className="shrink-0 font-bold text-[#0A2920]">{topic.statusLabel}</span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#0A2920]/15">
                  <div className="h-full rounded-full bg-[#0A2920]" style={{ width: `${topic.masteryPercent}%` }} />
                </div>
                <p className="mt-1 text-[11px] muted">Đã ôn {topic.reviewedCount}/{topic.totalNodes} câu</p>
              </div>
            ))}
          </div>
        </section>
      )}
        </>
      )}
    </main>
  );
}
