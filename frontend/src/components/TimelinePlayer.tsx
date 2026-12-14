// Cinema First-Person POV Video Player (Hybrid real MP4 + 2.5D Cinema POV Auto-Player).
// Preserves all E2E selectors (#viewport-*-timeline, .timeline-mode-label, .timeline-year,
// .timeline-dot, #timeline-slider-*, #time-readout-*, #btn-play/next/prev/rewind-*) and never loads three.js.
import {
  BookOpen,
  Captions,
  Film,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { modeLabel, type Lesson } from '../lib/lesson-schema';
import { buildUniqueFallbackSvgDataUri, getLessonCoverUrl } from '../lib/illustration';
import {
  resolveLessonPovScript,
  type LessonPovConfig,
  type PovLoreChip
} from '../lib/pov-script';
import { chapterAt, stepAt, stepProgress, timelineSteps } from '../lib/timeline';
import { ttsEngine } from '@packages/edge-ai/ttsEngine';
import { PovNarratorAvatar, PovSceneBackdrop } from './PovNarratorAvatar';
import { Icon } from './ui';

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
  onProgress?: (progress: number) => void;
  onScene?: (scene: SceneHandle | null) => void;
  extraControls?: ReactNode;
  speed?: boolean;
};

/** Dynamic scene duration (9.5–12.5s at 1x) so auto-play flows like a film and advances smoothly. */
function sceneDurationMs(text: string, overrideSec?: number): number {
  if (overrideSec && overrideSec >= 5 && overrideSec <= 14) return Math.round(overrideSec * 1000);
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(12500, Math.max(9500, 6200 + words * 185));
}

