// The lesson page (#/lesson/<id>): museum Hero header with each lesson's unique cover,
// sticky section navigation, projector-sized player, editorial textbook knowledge & timeline,
// Atlas links, and practice/rubric tabs. Teachers see editing/planning tools; students do not.
import { Link, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { comparisonRows } from '../lib/comparison';
import { isTimelineMode, usesOpinionSummary, type Source } from '../lib/lesson-schema';
import { chapterAt, sectionProgress } from '../lib/timeline';
import { useDirection, useIndicator } from '../lib/use-motion';
import { getAllLessons, getLessonProgress, getStudentRun, getVisibleForStudent, rememberLastLesson, saveLessonProgress, type AppLesson } from '../lib/storage';
import { loadCompiledAtlas } from '../data/contentLoader';
import {
  buildUniqueFallbackSvgDataUri,
  getLessonBadgeCode,
  getLessonChapter,
  getLessonCoverUrl,
  getLessonModeKind
} from '../lib/illustration';
import { QuizQuestions } from './QuizQuestions';
import { Player, type SceneHandle } from './Player';
import { DongSonWatermark, Icon, Modal, StatusChip } from './ui';
import { CardMenu } from './home/CardMenu';
import {
  STUDY_HUB_TABS,
  clearRemediationReturnTab,
  readRemediationReturnTab
} from '../lib/studyHubNav';

const LazyOfflinePackControl = lazy(() =>
  import('./OfflinePackControl').then((m) => ({ default: m.OfflinePackControl }))
);
const LazyMicroRubricBox = lazy(() =>
  import('./MicroRubricBox').then((m) => ({ default: m.MicroRubricBox }))
);
const LazyQaFunnelBox = lazy(() =>
  import('./QaFunnelBox').then((m) => ({ default: m.QaFunnelBox }))
);
const LazyTimelinePlayer = lazy(() =>
  import('./TimelinePlayer').then((m) => ({ default: m.TimelinePlayer }))
);

function SectionSkeleton({ label }: { label: string }) {
  return (
    <div
      aria-busy="true"
      className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#0A2920]/15 bg-white px-4 py-3 text-xs font-medium text-[#0A2920]/75"
    >
      <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-[#0A2920]/30" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/** Highlight historical dates/years and quoted key terms cleanly for long-form editorial legibility. */
function EditorialText({ text }: { text: string }): ReactNode {
  const tokens = text.split(/(“[^”]+”|"[^"]+"|\b\d{1,2}\s*[–-]\s*\d{1,2}\s*[–-]\s*\d{4}\b|\b(?:1[0-9]{3}|20[0-2][0-9])(?:\s*[–-]\s*(?:1[0-9]{3}|20[0-2][0-9]))?\b)/g);
  return <span className="font-content">{tokens.map((part, i) => {
    if (!part) return null;
    if (/^[“"]/.test(part)) {
      return (
        <span key={i} className="font-semibold text-[#0A2920]">
          {part}
        </span>
      );
    }
    if (/^\d/.test(part)) {
      return (
        <mark
          key={i}
          className="rounded bg-[#EFE5CD] px-1 py-0.5 text-[0.86em] font-semibold text-[#0A2920] tabular-nums"
        >
          {part}
        </mark>
      );
    }
    return <span key={i}>{part}</span>;
  })}</span>;
}

// Stage 2 explores the table, or the timeline for timeline-mode lessons.
export const lessonStages = (timeline: boolean) => [
  { title: 'Khởi động', minutes: 5 },
  { title: timeline ? 'Khám phá trục thời gian' : 'Khám phá sa bàn gốc', minutes: 10 },
  { title: 'Câu hỏi của nhân vật', minutes: 8 },
  { title: 'Thử cách khác', minutes: 7 },
  { title: 'So sánh', minutes: 8 },
  { title: 'Củng cố', minutes: 7 }
];

/** Source dialog: book, chapter, quote, note, and the link only when it is HTTPS. */
export function SourceModal({ source, onClose }: { source: Source | null; onClose: () => void }) {
  const url = (() => {
    try {
      const parsed = new URL(source?.url ?? '');
      return parsed.protocol === 'https:' ? parsed.href : '';
    } catch {
      return '';
    }
  })();
  return (
    <Modal id="modal-source" open={Boolean(source)} title="Nguồn tư liệu" onClose={onClose}>
      {source && (
        <dl className="flex flex-col gap-3">
          <div><dt className="t-sm muted">Tài liệu</dt><dd className="font-semibold">{source.book}</dd></div>
          {source.publisher && <div><dt className="t-sm muted">Cơ quan / tác giả</dt><dd>{source.publisher}</dd></div>}
          {source.chapter && <div><dt className="t-sm muted">Thiên / Quyển / Năm</dt><dd>{source.chapter}</dd></div>}
          {source.quote && <blockquote className="rounded-lg border-l-3 border-[#C8A96A] bg-page px-4 py-3 font-content italic">“{source.quote}”</blockquote>}
          {source.note && <p className="t-sm muted">{source.note}</p>}
          {url && <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold">Mở tài liệu nguồn <span aria-hidden>↗</span></a>}
        </dl>
      )}
    </Modal>
  );
}

type Mode = 'teacher' | 'student' | 'preview';

export function LessonPage({ initial, mode }: { initial: AppLesson; mode: Mode }) {
  const navigate = useNavigate();
  const [lesson, setLesson] = useState(initial);
  const saved = useRef(getLessonProgress(lesson.id)).current;
  const sections = lesson.sections;
  const [chapter, setChapter] = useState(Math.min(saved.chapter, Math.max(0, sections.length - 1)));
  const [source, setSource] = useState<Source | null>(null);
  const scene = useRef<SceneHandle | null>(null);
  const teacher = mode === 'teacher';
  const studentView = mode !== 'teacher';
  const [tab, setTab] = useState(teacher ? 'questions' : 'keynotes');
  const [placeNames, setPlaceNames] = useState<Record<string, string>>({});
  const [activeAnchor, setActiveAnchor] = useState<string>('visual');
  const [showTextDrawer, setShowTextDrawer] = useState(false);
  const [visualMode, setVisualMode] = useState<'3d' | 'pov'>('3d');
  const anchorNavRef = useIndicator<HTMLElement>(activeAnchor);
  const modeSwitchRef = useIndicator<HTMLDivElement>(visualMode);
  const tabsRef = useIndicator<HTMLDivElement>(tab);
  const pendingSeekRef = useRef<number | null>(null);

  // Keep local state in sync when navigating between lessons via Prev/Next links
  useEffect(() => {
    setLesson(initial);
    const nextSaved = getLessonProgress(initial.id);
    setChapter(Math.min(nextSaved.chapter, Math.max(0, initial.sections.length - 1)));
    setActiveAnchor('visual');
    setVisualMode('3d');
    pendingSeekRef.current = null;
  }, [initial]);

  useEffect(() => {
    if (mode !== 'preview') rememberLastLesson(initial.id);
  }, [initial.id, mode]);

  const heroPrimaryUrl = useMemo(() => getLessonCoverUrl(lesson), [lesson]);
  const heroFallbackUrl = useMemo(() => buildUniqueFallbackSvgDataUri(lesson), [lesson]);
  const [heroSrc, setHeroSrc] = useState<string>(heroPrimaryUrl ?? heroFallbackUrl);

  useEffect(() => {
    setHeroSrc(heroPrimaryUrl ?? heroFallbackUrl);
  }, [heroPrimaryUrl, heroFallbackUrl]);

  useEffect(() => {
    if (!lesson.atlasPlaceIds?.length) return;
    let active = true;
    loadCompiledAtlas()
      .then((atlas) => {
        if (!active) return;
        const map: Record<string, string> = {};
        for (const l of atlas.landmarks) map[l.id] = l.name;
        for (const p of atlas.provinces) map[p.id] = p.name;
        setPlaceNames(map);
      })
      .catch(() => {
        /* Fallback to place id cleanly */
      });
    return () => {
      active = false;
    };
  }, [lesson.atlasPlaceIds]);

  const placeName = (id: string) => placeNames[id] ?? id;

  // The lesson store is ~3 MB of JSON: read it once per lesson, not on every render of the player.
  const list = useMemo(() => (mode === 'student' ? getVisibleForStudent() : getAllLessons()), [mode, lesson.id]);
  const index = list.findIndex((l) => l.id === lesson.id);
  const neighbors = [list[index - 1], list[index + 1]];
  const hub = mode === 'student' ? '/student' : '/teacher';
  const current = sections[chapter];
  const hasVariables = !usesOpinionSummary(lesson) && Boolean(lesson.question?.variables.length);
  const timeline = isTimelineMode(lesson);
  const modeKind = getLessonModeKind(lesson);
  const chapterMeta = getLessonChapter(lesson);
  const badgeCode = getLessonBadgeCode(lesson);

  const onProgress = (progress: number) => {
    const next = chapterAt(sections, progress);
    if (next !== chapter) setChapter(next);
    saveLessonProgress(lesson.id, { progress, chapter: next });
  };

  const jumpToSection = (key: string, elementId: string) => {
    setActiveAnchor(key);
    document.getElementById(elementId)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };

  const showSection = (i: number) => {
    setChapter(i);
    scene.current?.seek(i === 0 ? 0 : sectionProgress(sections[i], i, sections.length));
    jumpToSection('visual', 'section-visual-stage');
  };

  const tabs: [string, string][] = teacher
    ? [['questions', 'Câu hỏi'], ['simulation', 'Thử cách khác'], ['notes', 'Ghi chú giảng dạy']]
    : [['keynotes', 'Ý chính'], ['questions', 'Luyện tập'], ['simulation', 'Thử cách khác']];

  const tabDir = useDirection(tabs.findIndex(([id]) => id === tab));
  const hasAtlasLinks = Boolean(lesson.atlasPlaceIds?.length);
  const showingFullBleedPov = timeline || visualMode === 'pov';
  const remediationReturnTab = useMemo(
    () => (mode === 'student' ? readRemediationReturnTab() : null),
    [mode, lesson.id]
  );
  const remediationReturnLabel = remediationReturnTab
    ? STUDY_HUB_TABS.find((t) => t.id === remediationReturnTab)?.label ?? 'Tổng hợp & Luyện đề'
    : null;

  const handleJumpTo3DPhase = (phaseIndex: number) => {
    const clamped = Math.max(0, Math.min(Math.max(0, sections.length - 1), phaseIndex));
    setChapter(clamped);
    const targetProgress =
      clamped === 0 || !sections[clamped] ? 0 : sectionProgress(sections[clamped], clamped, sections.length);
    pendingSeekRef.current = targetProgress;
    setVisualMode('3d');
  };

  return (
    <main id="view-lesson-workspace" className="app-view active mx-auto max-w-[90rem] overflow-x-clip px-4 pb-14 pt-5">
      {mode === 'preview' && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-lacquer px-4 py-3 text-page">
          <p className="font-semibold">Đang xem như học sinh. Ghi chú giảng dạy và công cụ soạn thảo được ẩn.</p>
          <Link to="/lesson/$id" params={{ id: lesson.id }} className="btn btn-sm border-page/40 bg-transparent text-page" data-toggle-student-preview>
            <Icon name="close" /> Thoát xem trước
          </Link>
        </div>
      )}

      {/* Museum Exhibition Hero Header with Lesson's Unique Cover Background */}
      <header className="classroom-workspace-head">
        <img
          src={heroSrc}
          alt=""
          aria-hidden="true"
          className="lesson-hero-bg"
          onError={() => {
            if (heroSrc !== heroFallbackUrl) setHeroSrc(heroFallbackUrl);
          }}
        />
        <div className="lesson-hero-scrim" aria-hidden="true" />

        <div className="min-w-0">
          <nav aria-label="Điều hướng phân cấp" className="lesson-hero-crumbs">
            <Link to={hub} className="btn btn-quiet btn-sm -ml-2 !min-h-[36px] !px-2 btn-back-dash">
              <Icon name="back" /> {mode === 'student' ? 'Bài học' : 'Bài giảng'}
            </Link>
            <span aria-hidden="true">·</span>
            <span>{chapterMeta.shortLabel}</span>
            {remediationReturnTab && remediationReturnLabel && (
              <Link
                to="/review"
                search={{ tab: remediationReturnTab }}
                onClick={() => clearRemediationReturnTab()}
                className="lesson-hero-return"
              >
                <Icon name="back" /> Quay lại {remediationReturnLabel}
              </Link>
            )}
          </nav>

          <h1 className="mt-2 font-bold">{lesson.title}</h1>
          <p className="lesson-hero-pills">
            {lesson.era && (
              <span className="lesson-hero-pill">
                <Icon name="clock" className="h-3.5 w-3.5" /> {lesson.era}
              </span>
            )}
            <span className={`lesson-hero-pill${modeKind === 'diorama_3d' ? ' is-gold' : ''}`}>
              <Icon name={modeKind === 'diorama_3d' ? 'cube' : 'film'} className="h-3.5 w-3.5" />
              {modeKind === 'diorama_3d' ? 'Sa bàn 3D' : 'Kể chuyện'}
            </span>
            <span className="lesson-hero-pill">{badgeCode}</span>
            {teacher && <StatusChip status={lesson.status} />}
          </p>
          {lesson.subtitle && <p className="lesson-hero-sub">{lesson.subtitle}</p>}
        </div>

        <div className="workspace-actions">
          <Link to="/lesson/$id/interactive" params={{ id: lesson.id }} search={{}} className="btn btn-primary btn-lg" data-start-interactive>
            <Icon name="play" /> {teacher ? 'Dạy 6 bước' : 'Bắt đầu học'}
          </Link>
          {teacher && (
            <Link to="/lesson/$id/edit" params={{ id: lesson.id }} className="btn btn-secondary">
              <Icon name="edit" /> Soạn thảo
            </Link>
          )}
          <CardMenu
            label="Thêm thao tác cho bài"
            className="lesson-hero-menu"
            actions={[
              { label: 'Xem như học sinh', icon: 'eye', hidden: !teacher, onSelect: () => navigate({ to: '/lesson/$id/preview', params: { id: lesson.id } }) }
            ]}
          >
            <div className="card-menu-extra">
              <Suspense fallback={null}>
                <LazyOfflinePackControl lessonId={lesson.id} />
              </Suspense>
            </div>
          </CardMenu>
        </div>
      </header>

      {/* Sticky Section Anchor Bar (Desktop & Mobile touch-friendly horizontal scroll) */}
      <nav ref={anchorNavRef} className="lesson-sticky-nav ind-host ind-pill" aria-label="Mục lục nhanh trong bài">
        <button
          type="button"
          className={`lesson-anchor-pill${activeAnchor === 'visual' ? ' active' : ''}`}
          onClick={() => jumpToSection('visual', 'section-visual-stage')}
        >
          <Icon name={modeKind === 'diorama_3d' ? 'cube' : 'film'} className="h-4 w-4" />
          <span>{modeKind === 'diorama_3d' ? 'Sa bàn' : 'Kể chuyện'}</span>
        </button>
        <button
          type="button"
          className={`lesson-anchor-pill${activeAnchor === 'knowledge' ? ' active' : ''}`}
          onClick={() => jumpToSection('knowledge', 'section-knowledge-flow')}
        >
          <Icon name="book" className="h-4 w-4" />
          <span>Diễn biến</span>
        </button>
        {hasAtlasLinks && (
          <button
            type="button"
            className={`lesson-anchor-pill${activeAnchor === 'atlas' ? ' active' : ''}`}
            onClick={() => jumpToSection('atlas', 'section-atlas-links')}
          >
            <Icon name="map" className="h-4 w-4" />
            <span>Địa danh ({lesson.atlasPlaceIds!.length})</span>
          </button>
        )}
        <button
          type="button"
          className={`lesson-anchor-pill${activeAnchor === 'practice' ? ' active' : ''}`}
          onClick={() => jumpToSection('practice', 'section-practice-tabs')}
        >
          <Icon name="check" className="h-4 w-4" />
          <span>{teacher ? 'Câu hỏi' : 'Luyện tập'}</span>
        </button>
      </nav>

      {/* 6-Step Classroom Plan Strip */}
      <nav className="classroom-plan" aria-label="Kế hoạch tiết học 6 bước">
        {lessonStages(timeline).map((stage, i) => {
          const locked = i >= 3 && i !== 4 && !hasVariables;
          return (
            <Link
              key={stage.title}
              to="/lesson/$id/interactive"
              params={{ id: lesson.id }}
              search={{ step: i + 1 }}
              disabled={locked}
              className={`lesson-stage rounded-lg border border-rule bg-card px-3 py-2 no-underline text-ink ${locked ? 'opacity-45' : 'hover:border-[var(--sepia)]'}`}
              data-stage-index={i}
            >
              <span className="stage-lesson-meta"><b>{String(i + 1).padStart(2, '0')}</b><span className="whitespace-nowrap">{stage.minutes}&apos;</span></span>
              <span className="block t-sm font-semibold leading-snug">{stage.title}</span>
            </Link>
          );
        })}
      </nav>

      {/* 3D lessons can also play as a narrated story; the sand table stays the default. */}
      {!timeline && (
        <div className="stage-mode-row">
          <div
            role="tablist"
            aria-label="Chuyển giữa Sa bàn 3D và Video kể chuyện"
            ref={modeSwitchRef}
            className="seg-switch ind-host ind-pill stage-mode-switch"
          >
            <button
              type="button"
              role="tab"
              aria-selected={visualMode === '3d'}
              data-stage-mode="3d"
              onClick={() => setVisualMode('3d')}
              className="seg-item"
            >
              <Icon name="cube" className="h-4 w-4" />
              <span>Sa bàn 3D</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={visualMode === 'pov'}
              data-stage-mode="pov"
              onClick={() => setVisualMode('pov')}
              className="seg-item"
            >
              <Icon name="film" className="h-4 w-4" />
              <span>Video kể chuyện</span>
            </button>
          </div>
        </div>
      )}

      {/* Section 1: Visual Interactive Stage (Full-bleed 16:9 Cinema POV or 2-col for 3D) */}
      <div
        id="section-visual-stage"
        className={`classroom-media-grid ${!timeline ? 'mt-4' : 'mt-6'} grid scroll-mt-[calc(var(--header-height)+5rem)] gap-5 ${
          showingFullBleedPov ? 'grid-cols-1' : 'lg:grid-cols-[minmax(0,1fr)_23rem]'
        }`}
      >
        <section key={visualMode} className="panel-swap" aria-label={showingFullBleedPov ? 'Trục thời gian' : 'Sa bàn'}>
          {!timeline && visualMode === 'pov' ? (
            <Suspense fallback={<SectionSkeleton label="Đang tải Video Kể chuyện POV (40 phút)…" />}>
              <LazyTimelinePlayer
                key={`${lesson.id}-pov`}
                lesson={lesson}
                prefix="lesson-pov"
                speed
                initialPacingMode="class40m"
                onProgress={onProgress}
                onScene={(s) => (scene.current = s)}
                onJumpTo3DPhase={handleJumpTo3DPhase}
              />
            </Suspense>
          ) : (
            <Player
              key={lesson.id}
              lesson={lesson}
              prefix="lesson"
              speed
              initialProgress={pendingSeekRef.current ?? saved.progress}
              onProgress={onProgress}
              onScene={(s) => {
                scene.current = s;
                if (s && pendingSeekRef.current !== null) {
                  s.seek(pendingSeekRef.current);
                  pendingSeekRef.current = null;
                }
              }}
              badge={`${timeline ? 'Trục thời gian' : 'Sa bàn'}${lesson.era ? ` · ${lesson.era}` : ''}`}
            />
          )}
          <p className="lesson-disclaimer mt-2 t-xs muted">
            {lesson.simulationDisclaimer || (timeline ? 'Trục thời gian tóm tắt từ tư liệu; nội dung chưa được chuyên gia thẩm định.' : 'Sa bàn là hình minh họa; vị trí, quân số và trang phục chưa được chuyên gia thẩm định.')}
          </p>
          {lesson.simulation?.schematicNotice && <p className="lesson-schematic-notice mt-1 t-xs font-semibold muted">{lesson.simulation.schematicNotice}</p>}
          <div className="mt-3 flex items-center justify-between gap-2 pb-[env(safe-area-inset-bottom)] t-sm">
            {neighbors.map((n, i) =>
              n ? (
                <Link key={n.id} to="/lesson/$id" params={{ id: n.id }} className="btn btn-quiet btn-sm">
                  {i === 0 && <Icon name="back" />} {i === 0 ? 'Bài trước' : 'Bài tiếp theo'} {i === 1 && <Icon name="next" />}
                </Link>
              ) : (
                <span key={i} />
              )
            )}
          </div>
        </section>

        <aside
          className={`lesson-chapters-panel flex min-w-0 flex-col gap-3 ${
            timeline ? 'rounded-2xl border border-[#C8A96A]/60 bg-[#F7F3EA] p-4' : ''
          }`}
          aria-label="Các giai đoạn"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="t-lg font-semibold text-[#0A2920]">
              {timeline ? `Mục lục cảnh & Tư liệu SGK · ${sections.length} giai đoạn` : `Diễn biến · ${sections.length} giai đoạn`}
            </h2>
            <div className="flex items-center gap-2">
              <span className="font-body text-xs font-semibold tabular-nums text-[#7A5C3E]">
                {sections.length ? `${chapter + 1}/${sections.length}` : '0/0'}
              </span>
              {timeline && (
                <button
                  type="button"
                  aria-expanded={showTextDrawer}
                  onClick={() => setShowTextDrawer((v) => !v)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#0A2920]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
                >
                  <Icon name="book" className="h-3.5 w-3.5" />
                  <span>{showTextDrawer ? 'Thu gọn tư liệu SGK' : 'Đọc tư liệu SGK đầy đủ'}</span>
                </button>
              )}
            </div>
          </div>
          <div
            className={`lesson-chapter-list ${
              timeline ? 'grid grid-cols-1 gap-2 sm:grid-cols-2' : 'flex flex-col gap-1.5'
            }`}
            id="lesson-chapter-list"
          >
            {sections.map((section, i) => (
              <button
                key={section.id}
                type="button"
                className={`lesson-chapter-item${i === chapter ? ' active' : ''}`}
                aria-current={i === chapter ? 'step' : undefined}
                data-chapter-index={i}
                onClick={() => {
                  setChapter(i);
                  scene.current?.seek(i === 0 ? 0 : sectionProgress(section, i, sections.length));
                }}
              >
                <span className="seal-stamp mb-1">{String(i + 1).padStart(2, '0')} · {section.timeLabel}</span>
                <strong className="block leading-snug">{section.title}</strong>
              </button>
            ))}
            {!sections.length && <p className="t-sm muted">Bài học chưa có giai đoạn nội dung.</p>}
          </div>
          {(!timeline || showTextDrawer) && (
            <article id="chapter-current" className="chapter-current relative overflow-hidden card p-4" aria-live="polite">
              <DongSonWatermark className="absolute -bottom-6 -right-6 h-32 w-32 text-[var(--color-lacquer)] opacity-[0.045]" />
              {current ? (
                <>
                  <h3 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#7A5C3E]">
                    Giai đoạn {chapter + 1} · Lời dẫn SGK
                  </h3>
                  <p className="mt-1.5 text-[0.95rem] leading-relaxed text-[#2A2622]">
                    {current.narration ? <EditorialText text={current.narration} /> : 'Chưa có lời dẫn cho giai đoạn này.'}
                  </p>
                  {current.caption && (
                    <blockquote className="mt-3 font-content rounded-lg border-l-3 border-[#C8A96A] bg-[#F7F3EA] px-3 py-2 t-sm italic text-[#524B41]">
                      {current.caption}
                    </blockquote>
                  )}
                  {current.source && (
                    <button type="button" className="btn btn-secondary btn-sm chapter-source-button mt-3" onClick={() => setSource(current.source!)}>
                      <Icon name="book" /> Xem nguồn
                    </button>
                  )}
                </>
              ) : (
                <p className="t-sm muted">Chưa có lời dẫn hoặc chú thích cho bài học này.</p>
              )}
            </article>
          )}
        </aside>
      </div>

      {/* Section 2: Editorial Knowledge Flow & Textbook Timeline */}
      <section id="section-knowledge-flow" className="reveal mt-10 scroll-mt-[calc(var(--header-height)+5rem)]">
        <div className="knowledge-head">
          <h2 className="font-heading text-2xl font-bold text-[#0A2920]">Diễn biến chính</h2>
          {(lesson.focusQuestion || lesson.objectives) && (
            <dl className="knowledge-callouts">
              {lesson.focusQuestion && (
                <div><dt>Câu hỏi dẫn dắt</dt><dd>{lesson.focusQuestion}</dd></div>
              )}
              {lesson.objectives && (
                <div><dt>Mục tiêu</dt><dd>{lesson.objectives}</dd></div>
              )}
            </dl>
          )}
        </div>

        {/* Horizontal Timeline Milestones Strip */}
        {Boolean(lesson.timeline?.length) && (
          <div className="mt-4 overflow-x-auto pb-2" aria-label="Niên biểu tóm tắt">
            <ol className="flex min-w-max gap-3">
              {lesson.timeline!.map((item, idx) => (
                <li
                  key={`${item.year}-${idx}`}
                  className="w-64 flex-none rounded-xl border border-[#CDBF9F] bg-[#FBF7EC] p-3.5 shadow-[0_2px_8px_rgba(10,41,32,0.04)]"
                >
                  <span className="inline-block rounded bg-[#0A2920] px-2 py-0.5 font-body text-xs font-bold text-[#E6C77A] tabular-nums">
                    {item.year}
                  </span>
                  <p className="mt-2 text-sm leading-relaxed text-[#2A2622]">
                    <EditorialText text={item.event} />
                  </p>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* Editorial Section Cards with Generous Breathing Room */}
        {sections.length > 0 && (
          <ol className="mt-5 grid gap-4 md:grid-cols-2">
            {sections.map((s, i) => {
              const active = i === chapter;
              return (
                <li
                  key={s.id}
                  className={`flex flex-col rounded-xl border p-5 transition-colors ${
                    active
                      ? 'border-[#C8A96A] bg-[#FFFDF7] shadow-[0_6px_20px_rgba(10,41,32,0.08)]'
                      : 'border-[#CDBF9F] bg-[#FBF7EC]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-body text-xs font-bold uppercase tracking-wider text-[#0A2920]">
                      <span className="inline-grid h-6 w-6 place-items-center rounded-full bg-[#0A2920] text-[#E6C77A] tabular-nums">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span>{s.timeLabel}</span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-quiet btn-sm !min-h-[34px] text-xs"
                      onClick={() => showSection(i)}
                    >
                      <Icon name="play" className="h-3.5 w-3.5" /> Xem
                    </button>
                  </div>
                  <h3 className="mt-2.5 font-heading text-lg font-bold leading-snug text-[#0A2920]">{s.title}</h3>
                  <p className="mt-2 text-[0.95rem] leading-[1.7] text-[#2A2622]">
                    <EditorialText text={s.narration} />
                  </p>
                  {s.caption && (
                    <blockquote className="mt-3 font-content rounded-lg border-l-3 border-[#C8A96A] bg-[#F7F3EA] px-3.5 py-2.5 text-sm italic leading-relaxed text-[#524B41]">
                      {s.caption}
                    </blockquote>
                  )}
                  {s.source && (
                    <div className="mt-auto pt-3">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setSource(s.source!)}
                      >
                        <Icon name="book" /> {s.source.book}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Section 3: Related Atlas Places */}
      {hasAtlasLinks && (
        <section
          id="section-atlas-links"
          className="reveal lesson-atlas-places mt-8 scroll-mt-[calc(var(--header-height)+5rem)]"
          aria-label="Địa danh trong bài trên Atlas Việt Nam"
        >
          <h2 className="lesson-atlas-title"><Icon name="map" /> Địa danh trong bài</h2>
          <div className="lesson-atlas-chips">
            {lesson.atlasPlaceIds!.map((id) => (
              <Link key={id} to="/atlas" search={{ place: id }} className="chip">
                {placeName(id)}
              </Link>
            ))}
          </div>
          <Link to="/atlas" className="btn btn-quiet btn-sm lesson-atlas-open">
            Mở Atlas <Icon name="next" />
          </Link>
        </section>
      )}

      {/* Section 4: Practice, Keynotes, Micro-Rubric & Q&A Funnel */}
      <section id="section-practice-tabs" className="mt-10 scroll-mt-[calc(var(--header-height)+5rem)]">
        <div ref={tabsRef} className="tabs ind-host ind-underline" role="tablist" id="lesson-tabs">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" className="tab lesson-tab" aria-selected={tab === id} data-workspace-tab={id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <div key={tab} className="panel-swap pt-5" data-dir={tabDir} role="tabpanel" id="lesson-tab-content">
          {tab === 'keynotes' && <KeyNotes notes={lesson.keyNotes} />}
          {tab === 'questions' && (
            <>
              <QuizQuestions lesson={lesson} interactive={studentView} record={mode === 'student'} onReviewSection={showSection} />
              <Suspense fallback={<SectionSkeleton label="Đang tải khung chấm tự luận…" />}>
                <LazyMicroRubricBox lessonId={lesson.id} citation={lesson.sourceCitation} />
              </Suspense>
            </>
          )}
          {tab === 'simulation' && (
            <div className="card max-w-3xl p-5">
              {studentView && <PreviousRun lesson={lesson} />}
              <p className={studentView ? 'mt-3' : ''}>{hasVariables ? 'Đổi phương án ở bước 3, chạy mô phỏng, so với cách gốc.' : 'Bài này không có phần thử cách khác: trả lời câu hỏi ở bước 3, xem tổng kết ý kiến ở bước 5.'}</p>
              <button type="button" className="btn btn-primary mt-4" onClick={() => navigate({ to: '/lesson/$id/interactive', params: { id: lesson.id }, search: { step: 3 } })}>
                Đến bước 3 <Icon name="next" />
              </button>
            </div>
          )}
          {tab === 'notes' && teacher && (
            <div className="card max-w-3xl p-5">
              {lesson.privateNotes?.trim()
                ? <p className="workspace-notes whitespace-pre-line leading-relaxed">{lesson.privateNotes}</p>
                : <p className="muted">Chưa có ghi chú. Chỉ thầy cô thấy phần này.</p>}
              <Link to="/lesson/$id/edit" params={{ id: lesson.id }} search={{ flow: 'advanced', tab: 'notes' }} className="btn btn-secondary btn-sm mt-4">
                <Icon name="edit" /> Sửa ghi chú
              </Link>
            </div>
          )}
        </div>
      </section>
      <Suspense fallback={<SectionSkeleton label="Đang tải phần hỏi đáp sách giáo khoa…" />}>
        <LazyQaFunnelBox lessonId={lesson.id} />
      </Suspense>
      <SourceModal source={source} onClose={() => setSource(null)} />
    </main>
  );
}

function KeyNotes({ notes }: { notes: string[] }) {
  if (!notes.length) return <p className="muted">Chưa có ghi chú chính cho bài học này.</p>;
  return (
    <ul className="card flex max-w-3xl flex-col gap-3 p-5">
      {notes.map((n, i) => (
        <li key={i} className="flex gap-3 leading-relaxed">
          <Icon name="check" className="icon mt-1 flex-none text-ok" />
          <span><EditorialText text={n} /></span>
        </li>
      ))}
    </ul>
  );
}

function PreviousRun({ lesson }: { lesson: AppLesson }) {
  const run = getStudentRun(lesson.id);
  if (!run) return <p className="t-sm muted">Em chưa thử phương án riêng nào cho bài học này.</p>;
  const rows = comparisonRows(lesson);
  return (
    <div className="rounded-lg bg-page p-4">
      <p className="font-semibold">Lần thử trước của em ({new Date(run.timestamp).toLocaleString('vi-VN')})</p>
      <p className="mt-1 t-sm">{[run.student.durationHours, run.student.casualties, run.student.positionScore].map((n, i) => `${rows[i].label} ${rows[i].value(n)}`).join(' · ')}</p>
      <p className="mt-1 t-sm muted">{run.student.outcomeSummary}</p>
    </div>
  );
}

export function LessonHidden() {
  return (
    <main id="view-lesson-hidden" className="app-view active mx-auto max-w-xl px-4 py-16 text-center">
      <Icon name="lock" className="mx-auto h-12 w-12 text-muted" />
      <h1 className="mt-4 t-2xl font-bold">Bài học chưa mở</h1>
      <p className="mt-2 muted">Bài này đang là bản nháp hoặc đã lên lịch cho ngày sắp tới. Em sẽ xem được khi thầy cô phát hành.</p>
      <Link to="/student" className="btn btn-primary mt-6"><Icon name="back" /> Về danh sách bài đã học</Link>
    </main>
  );
}
