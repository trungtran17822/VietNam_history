/**
 * Visual-Novel / Documentary Narrator Bust Portrait for Full-Bleed Cinema POV.
 * - Renders bespoke painterly WebP bust portraits (`w-20 h-20` -> `w-32 h-32`) with mood transitions,
 *   subtle breathing animation, and a 3-bar voice waveform while speaking.
 * - Zero crude geometric cartoon faces, zero emoji.
 */
import { useEffect, useState } from 'react';
import { Feather } from 'lucide-react';
import type { PovMood, PovNarratorProfile } from '../lib/pov-script';

interface NarratorAvatarProps {
  narrator: PovNarratorProfile;
  mood: PovMood;
  speaking: boolean;
}

const MOOD_META: Record<PovMood, { ring: string; label: string }> = {
  worried: { ring: '#D9915B', label: 'Trăn trở' },
  determined: { ring: '#C8A96A', label: 'Quyết tâm' },
  passionate: { ring: '#DC654A', label: 'Hào hứng' },
  hopeful: { ring: '#7BC49B', label: 'Hy vọng' }
};

export function PovNarratorAvatar({ narrator, mood, speaking }: NarratorAvatarProps) {
  const accent = MOOD_META[mood];
  const base = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
  const rawPortrait = narrator.portraits?.[mood] ?? narrator.portraits?.determined;
  const portraitSrc = rawPortrait
    ? /^(?:https?:|data:|\/)/i.test(rawPortrait)
      ? rawPortrait
      : `${base}${rawPortrait.replace(/^\.\//, '')}`
    : null;

  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [portraitSrc]);

  return (
    <div
      className="pov-narrator-bust flex shrink-0 items-end gap-2.5 sm:gap-3"
      data-narrator-mood={mood}
      data-speaking={speaking ? 'true' : 'false'}
    >
      {/* Large Documentary Bust Portrait Frame */}
      <div className="relative shrink-0">
        {portraitSrc && !imgError ? (
          <div
            className={`relative h-16 w-16 overflow-hidden rounded-2xl border-2 bg-[#0E241D] shadow-2xl sm:h-24 sm:w-24 md:h-28 md:w-28 ${
              speaking ? 'pov-avatar-breathe' : ''
            }`}
            style={{ borderColor: accent.ring }}
          >
            <img
              key={portraitSrc}
              src={portraitSrc}
              alt={`${narrator.name} — ${accent.label}`}
              className="doc-subtitle-fade h-full w-full object-cover object-top"
              onError={() => setImgError(true)}
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A2920]/70 via-transparent to-transparent"
              aria-hidden="true"
            />
          </div>
        ) : (
          <div
            className={`flex h-14 w-14 items-center justify-center rounded-2xl border-2 bg-[#0A2920] text-[#E6C77A] shadow-xl sm:h-20 sm:w-20 ${
              speaking ? 'pov-avatar-breathe' : ''
            }`}
            style={{ borderColor: accent.ring }}
            aria-hidden="true"
          >
            <Feather className="h-7 w-7 sm:h-9 sm:w-9" strokeWidth={1.6} />
          </div>
        )}

        {/* 3-Bar Thin Gold Voice Waveform when speaking */}
        {speaking && (
          <span
            className="absolute -bottom-1 -right-1 flex h-5 items-end gap-0.5 rounded-full border border-[#C8A96A] bg-[#0A2920] px-1.5 py-1 shadow-md"
            aria-label="Nhân vật đang kể chuyện"
          >
            <span className="pov-wave-bar h-1.5 w-0.5 rounded-full bg-[#E6C77A]" />
            <span className="pov-wave-bar pov-wave-2 h-3 w-0.5 rounded-full bg-[#E6C77A]" />
            <span className="pov-wave-bar pov-wave-3 h-2 w-0.5 rounded-full bg-[#E6C77A]" />
          </span>
        )}
      </div>

      {/* Compact Nameplate & Mood Badge (stacked cleanly on mobile) */}
      <div className="hidden pb-1 sm:block">
        <div className="flex items-center gap-1.5">
          <span className="font-heading text-sm font-bold text-[#F7F3EA] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            {narrator.name}
          </span>
          <span
            className="rounded px-1.5 py-0.5 font-body text-[10px] font-bold uppercase tracking-wide text-white"
            style={{ backgroundColor: '#0A2920', border: `1px solid ${accent.ring}` }}
          >
            {accent.label}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] font-medium text-[#E8DEC9] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
          {narrator.role}
        </p>
      </div>
    </div>
  );
}
