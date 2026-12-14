/**
 * Expressive First-Person Narrator Avatar & Context-Matched Scene Backdrops (Pure SVG + CSS).
 * - Zero `<canvas>`, zero `backdrop-blur`, zero emojis.
 * - 4 emotional states (`worried`, `determined`, `passionate`, `hopeful`) with subtle breathing,
 *   blinking, and speaking voice waveform when narration is active.
 */
import type { PovMood, PovNarratorProfile, PovVisualTheme } from '../lib/pov-script';

interface NarratorAvatarProps {
  narrator: PovNarratorProfile;
  mood: PovMood;
  speaking: boolean;
}

const MOOD_ACCENT: Record<PovMood, { ring: string; label: string }> = {
  worried: { ring: '#D48A5C', label: 'Trăn trở' },
  determined: { ring: '#C8A96A', label: 'Kiên định' },
  passionate: { ring: '#D95D48', label: 'Sục sôi' },
  hopeful: { ring: '#7BC49B', label: 'Kỳ vọng' }
};

export function PovNarratorAvatar({ narrator, mood, speaking }: NarratorAvatarProps) {
  const accent = MOOD_ACCENT[mood];

  // Eyebrow & mouth SVG paths per mood
  const browLeft =
    mood === 'worried'
      ? 'M23 26 Q27 23 31 25'
      : mood === 'passionate'
        ? 'M23 24 L31 27'
        : mood === 'hopeful'
          ? 'M23 24 Q27 22 31 24'
          : 'M23 25 L31 25';
  const browRight =
    mood === 'worried'
      ? 'M37 25 Q41 23 45 26'
      : mood === 'passionate'
        ? 'M45 24 L37 27'
        : mood === 'hopeful'
          ? 'M37 24 Q41 22 45 24'
          : 'M37 25 L45 25';
  const mouthPath = speaking
    ? 'M29 41 Q34 46 39 41 Q34 43 29 41'
    : mood === 'worried'
      ? 'M29 43 Q34 40 39 43'
      : mood === 'hopeful'
        ? 'M28 40 Q34 45 40 40'
        : mood === 'passionate'
          ? 'M29 42 Q34 44 39 41'
          : 'M30 42 L38 42';

  return (
    <div
      className="pov-narrator-badge flex max-w-[260px] items-center gap-2.5 rounded-xl border border-[#C8A96A]/75 bg-[#0C0E12]/90 px-2.5 py-2 text-white shadow-lg"
      data-narrator-mood={mood}
      data-speaking={speaking ? 'true' : 'false'}
    >
      {/* Animated Vector Character Portrait */}
      <div className="relative h-12 w-12 shrink-0">
        <svg
          viewBox="0 0 68 68"
          className={`h-12 w-12 rounded-full border-2 bg-[#163128] ${speaking ? 'pov-avatar-breathe' : ''}`}
          style={{ borderColor: accent.ring }}
          aria-hidden="true"
        >
          {/* Coat & collar */}
          <path d="M12 66 C14 52, 22 48, 34 48 C46 48, 54 52, 56 66 Z" fill="#1E3F33" />
          <path d="M27 49 L34 57 L41 49" fill="none" stroke="#C8A96A" strokeWidth="1.8" />
          {/* Neck & head */}
          <rect x="30" y="42" width="8" height="8" rx="3" fill="#E3B994" />
          <ellipse cx="34" cy="32" rx="13" ry="15" fill="#EAC4A0" />
          {/* Period cap & hair */}
          <path d="M20 27 C21 15, 47 15, 48 27 C43 22, 25 22, 20 27 Z" fill="#2A241E" />
          <path d="M19 23 C25 14, 43 14, 49 23 L46 25 C40 21, 28 21, 22 25 Z" fill="#3B3228" />
          {/* Eyebrows */}
          <path d={browLeft} fill="none" stroke="#2A241E" strokeWidth="1.7" strokeLinecap="round" />
          <path d={browRight} fill="none" stroke="#2A241E" strokeWidth="1.7" strokeLinecap="round" />
          {/* Eyes with subtle blink class */}
          <g className="pov-avatar-eyes">
            <circle cx="27.5" cy="31" r="1.9" fill="#1D1A17" />
            <circle cx="40.5" cy="31" r="1.9" fill="#1D1A17" />
          </g>
          {/* Nose & Mouth */}
          <path d="M34 32 L33 36 L35 36.5" fill="none" stroke="#B78962" strokeWidth="1.3" strokeLinecap="round" />
          <path
            d={mouthPath}
            fill={speaking ? '#7A2E25' : 'none'}
            stroke="#593228"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        {/* Live Voice Waveform Bars */}
        {speaking && (
          <span
            className="absolute -bottom-0.5 -right-0.5 flex h-4 items-end gap-0.5 rounded-full border border-[#C8A96A] bg-[#0A2920] px-1.5 py-0.5"
            aria-label="Đang kể chuyện"
          >
            <span className="pov-wave-bar h-1.5 w-0.5 rounded-full bg-[#E6C77A]" />
            <span className="pov-wave-bar pov-wave-2 h-2.5 w-0.5 rounded-full bg-[#E6C77A]" />
            <span className="pov-wave-bar pov-wave-3 h-2 w-0.5 rounded-full bg-[#E6C77A]" />
          </span>
        )}
      </div>

      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <p className="truncate font-serif text-xs font-bold text-[#E6C77A]">{narrator.name}</p>
          <span
            className="rounded px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-white/90"
            style={{ backgroundColor: `${accent.ring}33`, border: `1px solid ${accent.ring}66` }}
          >
            {accent.label}
          </span>
        </div>
        <p className="truncate text-[11px] leading-tight text-white/85">{narrator.role}</p>
        <p className="truncate font-mono text-[10px] text-white/60">{narrator.era}</p>
      </div>
    </div>
  );
}

