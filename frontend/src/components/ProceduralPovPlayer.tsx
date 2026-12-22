/**
 * Full-Bleed Cinema Procedural POV Player (JSON-to-Media + On-Device Vietnamese TTS, $0 cost).
 * - Zero bottom nav bar: Top 3.5px Stories segmented progress + Top-Right floating capsule pill.
 * - Real WebP illustrated scenes with GPU Ken Burns transform, zero crude geometric blocks, zero heavy blur.
 * - Acquires RAM Time-Multiplexing slot via `resourceArbiter` (suspends Edge-AI Worker to 0MB).
 */
import { ChevronLeft, ChevronRight, MessageSquare, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChapterCheckpoint, ProceduralPov } from '@schemas/index';
import { isFeatureEnabled } from '../config/featureFlags';
import { loadCompiledLesson } from '../data/contentLoader';
import { buildUniqueFallbackSvgDataUri, getLessonCoverUrl } from '../lib/illustration';
import { resourceArbiter } from '@packages/motion-engine/resourceArbiter';
import { ttsEngine, type TtsPlaybackState } from '@packages/edge-ai/ttsEngine';
import { sceneClock, type VoiceStatus } from '../lib/narration-sync';

const RATES = [1.0, 1.15, 1.3, 0.85] as const;

export function ProceduralPovPlayer({ lessonId, title }: { lessonId: string; title: string }) {
  const [pov, setPov] = useState<ProceduralPov | null>(null);
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pacingMode, setPacingMode] = useState<'class40m' | 'quick'>('class40m');
  const [activeCheckpoint, setActiveCheckpoint] = useState<ChapterCheckpoint | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [imgFallback, setImgFallback] = useState(false);
  const ttsEnabled = isFeatureEnabled('enableOnDeviceTts');
  const [ttsOn, setTtsOn] = useState(false);
  const [rateIdx, setRateIdx] = useState(0);
  const ttsRate = RATES[rateIdx] ?? 1.0;
  const [ttsState, setTtsState] = useState<TtsPlaybackState>(() => ttsEngine.getState());
  /** The scene whose narration is playing and whether the narrator has finished it. */
  const narration = useRef<{ key: string; done: boolean } | null>(null);

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    const ownerId = `procedural-pov-${lessonId}`;
    resourceArbiter.acquireMediaSlot(ownerId);
    return () => {
      ttsEngine.stop();
      resourceArbiter.releaseMediaSlot(ownerId);
    };
  }, [lessonId]);

  useEffect(() => {
    if (!ttsEnabled) return;
    return ttsEngine.subscribe((s) => setTtsState(s));
  }, [ttsEnabled]);

  useEffect(() => {
    let cancelled = false;
    setSceneIdx(0);
    setPlaying(false);
    ttsEngine.stop();
    loadCompiledLesson(lessonId)
      .then((compiled) => {
        if (!cancelled) setPov(compiled.proceduralPov);
      })
      .catch(() => {
        if (!cancelled) setPov(null);
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  const scenes = pov?.scenes ?? [];
  const activeScene = scenes[sceneIdx] ?? null;

  const activeKeyframe = useMemo(() => {
    if (!pov || !activeScene) return null;
    return pov.cameraKeyframes.find((k) => k.sceneId === activeScene.id) ?? pov.cameraKeyframes[sceneIdx] ?? null;
  }, [pov, activeScene, sceneIdx]);

  const activeSubtitle = useMemo(() => {
    if (!pov || !activeScene) return null;
    return pov.subtitles.find((s) => s.sceneId === activeScene.id) ?? pov.subtitles[sceneIdx] ?? null;
  }, [pov, activeScene, sceneIdx]);

  useEffect(() => {
    setImgFallback(false);
    setActiveCheckpoint(null);
    setShowHint(false);
  }, [lessonId, sceneIdx]);

  const subtitleText =
    pacingMode === 'quick'
      ? activeScene?.quickSummaryNarration || activeSubtitle?.text || activeScene?.title || ''
      : activeSubtitle?.text || activeScene?.title || '';

  const voiceActive = ttsEnabled && ttsOn && ttsState !== 'unsupported';
  const narrationKey = activeScene ? `${lessonId}|${activeScene.id}|${pacingMode}|${ttsRate}` : '';

  useEffect(() => {
    if (!voiceActive || !activeScene || activeCheckpoint) return;
    const textToSpeak = `${activeScene.timeLabel}. ${subtitleText}`;
    const mine = { key: narrationKey, done: false };
    narration.current = mine;
    const finish = () => {
      if (narration.current === mine) mine.done = true;
    };
    ttsEngine.setRate(ttsRate);
    void ttsEngine
      .loadManifest(`${import.meta.env.BASE_URL}compiled/tts-manifest.json`)
      .then(() =>
        narration.current === mine
          ? ttsEngine.speak(textToSpeak, { rate: ttsRate, lessonId, sceneId: activeScene.id, onEnd: finish, onError: finish })
          : undefined
      )
      .catch(finish);
    return () => {
      narration.current = null;
      ttsEngine.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceActive, narrationKey, subtitleText, activeCheckpoint]);

  // Auto-advance: a scene moves on only when its time is over AND the narrator has finished it (lib/narration-sync.ts).
  useEffect(() => {
    if (!playing || !activeScene || activeCheckpoint || scenes.length <= 1) return;
    const baseSec = pacingMode === 'quick' ? Math.min(12, activeScene.durationSec) : activeScene.durationSec;
    const minMs = Math.max(4000, Math.round((baseSec * 1000) / ttsRate));
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const n = narration.current;
      const voice: VoiceStatus = !voiceActive ? 'off' : n?.key === narrationKey && n.done ? 'done' : 'pending';
      if (!sceneClock({ elapsedMs: Date.now() - startedAt, minMs, voice, voiceProgress: null }).done) return;
      window.clearInterval(timer);
      if (pacingMode === 'class40m' && activeScene.chapterCheckpoint) {
        setPlaying(false);
        setActiveCheckpoint(activeScene.chapterCheckpoint);
        setShowHint(false);
        return;
      }
      if (sceneIdx >= scenes.length - 1) setPlaying(false);
      else setSceneIdx((i) => i + 1);
    }, 200);
    return () => window.clearInterval(timer);
  }, [playing, activeScene, activeCheckpoint, sceneIdx, scenes.length, ttsRate, pacingMode, voiceActive, narrationKey]);

  if (!pov || !activeScene) return null;

  const base = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
  const uniqueFallback = buildUniqueFallbackSvgDataUri({ id: lessonId, title });
  const coverFallback = getLessonCoverUrl({ id: lessonId, title }) ?? uniqueFallback;
  const cueUrl = activeScene.visualCue ? `${base}${activeScene.visualCue.replace(/^\.\//, '')}` : coverFallback;
  const imgSrc = imgFallback ? coverFallback : cueUrl;
  const zoom = reducedMotion ? 1 : playing ? Math.min(1.14, (activeKeyframe?.zoom ?? 1.04) + 0.06) : activeKeyframe?.zoom ?? 1.02;
  const panX = reducedMotion ? 0 : (activeKeyframe?.panX ?? 0) * 24;
  const panY = reducedMotion ? 0 : (activeKeyframe?.panY ?? 0) * 16;

  return (
    <section
      aria-label={`Trình phát Cinema POV: ${title}`}
      className="relative mb-4 overflow-hidden rounded-2xl border border-[#C8A96A]/65 bg-[#0C0E12] text-white shadow-xl"
    >
      <figure className="relative aspect-video w-full overflow-hidden bg-[#0C0E12]">
        {/* Top 3.5px Stories Segmented Progress */}
        <div className="absolute inset-x-0 top-0 z-20 flex gap-1 px-3 pt-2">
          {scenes.map((sc, i) => (
            <button
              key={sc.id}
              type="button"
              aria-label={`Chuyển đến cảnh ${i + 1}: ${sc.timeLabel}`}
              onClick={() => setSceneIdx(i)}
              className="flex h-5 flex-1 items-start bg-transparent p-0"
            >
              <span className="block h-[3.5px] w-full overflow-hidden rounded-full bg-white/30">
                <span
                  className="block h-full rounded-full bg-[#C8A96A] transition-all"
                  style={{ width: i <= sceneIdx ? '100%' : '0%' }}
                />
              </span>
            </button>
          ))}
        </div>

        <img
          key={`${lessonId}-${activeScene.id}`}
          src={imgSrc}
          alt={activeScene.title}
          className="h-full w-full object-cover will-change-transform"
          style={{
            transform: `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`,
            transition: reducedMotion
              ? 'none'
              : `transform ${Math.max(2, activeScene.durationSec)}s cubic-bezier(0.22, 1, 0.36, 1)`
          }}
          onError={() => setImgFallback(true)}
        />

        {/* Smooth top & bottom cinema gradients */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-20 bg-gradient-to-b from-[#0C0E12]/80 to-transparent" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-40 bg-gradient-to-t from-[#071510]/95 via-[#0A2920]/70 to-transparent" aria-hidden="true" />

        {/* Top-Left Minimal Context Tag */}
        <div className="absolute left-3 top-6 z-10 flex items-center gap-1.5 text-xs drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
          <span className="rounded border border-[#C8A96A]/75 bg-[#0A2920]/90 px-2 py-0.5 font-body text-[11px] font-bold text-[#E5B869]">
            {activeScene.timeLabel}
          </span>
          <span className="font-body text-[11px] font-semibold text-[#F7F3EA]">
            • Cảnh {sceneIdx + 1}/{scenes.length}
          </span>
        </div>

        {/* Top-Right Floating Pill */}
        <div className="absolute right-3 top-5 z-20 flex items-center gap-0.5 rounded-full border border-[#C8A96A]/55 bg-[#0A2920]/92 px-1.5 py-1 shadow-lg">
          <button
            type="button"
            aria-label={playing ? 'Tạm dừng' : 'Phát POV'}
            onClick={() => {
              if (!playing && sceneIdx >= scenes.length - 1) setSceneIdx(0);
              setPlaying((p) => !p);
            }}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#C8A96A] text-[#0A2920]"
          >
            {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />}
          </button>

          {ttsEnabled && ttsState !== 'unsupported' && (
            <button
              type="button"
              aria-pressed={ttsOn}
              aria-label={ttsOn ? 'Tắt giọng đọc' : 'Bật giọng đọc'}
              onClick={() => {
                if (ttsOn) {
                  ttsEngine.stop();
                  setTtsOn(false);
                } else {
                  setTtsOn(true);
                }
              }}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full ${
                ttsOn ? 'text-[#E5B869]' : 'text-white/55'
              }`}
            >
              {ttsOn ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
            </button>
          )}

          <button
            type="button"
            aria-pressed={pacingMode === 'class40m'}
            aria-label={pacingMode === 'class40m' ? 'Đang ở chế độ Tiết học 40p' : 'Đang ở chế độ Xem nhanh'}
            onClick={() => setPacingMode((m) => (m === 'class40m' ? 'quick' : 'class40m'))}
            className={`inline-flex h-10 min-w-[44px] items-center justify-center rounded-full px-2 font-body text-[11px] font-bold ${
              pacingMode === 'class40m' ? 'bg-[#C8A96A]/25 text-[#E5B869]' : 'text-[#F7F3EA]'
            }`}
          >
            {pacingMode === 'class40m' ? '40p' : 'Nhanh'}
          </button>

          <button
            type="button"
            aria-label="Đổi tốc độ phát"
            onClick={() => setRateIdx((i) => (i + 1) % RATES.length)}
            className="inline-flex h-10 min-w-[44px] items-center justify-center rounded-full px-2 font-body text-[11px] font-bold text-[#F7F3EA]"
          >
            {String(ttsRate).replace('.', ',')}×
          </button>
        </div>

        {pacingMode === 'class40m' && activeScene.chapterCheckpoint && !activeCheckpoint && (
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setActiveCheckpoint(activeScene.chapterCheckpoint!);
            }}
            className="absolute left-3 top-16 z-20 inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#E5B869] bg-[#0A2920]/92 px-3 py-1 text-[11px] font-semibold text-[#E5B869]"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Thảo luận cuối chương</span>
          </button>
        )}

        {activeCheckpoint && (
          <div
            role="dialog"
            aria-label="Điểm dừng thảo luận cuối chương"
            className="absolute inset-x-3 top-14 z-30 mx-auto max-w-md rounded-2xl border-2 border-[#C8A96A] bg-[#0A2920] p-4 text-[#F7F3EA] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-body text-[10px] font-bold uppercase tracking-wider text-[#E5B869]">
                Điểm dừng thảo luận · ~{activeCheckpoint.estimatedMinutes}p
              </p>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setActiveCheckpoint(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 font-content text-sm leading-relaxed">{activeCheckpoint.prompt}</p>
            <button
              type="button"
              onClick={() => setShowHint((v) => !v)}
              className="mt-2 text-xs font-semibold text-[#E5B869] underline"
            >
              {showHint ? 'Ẩn gợi ý SGK' : 'Xem gợi ý SGK'}
            </button>
            {showHint && (
              <p className="mt-1.5 rounded-lg bg-[#071C16] p-2.5 text-xs text-[#E8DEC9]">
                {activeCheckpoint.discussionHint} ({activeCheckpoint.sgkCitation})
              </p>
            )}
          </div>
        )}

        {/* Edge Left/Right Arrows */}
        <button
          type="button"
          disabled={sceneIdx <= 0}
          aria-label="Cảnh trước"
          onClick={() => setSceneIdx((i) => Math.max(0, i - 1))}
          className="absolute left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#C8A96A]/55 bg-[#0C0E12]/70 text-white disabled:opacity-0"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={sceneIdx >= scenes.length - 1}
          aria-label="Cảnh sau"
          onClick={() => setSceneIdx((i) => Math.min(scenes.length - 1, i + 1))}
          className="absolute right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#C8A96A]/55 bg-[#0C0E12]/70 text-white disabled:opacity-0"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>

        {/* Seamless Bottom Subtitle */}
        <figcaption className="absolute inset-x-0 bottom-0 z-10 px-4 pb-3.5 pt-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#E5B869] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            {activeScene.title}
          </p>
          <p className="mt-0.5 line-clamp-2 font-content text-sm leading-relaxed text-[#F7F3EA] drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
            {subtitleText}
          </p>
        </figcaption>
      </figure>
    </section>
  );
}
