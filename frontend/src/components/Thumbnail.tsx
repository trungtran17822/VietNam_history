// Museum-grade 16:9 lesson cover artwork with shimmer loading skeleton, GPU hover zoom,
// era/lesson badge, thin SVG mode label (Sa bàn 3D / Storytime POV), and unique per-lesson SVG fallback.
import { useEffect, useMemo, useState } from 'react';
import {
  buildUniqueFallbackSvgDataUri,
  getLessonBadgeCode,
  getLessonCoverUrl,
  getLessonModeKind,
  type LessonCoverInput
} from '../lib/illustration';
import { Icon } from './ui';

type ThumbnailProps = {
  lesson: LessonCoverInput;
  className?: string;
  showOverlays?: boolean;
  showModeBadge?: boolean;
  priority?: boolean;
};

export function Thumbnail({
  lesson,
  className = '',
  showOverlays = true,
  showModeBadge = true,
  priority = false
}: ThumbnailProps) {
  const primarySrc = useMemo(() => getLessonCoverUrl(lesson), [lesson]);
  const uniqueFallback = useMemo(() => buildUniqueFallbackSvgDataUri(lesson), [lesson]);
  const [src, setSrc] = useState<string>(primarySrc ?? uniqueFallback);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setSrc(primarySrc ?? uniqueFallback);
    setLoaded(false);
  }, [primarySrc, uniqueFallback]);

  const badgeCode = getLessonBadgeCode(lesson);
  const modeKind = getLessonModeKind(lesson);
  const eraText = lesson.era?.trim();
  const topLeftLabel = eraText ? `${badgeCode} • ${eraText}` : badgeCode;

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-[#0A2920] ${className}`}
      aria-hidden="true"
    >
      {/* Shimmer skeleton while cover WebP decodes (zero layout shift) */}
      {!loaded && (
        <div className="cover-skeleton pointer-events-none absolute inset-0 z-0" />
      )}

      <img
        src={src}
        alt=""
        width={960}
        height={540}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (src !== uniqueFallback) {
            setSrc(uniqueFallback);
          } else {
            setLoaded(true);
          }
        }}
        className={`block h-full w-full object-cover will-change-transform transition-[transform,opacity] duration-500 ease-out group-hover:scale-[1.04] ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {showOverlays && (
        <>
          {/* WCAG AA bottom gradient & museum bronze hairline frame */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A2920]/90 via-[#0A2920]/25 to-transparent" />
          <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-[#C8A96A]/40" />

          {/* Top-left monospace lesson & era badge */}
          <span
            className="pointer-events-none absolute left-2.5 top-2.5 z-10 inline-flex max-w-[62%] items-center truncate rounded border border-[#C8A96A]/75 bg-[#0A2920]/90 px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-[#F7F3EA] shadow-sm tabular-nums"
          >
            {topLeftLabel}
          </span>

          {/* Top-right experience mode badge (thin SVG icon, zero emoji) */}
          {showModeBadge && (
            <span
              className={`pointer-events-none absolute right-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold tracking-wide shadow-sm ${
                modeKind === 'diorama_3d'
                  ? 'border-[#C8A96A]/85 bg-[#C8A96A]/92 text-[#0A2920]'
                  : 'border-[#F7F3EA]/30 bg-[#0C0E12]/82 text-[#F7F3EA]'
              }`}
            >
              <Icon name={modeKind === 'diorama_3d' ? 'cube' : 'film'} className="h-3.5 w-3.5 flex-none" />
              <span>{modeKind === 'diorama_3d' ? 'Sa bàn 3D' : 'Storytime POV'}</span>
            </span>
          )}
        </>
      )}
    </div>
  );
}
