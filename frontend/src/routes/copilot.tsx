/**
 * Teacher Co-Pilot (`#/copilot`, gated by `enableTeacherCopilot` & teacher role):
 * 1. Interactive Lesson Deck: assemble 2–4 3D scenes / Atlas landmarks, reorder, save locally,
 *    and launch clean classroom presentation mode (no PowerPoint screenshotting).
 * 2. Constraint-Based Exam Generator (5–15 min): select topics, question count, Bloom ratio
 *    (Nhận biết / Thông hiểu / Vận dụng), generate multiple shuffled codes (Mã 101, 102...),
 *    auto-render SVG bar chart from `atlas.json` metricsTables, and print clean exam + answer key.
 */
import { Link, createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { CompiledAtlas, CompiledLesson } from '@schemas/index';
import {
  generateExamVariants,
  type ExamSubjectFilter,
  type GeneratedExamVariant
} from '@packages/adaptive-engine/index';
import { isFeatureEnabled } from '../config/featureFlags';
import { requireUser } from '../lib/guards';
import {
  getBundledLessonIds,
  loadCompiledAtlas,
  loadCompiledLesson
} from '../data/contentLoader';
import { Icon } from '../components/ui';

const LazyHitlReviewPanel = lazy(() =>
  import('../components/HitlReviewPanel').then((m) => ({ default: m.HitlReviewPanel }))
);

export const Route = createFileRoute('/copilot')({
  beforeLoad: requireUser('teacher'),
  component: TeacherCopilotPage
});

const DECKS_STORAGE_KEY = 'cham_su_teacher_decks_v1';

interface DeckStop {
  id: string;
  targetType: 'lesson' | 'atlas';
  targetId: string;
  title: string;
  subtitle: string;
  teacherNote: string;
}

interface SavedDeck {
  id: string;
  name: string;
  updatedAt: string;
  stops: DeckStop[];
}

function loadSavedDecks(): SavedDeck[] {
  try {
    const raw = localStorage.getItem(DECKS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedDeck[]) : [];
  } catch {
    return [];
  }
}

function persistDecks(decks: SavedDeck[]): void {
  try {
    localStorage.setItem(DECKS_STORAGE_KEY, JSON.stringify(decks));
  } catch {
    // Ignore restricted storage
  }
}

function TeacherCopilotPage() {
  const enabled = isFeatureEnabled('enableTeacherCopilot');
  const [activeTab, setActiveTab] = useState<'deck' | 'exam' | 'hitl'>('deck');
  const [lessons, setLessons] = useState<CompiledLesson[]>([]);
  const [atlas, setAtlas] = useState<CompiledAtlas | null>(null);
  const [loading, setLoading] = useState(true);

  // Interactive Lesson Deck state
  const [deckName, setDeckName] = useState('Tiết ôn tập Lịch sử & Địa lí 9');
  const [stops, setStops] = useState<DeckStop[]>([]);
  const [savedDecks, setSavedDecks] = useState<SavedDeck[]>(loadSavedDecks);
  const [presentingIdx, setPresentingIdx] = useState<number | null>(null);

  // Constraint-Based Exam Generator state
  const [examSubject, setExamSubject] = useState<ExamSubjectFilter>('all');
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([
    'bai-1-lien-xo',
    'bai-2-chau-au-my',
    'bai-3-chau-a',
    'bai-4-chien-tranh-the-gioi-2'
  ]);
  const [durationMin, setDurationMin] = useState<5 | 10 | 15>(10);
  const [questionCount, setQuestionCount] = useState(6);
  const [ratioRemember, setRatioRemember] = useState(40);
  const [ratioUnderstand, setRatioUnderstand] = useState(40);
  const [ratioApply, setRatioApply] = useState(20);
  const [variantCount, setVariantCount] = useState(2);
  const [includeAtlasChart, setIncludeAtlasChart] = useState(true);
  const [examVariants, setExamVariants] = useState<GeneratedExamVariant[]>([]);
  const [activeVariantIdx, setActiveVariantIdx] = useState(0);
  const [showAnswerKey, setShowAnswerKey] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function loadAll() {
      setLoading(true);
      try {
        const ids = getBundledLessonIds();
        const [loadedLessons, loadedAtlas] = await Promise.all([
          Promise.all(ids.map((id) => loadCompiledLesson(id))),
          loadCompiledAtlas()
        ]);
        if (!cancelled) {
          setLessons(loadedLessons);
          setAtlas(loadedAtlas);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadAll();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keyboard navigation during classroom deck presentation
  useEffect(() => {
    if (presentingIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresentingIdx(null);
      else if (e.key === 'ArrowRight') setPresentingIdx((i) => (i === null ? null : Math.min(stops.length - 1, i + 1)));
      else if (e.key === 'ArrowLeft') setPresentingIdx((i) => (i === null ? null : Math.max(0, i - 1)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presentingIdx, stops.length]);

  const deckCatalog = useMemo<DeckStop[]>(() => {
    const list: DeckStop[] = [];
    for (const l of lessons) {
      list.push({
        id: `lesson:${l.id}`,
        targetType: 'lesson',
        targetId: l.id,
        title: l.title,
        subtitle: l.scenes3D.length > 0 ? `Sa bàn 3D · ${l.era}` : `Trục thời gian và lời kể · ${l.era}`,
        teacherNote: l.fallback2D.summary
      });
    }
    if (atlas) {
      list.push({
        id: 'atlas:hoang-sa',
        targetType: 'atlas',
        targetId: 'hoang-sa',
        title: atlas.sovereigntyLock.hoangSa.name,
        subtitle: 'Atlas Việt Nam · Chủ quyền biển đảo (TP. Đà Nẵng)',
        teacherNote: atlas.sovereigntyLock.hoangSa.details.summary
      });
      list.push({
        id: 'atlas:truong-sa',
        targetType: 'atlas',
        targetId: 'truong-sa',
        title: atlas.sovereigntyLock.truongSa.name,
        subtitle: 'Atlas Việt Nam · Chủ quyền biển đảo (Tỉnh Khánh Hòa)',
        teacherNote: atlas.sovereigntyLock.truongSa.details.summary
      });
      for (const lm of atlas.landmarks.filter((x) => x.priority >= 5).slice(0, 8)) {
        list.push({
          id: `atlas:${lm.id}`,
          targetType: 'atlas',
          targetId: lm.id,
          title: lm.name,
          subtitle: `Atlas · ${lm.era || lm.kind}`,
          teacherNote: lm.summary
        });
      }
    }
    return list;
  }, [lessons, atlas]);

  const addStop = (item: DeckStop) => {
    if (stops.length >= 4 || stops.some((s) => s.id === item.id)) return;
    setStops((prev) => [...prev, { ...item }]);
  };

  const moveStop = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= stops.length) return;
    setStops((prev) => {
      const copy = [...prev];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      return copy;
    });
  };

  const handleSaveDeck = () => {
    if (stops.length < 2) return;
    const deck: SavedDeck = {
      id: `deck-${Date.now().toString(36)}`,
      name: deckName.trim() || 'Bộ trình chiếu lớp học',
      updatedAt: new Date().toISOString(),
      stops
    };
    const next = [deck, ...savedDecks.filter((d) => d.name !== deck.name)].slice(0, 12);
    setSavedDecks(next);
    persistDecks(next);
  };

  const handleGenerateExam = () => {
    const variants = generateExamVariants({
      lessons,
      selectedLessonIds,
      atlas,
      subject: examSubject,
      questionCount,
      ratioRemember,
      ratioUnderstand,
      ratioApply,
      variantCount
    });
    if (variants.length === 0) return;
    setExamVariants(variants);
    setActiveVariantIdx(0);
  };

  if (!enabled) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10">
        <p className="rounded-xl border border-rule bg-card p-6 text-center muted">
          Trợ lý soạn bài đang tạm tắt.
        </p>
      </main>
    );
  }

  const activeVariant = examVariants[activeVariantIdx] ?? null;
  const regionTable = atlas?.metricsTables.find((t) => t.id === 'atlas-region-distribution') ?? null;

  return (
    <main id="view-teacher-copilot" className="app-view active mx-auto max-w-6xl px-4 pb-14 pt-8">
      <div className="no-print flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/teacher" className="btn btn-quiet btn-sm -ml-2 no-underline">
            <Icon name="back" /> Quay lại Quản lý bài giảng
          </Link>
          <h1 className="mt-1 font-heading text-3xl font-bold text-[#0A2920]">Trợ lý soạn bài &amp; ra đề</h1>
          <p className="mt-1 text-sm muted">
            Thầy cô có thể ghép bài học và địa danh để trình chiếu, tạo đề kiểm tra ngắn hoặc đối chiếu học liệu với sách giáo khoa.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`min-h-[44px] rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === 'deck'
                ? 'bg-[#0A2920] text-white'
                : 'border border-[#0A2920]/30 bg-white text-[#0A2920] hover:bg-[#0A2920]/10'
            }`}
            aria-pressed={activeTab === 'deck'}
            onClick={() => setActiveTab('deck')}
          >
            Tạo bài trình chiếu
          </button>
          <button
            type="button"
            className={`min-h-[44px] rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === 'exam'
                ? 'bg-[#0A2920] text-white'
                : 'border border-[#0A2920]/30 bg-white text-[#0A2920] hover:bg-[#0A2920]/10'
            }`}
            aria-pressed={activeTab === 'exam'}
            onClick={() => setActiveTab('exam')}
          >
            Tạo đề kiểm tra
          </button>
          <button
            type="button"
            className={`min-h-[44px] rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === 'hitl'
                ? 'bg-[#0A2920] text-white'
                : 'border border-[#0A2920]/30 bg-white text-[#0A2920] hover:bg-[#0A2920]/10'
            }`}
            aria-pressed={activeTab === 'hitl'}
            onClick={() => setActiveTab('hitl')}
          >
            Kiểm duyệt học liệu
          </button>
        </div>
      </div>

      {loading ? (
        <p className="mt-8 text-center text-sm muted">Đang tải bài học và Atlas…</p>
      ) : activeTab === 'hitl' ? (
        <Suspense fallback={<p className="mt-8 text-center text-sm muted">Đang tải bảng kiểm duyệt…</p>}>
          <LazyHitlReviewPanel lessons={lessons} />
        </Suspense>
      ) : activeTab === 'deck' ? (
        <section className="no-print mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          {/* Catalog picker */}
          <div className="rounded-xl border border-[#0A2920]/20 bg-white p-5 shadow-sm">
            <h2 className="font-heading text-lg font-bold text-[#0A2920]">
              1. Chọn từ 2 đến 4 mốc
            </h2>
            <p className="mt-1 text-xs muted">
              Bấm “+ Thêm” cạnh từng bài học hoặc địa danh. Mỗi mốc sẽ thành một trang trình chiếu.
            </p>
            <ul className="mt-3 max-h-[28rem] space-y-2 overflow-y-auto pr-1">
              {deckCatalog.map((item) => {
                const picked = stops.some((s) => s.id === item.id);
                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#0A2920]/15 bg-[#F7F2E7]/45 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">{item.title}</p>
                      <p className="truncate text-xs muted">{item.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      disabled={picked || stops.length >= 4}
                      onClick={() => addStop(item)}
                      className="shrink-0 rounded-md bg-[#0A2920] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#144234] disabled:opacity-40"
                    >
                      {picked ? 'Đã chọn' : '+ Thêm'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Deck Builder & Saved Decks */}
          <div className="flex flex-col gap-5">
            <div className="rounded-xl border border-[#0A2920]/20 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-heading text-lg font-bold text-[#0A2920]">
                  2. Sắp xếp và trình chiếu ({stops.length}/4 mốc)
                </h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={stops.length < 2}
                    onClick={handleSaveDeck}
                    className="rounded-lg border border-[#0A2920] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920]/10 disabled:opacity-40"
                  >
                    Lưu trên máy này
                  </button>
                  <button
                    type="button"
                    disabled={stops.length < 2}
                    onClick={() => setPresentingIdx(0)}
                    className="rounded-lg bg-[#0A2920] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#144234] disabled:opacity-40"
                  >
                    <Icon name="screen" /> Trình chiếu trên lớp
                  </button>
                </div>
              </div>

              <p className="mt-3 text-sm muted">Đặt tên, dùng mũi tên để đổi thứ tự rồi lưu hoặc trình chiếu ngay.</p>
              <label className="mt-3 block">
                <span className="text-xs font-semibold text-[#0A2920]">Tên bài trình chiếu</span>
                <input
                  type="text"
                  className="field mt-1"
                  value={deckName}
                  onChange={(e) => setDeckName(e.target.value)}
                />
              </label>

              {stops.length === 0 ? (
                <p className="mt-4 rounded-lg border border-dashed border-[#0A2920]/25 p-6 text-center text-xs muted">
                  Thêm ít nhất 2 mốc để lưu hoặc trình chiếu.
                </p>
              ) : (
                <ol className="mt-4 space-y-2.5">
                  {stops.map((stop, idx) => (
                    <li key={stop.id} className="rounded-lg border border-[#0A2920]/20 bg-[#F7F2E7]/60 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0A2920]">
                          Mốc {idx + 1}: {stop.title}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveStop(idx, -1)}
                            className="rounded border border-[#0A2920]/25 bg-white px-2 py-0.5 text-xs disabled:opacity-35"
                            aria-label="Lên trên"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={idx === stops.length - 1}
                            onClick={() => moveStop(idx, 1)}
                            className="rounded border border-[#0A2920]/25 bg-white px-2 py-0.5 text-xs disabled:opacity-35"
                            aria-label="Xuống dưới"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() => setStops((prev) => prev.filter((s) => s.id !== stop.id))}
                            className="rounded border border-[#9E2A22]/30 bg-white px-2 py-0.5 text-xs text-[#9E2A22]"
                          >
                            Xóa
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs muted">{stop.teacherNote}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {savedDecks.length > 0 && (
              <div className="rounded-xl border border-[#0A2920]/20 bg-white p-5 shadow-sm">
                <h3 className="font-heading text-base font-bold text-[#0A2920]">Bài trình chiếu đã lưu</h3>
                <ul className="mt-2 space-y-2">
                  {savedDecks.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rule px-3 py-2 text-xs">
                      <div>
                        <p className="font-semibold text-ink">{d.name}</p>
                        <p className="muted">{d.stops.length} mốc trình chiếu</p>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          className="rounded border border-[#0A2920] px-2.5 py-1 font-semibold text-[#0A2920]"
                          onClick={() => {
                            setDeckName(d.name);
                            setStops(d.stops);
                          }}
                        >
                          Nạp lại
                        </button>
                        <button
                          type="button"
                          className="rounded bg-[#0A2920] px-2.5 py-1 font-semibold text-white"
                          onClick={() => {
                            setDeckName(d.name);
                            setStops(d.stops);
                            setPresentingIdx(0);
                          }}
                        >
                          Chiếu ngay
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      ) : (
        /* Constraint-Based Exam Generator */
        <section className="mt-6">
          <div className="no-print rounded-xl border border-[#0A2920]/20 bg-white p-5 shadow-sm">
            <h2 className="font-heading text-lg font-bold text-[#0A2920]">
              1. Chọn môn và nội dung kiểm tra
            </h2>

            <div className="mt-3">
              <p className="text-xs font-semibold text-[#0A2920]">Môn học</p>
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Chọn môn ra đề">
                {(
                  [
                    ['all', 'Tất cả (Lịch sử & Địa lí)'],
                    ['history', 'Chỉ Lịch sử'],
                    ['geography', 'Chỉ Địa lí 9 (Atlas & Hoàng Sa – Trường Sa)']
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={examSubject === id}
                    onClick={() => setExamSubject(id)}
                    className={`min-h-[44px] rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
                      examSubject === id
                        ? 'border-[#0A2920] bg-[#0A2920] text-white'
                        : 'border-[#0A2920]/30 bg-white text-[#0A2920] hover:bg-[#0A2920]/5'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {examSubject !== 'geography' && (
              <div className="mt-4">
                <p className="text-xs font-semibold text-[#0A2920]">Chọn các bài Lịch sử muốn đưa vào đề</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {lessons
                    .filter((l) => l.checkpoints.some((c) => c.type === 'multiple_choice'))
                    .map((l) => {
                      const checked = selectedLessonIds.includes(l.id);
                      return (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() =>
                            setSelectedLessonIds((prev) =>
                              checked ? prev.filter((id) => id !== l.id) : [...prev, l.id]
                            )
                          }
                          className={`min-h-[44px] rounded-full border px-3.5 py-2 text-xs font-medium ${
                            checked
                              ? 'border-[#0A2920] bg-[#0A2920] text-white'
                              : 'border-[#0A2920]/30 bg-white text-[#0A2920]'
                          }`}
                        >
                          {l.title}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <h2 className="mt-5 text-lg font-bold text-[#0A2920]">2. Chọn thời lượng và số câu</h2>
            <p className="mt-1 text-sm muted">Đặt tỉ lệ cho ba mức độ, chọn số mã đề rồi bấm “Tạo đề”. Xem lại từng mã trước khi in.</p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <label className="text-xs">
                <span className="font-semibold text-[#0A2920]">Thời lượng (phút)</span>
                <select
                  className="field mt-1"
                  value={durationMin}
                  onChange={(e) => setDurationMin(Number(e.target.value) as 5 | 10 | 15)}
                >
                  <option value={5}>5 phút</option>
                  <option value={10}>10 phút</option>
                  <option value={15}>15 phút</option>
                </select>
              </label>
              <label className="text-xs">
                <span className="font-semibold text-[#0A2920]">Số câu trắc nghiệm</span>
                <input
                  type="number"
                  min={4}
                  max={12}
                  className="field mt-1"
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Math.max(4, Math.min(12, Number(e.target.value) || 6)))}
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-[#0A2920]">Nhận biết (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="field mt-1"
                  value={ratioRemember}
                  onChange={(e) => setRatioRemember(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-[#0A2920]">Thông hiểu (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="field mt-1"
                  value={ratioUnderstand}
                  onChange={(e) => setRatioUnderstand(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-[#0A2920]">Vận dụng (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="field mt-1"
                  value={ratioApply}
                  onChange={(e) => setRatioApply(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5">
                  <span className="font-semibold text-[#0A2920]">Số mã đề</span>
                  <select
                    className="rounded border border-rule bg-white px-2 py-1"
                    value={variantCount}
                    onChange={(e) => setVariantCount(Number(e.target.value) || 2)}
                  >
                    <option value={1}>1 mã (101)</option>
                    <option value={2}>2 mã (101, 102)</option>
                    <option value={3}>3 mã (101, 102, 103)</option>
                    <option value={4}>4 mã (101–104)</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeAtlasChart}
                    onChange={(e) => setIncludeAtlasChart(e.target.checked)}
                  />
                  <span>Kèm biểu đồ số liệu Atlas</span>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showAnswerKey}
                    onChange={(e) => setShowAnswerKey(e.target.checked)}
                  />
                  <span>In kèm bảng đáp án</span>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={examSubject !== 'geography' && selectedLessonIds.length === 0}
                  onClick={handleGenerateExam}
                  className="min-h-[44px] rounded-lg bg-[#0A2920] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#144234] disabled:opacity-40"
                >
                  Tạo đề
                </button>
                {activeVariant && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[44px] rounded-lg border border-[#0A2920] bg-white px-4 py-2.5 text-sm font-semibold text-[#0A2920] hover:bg-[#0A2920]/10"
                  >
                    In đề
                  </button>
                )}
              </div>
            </div>
          </div>

          {activeVariant && (
            <article className="exam-print-sheet mt-6 rounded-xl border border-[#0A2920]/25 bg-white p-6 shadow-sm">
              <div className="no-print mb-4 flex flex-wrap items-center gap-2 border-b border-rule pb-3">
                <span className="text-xs font-semibold text-[#0A2920]">3. Chọn mã đề để xem và in</span>
                {examVariants.map((v, idx) => (
                  <button
                    key={v.code}
                    type="button"
                    onClick={() => setActiveVariantIdx(idx)}
                    className={`rounded-md px-3 py-1 text-xs font-bold ${
                      idx === activeVariantIdx
                        ? 'bg-[#0A2920] text-white'
                        : 'border border-[#0A2920]/30 bg-white text-[#0A2920]'
                    }`}
                  >
                    Mã đề {v.code}
                  </button>
                ))}
              </div>

              <header className="border-b-2 border-[#0A2920] pb-3 text-center">
                <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
                  KIỂM TRA NHANH LỊCH SỬ & ĐỊA LÍ LỚP 9 · BỘ CHÂN TRỜI SÁNG TẠO
                </p>
                <h3 className="mt-1 font-heading text-xl font-bold text-ink">
                  ĐỀ KIỂM TRA {durationMin} PHÚT — MÃ ĐỀ {activeVariant.code}
                </h3>
                <p className="mt-1 text-xs muted">
                  Họ và tên: .................................................. Lớp: ......... Ngày: ..../..../2026
                </p>
              </header>

              {/* Auto-generated SVG bar chart strictly from atlas.json metricsTables */}
              {includeAtlasChart && regionTable && (
                <figure className="my-5 rounded-lg border border-[#0A2920]/20 bg-[#F7F2E7]/40 p-4">
                  <figcaption className="text-xs font-bold text-[#0A2920]">
                    Tư liệu biểu đồ kèm đề: {regionTable.title}
                  </figcaption>
                  <svg
                    viewBox="0 0 560 150"
                    className="mt-2 h-auto w-full max-w-lg"
                    role="img"
                    aria-label={regionTable.title}
                  >
                    {regionTable.rows.map((row, idx) => {
                      const label = String(row.region ?? '');
                      const count = Number(row.landmarkCount ?? 0);
                      const maxVal = Math.max(
                        1,
                        ...regionTable.rows.map((r) => Number(r.landmarkCount ?? 0))
                      );
                      const barW = Math.round((count / maxVal) * 320);
                      const y = 18 + idx * 42;
                      return (
                        <g key={label}>
                          <text x="10" y={y + 18} fontSize="13" fontWeight="600" fill="#0A2920">
                            {label}
                          </text>
                          <rect x="110" y={y} width={barW} height="24" rx="4" fill="#0A2920" />
                          <text x={118 + barW} y={y + 17} fontSize="12" fontWeight="700" fill="#1C1915">
                            {count} địa danh ({row.provinceCount} tỉnh/TP)
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </figure>
              )}

              <ol className="mt-5 space-y-4">
                {activeVariant.questions.map((q, idx) => (
                  <li key={`${activeVariant.code}-${idx}`} className="break-inside-avoid">
                    <p className="text-sm font-semibold text-ink">
                      Câu {idx + 1} ({q.bloomLevel === 'remember' ? 'Nhận biết' : q.bloomLevel === 'understand' ? 'Thông hiểu' : 'Vận dụng'}): {q.prompt}
                    </p>
                    <div className="mt-1.5 grid gap-1.5 pl-4 text-sm sm:grid-cols-2">
                      {q.options.map((o) => (
                        <p key={o.label}>
                          <strong>{o.label}.</strong> {o.text}
                        </p>
                      ))}
                    </div>
                  </li>
                ))}
              </ol>

              {showAnswerKey && (
                <div className="exam-answer-key mt-8 border-t-2 border-dashed border-[#0A2920]/40 pt-4">
                  <h4 className="text-sm font-bold uppercase text-[#0A2920]">
                    Bảng đáp án — Mã đề {activeVariant.code}
                  </h4>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    {activeVariant.questions.map((q, idx) => (
                      <span
                        key={idx}
                        className="rounded border border-[#0A2920]/30 bg-[#F7F2E7] px-2.5 py-1 font-bold text-[#0A2920]"
                      >
                        Câu {idx + 1}: {q.correctLabel}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </article>
          )}
        </section>
      )}

      {/* Fullscreen Clean Classroom Presentation Overlay for Lesson Deck */}
      {presentingIdx !== null && stops[presentingIdx] && (
        <div
          className="no-print fixed inset-0 z-[var(--z-presentation)] flex flex-col bg-[#0A2920] text-white"
          role="dialog"
          aria-modal="true"
          aria-label="Trình chiếu trên lớp"
        >
          <header className="flex items-center justify-between border-b border-white/15 px-6 py-4">
            <div>
              <p className="text-xs uppercase tracking-wider text-[#E6C77A]">{deckName}</p>
              <p className="text-sm font-semibold">
                Mốc {presentingIdx + 1} / {stops.length}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPresentingIdx(null)}
              className="rounded-lg border border-white/30 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
            >
              Thoát trình chiếu (Esc)
            </button>
          </header>

          <div className="mx-auto flex min-h-0 max-w-4xl flex-1 overflow-y-auto flex-col items-center justify-center px-6 text-center">
            <span className="rounded-full border border-[#E6C77A]/60 bg-white/10 px-4 py-1 text-xs font-semibold text-[#E6C77A]">
              {stops[presentingIdx].subtitle}
            </span>
            <h2 className="mt-4 font-heading text-2xl sm:text-4xl font-bold leading-tight text-white">
              {stops[presentingIdx].title}
            </h2>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-white/90">
              {stops[presentingIdx].teacherNote}
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              {stops[presentingIdx].targetType === 'atlas' ? (
                <Link
                  to="/atlas"
                  search={{ place: stops[presentingIdx].targetId }}
                  onClick={() => setPresentingIdx(null)}
                  className="rounded-lg bg-[#C59B47] px-5 py-2.5 text-sm font-bold text-[#0A2920] no-underline hover:bg-[#d8b162]"
                >
                  Mở trên Atlas Việt Nam →
                </Link>
              ) : (
                <Link
                  to="/lesson/$id"
                  params={{ id: stops[presentingIdx].targetId }}
                  onClick={() => setPresentingIdx(null)}
                  className="rounded-lg bg-[#C59B47] px-5 py-2.5 text-sm font-bold text-[#0A2920] no-underline hover:bg-[#d8b162]"
                >
                  Mở bài giảng →
                </Link>
              )}
            </div>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 px-3 py-4 text-xs">
            <button
              type="button"
              disabled={presentingIdx <= 0}
              onClick={() => setPresentingIdx((i) => (i === null ? null : Math.max(0, i - 1)))}
              className="rounded-lg border border-white/30 px-4 py-2 font-semibold text-white disabled:opacity-35"
            >
              ← Mốc trước
            </button>
            <div className="flex gap-1.5">
              {stops.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setPresentingIdx(idx)}
                  className={`h-2.5 w-8 rounded-full ${idx === presentingIdx ? 'bg-[#E6C77A]' : 'bg-white/25'}`}
                  aria-label={`Chuyển đến mốc ${idx + 1}`}
                />
              ))}
            </div>
            <button
              type="button"
              disabled={presentingIdx >= stops.length - 1}
              onClick={() => setPresentingIdx((i) => (i === null ? null : Math.min(stops.length - 1, i + 1)))}
              className="rounded-lg border border-white/30 px-4 py-2 font-semibold text-white disabled:opacity-35"
            >
              Mốc tiếp theo →
            </button>
          </footer>
        </div>
      )}
    </main>
  );
}
