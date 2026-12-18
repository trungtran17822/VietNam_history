// The silk-map player: lazy three.js scene plus camera pills, timeline and play controls.
// One component for every surface (lesson page, stages 2 and 4, editor preview); `prefix` keeps
// the element ids the E2E suite and docs refer to (#btn-play-original, #timeline-slider-custom…).
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Crosshair, Orbit, RefreshCw, RotateCcw, RotateCw, Scan, ZoomIn, ZoomOut } from 'lucide-react';
import { isFeatureEnabled } from '../config/featureFlags';
import {
  getTierOverride,
  probeHardware,
  subscribeTierOverride,
  type HardwareTier
} from '@packages/hardware-probe/index';
import { isTimelineMode, type Lesson } from '../lib/lesson-schema';
import { useDeviceProfile } from '../lib/prefs';
import { chapterAt, computeLessonDuration, sectionProgress, stageBoundaries } from '../lib/timeline';
import type { PresetName, SilkMapScene } from '../scene/silk-map';
import type { SceneHandle, TimelineLesson } from './TimelinePlayer';
import { DongSonWatermark, Icon } from './ui';

const LazyFallback2DScene = lazy(() =>
  import('./Fallback2DScene').then((m) => ({ default: m.Fallback2DScene }))
);
const LazyProceduralPovPlayer = lazy(() =>
  import('./ProceduralPovPlayer').then((m) => ({ default: m.ProceduralPovPlayer }))
);
const LazyTimelinePlayer = lazy(() =>
  import('./TimelinePlayer').then((m) => ({ default: m.TimelinePlayer }))
);

function PlayerModeSkeleton({ label }: { label: string }) {
  return (
    <div
      aria-busy="true"
      className="flex min-h-[16rem] flex-col items-center justify-center gap-3 rounded-2xl border border-[#0A2920]/20 bg-[#0A2920]/5 p-6 text-center"
    >
      <span className="h-8 w-8 animate-pulse rounded-full border-3 border-[#0A2920]/25 border-t-[#0A2920]" aria-hidden="true" />
      <p className="text-sm font-semibold text-[#0A2920]">{label}</p>
    </div>
  );
}

export type { SceneHandle };

export const CAMERA_LABELS: [PresetName, string][] = [
  ['overview', 'Toàn cảnh'],
  ['first_person', 'Thứ nhất'],
  ['follow_troops', 'Theo quân'],
  ['close_up', 'Cận cảnh'],
  ['top_down', 'Từ trên']
];

type SceneLesson = Pick<Lesson, 'baseline'> &
  Required<Pick<Lesson, 'simulation' | 'factions'>> &
  Partial<Pick<Lesson, 'sections' | 'simulationDisclaimer'>>;

