// Full-Bleed 16:9 Cinema Storytime POV Stage (Zero bottom nav bar, zero crude SVG blocks, zero heavy blur).
// - Top 3.5px Stories segmented progress bar (each segment acts as `.timeline-dot` for keyboard & E2E).
// - Top-Left minimal context badge (`#time-readout-*` + `.timeline-year`, `Cảnh X / Y`, `.timeline-mode-label`).
// - Top-Right single floating capsule pill (Play/Pause, Rewind, Voice, Speed cycle, Scene List popover,
//   SGK Source popover, Fullscreen with iPhone CSS fallback) — auto-dims while playing.
// - Left/Right subtle 44x44 edge arrows (`#btn-prev-*`, `#btn-next-*`) + Large center cinema Play button.
// - Real 16:9 illustrated scenes (`.webp` / `.mp4`) + Ken Burns + bust portrait + seamless subtitles + hotspots.
import {
  BookOpen,
  Box,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ChapterCheckpoint } from '@schemas/index';
import { isFeatureEnabled } from '../config/featureFlags';
import { modeLabel, type Lesson } from '../lib/lesson-schema';
import { buildUniqueFallbackSvgDataUri, getLessonCoverUrl } from '../lib/illustration';
import {
  resolveLessonPovScript,
  type LessonPovConfig,
  type PovBeatType,
  type PovLoreChip,
  type PovPacingMode,
  type PovVisualTheme
} from '../lib/pov-script';
import { chapterAt, stepAt, stepProgress, timelineSteps } from '../lib/timeline';
import { resourceArbiter } from '@packages/motion-engine/resourceArbiter';
import { ttsEngine, type TtsPlaybackState } from '@packages/edge-ai/ttsEngine';
import { sceneClock, type VoiceStatus } from '../lib/narration-sync';
import { PovNarratorAvatar } from './PovNarratorAvatar';

/** What the lesson page and the 6-stage loop need from either player (the 3D scene has more). */
export type SceneHandle = { seek(progress: number): void; play(): void; pause(): void };

export type TimelineLesson = Pick<
  Lesson,
  'id' | 'timeline' | 'sections' | 'title' | 'era' | 'introSummary' | 'explorationMode' | 'sourceCitation'
> & {
  videoUrl?: string;
  povConfig?: LessonPovConfig;
};

type Props = {
  lesson: TimelineLesson;
  prefix: string;
  badge?: ReactNode;
  initialProgress?: number;
  initialPacingMode?: PovPacingMode;
  onProgress?: (progress: number) => void;
  onScene?: (scene: SceneHandle | null) => void;
  onJumpTo3DPhase?: (phaseIndex: number) => void;
  extraControls?: ReactNode;
  speed?: boolean;
};

const SPEED_CYCLE = [1, 1.15, 1.3, 0.85] as const;

const BEAT_LABELS: Record<PovBeatType, string> = {
  cause: 'Nguyên nhân',
  events: 'Diễn biến',
  consequence: 'Hậu quả'
};

function sceneDurationMs(text: string, pacingMode: PovPacingMode, overrideSec?: number): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (pacingMode === 'class40m') {
    if (overrideSec && overrideSec >= 15 && overrideSec <= 120) return Math.round(overrideSec * 1000);
    return Math.min(85000, Math.max(45000, Math.round((words / 2.45) * 1000)));
  }
  if (overrideSec && overrideSec >= 5 && overrideSec <= 14) return Math.round(overrideSec * 1000);
  return Math.min(12500, Math.max(9500, 6200 + words * 185));
}

function atmosphericFilter(theme: PovVisualTheme, hasDedicatedSceneArt: boolean): string {
  if (hasDedicatedSceneArt) return 'contrast(1.03) saturate(1.05)';
  switch (theme) {
    case 'nep_market':
      return 'sepia(0.16) saturate(1.18) brightness(1.04)';
    case 'great_patriotic_war':
      return 'contrast(1.12) saturate(0.84) brightness(0.86)';
    case 'winter_siege':
    case 'ration_card':
      return 'contrast(1.06) saturate(0.86) brightness(0.92)';
    case 'victory_dawn':
      return 'sepia(0.1) saturate(1.15) brightness(1.05)';
    default:
      return 'contrast(1.04) saturate(1.02)';
  }
}