/**
 * Context-Matched Era Scene Backdrop (pure SVG, zero `<canvas>`).
 * Used as the cinematic layer when a scene's dedicated step image is not on disk,
 * guaranteeing e.g. NEP 1921 displays a warm golden trade/market scene rather than a military parade.
 */
export function PovSceneBackdrop({ theme }: { theme: PovVisualTheme }) {
  if (theme === 'nep_market') {
    return (
      <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id="nep-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2B2118" />
            <stop offset="52%" stopColor="#6E4A24" />
            <stop offset="100%" stopColor="#C89446" />
          </linearGradient>
        </defs>
        <rect width="1280" height="720" fill="url(#nep-sky)" />
        <circle cx="960" cy="210" r="110" fill="#F2CA7B" fillOpacity="0.28" />
        {/* Warm market stalls & golden wheat silhouettes */}
        <path d="M0 540 L1280 540 L1280 720 L0 720 Z" fill="#1F1710" />
        <path d="M120 540 L120 380 L420 380 L420 540 Z" fill="#3B2918" />
        <path d="M100 385 L270 315 L440 385 Z" fill="#8C5320" />
        <path d="M520 540 L520 395 L860 395 L860 540 Z" fill="#2E2013" />
        <path d="M500 400 L690 330 L880 400 Z" fill="#A66526" />
        <g stroke="#E6C77A" strokeOpacity="0.45" strokeWidth="3" fill="none">
          <path d="M980 540 Q1000 450 1030 390" />
          <path d="M1020 540 Q1050 455 1085 405" />
          <path d="M1060 540 Q1090 465 1120 420" />
        </g>
        <text x="80" y="130" fill="#F7E6C4" fillOpacity="0.14" fontSize="92" fontWeight="800" fontFamily="serif">
          NEP · 1921
        </text>
      </svg>
    );
  }

  if (theme === 'industrial_boom') {
    return (
      <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id="ind-sky" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0E2026" />
            <stop offset="55%" stopColor="#1D4148" />
            <stop offset="100%" stopColor="#3B5B53" />
          </linearGradient>
        </defs>
        <rect width="1280" height="720" fill="url(#ind-sky)" />
        {/* Hydroelectric dam arches (Dnieper) + steel factory skyline */}
        <path d="M0 470 Q640 410 1280 470 L1280 720 L0 720 Z" fill="#13252A" />
        {[120, 260, 400, 540, 680, 820, 960, 1100].map((x) => (
          <path key={x} d={`M${x} 590 L${x} 480 Q${x + 50} 445 ${x + 100} 480 L${x + 100} 590 Z`} fill="#274E56" stroke="#C8A96A" strokeOpacity="0.35" strokeWidth="2" />
        ))}
        {/* Industrial chimneys & transmission pylons */}
        <rect x="180" y="250" width="38" height="210" fill="#0B181C" />
        <rect x="240" y="290" width="30" height="170" fill="#0B181C" />
        <path d="M920 455 L960 220 L1000 455 M935 320 L985 320 M928 380 L992 380" stroke="#E6C77A" strokeOpacity="0.55" strokeWidth="3" fill="none" />
        <path d="M0 605 Q320 580 640 605 T1280 605 L1280 720 L0 720 Z" fill="#1F4A56" fillOpacity="0.7" />
      </svg>
    );
  }

  if (theme === 'union_founding') {
    return (
      <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <defs>
          <radialGradient id="union-glow" cx="50%" cy="38%" r="65%">
            <stop offset="0%" stopColor="#7C261F" />
            <stop offset="55%" stopColor="#3B1615" />
            <stop offset="100%" stopColor="#140D0E" />
          </radialGradient>
        </defs>
        <rect width="1280" height="720" fill="url(#union-glow)" />
        {/* Classical hall columns & radiant emblem lines */}
        {[140, 290, 990, 1140].map((x) => (
          <rect key={x} x={x} y="120" width="44" height="520" fill="#231011" stroke="#C8A96A" strokeOpacity="0.3" />
        ))}
        <circle cx="640" cy="290" r="140" fill="none" stroke="#E6C77A" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="6 6" />
        <circle cx="640" cy="290" r="95" fill="none" stroke="#E6C77A" strokeOpacity="0.5" strokeWidth="2" />
        <path d="M0 560 L1280 560 L1280 720 L0 720 Z" fill="#180C0D" />
      </svg>
    );
  }

  if (theme === 'great_patriotic_war') {
    return (
      <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id="war-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#090D14" />
            <stop offset="60%" stopColor="#1A222E" />
            <stop offset="100%" stopColor="#351C1A" />
          </linearGradient>
        </defs>
        <rect width="1280" height="720" fill="url(#war-sky)" />
        {/* Searchlights across night sky */}
        <polygon points="220,620 520,0 640,0" fill="#DCE8F2" fillOpacity="0.1" />
        <polygon points="1040,620 660,0 780,0" fill="#DCE8F2" fillOpacity="0.09" />
        <path d="M0 520 L180 480 L310 510 L510 465 L720 505 L960 460 L1280 515 L1280 720 L0 720 Z" fill="#0F131A" />
      </svg>
    );
  }

  if (theme === 'victory_dawn') {
    return (
      <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id="dawn-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0F2D24" />
            <stop offset="50%" stopColor="#2E5743" />
            <stop offset="100%" stopColor="#D6A95C" />
          </linearGradient>
        </defs>
        <rect width="1280" height="720" fill="url(#dawn-sky)" />
        <circle cx="640" cy="460" r="170" fill="#F6D88C" fillOpacity="0.34" />
        <path d="M0 510 Q320 470 640 495 T1280 505 L1280 720 L0 720 Z" fill="#0A2920" />
      </svg>
    );
  }

  // winter_siege / ration_card / documentary_archive
  return (
    <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id="winter-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0C1720" />
          <stop offset="55%" stopColor="#1B303C" />
          <stop offset="100%" stopColor="#3B4D54" />
        </linearGradient>
      </defs>
      <rect width="1280" height="720" fill="url(#winter-sky)" />
      {/* Winter silhouette domes & chimneys */}
      <path d="M0 530 L160 530 L160 410 L210 365 L260 410 L260 530 L480 530 L480 430 L560 430 L560 530 L880 530 L880 390 L940 340 L1000 390 L1000 530 L1280 530 L1280 720 L0 720 Z" fill="#0E1A22" />
      <circle cx="210" cy="445" r="5" fill="#E6C77A" fillOpacity="0.7" />
      <circle cx="940" cy="440" r="5" fill="#E6C77A" fillOpacity="0.7" />
    </svg>
  );
}
