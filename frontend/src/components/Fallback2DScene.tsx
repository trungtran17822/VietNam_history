/**
 * Tier 3 Adaptive Fallback — 2D Interactive Vector Tactical Map (SVG).
 * Zero WebGL / zero Three.js. Reads the exact same compiled lesson data (`simulation.scene`,
 * `factions`, `sections`) and exposes the same SceneHandle & element IDs as ScenePlayer.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Lesson, Point } from '../lib/lesson-schema';
import { chapterAt, computeLessonDuration, sectionProgress } from '../lib/timeline';
import { reportMotionMetrics } from '@packages/motion-engine/index';
import type { SceneHandle } from './TimelinePlayer';
import { Icon } from './ui';

type Fallback2DLesson = Pick<Lesson, 'baseline'> &
  Required<Pick<Lesson, 'simulation' | 'factions'>> &
  Partial<Pick<Lesson, 'id' | 'title' | 'sections' | 'simulationDisclaimer'>>;

type Props = {
  lesson: Fallback2DLesson;
  prefix: string;
  badge?: ReactNode;
  initialProgress?: number;
  onProgress?: (progress: number) => void;
  onScene?: (scene: SceneHandle | null) => void;
  extraControls?: ReactNode;
  speed?: boolean;
};

// Map world coordinates [-120..120] x [-93..93] into SVG viewBox [0..800] x [0..500]
const toSvg = ([x, z]: Point): [number, number] => [
  Math.round(((x + 125) / 250) * 800 * 10) / 10,
  Math.round(((z + 98) / 196) * 500 * 10) / 10
];

function samplePointAlongRoute(points: Point[], t: number): Point {
  if (points.length === 0) return [0, 0];
  if (points.length === 1 || t <= 0) return points[0];
  if (t >= 1) return points[points.length - 1];
  const segs: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    segs.push(d);
    total += d;
  }
  if (total <= 0) return points[0];
  let remain = t * total;
  for (let i = 0; i < segs.length; i++) {
    if (remain <= segs[i] || i === segs.length - 1) {
      const f = segs[i] > 0 ? remain / segs[i] : 0;
      return [
        points[i][0] + (points[i + 1][0] - points[i][0]) * f,
        points[i][1] + (points[i + 1][1] - points[i][1]) * f
      ];
    }
    remain -= segs[i];
  }
  return points[points.length - 1];
}

function formatClock(progress: number, totalSec: number): string {
  const s = Math.max(0, Math.round(progress * totalSec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function Fallback2DScene({
  lesson,
  prefix,
  badge,
  initialProgress = 0,
  onProgress,
  onScene,
  extraControls,
  speed
}: Props) {
  const [progress, setProgress] = useState(initialProgress);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const sections = lesson.sections ?? [];
  const totalSeconds = useMemo(() => computeLessonDuration(sections), [sections]);
  const activeStage = sections.length ? chapterAt(sections, progress) : -1;
  const currentSection = activeStage >= 0 ? sections[activeStage] : null;
  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;

  useEffect(() => {
    reportMotionMetrics({ tier: 3, drawCalls: 0, fps: 0 });
  }, []);

  useEffect(() => {
    const handle: SceneHandle = {
      seek: (p: number) => {
        const clamped = Math.max(0, Math.min(1, p));
        setProgress(clamped);
        progressRef.current?.(clamped);
      },
      play: () => setPlaying(true),
      pause: () => setPlaying(false)
    };
    onScene?.(handle);
    return () => onScene?.(null);
  }, [onScene]);

  useEffect(() => {
    if (!playing) return;
    const stepMs = reducedMotion ? 250 : 50; // lightweight pacing, zero WebGL
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      setProgress((prev) => {
        const next = Math.min(1, prev + ((stepMs / 1000) / Math.max(1, totalSeconds)) * rate);
        progressRef.current?.(next);
        if (next >= 1) setPlaying(false);
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [playing, rate, totalSeconds, reducedMotion]);

  const scene = lesson.simulation.scene;
  const colorA = lesson.factions.a.color;
  const colorB = lesson.factions.b.color;

  const selectedLabelObj = useMemo(
    () => (scene.labels ?? []).find((l) => l.text === activeLabel) ?? null,
    [scene.labels, activeLabel]
  );

  const jumpStage = (idx: number) => {
    if (!sections.length) return;
    const clamped = Math.max(0, Math.min(sections.length - 1, idx));
    const target = clamped === 0 ? 0 : sectionProgress(sections[clamped], clamped, sections.length);
    setProgress(target);
    progressRef.current?.(target);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="player-frame @container" id={`viewport-${prefix}-fallback-2d`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C59B47]/40 bg-[#0A2920] px-4 py-2 text-white">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span className="inline-block h-2 w-2 rounded-full bg-[#E6C77A]" aria-hidden="true" />
            <span>Lược đồ 2D Vector siêu nhẹ (Tier 3 · 0% GPU WebGL)</span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colorA }} />
              {lesson.factions.a.name}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colorB }} />
              {lesson.factions.b.name}
            </span>
            {badge}
          </div>
        </div>

        <div className="relative bg-[#F7F2E7]">
          <svg
            viewBox="0 0 800 500"
            className="block h-auto w-full select-none"
            role="img"
            aria-label={`Lược đồ 2D tương tác: ${lesson.title ?? 'Diễn biến lịch sử'}`}
          >
            <defs>
              <pattern id={`grid-${prefix}`} width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#CDBF9F" strokeOpacity="0.32" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="800" height="500" fill="#EFE5CD" />
            <rect width="800" height="500" fill={`url(#grid-${prefix})`} />
            <rect x="10" y="10" width="780" height="480" rx="8" fill="none" stroke="#C59B47" strokeWidth="2" />

            {/* Terrain features: rivers, roads, hills, forts, camps, villages */}
            {(scene.features ?? []).map((f, idx) => {
              if ((f.type === 'river' || f.type === 'road') && f.points && f.points.length >= 2) {
                const pts = f.points.map((p) => toSvg(p).join(',')).join(' ');
                return (
                  <polyline
                    key={`feat-${idx}`}
                    points={pts}
                    fill="none"
                    stroke={f.type === 'river' ? '#5E8A96' : '#8A6B49'}
                    strokeWidth={f.type === 'river' ? (f.size ?? 8) * 1.4 : 4}
                    strokeDasharray={f.type === 'road' ? '8 5' : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={f.type === 'river' ? 0.85 : 0.7}
                  />
                );
              }
              if (f.at) {
                const [cx, cy] = toSvg(f.at);
                const r = Math.min(26, Math.max(8, (f.size ?? 6) * 1.4));
                const fill =
                  f.type === 'hill'
                    ? '#899A73'
                    : f.type === 'forest'
                      ? '#4F6E51'
                      : f.type === 'fort' || f.type === 'camp'
                        ? f.faction === 'a'
                          ? colorA
                          : f.faction === 'b'
                            ? colorB
                            : '#7A5C3E'
                        : '#A89474';
                return (
                  <g key={`feat-${idx}`}>
                    {f.type === 'fort' || f.type === 'camp' ? (
                      <rect
                        x={cx - r / 2}
                        y={cy - r / 2}
                        width={r}
                        height={r}
                        rx="3"
                        fill={fill}
                        stroke="#F7F2E7"
                        strokeWidth="1.5"
                      />
                    ) : (
                      <circle cx={cx} cy={cy} r={r} fill={fill} opacity="0.45" />
                    )}
                  </g>
                );
              }
              return null;
            })}

            {/* Tactical routes & live unit position markers synced with timeline progress */}
            {(scene.routes ?? []).map((route, idx) => {
              const color = route.faction === 'a' ? colorA : colorB;
              const ptsSvg = route.points.map((p) => toSvg(p).join(',')).join(' ');
              const span = Math.max(0.01, route.to - route.from);
              const localT = Math.max(0, Math.min(1, (progress - route.from) / span));
              const unitPos = toSvg(samplePointAlongRoute(route.points, localT));
              const active = progress >= route.from;
              return (
                <g key={`route-${idx}`}>
                  <polyline
                    points={ptsSvg}
                    fill="none"
                    stroke={color}
                    strokeWidth="4"
                    strokeDasharray="10 6"
                    opacity={active ? 0.9 : 0.25}
                  />
                  {active && (
                    <g
                      style={{
                        transform: `translate3d(${unitPos[0]}px, ${unitPos[1]}px, 0)`,
                        transition: reducedMotion ? 'none' : 'transform 120ms linear'
                      }}
                    >
                      <circle r="9" fill={color} stroke="#FFFFFF" strokeWidth="2.5" />
                      <circle r="3" fill="#FFFFFF" />
                    </g>
                  )}
                </g>
              );
            })}

            {/* Interactive clickable tactical labels */}
            {(scene.labels ?? []).map((lbl, idx) => {
              const [lx, ly] = toSvg(lbl.at);
              const selected = activeLabel === lbl.text;
              return (
                <g
                  key={`lbl-${idx}`}
                  className="cursor-pointer"
                  onClick={() => setActiveLabel(selected ? null : lbl.text)}
                >
                  <circle
                    cx={lx}
                    cy={ly}
                    r={selected ? 7 : 5}
                    fill={selected ? '#0A2920' : '#9E2A22'}
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                  <text
                    x={lx}
                    y={ly - 10}
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="700"
                    fill="#1C1915"
                    stroke="#F7F2E7"
                    strokeWidth="3"
                    paintOrder="stroke"
                  >
                    {lbl.text}
                  </text>
                </g>
              );
            })}
          </svg>

          {selectedLabelObj && (
            <div className="absolute bottom-3 right-3 z-10 max-w-xs rounded-lg border border-[#C59B47] bg-[#0A2920]/95 p-3 text-xs text-white shadow-xl">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-[#E6C77A]">{selectedLabelObj.text}</p>
                <button
                  type="button"
                  className="text-white/80 hover:text-white"
                  aria-label="Đóng chú thích địa điểm"
                  onClick={() => setActiveLabel(null)}
                >
                  ×
                </button>
              </div>
              <p className="mt-1 leading-relaxed text-white/90">
                {selectedLabelObj.info || 'Điểm chiến lược trên lược đồ diễn biến bài học.'}
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-rule bg-card px-3 py-2.5">
          <div className="flex items-center gap-3">
            <input
              id={`timeline-slider-${prefix}`}
              className="player-slider"
              type="range"
              min={0}
              max={1000}
              step={1}
              value={Math.round(progress * 1000)}
              aria-label="Tiến trình diễn biến 2D"
              onChange={(e) => {
                const next = Number(e.target.value) / 1000;
                setProgress(next);
                progressRef.current?.(next);
              }}
            />
            <span id={`time-readout-${prefix}`} className="time-readout">
              {formatClock(progress, totalSeconds)}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                id={`btn-rewind-${prefix}`}
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label="Về đầu"
                onClick={() => {
                  setPlaying(false);
                  setProgress(0);
                  progressRef.current?.(0);
                }}
              >
                <Icon name="rewind" />
              </button>
              <button
                id={`btn-play-${prefix}`}
                type="button"
                className="btn btn-play-cinnabar btn-sm min-w-[9rem]"
                onClick={() => {
                  if (!playing && progress >= 1) setProgress(0);
                  setPlaying((p) => !p);
                }}
              >
                <Icon name={playing ? 'pause' : 'play'} />
                {playing ? 'Tạm dừng' : 'Phát lược đồ 2D'}
              </button>
              {sections.length > 1 && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={activeStage <= 0}
                    onClick={() => jumpStage(activeStage - 1)}
                  >
                    <Icon name="back" /> Trước
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={activeStage >= sections.length - 1}
                    onClick={() => jumpStage(activeStage + 1)}
                  >
                    Sau <Icon name="next" />
                  </button>
                </>
              )}
              {speed && (
                <select
                  className="field !min-h-9 !w-auto !py-1 t-sm"
                  aria-label="Tốc độ phát"
                  defaultValue="1"
                  onChange={(e) => setRate(Number(e.target.value))}
                >
                  {['1', '1.25', '1.5', '2'].map((v) => (
                    <option key={v} value={v}>
                      {v.replace('.', ',')}×
                    </option>
                  ))}
                </select>
              )}
            </div>
            {extraControls}
          </div>
        </div>
      </div>

      {currentSection && (
        <article className="rounded-xl border border-rule bg-card px-4 py-3">
          <p className="t-xs font-semibold uppercase tracking-wide text-[#0A2920]">
            {currentSection.timeLabel || `Giai đoạn ${activeStage + 1}`}
          </p>
          <h3 className="mt-0.5 font-heading t-lg font-bold text-ink">{currentSection.title}</h3>
          {currentSection.narration && (
            <p className="mt-1 t-sm leading-relaxed text-ink/90">{currentSection.narration}</p>
          )}
        </article>
      )}
    </div>
  );
}
