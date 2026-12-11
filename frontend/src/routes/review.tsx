/**
 * Quick Review 5 phút (`#/review`) — Client-side FSRS Adaptive Review + Edge-AI Worker Semantic Lookup.
 * - Selects 5 questions targeting forgotten / previously missed knowledge nodes via FSRS.
 * - Persists updated FSRS state in `packages/offline-store` and enqueues Zero-PII telemetry.
 * - On wrong answers, renders an instant Deep-Link Remediation button ("Xem lại trên Sa bàn / Atlas").
 * - Displays per-topic mastery progress & wakes Dedicated Edge-AI Worker lazily (auto-terminates after 90s idle).
 */
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CompiledAtlas, CompiledLesson, KnowledgeGraph } from '@schemas/index';
import { isFeatureEnabled } from '../config/featureFlags';
import {
  getBundledLessonIds,
  loadCompiledAtlas,
  loadCompiledKnowledgeGraph,
  loadCompiledLesson
} from '../data/contentLoader';
import { saveLessonProgress } from '../lib/storage';
import {
  enqueueTelemetryAttempt,
  flushDeltaSyncQueue,
  getAllFsrsCards,
  saveFsrsCard,
  type FsrsCardState
} from '@packages/offline-store/index';
import {
  computeRetrievability,
  generateQuickReviewSession,
  reviewCard,
  type QuickReviewQuestion,
  type SubjectFilter
} from '@packages/adaptive-engine/index';
import { workerClient } from '@packages/edge-ai/workerClient';
import type { SemanticHit } from '@packages/edge-ai/hybridScorer';
import { Icon } from '../components/ui';

export const Route = createFileRoute('/review')({ component: QuickReviewPage });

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
  const adaptiveEnabled = isFeatureEnabled('enableAdaptiveReview');
  const edgeAiEnabled = isFeatureEnabled('enableEdgeAiWorker');

  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState<SubjectFilter>('all');
  const [lessons, setLessons] = useState<CompiledLesson[]>([]);
  const [atlas, setAtlas] = useState<CompiledAtlas | null>(null);
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  const [fsrsCards, setFsrsCards] = useState<Record<string, FsrsCardState>>({});
  const [questions, setQuestions] = useState<QuickReviewQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [pickedOptionId, setPickedOptionId] = useState<string | null>(null);
  const [results, setResults] = useState<Array<{ nodeId: string; isCorrect: boolean }>>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [semanticHits, setSemanticHits] = useState<SemanticHit[]>([]);
  const [searchLatency, setSearchLatency] = useState<number | null>(null);
  const questionStartRef = useRef<number>(Date.now());

  const loadSession = async (nextSubject: SubjectFilter = subject) => {
    setLoading(true);
    try {
      const ids = getBundledLessonIds();
      const [loadedLessons, loadedAtlas, loadedGraph, storedCards] = await Promise.all([
        lessons.length ? Promise.resolve(lessons) : Promise.all(ids.map((id) => loadCompiledLesson(id))),
        atlas ? Promise.resolve(atlas) : loadCompiledAtlas(),
        graph ? Promise.resolve(graph) : loadCompiledKnowledgeGraph(),
        getAllFsrsCards()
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
    if (!adaptiveEnabled) return;
    workerClient.configure({ indexUrl: `${import.meta.env.BASE_URL}compiled/semantic-index.json` });
    void loadSession();
  }, [adaptiveEnabled]);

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
    if (q.deepLink.targetType === 'atlas') {
      void navigate({ to: '/atlas', search: { place: q.deepLink.id } });
      return;
    }
    // Pre-position lesson chapter to the exact sceneId before navigating
    const targetLesson = lessons.find((l) => l.id === q.deepLink.id);
    const sections = (targetLesson?.runtimeV2?.sections as Array<{ id: string }> | undefined) ?? [];
    const targetChapter = q.deepLink.sceneId
      ? Math.max(0, sections.findIndex((s) => s.id === q.deepLink.sceneId))
      : 0;
    const progressRatio = sections.length > 1 ? targetChapter / (sections.length - 1) : 0;
    saveLessonProgress(q.deepLink.id, { progress: progressRatio, chapter: targetChapter });
    void navigate({ to: '/lesson/$id', params: { id: q.deepLink.id } });
  };

  const handleSemanticSearch = async (value: string) => {
    setSearchQuery(value);
    if (!edgeAiEnabled || value.trim().length < 2) {
      setSemanticHits([]);
      setSearchLatency(null);
      return;
    }
    try {
      const res = await workerClient.querySemantic(value.trim(), 4);
      setSemanticHits(res.hits);
      setSearchLatency(res.latencyMs);
    } catch {
      setSemanticHits([]);
    }
  };

  if (!adaptiveEnabled) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10">
        <p className="rounded-xl border border-rule bg-card p-6 text-center muted">
          Tính năng Ôn tập nhanh 5 phút đang tắt qua Feature Flag (`enableAdaptiveReview=0`).
        </p>
      </main>
    );
  }

  return (
    <main id="view-quick-review" className="app-view active mx-auto max-w-5xl px-4 pb-14 pt-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0A2920]">
            Lặp lại giãn cách FSRS · 100% Client-Side Offline
          </p>
          <h1 className="mt-1 font-serif text-3xl font-bold text-[#0A2920]">Ôn tập nhanh 5 phút</h1>
          <p className="mt-1 text-sm muted">
            Hệ thống tự chọn 5 câu hỏi đánh trúng nút kiến thức sắp quên hoặc từng làm sai, kèm liên kết chữa lỗi trực tiếp về Sa bàn & Atlas.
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
            Tra cứu nhanh trên Knowledge Graph (Dedicated Web Worker · Int8 Index · 0đ API)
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
                      <Link to="/atlas" search={{ place: hit.deepLink.id }} className="text-xs font-semibold text-[#0A2920] underline">
                        Mở trên Atlas Việt Nam →
                      </Link>
                    ) : (
                      <Link to="/lesson/$id" params={{ id: hit.deepLink.id }} className="text-xs font-semibold text-[#0A2920] underline">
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
          <p className="py-8 text-center text-sm muted">Đang tải phiên ôn tập FSRS từ dữ liệu biên dịch…</p>
        ) : finished ? (
          <div className="py-4 text-center">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0A2920]">Hoàn thành phiên 5 phút</p>
            <h2 className="mt-1 font-serif text-2xl font-bold text-[#0A2920]">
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

            <h2 className="mt-4 font-serif text-xl font-bold leading-snug text-ink">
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
                    ? 'Chính xác! Lịch ôn tập FSRS đã giãn khoảng cách nhớ cho nút kiến thức này.'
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
          <h2 className="font-serif text-lg font-bold text-[#0A2920]">Độ thành thạo theo chuyên đề</h2>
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
    </main>
  );
}
