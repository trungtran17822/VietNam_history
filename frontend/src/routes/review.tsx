/**
 * Quick Review 5 phút (`#/review`) — Client-side FSRS Adaptive Review + Edge-AI Worker Semantic Lookup.
 * - Selects 5 questions targeting forgotten / previously missed knowledge nodes via FSRS.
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
import { saveLessonProgress } from '../lib/storage';
import {
  MAX_STUDENT_EXAMS,
  createAndSaveStudentExam,
  createEmptyStudyHubState,
  enqueueTelemetryAttempt,
  flushDeltaSyncQueue,
  getAllFsrsCards,
  loadStudyHubState,
  recordStudentExamAttempt,
  recordStudyHubActivity,
  saveFsrsCard,
  saveStudyHubExamGoal,
  type FsrsCardState,
  type SavedStudentExamEnvelope,
  type StudentStudyHubState
} from '@packages/offline-store/index';
import {
  buildDailyFiveMinMission,
  buildMasteryHeatmap,
  buildStudyFlashcards,
  computeRetrievability,
  generateQuickReviewSession,
  reviewCard,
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

export const Route = createFileRoute('/review')({
  validateSearch: validateStudyHubSearch,
  component: QuickReviewPage
});

const SESSION_HASH_KEY = 'cham_su_anon_session_hash_v1';

function getAnonymousSessionHash(): string {
  try {
    const existing = localStorage.getItem(SESSION_HASH_KEY);
    if (existing && /^[a-f0-9]{16,64}$/.test(existing)) return existing;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(SESSION_HASH_KEY, hex);
    return hex;
  } catch {
    return '0123456789abcdef0123456789abcdef';
  }
}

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
  const [questions, setQuestions] = useState<QuickReviewQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [pickedOptionId, setPickedOptionId] = useState<string | null>(null);
  const [results, setResults] = useState<Array<{ nodeId: string; isCorrect: boolean }>>([]);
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
      const session = generateQuickReviewSession(
        { fsrsCards: cardMap },
        loadedGraph,
        5,
        loadedLessons,
        new Date(),
        { subject: nextSubject, atlas: loadedAtlas }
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

  const pickedOption = useMemo(
    () => currentQuestion?.options.find((o) => o.id === pickedOptionId) ?? null,
    [currentQuestion, pickedOptionId]
  );

  // Per-topic mastery computed strictly from stored FSRS retrievability
  const topicMastery = useMemo(() => {
    return lessons
      .filter((l) => l.id.startsWith('bai-') || l.checkpoints.some((c) => c.type === 'multiple_choice'))
      .slice(0, 6)
      .map((lesson) => {
        const mcNodes = lesson.checkpoints.filter((c) => c.type === 'multiple_choice').map((c) => `${lesson.id}:${c.id}`);
        if (mcNodes.length === 0) return { id: lesson.id, title: lesson.title, percent: 0, reviewed: 0, total: 0 };
        let sumR = 0;
        let reviewed = 0;
        for (const nid of mcNodes) {
          const card = fsrsCards[nid];
          if (card && card.reps > 0) {
            reviewed++;
            sumR += computeRetrievability(card);
          }
        }
        return {
          id: lesson.id,
          title: lesson.title,
          percent: Math.round((sumR / mcNodes.length) * 100),
          reviewed,
          total: mcNodes.length
        };
      });
  }, [lessons, fsrsCards]);

  const handleChooseOption = async (optionId: string) => {
    if (!currentQuestion || pickedOptionId) return;
    setPickedOptionId(optionId);
    const chosen = currentQuestion.options.find((o) => o.id === optionId);
    const isCorrect = Boolean(chosen?.isCorrect);
    const latencyMs = Math.max(0, Math.min(3600000, Date.now() - questionStartRef.current));

    // Update FSRS scheduling: 1=Again when wrong, 3=Good (or 4=Easy if quick) when right
    const rating = isCorrect ? (latencyMs < 6000 ? 4 : 3) : 1;
    const prev = fsrsCards[currentQuestion.nodeId];
    const nextState = reviewCard({ ...(prev ?? {}), nodeId: currentQuestion.nodeId }, rating);
    const storedCard: FsrsCardState = {
      nodeId: nextState.nodeId,
      stability: nextState.stability,
      difficulty: nextState.difficulty,
      reps: nextState.reps,
      lapses: nextState.lapses,
      dueAt: nextState.dueAt,
      lastReviewedAt: nextState.lastReviewedAt
    };

    await saveFsrsCard(storedCard);
    setFsrsCards((prevMap) => ({ ...prevMap, [storedCard.nodeId]: storedCard }));
    setResults((prevRes) => [...prevRes, { nodeId: currentQuestion.nodeId, isCorrect }]);
    try {
      const { state: updatedHub } = await recordStudyHubActivity();
      setHubState(updatedHub);
    } catch {
      // Offline / private storage safe fallback
    }

    // Enqueue strict Zero-PII telemetry attempt & best-effort flush to LAN Relay
    try {
      await enqueueTelemetryAttempt({
        classCode: '9A1-2026',
        anonymousSessionHash: getAnonymousSessionHash(),
        nodeId: currentQuestion.nodeId,
        isCorrect,
        latencyMs,
        timestamp: new Date().toISOString()
      });
      void flushDeltaSyncQueue('/api/telemetry/batch');
    } catch {
      // Offline / validation safety: never interrupt student review
    }
  };

  const handleNext = () => {
    setPickedOptionId(null);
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
  const dueCount = useMemo(() => countDueReviewCards(fsrsCards), [fsrsCards]);
  const dueFlashcardCount = useMemo(
    () => buildStudyFlashcards(lessons, graph, atlas, fsrsCards).filter((c) => c.isDue).length,
    [lessons, graph, atlas, fsrsCards]
  );
  const dailyMission = useMemo(
    () => buildDailyFiveMinMission(hubState.examGoal, heatmap, dueFlashcardCount, hubState.savedExams.length),
    [hubState.examGoal, heatmap, dueFlashcardCount, hubState.savedExams.length]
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
            ? `${dueCount} câu FSRS đến hạn ôn — luyện ngay 5 câu kèm chữa lỗi Sa bàn & Atlas`
            : '5 câu ôn đúng phần kiến thức sắp quên, kèm chữa lỗi trên Sa bàn & Atlas',
        actionTab: 'quick' as StudyHubTab
      },
      ...(summaryTask ? [summaryTask] : []),
      ...(examTask ? [examTask] : [])
    ];
  }, [dailyMission.tasks, dueCount]);

  const handleRateFlashcard = async (nodeId: string, remembered: boolean) => {
    const rating = remembered ? 3 : 1;
    const prev = fsrsCards[nodeId];
    const nextState = reviewCard({ ...(prev ?? {}), nodeId }, rating);
    const stored: FsrsCardState = {
      nodeId: nextState.nodeId,
      stability: nextState.stability,
      difficulty: nextState.difficulty,
      reps: nextState.reps,
      lapses: nextState.lapses,
      dueAt: nextState.dueAt,
      lastReviewedAt: nextState.lastReviewedAt
    };
    await saveFsrsCard(stored);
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
          Tính năng Tổng hợp &amp; Luyện đề đang tắt qua Feature Flag (`enableAdaptiveReview=0`).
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
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#C8A96A]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Trạm ôn thi Di sản · Dùng được cả khi không có mạng
            </p>
            <h1 className="mt-1 font-heading text-2xl font-bold text-white sm:text-3xl">
              Tổng hợp &amp; Luyện đề
            </h1>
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
              <p className="text-xs font-semibold uppercase tracking-wider text-[#0A2920]">
                Lặp lại giãn cách FSRS · 100% Client-Side Offline
              </p>
              <h2 className="mt-1 font-heading text-2xl font-bold text-[#0A2920]">Phiên ôn nhanh 5 câu</h2>
              <p className="mt-1 text-sm muted">
                Hệ thống tự chọn 5 câu hỏi đánh trúng nút kiến thức sắp quên hoặc từng làm sai, kèm liên kết chữa lỗi trực tiếp về Sa bàn &amp; Atlas.
              </p>
            </div>
            <button
              type="button"
              className="min-h-[44px] rounded-lg border border-[#0A2920] bg-white px-4 py-2.5 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
              onClick={() => void loadSession(subject)}
            >
              Tạo phiên 5 câu mới
            </button>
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
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0A2920]">Hoàn thành phiên 5 phút</p>
            <h2 className="mt-1 font-heading text-2xl font-bold text-[#0A2920]">
              Đúng {results.filter((r) => r.isCorrect).length} / {results.length} câu hỏi
            </h2>
            <p className="mt-2 text-sm muted">
              Trạng thái FSRS đã được lưu cục bộ (IndexedDB) và bản ghi ẩn danh Zero-PII đã xếp vào hàng đợi đồng bộ.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                className="rounded-lg bg-[#0A2920] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#144234]"
                onClick={() => void loadSession()}
              >
                Luyện thêm 5 câu tiếp theo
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
              <span className="font-medium text-[#0A2920]">
                {currentQuestion.lessonTitle} · Mức Bloom: <strong className="uppercase">{currentQuestion.bloomLevel}</strong>
              </span>
              <span className="muted">
                Độ nhớ ước tính: {Math.round(currentQuestion.retrievability * 100)}%
                {currentQuestion.lapses > 0 ? ` · Từng sai ${currentQuestion.lapses} lần` : ''}
              </span>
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
                    ? 'Chính xác! Lần ôn tới của phần kiến thức này sẽ được giãn ra.'
                    : 'Chưa chính xác — Hệ thống đã đánh dấu ưu tiên ôn lại nút kiến thức này.'}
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
                        : 'Xem lại trên Sa bàn / Bài học →'}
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

                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    className="min-h-[44px] rounded-lg bg-[#0A2920] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#144234]"
                    onClick={handleNext}
                  >
                    {qIndex + 1 < questions.length ? 'Câu tiếp theo →' : 'Xem kết quả phiên ôn tập'}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="py-6 text-center text-sm muted">Chưa tìm thấy câu hỏi ôn tập trong gói bài học.</p>
        )}
      </section>

      {/* Mastery by Topic */}
      <section className="mt-6 rounded-xl border border-[#0A2920]/20 bg-white p-5 shadow-sm" aria-label="Độ thành thạo theo chuyên đề">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-bold text-[#0A2920]">Độ thành thạo theo chuyên đề</h2>
          <span className="text-xs muted">{graph ? `${graph.nodes.length} nút tri thức · ${graph.edges.length} liên kết` : ''}</span>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {topicMastery.map((topic) => (
            <div key={topic.id} className="rounded-lg border border-[#0A2920]/15 bg-[#F7F2E7]/50 p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <Link to="/lesson/$id" params={{ id: topic.id }} className="truncate font-semibold text-[#0A2920] no-underline hover:underline">
                  {topic.title}
                </Link>
                <span className="shrink-0 font-bold tabular-nums text-[#0A2920]">{topic.percent}%</span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#0A2920]/15">
                <div className="h-full rounded-full bg-[#0A2920]" style={{ width: `${topic.percent}%` }} />
              </div>
              <p className="mt-1 text-[11px] muted">
                Đã ôn {topic.reviewed} / {topic.total} câu chốt ý
              </p>
            </div>
          ))}
        </div>
      </section>
        </>
      )}
    </main>
  );
}