/** Mounts a SilkMapScene; destroys it on unmount so renderers never pile up. */
export function SceneView({
  lesson,
  id,
  tier = 1,
  onReady,
  onProgress
}: {
  lesson: SceneLesson;
  id: string;
  tier?: 1 | 2;
  onReady?: (scene: SilkMapScene | null) => void;
  onProgress?: (p: number) => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const profile = useDeviceProfile();
  const effectiveProfile =
    tier === 2
      ? { ...profile, quality: 'low' as const, pixelRatio: Math.min(profile.pixelRatio, 1), shadows: false }
      : profile;
  const scene = useRef<SilkMapScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const progress = useRef(onProgress);
  progress.current = onProgress;

  useEffect(() => {
    let cancelled = false;
    import('../scene/silk-map')
      .then(({ SilkMapScene }) => {
        if (cancelled || !mount.current) return;
        try {
          scene.current = new SilkMapScene(mount.current, {
            lesson,
            profile: effectiveProfile,
            tier,
            onProgressUpdate: (p) => progress.current?.(p)
          });
          setReady(true);
          onReady?.(scene.current);
        } catch {
          setFailed(true); // No WebGL: the lesson text and every stage still work.
        }
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      scene.current?.destroy();
      scene.current = null;
      onReady?.(null);
    };
    // The scene is rebuilt only when the caller changes `key` or adaptive tier; live edits go through the instance API.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tier]);

  useEffect(() => scene.current?.setProfile(effectiveProfile), [effectiveProfile]);

  return (
    <div id={id} ref={mount} className="player-canvas-mount" role="img" aria-label="Sa bàn minh họa diễn biến trận đánh">
      {!ready && <div className="scene-loading">{failed ? 'Thiết bị này chưa hiển thị được sa bàn 3D. Nội dung bài học vẫn đầy đủ bên dưới.' : 'Đang trải sa bàn…'}</div>}
    </div>
  );
}

export function formatReadout(progress: number, totalSeconds = 60) {
  const secs = Math.max(0, Math.round(progress * totalSeconds));
  return `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
}

type ScenePlayerProps = {
  lesson: SceneLesson;
  prefix: string;
  tier?: 1 | 2;
  badge?: ReactNode;
  initialProgress?: number;
  onProgress?: (progress: number) => void;
  onScene?: (scene: SilkMapScene | null) => void;
  extraControls?: ReactNode;
  speed?: boolean;
};

function ViewControls({ scene, prefix, preset }: { scene: SilkMapScene; prefix: string; preset: PresetName }) {
  const [changed, setChanged] = useState(() => scene.isViewChanged());
  const [orbit, setOrbit] = useState(() => scene.isOrbiting());
  const group = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);

  // Read after the canvas handlers. Poll briefly while a button turn or reset eases to its target.
  function sync(remaining = 0, waited = 0) {
    window.clearTimeout(timer.current);
    setChanged(scene.isViewChanged());
    setOrbit(scene.isOrbiting());
    // keep asking while the view is still easing (capped at ~30 s so a stalled frame loop cannot poll forever)
    if ((remaining || scene.isViewSettling()) && waited < 200) timer.current = window.setTimeout(() => sync(Math.max(0, remaining - 1), waited + 1), 150);
  }

  useEffect(() => {
    const canvas = group.current?.closest('.player-frame')?.querySelector('canvas');
    const update = () => sync(2);
    canvas?.addEventListener('pointerup', update);
    canvas?.addEventListener('pointercancel', update);
    canvas?.addEventListener('wheel', update, { passive: true });
    canvas?.addEventListener('sandtable:viewchange', update);
    return () => {
      window.clearTimeout(timer.current);
      canvas?.removeEventListener('pointerup', update);
      canvas?.removeEventListener('pointercancel', update);
      canvas?.removeEventListener('wheel', update);
      canvas?.removeEventListener('sandtable:viewchange', update);
    };
  }, [scene]);

  const firstPerson = preset === 'first_person';
  const buttons = [
    { id: 'rotate-left', label: 'Xoay trái 45°', Glyph: RotateCcw, run: () => scene.rotateBy(-Math.PI / 4) },
    { id: 'rotate-right', label: 'Xoay phải 45°', Glyph: RotateCw, run: () => scene.rotateBy(Math.PI / 4) },
    { id: 'orbit', label: 'Xoay sa bàn', Glyph: Orbit, run: () => setOrbit(scene.toggleCinematicOrbit()) },
    { id: 'zoom-in', label: 'Phóng to', Glyph: ZoomIn, run: () => scene.zoomStep(0.8) },
    { id: 'zoom-out', label: 'Thu nhỏ', Glyph: ZoomOut, run: () => scene.zoomStep(1.25) },
    { id: 'reset-view', label: 'Về góc nhìn ban đầu', Glyph: Scan, run: () => { scene.resetView(); setOrbit(false); } }
  ];
  return (
    <div ref={group} className="scene-tools" role="group" aria-label="Điều chỉnh sa bàn">
      <div className="flex flex-wrap justify-center gap-1">
        {buttons.map(({ id, label, Glyph, run }) => (
          <button type="button" key={id} id={`btn-${id}-${prefix}`} aria-label={label} title={label}
            disabled={firstPerson || (id === 'reset-view' && !changed)}
            aria-pressed={id === 'orbit' ? orbit : undefined}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold enabled:hover:bg-silk disabled:opacity-50 aria-pressed:bg-[#C8A96A] aria-pressed:text-[#0A2920]"
            onClick={() => { run(); sync(8); }}>
            <Glyph size={18} aria-hidden="true" />
            {(id === 'orbit' || id === 'reset-view') && label}
          </button>
        ))}
      </div>
      <p className="px-2 py-1 text-center text-xs text-ink">
        {firstPerson ? 'Kéo để nhìn quanh. Chọn góc khác để xoay sa bàn.' : 'Kéo chuột: xoay · Cuộn: thu phóng · Chuột phải/Shift+kéo: di chuyển'}
      </p>
    </div>
  );
}

/** The 3D table with camera segmented control, chapter-synced timeline and play controls. */
export function ScenePlayer({ lesson, prefix, tier = 1, badge, initialProgress = 0, onProgress, onScene, extraControls, speed }: ScenePlayerProps) {
  const scene = useRef<SilkMapScene | null>(null);
  const [viewVersion, setViewVersion] = useState(0);
  const [activeScene, setActiveScene] = useState<SilkMapScene | null>(null);
  const [progress, setProgress] = useState(initialProgress);
  const [playing, setPlaying] = useState(false);
  const [preset, setPreset] = useState<PresetName>('overview');
  const [stageOrbit, setStageOrbit] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const s = activeScene;
    const canvas = frameRef.current?.querySelector('canvas');
    if (!s || !canvas) {
      setStageOrbit(false);
      return;
    }
    const syncOrbit = () => setStageOrbit(s.isOrbiting());
    syncOrbit();
    canvas.addEventListener('sandtable:viewchange', syncOrbit);
    return () => canvas.removeEventListener('sandtable:viewchange', syncOrbit);
  }, [activeScene, preset]);
  const frameRef = useRef<HTMLDivElement>(null);
  const sections = lesson.sections ?? [];
  const totalSeconds = computeLessonDuration(sections);
  const boundaries = stageBoundaries(sections);
  const activeStage = sections.length ? chapterAt(sections, progress) : -1;
  const currentSection = activeStage >= 0 ? sections[activeStage] : null;
  const statusNotes = (lesson.simulation.scene.labels ?? [])
    .filter((l) => !l.info && (/bị bao vây/i.test(l.text) || l.text.length > 26))
    .map((l) => l.text);

  const last = useRef(-1);
  const handleProgress = (p: number) => {
    // The scene reports every frame; re-render only when the readout can change.
    const step = Math.round(p * 1000);
    if (step === last.current) return;
    last.current = step;
    setProgress(p);
    if (p >= 1) setPlaying(false);
    if (scene.current) setPreset(scene.current.activePreset);
    onProgress?.(p);
  };
  const toggle = () => {
    const s = scene.current;
    if (!s) return;
    if (s.isPlaying) s.pause();
    else s.play();
    setPlaying(s.isPlaying);
  };
  const jumpStage = (nextIndex: number) => {
    if (!sections.length) return;
    const clamped = Math.max(0, Math.min(sections.length - 1, nextIndex));
    const target = clamped === 0 ? 0 : sectionProgress(sections[clamped], clamped, sections.length);
    scene.current?.seek(target);
    setProgress(target);
  };

  // CS-05: the sand table goes fullscreen on its own (the F key, or the button), so a projector shows the table
  // alone. The scene resizes itself through its ResizeObserver; the state follows the browser's fullscreenchange.
  const toggleFullscreen = () => {
    const el = frameRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) document.exitFullscreen?.().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'f' && e.key !== 'F') return;
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      toggleFullscreen();
    };
    const onChange = () => setFullscreen(document.fullscreenElement === frameRef.current);
    document.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onChange);
    };
  }, []);

  return (
    <div className="flex flex-col gap-3">
      <div ref={frameRef} className={`player-frame @container${fullscreen ? ' is-fullscreen' : ''}`}>
        <div className="scene-stage relative">
          <SceneView
            lesson={lesson}
            id={`viewport-${prefix}-canvas`}
            tier={tier}
            onProgress={handleProgress}
            onReady={(s) => {
              scene.current = s;
              if (s && initialProgress) s.seek(initialProgress);
              setActiveScene(s);
              setViewVersion((v) => v + 1);
              if (s) setPreset(s.activePreset);
              onScene?.(s);
            }}
          />
          <div
            className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1.5"
            role="toolbar"
            aria-label="Công cụ góc nhìn sa bàn 3D"
          >
            {activeScene && preset !== 'first_person' && (
              <>
                <button
                  type="button"
                  data-sandtable-action="toggle-rotate"
                  aria-label="Xoay sa bàn"
                  title="Xoay sa bàn"
                  aria-pressed={stageOrbit}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold shadow-sm transition-colors ${
                    stageOrbit
                      ? 'border-[#C8A96A] bg-[#C8A96A] text-[#0A2920]'
                      : 'border-[#C8A96A]/75 bg-[#0A2920]/92 text-[#F7F3EA] hover:bg-[#144234]'
                  }`}
                  onClick={() => {
                    const next = activeScene.toggleCinematicOrbit();
                    setStageOrbit(next);
                  }}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  <span className="hidden md:inline">Xoay sa bàn</span>
                </button>
                <button
                  type="button"
                  data-sandtable-action="reset-view"
                  aria-label="Về góc nhìn ban đầu"
                  title="Góc nhìn ban đầu"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border border-[#C8A96A]/75 bg-[#0A2920]/92 px-2.5 text-xs font-semibold text-[#F7F3EA] shadow-sm transition-colors hover:bg-[#144234]"
                  onClick={() => {
                    activeScene.resetView();
                    setStageOrbit(false);
                  }}
                >
                  <Crosshair size={16} aria-hidden="true" />
                  <span className="hidden md:inline">Góc nhìn ban đầu</span>
                </button>
              </>
            )}
            <button
              type="button"
              id={`btn-fullscreen-${prefix}`}
              className="grid min-h-[44px] min-w-[44px] place-items-center rounded-full border border-[var(--bronze)] bg-card/95 text-ink shadow-sm transition-colors hover:bg-card"
              aria-label={fullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình sa bàn (phím F)'}
              aria-pressed={fullscreen}
              title="Toàn màn hình (F)"
              onClick={toggleFullscreen}
            >
              <Icon name="screen" className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="grid min-h-[44px] min-w-[44px] place-items-center rounded-full border border-[var(--bronze)] bg-card/95 text-ink shadow-sm transition-colors hover:bg-card"
              aria-label="Lưu ý về sa bàn mô phỏng"
              aria-expanded={infoOpen}
              onClick={() => setInfoOpen((v) => !v)}
            >
              <Icon name="info" className="h-4 w-4" />
            </button>
          </div>
          {infoOpen && (
            <div className="lesson-scene-popover" role="dialog" aria-label="Lưu ý mô phỏng">
              <button type="button" className="lesson-scene-popover-close" aria-label="Đóng" onClick={() => setInfoOpen(false)}>×</button>
              <strong className="lesson-scene-popover-title">Lưu ý minh họa</strong>
              <p>{lesson.simulationDisclaimer || 'Trang phục và màu sắc chỉ là minh họa, chờ chuyên gia thẩm định. Sa bàn mô phỏng mang tính sư phạm, chưa phải kết luận lịch sử chính thức.'}</p>
            </div>
          )}
        </div>

        {activeScene && isFeatureEnabled('enableSceneControls') && (
          <ViewControls key={`${preset}-${viewVersion}`} scene={activeScene} prefix={prefix} preset={preset} />
        )}

        {/* 5 camera angles in 1 compact single-row segmented bar */}
        <div id={`cam-controls-${prefix}`} className="cam-segmented flex flex-nowrap overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Góc nhìn">
          {CAMERA_LABELS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`btn-cam-pill text-xs sm:text-sm whitespace-nowrap${preset === key ? ' active' : ''}`}
              data-preset={key}
              aria-pressed={preset === key}
              onClick={() => {
                if (preset === key) setViewVersion((v) => v + 1);
                scene.current?.setCameraPreset(key);
                setPreset(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 bg-card px-3 py-2.5 rounded-b-[6px]">
          <div className="flex items-center gap-3">
            <div className="timeline-track-wrap">
              <input
                id={`timeline-slider-${prefix}`}
                className="player-slider"
                type="range"
                min={0}
                max={100}
                value={Math.round(progress * 100)}
                aria-label="Tiến trình mô phỏng"
                aria-valuetext={`${formatReadout(progress, totalSeconds)} trên ${formatReadout(1, totalSeconds)}`}
                onChange={(e) => {
                  const p = Number(e.target.value) / 100;
                  scene.current?.seek(p);
                  setProgress(p);
                }}
              />
              {boundaries.slice(0, -1).map((pos, idx) => (
                <span key={idx} className="timeline-tick" style={{ left: `${Math.round(pos * 100)}%` }} aria-hidden="true" />
              ))}
            </div>
            <span id={`time-readout-${prefix}`} className="time-readout whitespace-nowrap">
              {formatReadout(progress, totalSeconds)} / {formatReadout(1, totalSeconds)}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                id={`btn-rewind-${prefix}`}
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label="Về đầu"
                onClick={() => {
                  scene.current?.seek(0);
                  scene.current?.pause();
                  setPlaying(false);
                }}
              >
                <Icon name="rewind" />
              </button>
              {sections.length > 1 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label="Bước trước"
                  title="Bước trước"
                  disabled={activeStage <= 0}
                  onClick={() => jumpStage(activeStage - 1)}
                >
                  <Icon name="stepPrev" />
                  <span className="hidden sm:inline">Bước trước</span>
                </button>
              )}
              <button id={`btn-play-${prefix}`} type="button" className="btn btn-play-cinnabar btn-sm min-w-[6.2rem]" onClick={toggle}>
                <Icon name={playing ? 'pause' : 'play'} />
                {playing ? 'Dừng' : 'Phát'}
              </button>
              {sections.length > 1 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label="Bước sau"
                  title="Bước sau"
                  disabled={activeStage >= sections.length - 1}
                  onClick={() => jumpStage(activeStage + 1)}
                >
                  <span className="hidden sm:inline">Bước sau</span>
                  <Icon name="stepNext" />
                </button>
              )}
              {speed && (
                <select className="field !min-h-9 !w-auto !py-1 t-sm" aria-label="Tốc độ phát" defaultValue="1" onChange={(e) => scene.current?.setSpeed(Number(e.target.value))}>
                  {['0.5', '1', '1.5', '2'].map((v) => (
                    <option key={v} value={v}>{v.replace('.', ',')}×</option>
                  ))}
                </select>
              )}
            </div>
            {extraControls}
          </div>
        </div>
      </div>

      {/* Title & current stage summary card separated cleanly below the sand table */}
      {(currentSection || badge || statusNotes.length > 0) && (
        <article className="card relative overflow-hidden p-4" aria-live="polite">
          <DongSonWatermark className="absolute -bottom-6 -right-6 h-32 w-32 text-[var(--color-lacquer)] opacity-[0.045]" />
          <div className="relative z-10 flex flex-wrap items-center gap-2">
            {currentSection?.timeLabel && <span className="seal-stamp">{currentSection.timeLabel}</span>}
            {badge && <span className="t-xs font-semibold muted">{badge}</span>}
            {sections.length > 0 && (
              <span className="ml-auto t-xs font-semibold tabular-nums muted">
                Giai đoạn {activeStage + 1}/{sections.length}
              </span>
            )}
          </div>
          {statusNotes.length > 0 && (
            <p className="relative z-10 mt-2 inline-flex items-center gap-1.5 rounded bg-[var(--color-silk)] px-2.5 py-1 t-xs font-semibold text-ink">
              <span className="h-2 w-2 rounded-full bg-[var(--color-action)]" aria-hidden="true" />
              {statusNotes.join(' · ')}
            </p>
          )}
          {currentSection && (
            <div className="relative z-10 mt-2">
              <h3 className="font-heading t-lg font-bold text-ink">{currentSection.title}</h3>
              {currentSection.narration && <p className="mt-1 font-content t-sm leading-relaxed text-ink/90">{currentSection.narration}</p>}
            </div>
          )}
        </article>
      )}
    </div>
  );
}

type PlayerLesson = TimelineLesson & Pick<Lesson, 'baseline' | 'simulation' | 'factions' | 'simulationDisclaimer'>;
type PlayerProps = Omit<ScenePlayerProps, 'lesson' | 'onScene'> & { lesson: PlayerLesson; onScene?: (scene: SceneHandle | null) => void };

/** Every surface uses this one: the 3D table, or the timeline player for timeline-mode lessons. */
function InteractiveShowcaseFrame({ src, title, subtitle }: { src: string; title: string; subtitle: string }) {
  const [expanded, setExpanded] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const openFullscreen = () => {
    const el = iframeRef.current;
    if (el?.requestFullscreen) {
      el.requestFullscreen().catch(() => window.open(src, '_blank', 'noopener,noreferrer'));
    } else {
      window.open(src, '_blank', 'noopener,noreferrer');
    }
  };

  if (!expanded) {
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#c8a96a]/45 bg-[#0c0e12] px-4 py-3 text-[#f4f1ea]">
        <div className="min-w-0">
          <p className="font-heading text-base font-semibold text-[#f4f1ea]">{title}</p>
          <p className="mt-0.5 text-xs text-[#f4f1ea]/75">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setExpanded(true)}>
            <Icon name="play" /> Khởi chạy tại đây
          </button>
          <a href={src} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm no-underline">
            Mở toàn màn hình ↗
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-4 flex flex-col gap-2">
      <div className="relative w-full max-w-full overflow-hidden rounded-xl border border-[var(--color-rule)] bg-[#080a0e]" style={{ height: 'min(72vh, 640px)', minHeight: '440px' }}>
        <iframe
          ref={iframeRef}
          src={src}
          title={title}
          className="h-full w-full border-0"
          allowFullScreen
          allow="fullscreen"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="muted">{subtitle}</span>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setExpanded(false)}>
            Thu gọn
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={openFullscreen}>
            Mở toàn màn hình
          </button>
        </div>
      </div>
    </div>
  );
}

function useAdaptiveTier(): HardwareTier {
  const adaptiveEnabled = isFeatureEnabled('enableAdaptiveRender');
  const [tier, setTier] = useState<HardwareTier>(() => (adaptiveEnabled ? getTierOverride() ?? 1 : 1));

  useEffect(() => {
    if (!adaptiveEnabled) {
      setTier(1);
      return;
    }
    let mounted = true;
    probeHardware().then((profile) => {
      if (mounted) setTier(profile.tier);
    });
    const unsub = subscribeTierOverride((override) => {
      if (override) {
        setTier(override);
      } else {
        probeHardware().then((profile) => {
          if (mounted) setTier(profile.detectedTier);
        });
      }
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [adaptiveEnabled]);

  return tier;
}

export function Player({ lesson, ...rest }: PlayerProps) {
  const tier = useAdaptiveTier();
  const motionOpt = isFeatureEnabled('enableMotionOptimization');
  const [showProceduralPov, setShowProceduralPov] = useState(false);

  const showcase =
    lesson.id === 'bai-4-chien-tranh-the-gioi-2' && rest.prefix !== 'custom' ? (
      <InteractiveShowcaseFrame
        src="./dioramas/ww2-diorama.html"
        title="Sa bàn 3D Chiến tranh thế giới thứ hai (1939–1945)"
        subtitle="Sa bàn 3D bảo tàng · U-47 & SS-212 · Lược đồ 4.4 Xta-lin-grát"
      />
    ) : lesson.id === 'bai-1-lien-xo' && rest.prefix !== 'custom' ? (
      <InteractiveShowcaseFrame
        src="./storytime/bai-1-nuoc-nga-va-lien-xo/index.html"
        title="Video kể chuyện — Bài 1: Nước Nga và Liên Xô (1918–1945)"
        subtitle="Hoạt hình kể chuyện POV (Nhân vật A-lếch-xây · 5 Chương × 3 Nhịp · Giọng kể tiếng Việt)"
      />
    ) : null;

  const povToggle = motionOpt && rest.prefix !== 'custom' ? (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#0A2920]/20 bg-white px-3.5 py-2 text-xs">
      <span className="font-medium text-[#0A2920]">
        Nghe kể chuyện theo từng cảnh
      </span>
      <button
        type="button"
        className="rounded-md bg-[#0A2920] px-3 py-1 font-semibold text-white hover:bg-[#144234]"
        onClick={() => setShowProceduralPov((v) => !v)}
      >
        {showProceduralPov ? 'Ẩn lời kể' : 'Mở lời kể'}
      </button>
    </div>
  ) : null;

  if (isTimelineMode(lesson) || !lesson.simulation || !lesson.factions) {
    return (
      <>
        {showcase}
        {povToggle}
        {showProceduralPov && (
          <Suspense fallback={<PlayerModeSkeleton label="Đang tải lời kể…" />}>
            <LazyProceduralPovPlayer lessonId={lesson.id} title={lesson.title} />
          </Suspense>
        )}
        <Suspense fallback={<PlayerModeSkeleton label="Đang tải trục thời gian tương tác…" />}>
          <LazyTimelinePlayer lesson={lesson} {...rest} />
        </Suspense>
      </>
    );
  }

  if (isFeatureEnabled('enableAdaptiveRender') && tier === 3) {
    return (
      <>
        {showcase}
        {povToggle}
        {showProceduralPov && (
          <Suspense fallback={<PlayerModeSkeleton label="Đang tải lời kể…" />}>
            <LazyProceduralPovPlayer lessonId={lesson.id} title={lesson.title} />
          </Suspense>
        )}
        <Suspense fallback={<PlayerModeSkeleton label="Đang tải sa bàn 2D nhẹ cho máy cấu hình thấp…" />}>
          <LazyFallback2DScene
            lesson={{
              id: lesson.id,
              title: lesson.title,
              baseline: lesson.baseline,
              simulation: lesson.simulation,
              factions: lesson.factions,
              sections: lesson.sections,
              simulationDisclaimer: lesson.simulationDisclaimer
            }}
            {...rest}
          />
        </Suspense>
      </>
    );
  }

  return (
    <>
      {showcase}
      {povToggle}
      {showProceduralPov && (
        <Suspense fallback={<PlayerModeSkeleton label="Đang tải lời kể…" />}>
          <LazyProceduralPovPlayer lessonId={lesson.id} title={lesson.title} />
        </Suspense>
      )}
      <ScenePlayer
        tier={tier === 2 ? 2 : 1}
        lesson={{
          baseline: lesson.baseline,
          simulation: lesson.simulation,
          factions: lesson.factions,
          sections: lesson.sections,
          simulationDisclaimer: lesson.simulationDisclaimer
        }}
        {...rest}
      />
    </>
  );
}