/** Highlight years & quoted SGK terms inside first-person subtitles. */
function HighlightedSubtitle({ text }: { text: string }) {
  const tokens = text.split(/(“[^”]+”|"[^"]+"|\b(?:1[0-9]{3}|20[0-2][0-9])(?:\s*[–-]\s*(?:1[0-9]{3}|20[0-2][0-9]))?\b)/g);
  return (
    <>
      {tokens.map((part, i) => {
        if (!part) return null;
        if (/^[“"]/.test(part)) {
          return (
            <span key={i} className="font-semibold text-[#E6C77A]">
              {part}
            </span>
          );
        }
        if (/^\d/.test(part)) {
          return (
            <span key={i} className="rounded bg-[#C8A96A]/25 px-1 font-mono text-[0.92em] font-bold text-[#E6C77A]">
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
  badge,
  initialProgress = 0,
  onProgress,
  onScene,
  extraControls,
  speed
}: Props) {
  const steps = timelineSteps(lesson);
  const count = steps.length;
  const povScript = useMemo(() => resolveLessonPovScript(lesson), [lesson]);
  const [rawIndex, setIndex] = useState(() => stepAt(initialProgress, count));
  const index = Math.min(rawIndex, count - 1);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [voiceOn, setVoiceOn] = useState(true);
  const [subtitlesOn, setSubtitlesOn] = useState(true);
  const [activeLore, setActiveLore] = useState<PovLoreChip | null>(null);
  const [sceneElapsedPct, setSceneElapsedPct] = useState(0);
  const [videoMode, setVideoMode] = useState<'mp4' | 'pov'>(() => (povScript.videoUrl ? 'mp4' : 'pov'));
  const [videoFailed, setVideoFailed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dots = useRef<(HTMLButtonElement | null)[]>([]);
  const report = useRef(onProgress);
  report.current = onProgress;

  const ttsEnabled = isFeatureEnabled('enableOnDeviceTts');
  const hasRealMp4 = Boolean(povScript.videoUrl) && !videoFailed;
  const showingMp4 = hasRealMp4 && videoMode === 'mp4';

  const go = (next: number, focus = false) => {
    const i = Math.max(0, Math.min(count - 1, next));
    setIndex(i);
    setSceneElapsedPct(0);
    setActiveLore(null);
    report.current?.(stepProgress(i, count));
    if (focus) dots.current[i]?.focus();
  };

  // Handle for callers that seek from outside (the chapter list); always acts on latest state.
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

  const step = steps[index];
  const scene = povScript.scenes[index] ?? povScript.scenes[0];
  const currentDurationMs = sceneDurationMs(scene?.firstPersonLine || step.text, scene?.durationSec);

  // Sync smooth intra-scene progress bar + auto-advance when playing in Cinema POV mode
  useEffect(() => {
    if (!playing || showingMp4 || activeLore) return;
    const effectiveMs = Math.max(3000, Math.round(currentDurationMs / rate));
    const startedAt = Date.now();
    setSceneElapsedPct(0);

    const tick = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - startedAt) / effectiveMs) * 100);
      setSceneElapsedPct(pct);
    }, 120);

    const advance = window.setTimeout(() => {
      if (index >= count - 1) {
        setPlaying(false);
        setSceneElapsedPct(100);
      } else {
        api.current.go(index + 1);
      }
    }, effectiveMs);

    return () => {
      window.clearInterval(tick);
      window.clearTimeout(advance);
    };
  }, [playing, showingMp4, activeLore, index, count, rate, currentDurationMs]);

  // Sync Vietnamese First-Person Narration (OPUS manifest -> Web Speech vi-VN fallback)
  useEffect(() => {
    if (!playing || showingMp4 || !voiceOn || !ttsEnabled || activeLore || !scene) {
      ttsEngine.stop();
      return;
    }
    const line = scene.firstPersonLine || step.text;
    ttsEngine.setRate(rate);
    void ttsEngine
      .loadManifest(`${import.meta.env.BASE_URL}compiled/tts-manifest.json`)
      .then(() =>
        ttsEngine.speak(line, {
          rate,
          lessonId: lesson.id,
          sceneId: `scene-${index + 1}`
        })
      )
      .catch(() => {
        // Fallback timer still drives playback cleanly
      });
    return () => {
      ttsEngine.stop();
    };
  }, [playing, showingMp4, voiceOn, ttsEnabled, activeLore, rate, lesson.id, index, scene, step.text]);

  useEffect(() => {
    return () => {
      ttsEngine.stop();
    };
  }, []);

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
    } else {
      void el.requestFullscreen?.();
    }
  };

  const onKey = (event: KeyboardEvent) => {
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

  const sections = lesson.sections;
  const section = sections.length ? sections[chapterAt(sections, stepProgress(index, count))] : null;
  const label = modeLabel(lesson);
  const base = import.meta.env.BASE_URL;
  const coverImg = getLessonCoverUrl(lesson) ?? buildUniqueFallbackSvgDataUri(lesson);
  const stepImg = `${base}lessons/${lesson.id}-step-${index + 1}.webp`;
  const [stepImgOk, setStepImgOk] = useState(true);

  useEffect(() => {
    setStepImgOk(true);
  }, [lesson.id, index]);

  const showSnow =
    scene?.visualTheme === 'winter_siege' ||
    scene?.visualTheme === 'ration_card' ||
    scene?.visualTheme === 'great_patriotic_war';

  // Use custom contextual SVG backdrop for scenes without a dedicated step image,
  // avoiding a mismatched military parade photo on NEP 1921 / Industrialization scenes.
  const useContextualSvg = !stepImgOk && scene?.visualTheme !== 'documentary_archive';

  return (
    <div
      ref={stageRef}
      className="player-frame timeline-player overflow-hidden rounded-2xl border-2 border-[#C8A96A]/75 bg-[#0C0E12] text-white shadow-xl @container"
      id={`viewport-${prefix}-timeline`}
    >
      {/* Slim Cinema Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C8A96A]/35 bg-[#0A2920] px-3.5 py-2.5 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded border border-[#C8A96A]/65 bg-[#0C0E12]/70 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#E6C77A]">
            <Film className="h-3 w-3" aria-hidden="true" />
            Video Góc nhìn thứ nhất (POV)
          </span>
          <p className="timeline-mode-label truncate text-xs text-[#E8DEC9]">{label}</p>
        </div>

        <div className="flex items-center gap-2">
          {hasRealMp4 && (
            <button
              type="button"
              onClick={() => setVideoMode((m) => (m === 'mp4' ? 'pov' : 'mp4'))}
              className="min-h-[36px] rounded-lg border border-[#C8A96A]/60 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-[#E6C77A] hover:bg-[#C8A96A] hover:text-[#0A2920]"
            >
              {showingMp4 ? 'Tương tác từng cảnh' : 'Phát file Video MP4'}
            </button>
          )}
          {badge && (
            <span className="hidden max-w-[14rem] truncate rounded-full border border-[#C8A96A]/45 bg-[#0C0E12]/60 px-2.5 py-0.5 text-[11px] font-semibold text-[#F7F3EA] sm:inline-block">
              {badge}
            </span>
          )}
        </div>
      </div>

      {/* 16:9 Full-Bleed Cinema Video Stage */}
      <figure
        className="doc-cinema-frame relative aspect-video w-full overflow-hidden bg-[#0C0E12]"
        aria-live="polite"
        aria-atomic="true"
      >
        {/* Top Segmented Continuous Video Progress Bar */}
        <div className="absolute inset-x-0 top-0 z-20 flex gap-1 bg-gradient-to-b from-[#0C0E12]/80 to-transparent px-3 pb-3 pt-2">
          {steps.map((s, i) => {
            const fillPct = i < index ? 100 : i > index ? 0 : playing ? sceneElapsedPct : 35;
            return (
              <button
                key={i}
                type="button"
                aria-label={`Chuyển nhanh tới cảnh ${i + 1}: ${s.label}`}
                onClick={() => go(i)}
                className="group relative h-2 flex-1 overflow-hidden rounded-full bg-white/25 py-0.5"
              >
                <span
                  className="block h-full rounded-full bg-[#C8A96A] transition-all duration-150"
                  style={{ width: `${fillPct}%` }}
                />
              </button>
            );
          })}
        </div>

        {/* HYBRID MODE: Real MP4 Video if available */}
        {showingMp4 && povScript.videoUrl ? (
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
        ) : (
          <>
            {/* 2.5D Ken Burns Visual Layer (Context-matched backdrop or step artwork) */}
            <div
              key={`${lesson.id}-scene-${index}`}
              className={`doc-ken-burns pov-motion-${scene?.motion ?? 'zoom_in_slow'}${playing && !activeLore ? ' is-playing' : ''} absolute inset-0 h-full w-full will-change-transform`}
              style={{ animationDuration: `${Math.round(currentDurationMs / rate)}ms` }}
            >
              {useContextualSvg ? (
                <PovSceneBackdrop theme={scene.visualTheme} />
              ) : (
                <img
                  src={stepImgOk ? stepImg : coverImg}
                  alt={step.text}
                  className="size-full object-cover"
                  onError={() => setStepImgOk(false)}
                />
              )}
            </div>

            {/* Atmospheric Overlay (Winter Snow / Vintage Vignette) */}
            {showSnow && <div className="pov-snow-layer pointer-events-none absolute inset-0 z-[2]" aria-hidden="true" />}
            <div className="doc-film-vignette pointer-events-none absolute inset-0 z-[3]" aria-hidden="true" />
            <div className="doc-film-grain pointer-events-none absolute inset-0 z-[4]" aria-hidden="true" />

            {/* Top-Left Year Seal & Scene Counter (Preserves .timeline-year & "Cảnh X / Y") */}
            <div className="absolute left-3 top-6 z-10 flex flex-wrap items-center gap-2 sm:left-4">
              <span className="timeline-year rounded-md border border-[#C8A96A] bg-[#9E2A22] px-3 py-1 font-mono text-xs font-bold tabular-nums text-[#F7F3EA] shadow-md sm:text-sm">
                {step.label || '—'}
              </span>
              <span className="rounded-md border border-[#C8A96A]/55 bg-[#0A2920]/95 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-white">
                Cảnh {index + 1} / {count}
              </span>
            </div>

            {/* Top-Right Living Motion Infographic Card */}
            {scene?.infographic && (
              <div
                key={`info-${index}`}
                className="doc-subtitle-fade absolute right-3 top-6 z-10 hidden max-w-[230px] rounded-xl border border-[#C8A96A]/70 bg-[#0A2920]/92 px-3 py-2 text-right shadow-lg sm:block sm:right-4"
              >
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#E6C77A]">
                  {scene.infographic.eyebrow}
                </p>
                <p className="mt-0.5 font-serif text-sm font-bold leading-snug text-white">
                  {scene.infographic.metric}
                </p>
                {scene.infographic.subtext && (
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-tight text-[#E8DEC9]">
                    {scene.infographic.subtext}
                  </p>
                )}
              </div>
            )}

            {/* Center Cinema Play Overlay when paused */}
            {!playing && !activeLore && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0C0E12]/35">
                <button
                  type="button"
                  aria-label="Phát video góc nhìn thứ nhất"
                  onClick={() => {
                    if (index >= count - 1) go(0);
                    setPlaying(true);
                  }}
                  className="group flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#E6C77A] bg-[#0A2920]/95 text-[#E6C77A] shadow-2xl transition-transform hover:scale-105 hover:bg-[#C8A96A] hover:text-[#0A2920] sm:h-20 sm:w-20"
                >
                  <Play className="ml-1 h-8 w-8 fill-current" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Interactive Lore Popover Card (Pauses playback while student reads SGK fact) */}
            {activeLore && (
              <div className="absolute inset-x-3 top-16 z-30 mx-auto max-w-md rounded-2xl border-2 border-[#C8A96A] bg-[#0A2920] p-4 text-[#F7F3EA] shadow-2xl">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#E6C77A]">
                      Ghi chú hiện vật SGK · {activeLore.pageRef}
                    </p>
                    <h4 className="mt-0.5 font-serif text-base font-bold text-white">{activeLore.label}</h4>
                  </div>
                  <button
                    type="button"
                    aria-label="Đóng ghi chú SGK"
                    onClick={() => setActiveLore(null)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#C8A96A]/50 bg-white/10 text-white hover:bg-white/20"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#F7F3EA] sm:text-sm">{activeLore.detail}</p>
              </div>
            )}

            {/* Bottom Stage Stack: First-Person Narrator + Interactive Lore Chips + Subtitle Bar */}
            <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 bg-gradient-to-t from-[#0C0E12] via-[#0C0E12]/90 to-transparent px-3 pb-3 pt-10 sm:px-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <PovNarratorAvatar
                  narrator={povScript.narrator}
                  mood={scene?.mood ?? 'determined'}
                  speaking={playing && !activeLore}
                />

                {scene?.loreChips && scene.loreChips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {scene.loreChips.map((chip, ci) => (
                      <button
                        key={ci}
                        type="button"
                        onClick={() => setActiveLore(chip)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#C8A96A]/80 bg-[#0A2920]/95 px-2.5 py-1 text-[11px] font-semibold text-[#E6C77A] hover:bg-[#C8A96A] hover:text-[#0A2920]"
                      >
                        <BookOpen className="h-3 w-3" aria-hidden="true" />
                        <span>{chip.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {subtitlesOn && (
                <figcaption
                  key={`sub-${index}`}
                  className="doc-subtitle-fade rounded-xl border border-[#C8A96A]/45 bg-[#0A2920]/95 px-3.5 py-2.5 text-white"
                >
                  {section && (
                    <p className="truncate text-[10px] font-bold uppercase tracking-wider text-[#E6C77A]">
                      {section.title}
                    </p>
                  )}
                  <p className="timeline-event mt-0.5 font-serif text-xs leading-relaxed text-[#F7F3EA] sm:text-sm md:text-[15px]">
                    <HighlightedSubtitle text={scene?.firstPersonLine || step.text} />
                  </p>
                </figcaption>
              )}
            </div>
          </>
        )}
      </figure>

      {/* Cinema Control Deck + Preserved Keyboard Step Dots & Range Scrubber */}
      <div className="flex flex-col gap-2.5 border-t border-[#C8A96A]/35 bg-[#111916] px-3.5 py-3 text-white sm:px-5">
        {/* Range Scrubber + Time Readout */}
        <div className="flex items-center gap-3">
          <input
            id={`timeline-slider-${prefix}`}
            className="player-slider flex-1 accent-[#C8A96A]"
            type="range"
            min={0}
            max={Math.max(1, count - 1)}
            step={1}
            value={index}
            disabled={count < 2}
            aria-label="Mốc thời gian"
            aria-valuetext={`Mốc ${index + 1} trên ${count}: ${step.label}`}
            onChange={(e) => go(Number(e.target.value))}
          />
          <span
            id={`time-readout-${prefix}`}
            className="time-readout !min-w-[4.5rem] rounded border border-[#C8A96A]/45 bg-[#0A2920] px-2 py-1 text-center font-mono text-xs font-bold text-[#E6C77A]"
          >
            {step.label || `${index + 1}/${count}`}
          </span>
        </div>

        {/* Main Cinema Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              id={`btn-rewind-${prefix}`}
              type="button"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/8 px-2.5 text-white hover:border-[#C8A96A] hover:bg-white/15"
              aria-label="Về đầu"
              onClick={() => (setPlaying(false), go(0))}
            >
              <Icon name="rewind" />
            </button>
            <button
              id={`btn-prev-${prefix}`}
              type="button"
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-white/20 bg-white/8 px-3 text-xs font-semibold text-white hover:border-[#C8A96A] hover:bg-white/15 disabled:opacity-40"
              aria-label="Cảnh trước"
              disabled={index === 0}
              onClick={() => go(index - 1)}
            >
              <Icon name="back" />
              <span className="hidden sm:inline">Trước</span>
            </button>
            <button
              id={`btn-play-${prefix}`}
              type="button"
              className="inline-flex min-h-[44px] min-w-[8.5rem] items-center justify-center gap-2 rounded-xl bg-[#C8A96A] px-4 py-2 text-xs font-bold text-[#0A2920] hover:bg-[#d8bc82]"
              onClick={() => {
                if (showingMp4 && videoRef.current) {
                  if (videoRef.current.paused) void videoRef.current.play();
                  else videoRef.current.pause();
                  return;
                }
                if (!playing && index >= count - 1) go(0);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4 fill-current" aria-hidden="true" />}
              <span>{playing ? 'Tạm dừng' : 'Phát Video POV'}</span>
            </button>
            <button
              id={`btn-next-${prefix}`}
              type="button"
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-white/20 bg-white/8 px-3 text-xs font-semibold text-white hover:border-[#C8A96A] hover:bg-white/15 disabled:opacity-40"
              aria-label="Cảnh sau"
              disabled={index >= count - 1}
              onClick={() => go(index + 1)}
            >
              <span className="hidden sm:inline">Sau</span>
              <Icon name="next" />
            </button>

            <button
              type="button"
              aria-pressed={voiceOn}
              aria-label={voiceOn ? 'Tắt giọng kể' : 'Bật giọng kể'}
              onClick={() => setVoiceOn((v) => !v)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-2.5 text-xs font-semibold ${
                voiceOn
                  ? 'border-[#C8A96A]/70 bg-[#0A2920] text-[#E6C77A]'
                  : 'border-white/20 bg-white/5 text-white/60'
              }`}
              title={voiceOn ? 'Giọng kể đang bật' : 'Giọng kể đang tắt'}
            >
              {voiceOn ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
            </button>

            <button
              type="button"
              aria-pressed={subtitlesOn}
              aria-label={subtitlesOn ? 'Ẩn phụ đề' : 'Hiện phụ đề'}
              onClick={() => setSubtitlesOn((s) => !s)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-2.5 text-xs font-semibold ${
                subtitlesOn
                  ? 'border-[#C8A96A]/70 bg-[#0A2920] text-[#E6C77A]'
                  : 'border-white/20 bg-white/5 text-white/60'
              }`}
              title="Bật/tắt phụ đề lời kể"
            >
              <Captions className="h-4 w-4" aria-hidden="true" />
            </button>

            {speed && (
              <select
                className="min-h-[44px] rounded-xl border border-white/20 bg-[#0A2920] px-2.5 text-xs font-semibold text-white"
                aria-label="Tốc độ phát"
                value={String(rate)}
                onChange={(e) => {
                  const nextRate = Number(e.target.value);
                  setRate(nextRate);
                  if (videoRef.current) videoRef.current.playbackRate = nextRate;
                }}
              >
                {['0.85', '1', '1.15', '1.3', '1.5'].map((v) => (
                  <option key={v} value={v}>
                    {v.replace('.', ',')}×
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              aria-label={isFullscreen ? 'Thoát toàn màn hình' : 'Xem toàn màn hình'}
              onClick={toggleFullscreen}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/8 text-white hover:border-[#C8A96A]"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>

          {extraControls}
        </div>

        {/* Compact Scene Index Pills (Preserves .timeline-dot keyboard accessibility for E2E) */}
        <ol
          className="timeline-steps flex items-center gap-1.5 overflow-x-auto border-t border-white/10 pt-2"
          role="group"
          aria-label="Các mốc thời gian"
          onKeyDown={onKey}
        >
          {steps.map((s, i) => (
            <li key={i} className="flex-none">
              <button
                ref={(el) => void (dots.current[i] = el)}
                type="button"
                className={`timeline-dot !h-9 !min-w-[2.25rem] !rounded-lg !px-2 text-xs font-mono font-bold transition-colors ${
                  i === index
                    ? 'active !border-[#C8A96A] !bg-[#C8A96A] !text-[#0A2920]'
                    : i < index
                      ? 'passed !border-[#C8A96A]/45 !bg-[#0A2920] !text-[#E6C77A]'
                      : '!border-white/20 !bg-white/5 !text-white/75 hover:!border-[#C8A96A]/60'
                }`}
                data-step-index={i}
                aria-current={i === index ? 'step' : undefined}
                aria-label={`Mốc ${i + 1}: ${s.label}`}
                tabIndex={i === index ? 0 : -1}
                onClick={() => go(i)}
              >
                <span className="tabular-nums">{i + 1}</span>
              </button>
            </li>
          ))}
        </ol>

        {lesson.sourceCitation && (
          <p className="text-[11px] italic text-white/60">Nguồn tham chiếu: {lesson.sourceCitation}</p>
        )}
      </div>
    </div>
  );
}