function HighlightedSubtitle({ text }: { text: string }) {
  const tokens = text.split(/(“[^”]+”|"[^"]+"|\b(?:1[0-9]{3}|20[0-2][0-9])(?:\s*[–-]\s*(?:1[0-9]{3}|20[0-2][0-9]))?\b)/g);
  return (
    <>
      {tokens.map((part, i) => {
        if (!part) return null;
        if (/^[“"]/.test(part)) {
          return (
            <span key={i} className="font-semibold text-[#E5B869]">
              {part}
            </span>
          );
        }
        if (/^\d/.test(part)) {
          return (
            <span key={i} className="font-body text-[0.95em] font-bold text-[#E5B869]">
              {part}
            </span>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

export function TimelinePlayer({
  lesson,
  prefix,
  initialProgress = 0,
  initialPacingMode = 'quick',
  onProgress,
  onScene,
  onJumpTo3DPhase,
  speed
}: Props) {
  const [pacingMode, setPacingMode] = useState<PovPacingMode>(initialPacingMode);
  useEffect(() => {
    setPacingMode(initialPacingMode);
  }, [lesson.id, initialPacingMode]);

  const povScript = useMemo(() => resolveLessonPovScript(lesson, pacingMode), [lesson, pacingMode]);
  const quickSteps = timelineSteps(lesson);
  const using40m = pacingMode === 'class40m' && povScript.has40mCurriculum;
  const steps = useMemo(
    () =>
      using40m
        ? povScript.scenes.map((sc) => ({
            label: sc.year,
            text: sc.firstPersonLine
          }))
        : quickSteps,
    [using40m, povScript.scenes, quickSteps]
  );
  const count = steps.length;
  const [rawIndex, setIndex] = useState(() => stepAt(initialProgress, count));
  const index = Math.min(rawIndex, Math.max(0, count - 1));
  const [playing, setPlaying] = useState(false);
  const [rateIdx, setRateIdx] = useState(0);
  const rate = SPEED_CYCLE[rateIdx] ?? 1;
  const [voiceOn, setVoiceOn] = useState(true);
  const [controlsDimmed, setControlsDimmed] = useState(false);
  const [openPopover, setOpenPopover] = useState<'none' | 'scenes' | 'sgk'>('none');
  const [activeLore, setActiveLore] = useState<PovLoreChip | null>(null);
  const [activeCheckpoint, setActiveCheckpoint] = useState<ChapterCheckpoint | null>(null);
  const [showCheckpointHint, setShowCheckpointHint] = useState(false);
  const [sceneElapsedPct, setSceneElapsedPct] = useState(0);
  /** Bumped by every jump, so jumping to the scene already shown starts its narration again. */
  const [take, setTake] = useState(0);
  /** The narration of the current take and whether the narrator has finished it. */
  const narration = useRef<{ key: string; done: boolean } | null>(null);
  /** Time already spent on the current take (kept across pause and resume). */
  const elapsed = useRef<{ key: string; ms: number }>({ key: '', ms: 0 });
  const [videoMode, setVideoMode] = useState<'mp4' | 'pov'>(() => (povScript.videoUrl ? 'mp4' : 'pov'));
  const [videoFailed, setVideoFailed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cssFullViewport, setCssFullViewport] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dots = useRef<(HTMLButtonElement | null)[]>([]);
  const report = useRef(onProgress);
  report.current = onProgress;

  const ttsEnabled = isFeatureEnabled('enableOnDeviceTts');
  const hasRealMp4 = Boolean(povScript.videoUrl) && !videoFailed;
  const showingMp4 = hasRealMp4 && videoMode === 'mp4';
  const playbackPausedByOverlay = Boolean(activeLore) || Boolean(activeCheckpoint) || openPopover !== 'none';

  const go = (next: number, focus = false) => {
    const i = Math.max(0, Math.min(count - 1, next));
    setIndex(i);
    setTake((t) => t + 1);
    setSceneElapsedPct(0);
    setActiveLore(null);
    setActiveCheckpoint(null);
    setShowCheckpointHint(false);
    report.current?.(stepProgress(i, count));
    if (focus) dots.current[i]?.focus();
  };

  const togglePacingMode = () => {
    const nextMode: PovPacingMode = pacingMode === 'class40m' ? 'quick' : 'class40m';
    setPlaying(false);
    setPacingMode(nextMode);
    setIndex(0);
    setSceneElapsedPct(0);
    setActiveLore(null);
    setActiveCheckpoint(null);
    setShowCheckpointHint(false);
    setOpenPopover('none');
  };

  const api = useRef({ go });
  api.current = { go };
  useEffect(() => {
    const handle: SceneHandle = {
      seek: (p) => api.current.go(stepAt(p, count)),
      play: () => setPlaying(true),
      pause: () => setPlaying(false)
    };
    onScene?.(handle);
    return () => onScene?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  const step = steps[index] ?? steps[0];
  const scene = povScript.scenes[index] ?? povScript.scenes[0];
  const currentDurationMs = sceneDurationMs(
    scene?.firstPersonLine || step.text,
    using40m ? 'class40m' : 'quick',
    scene?.durationSec
  );

  // Estimated classroom minute readout in 40-minute mode
  const estimatedClassroomMin = useMemo(() => {
    const p = povScript.classPacingSummary;
    const span = Math.max(1, p.totalMin - p.warmupMin - p.wrapupPracticeMin);
    return Math.min(p.totalMin, Math.max(1, Math.round(p.warmupMin + ((index + 1) / Math.max(1, count)) * span)));
  }, [povScript.classPacingSummary, index, count]);

  // Auto-dim top-right floating pill after 3s of continuous playback
  useEffect(() => {
    if (!playing || playbackPausedByOverlay) {
      setControlsDimmed(false);
      return;
    }
    const timer = window.setTimeout(() => setControlsDimmed(true), 3000);
    return () => window.clearTimeout(timer);
  }, [playing, playbackPausedByOverlay, index]);

  // Narration ↔ timeline sync (lib/narration-sync.ts): a scene stays on screen until both its own time and its
  // narration are over, so the narrator is never cut off by the next passage; pause and resume keep the position.
  const running = playing && !showingMp4 && !playbackPausedByOverlay;
  const [ttsState, setTtsState] = useState<TtsPlaybackState>(() => ttsEngine.getState());
  useEffect(() => (ttsEnabled ? ttsEngine.subscribe(setTtsState) : undefined), [ttsEnabled]);
  const voiceActive = voiceOn && ttsEnabled && !showingMp4 && ttsState !== 'unsupported';
  const line = scene?.firstPersonLine || step.text;
  const takeKey = `${lesson.id}|${pacingMode}|${index}|${take}`;

  useEffect(() => {
    if (!voiceActive || !scene) {
      narration.current = null;
      ttsEngine.stop();
      return;
    }
    const cur = narration.current;
    const same = cur?.key === takeKey;
    if (!running) {
      if (same && !cur.done) {
        if (ttsEngine.getState() === 'speaking') ttsEngine.pause();
        else {
          ttsEngine.stop(); // still loading: say the line from the start on resume
          narration.current = null;
        }
      }
      return;
    }
    if (same && (cur.done || ttsEngine.getState() === 'speaking')) return;
    if (same && ttsEngine.getState() === 'paused') {
      ttsEngine.resume();
      return;
    }
    const mine = { key: takeKey, done: false };
    narration.current = mine;
    const finish = () => {
      if (narration.current === mine) mine.done = true;
    };
    ttsEngine.setRate(rate);
    void ttsEngine
      .loadManifest(`${import.meta.env.BASE_URL}compiled/tts-manifest.json`)
      .then(() =>
        narration.current === mine
          ? ttsEngine.speak(line, { rate, lessonId: lesson.id, sceneId: `scene-${index + 1}`, onEnd: finish, onError: finish })
          : undefined
      )
      .catch(finish); // no voice at all: the scene time alone moves the timeline
  }, [voiceActive, running, takeKey, line, rate, lesson.id, index, scene]);

  // Fetch the next line's recording while this one plays, so the next scene's narrator starts without a gap.
  const nextLine = index + 1 < count ? povScript.scenes[index + 1]?.firstPersonLine || steps[index + 1]?.text : '';
  useEffect(() => {
    if (!voiceActive || !running || !nextLine) return;
    void ttsEngine
      .loadManifest(`${import.meta.env.BASE_URL}compiled/tts-manifest.json`)
      .then(() => ttsEngine.prefetch(nextLine))
      .catch(() => {});
  }, [voiceActive, running, nextLine]);

  // Intra-scene progress + auto-advance (with the 40m chapter discussion stop)
  useEffect(() => {
    if (!running) return;
    const minMs = Math.max(3000, Math.round(currentDurationMs / rate));
    const base = elapsed.current.key === takeKey ? elapsed.current.ms : 0;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const ms = base + (Date.now() - startedAt);
      elapsed.current = { key: takeKey, ms };
      const n = narration.current;
      const voice: VoiceStatus = !voiceActive ? 'off' : n?.key === takeKey && n.done ? 'done' : 'pending';
      const clock = sceneClock({ elapsedMs: ms, minMs, voice, voiceProgress: voice === 'pending' ? ttsEngine.getProgress() : null });
      setSceneElapsedPct(clock.pct);
      if (!clock.done) return;
      window.clearInterval(timer);
      if (using40m && scene?.chapterCheckpoint) {
        setPlaying(false);
        setSceneElapsedPct(100);
        setActiveCheckpoint(scene.chapterCheckpoint);
        setShowCheckpointHint(false);
        return;
      }
      if (index >= count - 1) {
        setPlaying(false);
        setSceneElapsedPct(100);
      } else {
        api.current.go(index + 1);
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [running, takeKey, rate, currentDurationMs, voiceActive, using40m, scene, index, count]);

  // RAM Time-Multiplexing: suspend & terminate Edge-AI Worker (0MB) while video / POV playback is active.
  useEffect(() => {
    const ownerId = `timeline-pov-${lesson.id}`;
    if (playing || showingMp4) {
      resourceArbiter.acquireMediaSlot(ownerId);
    } else {
      resourceArbiter.releaseMediaSlot(ownerId);
    }
    return () => {
      resourceArbiter.releaseMediaSlot(ownerId);
    };
  }, [lesson.id, playing, showingMp4]);

  useEffect(() => () => ttsEngine.stop(), []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.();
      setCssFullViewport(false);
    } else if (typeof el.requestFullscreen === 'function') {
      void el.requestFullscreen().catch(() => setCssFullViewport((v) => !v));
    } else {
      // iPhone Safari Fullscreen fallback
      setCssFullViewport((v) => !v);
    }
  };

  const togglePlay = () => {
    setControlsDimmed(false);
    if (showingMp4 && videoRef.current) {
      if (videoRef.current.paused) void videoRef.current.play();
      else videoRef.current.pause();
      return;
    }
    if (!playing && index >= count - 1) go(0);
    setPlaying((p) => !p);
  };

  const onDotKeyDown = (event: KeyboardEvent) => {
    const keys: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: count - 1
    };
    if (!(event.key in keys)) return;
    event.preventDefault();
    go(keys[event.key], true);
  };

  const onStageKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement)?.tagName === 'INPUT') return;
    if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      togglePlay();
    } else if (event.key === 'f' || event.key === 'F') {
      event.preventDefault();
      toggleFullscreen();
    } else if (event.key === 'Escape') {
      setActiveLore(null);
      setActiveCheckpoint(null);
      setShowCheckpointHint(false);
      setOpenPopover('none');
      setCssFullViewport(false);
    }
  };

  const sections = lesson.sections;
  const section = sections.length ? sections[chapterAt(sections, stepProgress(index, count))] : null;
  const label = modeLabel(lesson);
  const base = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
  const coverImg = getLessonCoverUrl(lesson) ?? buildUniqueFallbackSvgDataUri(lesson);
  const fallbackImg = buildUniqueFallbackSvgDataUri(lesson);

  const primarySceneImg = scene?.imageUrl
    ? /^(?:https?:|data:|\/)/i.test(scene.imageUrl)
      ? scene.imageUrl
      : `${base}${scene.imageUrl.replace(/^\.\//, '')}`
    : coverImg;

  const [imgSrc, setImgSrc] = useState(primarySceneImg);
  useEffect(() => {
    setImgSrc(primarySceneImg);
  }, [primarySceneImg]);

  const hasDedicatedSceneArt = Boolean(scene?.imageUrl) && imgSrc === primarySceneImg;
  const showSnow =
    scene?.visualTheme === 'winter_siege' ||
    scene?.visualTheme === 'ration_card' ||
    scene?.visualTheme === 'great_patriotic_war';
  const showWarmGlow = scene?.visualTheme === 'nep_market' || scene?.visualTheme === 'victory_dawn';

  return (
    <div
      ref={stageRef}
      id={`viewport-${prefix}-timeline`}
      tabIndex={-1}
      onKeyDown={onStageKeyDown}
      onMouseMove={() => setControlsDimmed(false)}
      className={`player-frame timeline-player group/stage relative w-full overflow-hidden rounded-2xl border border-[#C8A96A]/65 bg-[#0C0E12] text-white shadow-2xl outline-none @container ${
        cssFullViewport ? 'fixed inset-0 z-[var(--z-presentation)] rounded-none border-0' : ''
      }`}
    >
      {/* Full-Bleed 16:9 Cinema Stage — ZERO bottom nav bar */}
      <figure
        className={`doc-cinema-frame relative w-full overflow-hidden bg-[#0C0E12] ${
          cssFullViewport ? 'h-full' : 'aspect-video min-h-[300px] sm:min-h-[380px]'
        }`}
        aria-live="polite"
        aria-atomic="true"
      >
        {/* 1. TOP EDGE (3.5px) STORIES SEGMENTED PROGRESS BAR — replaces bulky 1..8 bottom row */}
        <ol
          className="timeline-steps absolute inset-x-0 top-0 z-30 flex gap-1 px-2.5 pt-2 sm:px-3.5"
          role="group"
          aria-label="Các mốc thời gian"
          onKeyDown={onDotKeyDown}
        >
          {steps.map((s, i) => {
            const fillPct = i < index ? 100 : i > index ? 0 : playing || sceneElapsedPct > 0 ? sceneElapsedPct : 35;
            return (
              <li key={i} className="flex-1">
                <button
                  ref={(el) => void (dots.current[i] = el)}
                  type="button"
                  className={`timeline-dot group/seg relative flex h-5 w-full items-start border-0 bg-transparent p-0 outline-none focus-visible:ring-1 focus-visible:ring-[#E5B869] ${
                    i === index ? 'active' : ''
                  } ${i < index ? 'passed' : ''}`}
                  data-step-index={i}
                  aria-current={i === index ? 'step' : undefined}
                  aria-label={`Mốc ${i + 1}: ${s.label}`}
                  tabIndex={i === index ? 0 : -1}
                  onClick={() => go(i)}
                >
                  <span className="block h-[3.5px] w-full overflow-hidden rounded-full bg-white/30 transition-all group-hover/seg:h-[5px]">
                    <span
                      className="block h-full rounded-full bg-[#C8A96A] transition-all duration-150"
                      style={{ width: `${fillPct}%` }}
                    />
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        {/* Accessible 0px-visual range slider synced with top progress bar (preserves #timeline-slider-*) */}
        <input
          id={`timeline-slider-${prefix}`}
          type="range"
          min={0}
          max={Math.max(1, count - 1)}
          step={1}
          value={index}
          disabled={count < 2}
          aria-label="Mốc thời gian"
          aria-valuetext={`Mốc ${index + 1} trên ${count}: ${step.label}`}
          onChange={(e) => go(Number(e.target.value))}
          className="sr-only"
        />

        {/* 2. REAL 16:9 ILLUSTRATED SCENE OR REAL MP4 VIDEO */}
        {showingMp4 && povScript.videoUrl ? (
          <div className="relative h-full w-full">
            <video
              ref={videoRef}
              src={povScript.videoUrl}
              poster={coverImg}
              playsInline
              preload="metadata"
              controls
              className="h-full w-full object-cover"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={() => setVideoFailed(true)}
            />
            <button
              type="button"
              onClick={() => setVideoMode('pov')}
              className="absolute right-3 top-6 z-30 min-h-[40px] rounded-full border border-[#C8A96A]/70 bg-[#0A2920]/92 px-3 py-1.5 text-xs font-semibold text-[#E5B869] shadow-lg hover:bg-[#C8A96A] hover:text-[#0A2920]"
            >
              Tương tác từng cảnh
            </button>
          </div>
        ) : (
          <>
            <img
              key={`${lesson.id}-art-${index}-${imgSrc}`}
              src={imgSrc}
              alt={scene?.title || step.text}
              className={`doc-ken-burns pov-motion-${scene?.motion ?? 'zoom_in_slow'}${
                playing && !playbackPausedByOverlay ? ' is-playing' : ''
              } absolute inset-0 h-full w-full object-cover will-change-transform`}
              style={{
                animationDuration: `${Math.round(currentDurationMs / rate)}ms`,
                filter: atmosphericFilter(scene?.visualTheme ?? 'documentary_archive', hasDedicatedSceneArt)
              }}
              onError={() => {
                if (imgSrc !== coverImg && imgSrc !== fallbackImg) setImgSrc(coverImg);
                else if (imgSrc !== fallbackImg) setImgSrc(fallbackImg);
              }}
            />

            {/* Subtle Atmospheric Layers (GPU-only, zero heavy blur) */}
            {showSnow && (
              <div className="pov-snow-layer pointer-events-none absolute inset-0 z-[2] opacity-65" aria-hidden="true" />
            )}
            {showWarmGlow && (
              <div
                className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-tr from-transparent via-[#E5B869]/10 to-[#F5D68E]/20"
                aria-hidden="true"
              />
            )}
            {/* Smooth Cinema Vignette + Bottom Reading Scrim (WCAG AA contrast without boxed clutter) */}
            <div className="doc-film-vignette pointer-events-none absolute inset-0 z-[3]" aria-hidden="true" />
            <div
              className="pointer-events-none absolute inset-x-0 top-0 z-[4] h-24 bg-gradient-to-b from-[#0C0E12]/80 via-[#0C0E12]/35 to-transparent"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 z-[4] h-48 bg-gradient-to-t from-[#071510]/96 via-[#0A2920]/72 to-transparent sm:h-52"
              aria-hidden="true"
            />

            {/* 3. TOP-LEFT MINIMAL CONTEXT TAG (Single clean row, no clunky boxes) */}
            <div className="absolute left-3 top-6 z-20 flex max-w-[56%] flex-col gap-0.5 sm:left-4 sm:max-w-[54%]">
              <div className="flex flex-wrap items-center gap-1.5 text-xs drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                <span
                  id={`time-readout-${prefix}`}
                  className="timeline-year rounded border border-[#C8A96A]/80 bg-[#0A2920]/90 px-2 py-0.5 font-body text-[11px] font-bold tabular-nums text-[#E5B869]"
                >
                  {step.label || '—'}
                </span>
                <span className="font-body text-[11px] font-semibold tabular-nums text-[#F7F3EA]">
                  • Cảnh {index + 1} / {count}
                </span>
                {using40m && (
                  <span
                    data-testid="pov-pacing-readout"
                    className="inline-flex items-center gap-1 rounded border border-[#C8A96A]/55 bg-[#0A2920]/85 px-1.5 py-0.5 font-body text-[10px] font-bold tabular-nums text-[#E5B869]"
                  >
                    <Clock className="h-3 w-3" aria-hidden="true" />~{estimatedClassroomMin}/{povScript.classPacingSummary.totalMin}p
                  </span>
                )}
                {scene?.beatType ? (
                  <span className="hidden text-[11px] font-medium text-[#E8DEC9] md:inline">
                    • {BEAT_LABELS[scene.beatType]}
                  </span>
                ) : scene?.phaseLabel ? (
                  <span className="hidden text-[11px] font-medium text-[#E8DEC9] md:inline">
                    • {scene.phaseLabel}
                  </span>
                ) : null}
              </div>
              <p className="timeline-mode-label truncate text-[11px] text-[#D8CCB4] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                {using40m && scene?.chapterTitle ? `${scene.chapterTitle} — ${scene.title}` : label}
              </p>
            </div>

            {/* 4. TOP-RIGHT FLOATING CAPSULE PILL (Single consolidated control cluster) */}
            <div
              className={`absolute right-2.5 top-5 z-30 flex items-center gap-0.5 rounded-full border border-[#C8A96A]/55 bg-[#0A2920]/92 px-1.5 py-1 shadow-xl transition-opacity duration-300 sm:right-4 ${
                controlsDimmed ? 'opacity-55 hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
              }`}
              role="toolbar"
              aria-label="Điều khiển phát video POV"
            >
              <button
                id={`btn-play-${prefix}`}
                type="button"
                aria-label={playing ? 'Tạm dừng' : 'Phát video POV'}
                onClick={togglePlay}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#C8A96A] text-[#0A2920] transition-colors hover:bg-[#dec07e]"
                title={playing ? 'Tạm dừng (Space)' : 'Phát phim (Space)'}
              >
                {playing ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                )}
              </button>

              {povScript.has40mCurriculum && (
                <button
                  type="button"
                  data-testid="pov-pacing-toggle"
                  aria-pressed={using40m}
                  aria-label={
                    using40m
                      ? 'Đang ở chế độ Tiết học 40 phút — bấm chuyển Xem nhanh'
                      : 'Đang ở chế độ Xem nhanh — bấm chuyển Tiết học 40 phút'
                  }
                  onClick={togglePacingMode}
                  className={`inline-flex h-10 min-w-[44px] items-center justify-center gap-1 rounded-full px-2.5 font-body text-[11px] font-bold transition-colors ${
                    using40m
                      ? 'bg-[#C8A96A]/25 text-[#E5B869] hover:bg-[#C8A96A]/35'
                      : 'text-[#F7F3EA] hover:bg-white/15'
                  }`}
                  title={using40m ? 'Chế độ Tiết học 40 phút (đủ chương + điểm thảo luận)' : 'Chế độ Xem nhanh'}
                >
                  <span>{using40m ? '40p' : 'Nhanh'}</span>
                </button>
              )}

              <button
                id={`btn-rewind-${prefix}`}
                type="button"
                aria-label="Về đầu"
                onClick={() => {
                  setPlaying(false);
                  go(0);
                }}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[#F7F3EA] hover:bg-white/15"
                title="Xem lại từ cảnh đầu"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-pressed={voiceOn}
                aria-label={voiceOn ? 'Tắt giọng kể' : 'Bật giọng kể'}
                onClick={() => setVoiceOn((v) => !v)}
                className={`inline-flex h-10 w-10 items-center justify-center rounded-full ${
                  voiceOn ? 'text-[#E5B869] hover:bg-white/15' : 'text-white/45 hover:bg-white/10'
                }`}
                title={voiceOn ? 'Tắt giọng kể tiếng Việt' : 'Bật giọng kể tiếng Việt'}
              >
                {voiceOn ? (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              {speed && (
                <button
                  type="button"
                  aria-label="Đổi tốc độ phát"
                  onClick={() => {
                    const nextIdx = (rateIdx + 1) % SPEED_CYCLE.length;
                    setRateIdx(nextIdx);
                    if (videoRef.current) videoRef.current.playbackRate = SPEED_CYCLE[nextIdx];
                  }}
                  className="hidden h-10 min-w-[44px] items-center justify-center rounded-full px-2 font-body text-[11px] font-bold text-[#F7F3EA] hover:bg-white/15 sm:inline-flex"
                  title="Bấm để xoay vòng tốc độ phát"
                >
                  {String(rate).replace('.', ',')}×
                </button>
              )}

              <button
                type="button"
                aria-expanded={openPopover === 'scenes'}
                aria-label="Mục lục cảnh"
                onClick={() => setOpenPopover((p) => (p === 'scenes' ? 'none' : 'scenes'))}
                className={`inline-flex h-10 w-10 items-center justify-center rounded-full ${
                  openPopover === 'scenes' ? 'bg-[#C8A96A]/25 text-[#E5B869]' : 'text-[#F7F3EA] hover:bg-white/15'
                }`}
                title="Mục lục các cảnh"
              >
                <List className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-expanded={openPopover === 'sgk'}
                aria-label="Tư liệu SGK"
                onClick={() => setOpenPopover((p) => (p === 'sgk' ? 'none' : 'sgk'))}
                className={`inline-flex h-10 w-10 items-center justify-center rounded-full ${
                  openPopover === 'sgk' ? 'bg-[#C8A96A]/25 text-[#E5B869]' : 'text-[#F7F3EA] hover:bg-white/15'
                }`}
                title="Xem trích dẫn SGK"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
              </button>

              {hasRealMp4 && (
                <button
                  type="button"
                  onClick={() => setVideoMode('mp4')}
                  className="inline-flex h-10 items-center justify-center rounded-full px-2.5 font-body text-[11px] font-bold text-[#E5B869] hover:bg-white/15"
                  title="Chuyển sang phát file video MP4"
                >
                  MP4
                </button>
              )}

              <button
                type="button"
                aria-label={isFullscreen || cssFullViewport ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
                onClick={toggleFullscreen}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[#F7F3EA] hover:bg-white/15"
                title="Toàn màn hình (F)"
              >
                {isFullscreen || cssFullViewport ? (
                  <Minimize2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>

            {/* Scene List Popover (opened on demand from Floating Pill) */}
            {openPopover === 'scenes' && (
              <div
                role="dialog"
                aria-label="Mục lục phân cảnh"
                className="absolute right-3 top-18 z-40 max-h-[65%] w-76 max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl border border-[#C8A96A]/75 bg-[#0A2920] p-3 text-[#F7F3EA] shadow-2xl"
              >
                <div className="mb-2 flex items-center justify-between border-b border-white/15 pb-2">
                  <span className="font-body text-[11px] font-bold uppercase tracking-wider text-[#E5B869]">
                    {using40m ? `Tiết học 40p (${count} cảnh)` : `Mục lục cảnh (${count})`}
                  </span>
                  <button
                    type="button"
                    aria-label="Đóng mục lục"
                    onClick={() => setOpenPopover('none')}
                    className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/15"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <ul className="space-y-1">
                  {povScript.scenes.map((sc, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        onClick={() => {
                          go(i);
                          setOpenPopover('none');
                        }}
                        className={`flex min-h-[44px] w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                          i === index
                            ? 'bg-[#C8A96A] font-bold text-[#0A2920]'
                            : 'text-[#F7F3EA] hover:bg-white/10'
                        }`}
                      >
                        <span className="shrink-0 font-body text-[11px] font-bold">{sc.year || i + 1}</span>
                        <span className="min-w-0 flex-1">
                          {sc.beatType && (
                            <span
                              className={`mr-1.5 inline-block rounded px-1 py-0.5 font-body text-[9px] uppercase ${
                                i === index ? 'bg-[#0A2920]/20 text-[#0A2920]' : 'bg-white/10 text-[#E5B869]'
                              }`}
                            >
                              {BEAT_LABELS[sc.beatType]}
                            </span>
                          )}
                          <span className="line-clamp-2 leading-snug">{sc.title}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* SGK Citation Popover (opened on demand from Floating Pill) */}
            {openPopover === 'sgk' && (
              <div
                role="dialog"
                aria-label="Tư liệu SGK gốc"
                className="absolute right-3 top-18 z-40 max-h-[65%] w-80 max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl border border-[#C8A96A]/75 bg-[#0A2920] p-4 text-[#F7F3EA] shadow-2xl"
              >
                <div className="flex items-start justify-between gap-2 border-b border-white/15 pb-2">
                  <div>
                    <p className="font-body text-[10px] font-bold uppercase tracking-wider text-[#E5B869]">
                      Tư liệu đối chiếu SGK
                    </p>
                    <p className="text-xs font-bold text-white">{scene?.title || section?.title || lesson.title}</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Đóng tư liệu SGK"
                    onClick={() => setOpenPopover('none')}
                    className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/15"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-[#E8DEC9]">
                  {using40m
                    ? scene?.firstPersonLine || section?.source?.quote || step.text
                    : section?.source?.quote || section?.caption || step.text}
                </p>
                {(scene?.textbookSource || lesson.sourceCitation) && (
                  <p className="mt-2.5 border-t border-white/15 pt-2 text-[11px] italic text-[#C8A96A]">
                    {scene?.textbookSource || lesson.sourceCitation}
                  </p>
                )}
              </div>
            )}

            {/* 5. LIVING MOTION INFOGRAPHIC CARD (Safe upper-right below pill) */}
            {scene?.infographic && openPopover === 'none' && !activeCheckpoint && (
              <div
                key={`info-${index}`}
                className="doc-subtitle-fade pointer-events-none absolute right-3 top-18 z-10 hidden max-w-[220px] rounded-xl border border-[#C8A96A]/65 bg-[#0A2920]/88 px-3 py-2 text-right shadow-lg md:block md:right-4"
              >
                <p className="font-body text-[10px] font-bold uppercase tracking-wider text-[#E5B869]">
                  {scene.infographic.eyebrow}
                </p>
                <p className="mt-0.5 font-heading text-sm font-bold leading-snug text-white">
                  {scene.infographic.metric}
                </p>
                {scene.infographic.subtext && (
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-tight text-[#E8DEC9]">
                    {scene.infographic.subtext}
                  </p>
                )}
              </div>
            )}

            {/* 6. INTERACTIVE ARTIFACT HOTSPOTS RIGHT ON THE ILLUSTRATION */}
            {!activeCheckpoint &&
              scene?.loreChips?.map((chip, ci) => (
                <button
                  key={`${index}-hs-${ci}`}
                  type="button"
                  onClick={() => setActiveLore(chip)}
                  style={{ left: `${chip.x ?? 62}%`, top: `${chip.y ?? 45}%` }}
                  className="absolute z-20 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full border border-[#E5B869] bg-[#0A2920]/90 px-3 py-1.5 text-[11px] font-semibold text-[#F7F3EA] shadow-lg transition-transform hover:scale-105 hover:bg-[#C8A96A] hover:text-[#0A2920] sm:inline-flex"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#E5B869]" aria-hidden="true" />
                  <span>{chip.label}</span>
                </button>
              ))}

            {/* Quick 40-Minute Chapter Discussion Trigger + Optional 3D Phase Link */}
            {using40m && scene?.chapterCheckpoint && !activeCheckpoint && openPopover === 'none' && (
              <div className="absolute left-3 top-20 z-20 flex flex-wrap items-center gap-1.5 sm:left-4">
                <button
                  type="button"
                  data-testid="pov-checkpoint-trigger"
                  onClick={() => {
                    setPlaying(false);
                    setActiveCheckpoint(scene.chapterCheckpoint!);
                    setShowCheckpointHint(false);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#E5B869] bg-[#0A2920]/92 px-3 py-1.5 text-[11px] font-semibold text-[#E5B869] shadow-lg hover:bg-[#C8A96A] hover:text-[#0A2920]"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thảo luận cuối chương ({scene.chapterCheckpoint.estimatedMinutes}p)</span>
                </button>
                {onJumpTo3DPhase && scene.chapterCheckpoint.linked3DPhaseIndex !== undefined && (
                  <button
                    type="button"
                    data-testid="pov-jump-3d-pill"
                    onClick={() => onJumpTo3DPhase(scene.chapterCheckpoint!.linked3DPhaseIndex!)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#C8A96A]/70 bg-[#0C0E12]/88 px-3 py-1.5 text-[11px] font-semibold text-[#F7F3EA] shadow-lg hover:border-[#E5B869] hover:bg-[#0A2920]"
                  >
                    <Box className="h-3.5 w-3.5 text-[#E5B869]" aria-hidden="true" />
                    <span>Mở pha này trên Sa bàn 3D</span>
                  </button>
                )}
              </div>
            )}

            {/* Artifact Lore Popover Card */}
            {activeLore && (
              <div className="absolute inset-x-3 top-16 z-40 mx-auto max-w-md rounded-2xl border-2 border-[#C8A96A] bg-[#0A2920] p-4 text-[#F7F3EA] shadow-2xl">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-body text-[10px] font-bold uppercase tracking-wider text-[#E5B869]">
                      Hiện vật tư liệu · {activeLore.pageRef}
                    </p>
                    <h4 className="mt-0.5 font-heading text-base font-bold text-white">{activeLore.label}</h4>
                  </div>
                  <button
                    type="button"
                    aria-label="Đóng ghi chú SGK"
                    onClick={() => setActiveLore(null)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#C8A96A]/55 bg-white/10 text-white hover:bg-white/20"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#F7F3EA] sm:text-sm">{activeLore.detail}</p>
              </div>
            )}

            {/* 40-Minute Chapter Discussion Checkpoint Overlay */}
            {activeCheckpoint && (
              <div
                role="dialog"
                aria-label="Điểm dừng thảo luận cuối chương"
                data-testid="pov-checkpoint-dialog"
                className="absolute inset-x-3 top-14 z-40 mx-auto max-h-[78%] max-w-lg overflow-y-auto rounded-2xl border-2 border-[#C8A96A] bg-[#0A2920] p-4 text-[#F7F3EA] shadow-2xl sm:p-5"
              >
                <div className="flex items-start justify-between gap-2 border-b border-white/15 pb-2.5">
                  <div>
                    <p className="font-body text-[10px] font-bold uppercase tracking-wider text-[#E5B869]">
                      Điểm dừng thảo luận 40 phút · ~{activeCheckpoint.estimatedMinutes} phút
                    </p>
                    <h4 className="mt-0.5 font-heading text-sm font-bold text-white sm:text-base">
                      {scene?.chapterTitle || `Tổng kết Chương ${(scene?.chapterIndex ?? 0) + 1}`}
                    </h4>
                  </div>
                  <button
                    type="button"
                    aria-label="Đóng điểm dừng thảo luận"
                    onClick={() => {
                      setActiveCheckpoint(null);
                      setShowCheckpointHint(false);
                    }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#C8A96A]/55 bg-white/10 text-white hover:bg-white/20"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <p className="mt-3 font-content text-sm leading-relaxed text-[#F7F3EA] sm:text-[0.95rem]">
                  {activeCheckpoint.prompt}
                </p>

                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setShowCheckpointHint((v) => !v)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#C8A96A]/65 bg-white/10 px-3 py-1.5 text-xs font-semibold text-[#E5B869] hover:bg-white/15"
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{showCheckpointHint ? 'Ẩn gợi ý chốt SGK' : 'Xem gợi ý chốt SGK'}</span>
                  </button>
                  {showCheckpointHint && (
                    <div className="mt-2.5 rounded-xl border border-[#C8A96A]/45 bg-[#071C16] p-3 text-xs leading-relaxed text-[#E8DEC9]">
                      <p>{activeCheckpoint.discussionHint}</p>
                      <p className="mt-1.5 font-body text-[10px] text-[#C8A96A]">
                        Nguồn: {activeCheckpoint.sgkCitation}
                      </p>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-white/15 pt-3">
                  {onJumpTo3DPhase && activeCheckpoint.linked3DPhaseIndex !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCheckpoint(null);
                        setShowCheckpointHint(false);
                        onJumpTo3DPhase(activeCheckpoint.linked3DPhaseIndex!);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E5B869] bg-[#0C0E12] px-3.5 py-2 text-xs font-semibold text-[#E5B869] hover:bg-[#171B22]"
                    >
                      <Box className="h-4 w-4" aria-hidden="true" />
                      <span>Mở pha này trên Sa bàn 3D</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCheckpoint(null);
                      setShowCheckpointHint(false);
                      if (index < count - 1) {
                        go(index + 1);
                        setPlaying(true);
                      }
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#C8A96A] px-4 py-2 text-xs font-bold text-[#0A2920] hover:bg-[#DEC07E]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>{index < count - 1 ? 'Tiếp tục chương sau' : 'Hoàn tất tiết học'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* 7. SUBTLE LEFT / RIGHT EDGE ARROWS (44x44px touch targets, preserves #btn-prev-* / #btn-next-*) */}
            <button
              id={`btn-prev-${prefix}`}
              type="button"
              disabled={index === 0}
              aria-label="Cảnh trước"
              onClick={() => go(index - 1)}
              className={`absolute left-2.5 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#C8A96A]/55 bg-[#0C0E12]/72 text-[#F7F3EA] shadow-lg transition-opacity hover:border-[#E5B869] hover:bg-[#0A2920] disabled:pointer-events-none disabled:opacity-0 sm:left-3.5 ${
                playing && controlsDimmed ? 'opacity-30 hover:opacity-100' : 'opacity-90'
              }`}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              id={`btn-next-${prefix}`}
              type="button"
              disabled={index >= count - 1}
              aria-label="Cảnh sau"
              onClick={() => go(index + 1)}
              className={`absolute right-2.5 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#C8A96A]/55 bg-[#0C0E12]/72 text-[#F7F3EA] shadow-lg transition-opacity hover:border-[#E5B869] hover:bg-[#0A2920] disabled:pointer-events-none disabled:opacity-0 sm:right-3.5 ${
                playing && controlsDimmed ? 'opacity-30 hover:opacity-100' : 'opacity-90'
              }`}
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>

            {/* 8. LARGE CENTER CINEMA PLAY OVERLAY WHEN PAUSED */}
            {!playing && !playbackPausedByOverlay && (
              <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 px-14 text-center">
                <button
                  type="button"
                  aria-label="Bắt đầu xem phim góc nhìn thứ nhất"
                  onClick={togglePlay}
                  className="pointer-events-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#E5B869] bg-[#0A2920]/92 text-[#E5B869] shadow-2xl transition-transform hover:scale-105 hover:bg-[#C8A96A] hover:text-[#0A2920] sm:h-20 sm:w-20"
                >
                  <Play className="ml-1 h-8 w-8 fill-current" aria-hidden="true" />
                </button>
                <p className="max-w-md font-heading text-sm font-bold text-[#F7F3EA] drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] sm:text-base">
                  {povScript.filmTitle}
                </p>
              </div>
            )}

            {/* 9. BOTTOM STAGE: BUST PORTRAIT + SEAMLESS CINEMA SUBTITLE (NO BOXED NAV BAR) */}
            <div className="absolute inset-x-0 bottom-0 z-20 flex items-end gap-3 px-3 pb-3 pt-4 sm:gap-4 sm:px-5 sm:pb-4">
              <PovNarratorAvatar
                narrator={povScript.narrator}
                mood={scene?.mood ?? 'determined'}
                speaking={playing && !playbackPausedByOverlay}
              />

              <figcaption key={`sub-${index}`} className="doc-subtitle-fade min-w-0 flex-1 pb-0.5">
                <div className="mb-0.5 flex items-center gap-2 sm:hidden">
                  <span className="font-heading text-xs font-bold text-[#E5B869]">{povScript.narrator.name}</span>
                  <span className="truncate text-[10px] text-[#D8CCB4]">{povScript.narrator.role}</span>
                </div>
                <p className="timeline-event line-clamp-3 font-content text-[clamp(0.82rem,1.65vw,1.02rem)] leading-relaxed text-[#F7F3EA] drop-shadow-[0_1px_3px_rgba(0,0,0,0.98)]">
                  <HighlightedSubtitle text={scene?.firstPersonLine || step.text} />
                </p>
              </figcaption>
            </div>
          </>
        )}
      </figure>
    </div>
  );
}
