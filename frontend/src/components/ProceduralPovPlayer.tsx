/**
 * Procedural Storytime POV Player (JSON-to-Media) + On-Device Vietnamese TTS (`$0` cost).
 * - Reads `proceduralPov` directly from `content/compiled/lessons/<id>.json`.
 * - Uses ONLY GPU-composited CSS (`transform: translate3d/scale`, `opacity`), zero MP4 downloads.
 * - Acquires RAM Time-Multiplexing slot via `resourceArbiter` (suspends Edge-AI Worker to 0MB).
 * - Integrates On-Device TTS (`vi-VN` Web Speech API / OfflineVoiceAdapter) synced per scene.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ProceduralPov } from '@schemas/index';
import { isFeatureEnabled } from '../config/featureFlags';
import { loadCompiledLesson } from '../data/contentLoader';
import { buildUniqueFallbackSvgDataUri, getLessonCoverUrl } from '../lib/illustration';
import { resourceArbiter } from '@packages/motion-engine/resourceArbiter';
import { ttsEngine, type TtsPlaybackState } from '@packages/edge-ai/ttsEngine';
import { Icon } from './ui';

export function ProceduralPovPlayer({ lessonId, title }: { lessonId: string; title: string }) {
  const [pov, setPov] = useState<ProceduralPov | null>(null);
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [imgFallback, setImgFallback] = useState(false);
  const ttsEnabled = isFeatureEnabled('enableOnDeviceTts');
  const [ttsOn, setTtsOn] = useState(false);
  const [ttsRate, setTtsRate] = useState(1.0);
  const [ttsState, setTtsState] = useState<TtsPlaybackState>(() => ttsEngine.getState());

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Time-Multiplexing RAM: terminate Edge-AI Worker while Procedural POV is active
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
  }, [lessonId, sceneIdx]);

  // Sync On-Device Vietnamese TTS (3-tier: OPUS manifest -> Piper WASM -> Web Speech vi-VN)
  useEffect(() => {
    if (!ttsEnabled || !ttsOn || !activeScene) return;
    const textToSpeak = `${activeScene.timeLabel}. ${activeSubtitle?.text ?? activeScene.title}`;
    ttsEngine.setRate(ttsRate);
    void ttsEngine
      .loadManifest(`${import.meta.env.BASE_URL}compiled/tts-manifest.json`)
      .then(() => ttsEngine.speak(textToSpeak, { rate: ttsRate, lessonId, sceneId: activeScene.id }));
    return () => {
      ttsEngine.stop();
    };
  }, [ttsEnabled, ttsOn, ttsRate, lessonId, activeScene, activeSubtitle]);

  useEffect(() => {
    if (!playing || !activeScene || scenes.length <= 1) return;
    const ms = Math.max(4000, Math.round((activeScene.durationSec * 1000) / ttsRate));
    const timer = window.setTimeout(() => {
      if (document.hidden) return;
      if (sceneIdx >= scenes.length - 1) setPlaying(false);
      else setSceneIdx((i) => i + 1);
    }, ms);
    return () => window.clearTimeout(timer);
  }, [playing, activeScene, sceneIdx, scenes.length, ttsRate]);

  if (!pov || !activeScene) return null;

  const base = import.meta.env.BASE_URL;
  const uniqueFallback = buildUniqueFallbackSvgDataUri({ id: lessonId, title });
  const coverFallback = getLessonCoverUrl({ id: lessonId, title }) ?? uniqueFallback;
  const cueUrl = activeScene.visualCue ? `${base}${activeScene.visualCue}` : coverFallback;
  const imgSrc = imgFallback ? uniqueFallback : cueUrl;
  const zoom = reducedMotion ? 1 : playing ? Math.min(1.14, (activeKeyframe?.zoom ?? 1.04) + 0.06) : activeKeyframe?.zoom ?? 1.02;
  const panX = reducedMotion ? 0 : (activeKeyframe?.panX ?? 0) * 24;
  const panY = reducedMotion ? 0 : (activeKeyframe?.panY ?? 0) * 16;

  return (
    <section
      aria-label={`Trình phát Procedural POV: ${title}`}
      className="mb-4 overflow-hidden rounded-xl border border-[#C59B47]/60 bg-[#0A2920] text-white shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-2 text-xs">
        <div className="flex items-center gap-2 font-semibold">
          <span className="inline-block h-2 w-2 rounded-full bg-[#E6C77A]" aria-hidden="true" />
          <span>Procedural POV (JSON-to-Media · 0 MP4)</span>
        </div>
        <span className="tabular-nums text-white/80">
          Cảnh {sceneIdx + 1} / {scenes.length} · {activeScene.timeLabel}
        </span>
      </div>

      <figure className="relative aspect-video w-full overflow-hidden bg-[#071D17]">
        <img
          key={`${lessonId}-${activeScene.id}`}
          src={imgSrc}
          alt={activeScene.title}
          className="h-full w-full object-cover will-change-transform"
          style={{
            transform: `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`,
            opacity: 1,
            transition: reducedMotion
              ? 'none'
              : `transform ${Math.max(2, activeScene.durationSec)}s cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease`
          }}
          onError={() => setImgFallback(true)}
        />
        <figcaption className="absolute inset-x-0 bottom-0 border-t border-[#C59B47]/45 bg-[#0A2920]/94 px-4 py-3 text-white">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#E6C77A]">
            {activeScene.timeLabel} · {activeScene.title}
          </p>
          <p className="mt-1 font-serif text-sm leading-relaxed text-white/95">
            {activeSubtitle?.text ?? activeScene.title}
          </p>
        </figcaption>
      </figure>

      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0A2920] px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-white/25 bg-white/10 px-3 py-2 font-semibold text-white hover:bg-white/20 disabled:opacity-40"
            disabled={sceneIdx <= 0}
            onClick={() => setSceneIdx((i) => Math.max(0, i - 1))}
          >
            <Icon name="back" /> Trước
          </button>
          <button
            type="button"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#C59B47] px-4 py-2 font-semibold text-[#0A2920] hover:bg-[#d8b162]"
            onClick={() => {
              if (!playing && sceneIdx >= scenes.length - 1) setSceneIdx(0);
              setPlaying((p) => !p);
            }}
          >
            <Icon name={playing ? 'pause' : 'play'} /> {playing ? 'Tạm dừng' : 'Phát POV'}
          </button>
          <button
            type="button"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-white/25 bg-white/10 px-3 py-2 font-semibold text-white hover:bg-white/20 disabled:opacity-40"
            disabled={sceneIdx >= scenes.length - 1}
            onClick={() => setSceneIdx((i) => Math.min(scenes.length - 1, i + 1))}
          >
            Sau <Icon name="next" />
          </button>

          {ttsEnabled && ttsState !== 'unsupported' && (
            <>
              <button
                type="button"
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-2 font-semibold transition-colors ${
                  ttsOn
                    ? 'border-emerald-300 bg-emerald-800/80 text-white'
                    : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                }`}
                onClick={() => {
                  if (ttsOn) {
                    ttsEngine.stop();
                    setTtsOn(false);
                  } else {
                    setTtsOn(true);
                  }
                }}
              >
                <Icon name={ttsOn ? 'sound' : 'mute'} /> {ttsOn ? 'Tắt giọng đọc vi-VN' : 'Đọc thuyết minh (0đ)'}
              </button>
              {ttsOn && ttsState === 'speaking' && (
                <button
                  type="button"
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-white/25 bg-white/10 px-3 py-2 text-white hover:bg-white/20"
                  onClick={() => ttsEngine.pause()}
                >
                  Tạm nghỉ giọng
                </button>
              )}
              {ttsOn && ttsState === 'paused' && (
                <button
                  type="button"
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-white/25 bg-white/10 px-3 py-2 text-white hover:bg-white/20"
                  onClick={() => ttsEngine.resume()}
                >
                  Đọc tiếp
                </button>
              )}
              <select
                aria-label="Tốc độ giọng đọc"
                value={String(ttsRate)}
                onChange={(e) => {
                  const next = Number(e.target.value) || 1;
                  setTtsRate(next);
                  ttsEngine.setRate(next);
                }}
                className="min-h-[44px] rounded-lg border border-white/25 bg-[#071D17] px-3 py-2 text-xs text-white"
              >
                <option value="0.85">0,85×</option>
                <option value="1">1×</option>
                <option value="1.25">1,25×</option>
                <option value="1.5">1,5×</option>
              </select>
            </>
          )}
        </div>
        <span className="text-white/75">
          {reducedMotion ? 'Đã bật giảm chuyển động' : 'GPU Composited (transform + opacity)'}
        </span>
      </div>
    </section>
  );
}
