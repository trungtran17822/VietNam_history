// Centralized lesson cover artwork resolver, curriculum chapter grouping,
// experience-mode classifier (Sa bàn 3D vs Storytime POV), and unique per-lesson SVG fallback.
import { isTimelineMode, type Lesson } from './lesson-schema';

export type LessonModeKind = 'diorama_3d' | 'storytime_pov';

export type LessonCoverInput = Partial<
  Pick<Lesson, 'id' | 'title' | 'era' | 'explorationMode' | 'simulation' | 'factions'>
> & {
  coverImage?: string;
  fallback2D?: { coverImage?: string };
};

export type ChapterMeta = {
  id: string;
  shortLabel: string;
  label: string;
  order: number;
};

export const CURRICULUM_CHAPTERS: ChapterMeta[] = [
  { id: 'c1', shortLabel: 'Chương 1', label: 'Thế giới 1918–1945', order: 1 },
  { id: 'c2', shortLabel: 'Chương 2', label: 'Việt Nam 1918–1945', order: 2 },
  { id: 'c3', shortLabel: 'Chương 3', label: 'Thế giới 1945–1991', order: 3 },
  { id: 'c4', shortLabel: 'Chương 4', label: 'Việt Nam 1945–1991', order: 4 },
  { id: 'c5', shortLabel: 'Chương 5', label: 'Thế giới & Việt Nam từ 1991', order: 5 },
  { id: 'heritage', shortLabel: 'Chuyên đề & Di sản', label: 'Chủ đề chung & Chiến dịch lịch sử', order: 6 }
];

/** Canonical lesson cover filename map (all compiled lessons resolve to unique local WebP covers). */
const COVER_PATH_BY_ID: Record<string, string> = {
  'bai-1-lien-xo': 'lessons/bai-1-lien-xo.webp',
  'bai-2-chau-au-my': 'lessons/bai-2-chau-au-my.webp',
  'bai-3-chau-a': 'lessons/bai-3-chau-a.webp',
  'bai-4-chien-tranh-the-gioi-2': 'lessons/bai-4-chien-tranh-the-gioi-2.webp',
  'bai-5-phong-trao-1918-1930': 'lessons/bai-5-phong-trao-1918-1930.webp',
  'bai-6-nguyen-ai-quoc-thanh-lap-dang': 'lessons/bai-6-nguyen-ai-quoc-thanh-lap-dang.webp',
  'bai-7-phong-trao-1930-1939': 'lessons/bai-7-phong-trao-1930-1939.webp',
  'bai-8-cach-mang-thang-tam-1945': 'lessons/bai-8-cach-mang-thang-tam-1945.webp',
  'bai-9-chien-tranh-lanh': 'lessons/bai-9-chien-tranh-lanh.webp',
  'bai-10-lien-xo-dong-au-1945-1991': 'lessons/bai-10-lien-xo-dong-au-1945-1991.webp',
  'bai-11-my-tay-au-1945-1991': 'lessons/bai-11-my-tay-au-1945-1991.webp',
  'bai-12-my-la-tinh-1945-1991': 'lessons/bai-12-my-la-tinh-1945-1991.webp',
  'bai-13-chau-a-1945-1991': 'lessons/bai-13-chau-a-1945-1991.webp',
  'bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946': 'lessons/bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946.webp',
  'bai-15-khang-chien-chong-phap-1946-1950': 'lessons/bai-15-khang-chien-chong-phap-1946-1950.webp',
  'bai-16-khang-chien-chong-phap-1951-1954': 'lessons/bai-16-khang-chien-chong-phap-1951-1954.webp',
  'bai-17-viet-nam-1954-1965': 'lessons/bai-17-viet-nam-1954-1965.webp',
  'bai-18-viet-nam-1965-1975': 'lessons/bai-18-viet-nam-1965-1975.webp',
  'bai-19-viet-nam-1976-1991': 'lessons/bai-19-viet-nam-1976-1991.webp',
  'bai-20-trat-tu-the-gioi-moi-1991-nay': 'lessons/bai-20-trat-tu-the-gioi-moi-1991-nay.webp',
  'bai-21-nga-my-1991-nay': 'lessons/bai-21-nga-my-1991-nay.webp',
  'bai-22-chau-a-1991-nay': 'lessons/bai-22-chau-a-1991-nay.webp',
  'bai-23-cong-cuoc-doi-moi-1991-nay': 'lessons/bai-23-cong-cuoc-doi-moi-1991-nay.webp',
  'bai-24-cach-mang-khkt-toan-cau-hoa': 'lessons/bai-24-cach-mang-khkt-toan-cau-hoa.webp',
  'chu-de-3-chu-quyen-bien-dong': 'lessons/chu-de-3-chu-quyen-bien-dong.webp',
  'chi-lang-xuong-giang-1427': 'lessons/chi-lang-xuong-giang-1427.webp',
  'chien-dich-ho-chi-minh-1975': 'lessons/chien-dich-ho-chi-minh-1975.webp',
  'dien-bien-phu-1954': 'lessons/dien-bien-phu-1954.webp',
  'khang-chien-mong-nguyen-vuon-khong': 'lessons/khang-chien-mong-nguyen-vuon-khong.webp',
  'ngoc-hoi-ha-hoi-1789': 'lessons/ngoc-hoi-ha-hoi-1789.webp',
  'rach-gam-xoai-mut-1785': 'lessons/rach-gam-xoai-mut-1785.webp'
};

type EraVisualTheme = {
  bgStart: string;
  bgEnd: string;
  accent: string;
  motif: 'sun-drum' | 'compass' | 'orbit' | 'bridge' | 'mountain' | 'waves' | 'globe' | 'star-arch';
};

const PALETTE_POOL: EraVisualTheme[] = [
  { bgStart: '#0A2920', bgEnd: '#194737', accent: '#C8A96A', motif: 'sun-drum' },
  { bgStart: '#122620', bgEnd: '#2A4035', accent: '#D8B774', motif: 'compass' },
  { bgStart: '#181E2C', bgEnd: '#0E2924', accent: '#C8A96A', motif: 'orbit' },
  { bgStart: '#231D17', bgEnd: '#0F2E24', accent: '#DFBE7E', motif: 'bridge' },
  { bgStart: '#1D291C', bgEnd: '#0A241C', accent: '#C59B47', motif: 'mountain' },
  { bgStart: '#0C242E', bgEnd: '#0A2920', accent: '#E0C07D', motif: 'waves' },
  { bgStart: '#1E1B24', bgEnd: '#133027', accent: '#D2B16C', motif: 'globe' },
  { bgStart: '#291716', bgEnd: '#0D2A21', accent: '#CFA963', motif: 'star-arch' }
];

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeAssetUrl(rawPath: string): string {
  if (/^(?:https?:|data:|blob:|\/)/i.test(rawPath)) return rawPath;
  const base = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
  const cleaned = rawPath.replace(/^\.\//, '').replace(/^\/+/, '');
  return `${base}${cleaned}`;
}

/**
 * Resolve the primary cover artwork URL for a lesson.
 * Prioritizes explicit non-default `coverImage`, then canonical per-lesson local `.webp`.
 * Returns `null` when a custom teacher lesson has no dedicated file so the caller renders
 * its unique procedural museum SVG cover instead of a shared duplicate placeholder.
 */
export function getLessonCoverUrl(lesson: LessonCoverInput): string | null {
  const explicit = lesson.coverImage || lesson.fallback2D?.coverImage;
  if (explicit && !explicit.includes('default-heritage')) {
    return normalizeAssetUrl(explicit);
  }
  if (lesson.id && COVER_PATH_BY_ID[lesson.id]) {
    return normalizeAssetUrl(COVER_PATH_BY_ID[lesson.id]);
  }
  if (lesson.id && /^[a-z0-9-]+$/.test(lesson.id)) {
    return normalizeAssetUrl(`lessons/${lesson.id}.webp`);
  }
  return null;
}

/** Classify whether a lesson runs an interactive 3D Diorama or Storytime POV / Timeline experience. */
export function getLessonModeKind(lesson: LessonCoverInput): LessonModeKind {
  if (lesson.id === 'bai-4-chien-tranh-the-gioi-2') return 'diorama_3d';
  if (!isTimelineMode(lesson) && lesson.simulation && lesson.factions) return 'diorama_3d';
  return 'storytime_pov';
}

/** Short badge code for cards and breadcrumbs (e.g. "Bài 08", "Chủ đề 3", "Chiến dịch"). */
export function getLessonBadgeCode(lesson: Pick<LessonCoverInput, 'id' | 'title'>): string {
  const id = lesson.id ?? '';
  const baiMatch = /^bai-(\d+)-/.exec(id);
  if (baiMatch) return `Bài ${String(Number(baiMatch[1])).padStart(2, '0')}`;
  const cdMatch = /^chu-de-(\d+)-/.exec(id);
  if (cdMatch) return `Chủ đề ${cdMatch[1]}`;
  if (/^(?:chi-lang|chien-dich|dien-bien|khang-chien|ngoc-hoi|rach-gam)/.test(id)) return 'Di sản 3D';
  return 'Chuyên đề';
}

/** Map a lesson into its Grade-9 curriculum chapter for filtering and breadcrumbs. */
export function getLessonChapter(lesson: Pick<LessonCoverInput, 'id'>): ChapterMeta {
  const id = lesson.id ?? '';
  const baiMatch = /^bai-(\d+)-/.exec(id);
  if (baiMatch) {
    const num = Number(baiMatch[1]);
    if (num <= 4) return CURRICULUM_CHAPTERS[0];
    if (num <= 8) return CURRICULUM_CHAPTERS[1];
    if (num <= 13) return CURRICULUM_CHAPTERS[2];
    if (num <= 19) return CURRICULUM_CHAPTERS[3];
    return CURRICULUM_CHAPTERS[4];
  }
  return CURRICULUM_CHAPTERS[5];
}

function renderMotifPaths(motif: EraVisualTheme['motif'], accent: string, seed: number): string {
  const cx = 690 + (seed % 70) - 35;
  const cy = 220 + ((seed >> 4) % 50) - 25;
  switch (motif) {
    case 'sun-drum':
      return `<g stroke="${accent}" fill="none" opacity="0.28">
        <circle cx="${cx}" cy="${cy}" r="140" stroke-width="1.5" stroke-dasharray="6 8"/>
        <circle cx="${cx}" cy="${cy}" r="96" stroke-width="1.2"/>
        <circle cx="${cx}" cy="${cy}" r="42" stroke-width="1.8"/>
        <path d="M${cx - 120} ${cy} L${cx + 120} ${cy} M${cx} ${cy - 120} L${cx} ${cy + 120}" stroke-width="1"/>
      </g>`;
    case 'compass':
      return `<g stroke="${accent}" fill="none" opacity="0.3">
        <circle cx="${cx}" cy="${cy}" r="128" stroke-width="1.6"/>
        <polygon points="${cx},${cy - 108} ${cx + 22},${cy - 22} ${cx + 108},${cy} ${cx + 22},${cy + 22} ${cx},${cy + 108} ${cx - 22},${cy + 22} ${cx - 108},${cy} ${cx - 22},${cy - 22}" stroke-width="1.4" fill="${accent}" fill-opacity="0.08"/>
      </g>`;
    case 'orbit':
      return `<g stroke="${accent}" fill="none" opacity="0.3">
        <ellipse cx="${cx}" cy="${cy}" rx="170" ry="62" transform="rotate(-18 ${cx} ${cy})" stroke-width="1.5"/>
        <ellipse cx="${cx}" cy="${cy}" rx="150" ry="50" transform="rotate(24 ${cx} ${cy})" stroke-width="1.1" stroke-dasharray="5 6"/>
        <circle cx="${cx}" cy="${cy}" r="26" fill="${accent}" fill-opacity="0.16" stroke-width="1.6"/>
      </g>`;
    case 'bridge':
      return `<g stroke="${accent}" fill="none" opacity="0.28">
        <path d="M440 360 Q580 180 720 360 Q820 220 940 360" stroke-width="2"/>
        <line x1="420" y1="360" x2="960" y2="360" stroke-width="2"/>
        <line x1="580" y1="185" x2="580" y2="360" stroke-width="1.4"/>
        <line x1="820" y1="225" x2="820" y2="360" stroke-width="1.4"/>
      </g>`;
    case 'mountain':
      return `<g stroke="${accent}" fill="${accent}" fill-opacity="0.08" opacity="0.3">
        <polygon points="460,420 620,165 780,420" stroke-width="1.6"/>
        <polygon points="640,420 790,210 940,420" stroke-width="1.4"/>
      </g>`;
    case 'waves':
      return `<g stroke="${accent}" fill="none" opacity="0.3">
        <path d="M420 310 Q500 270 580 310 T740 310 T900 310" stroke-width="2"/>
        <path d="M440 352 Q520 312 600 352 T760 352 T920 352" stroke-width="1.6"/>
        <rect x="${cx - 12}" y="${cy - 85}" width="24" height="115" rx="4" stroke-width="1.6"/>
        <circle cx="${cx}" cy="${cy - 98}" r="16" stroke-width="1.5"/>
      </g>`;
    case 'globe':
      return `<g stroke="${accent}" fill="none" opacity="0.28">
        <circle cx="${cx}" cy="${cy}" r="126" stroke-width="1.6"/>
        <ellipse cx="${cx}" cy="${cy}" rx="64" ry="126" stroke-width="1.2"/>
        <line x1="${cx - 126}" y1="${cy}" x2="${cx + 126}" y2="${cy}" stroke-width="1.2"/>
        <line x1="${cx - 110}" y1="${cy - 54}" x2="${cx + 110}" y2="${cy - 54}" stroke-width="1"/>
        <line x1="${cx - 110}" y1="${cy + 54}" x2="${cx + 110}" y2="${cy + 54}" stroke-width="1"/>
      </g>`;
    default:
      return `<g stroke="${accent}" fill="none" opacity="0.3">
        <path d="M${cx - 120} 410 L${cx - 120} 230 A120 120 0 0 1 ${cx + 120} 230 L${cx + 120} 410" stroke-width="1.8"/>
        <path d="M${cx - 82} 410 L${cx - 82} 245 A82 82 0 0 1 ${cx + 82} 245 L${cx + 82} 410" stroke-width="1.2" stroke-dasharray="4 5"/>
      </g>`;
  }
}

/**
 * Deterministic, per-lesson unique SVG museum cover fallback (16:9).
 * Guarantees zero duplicate fallbacks even if an offline asset or custom lesson fails to load.
 */
export function buildUniqueFallbackSvgDataUri(lesson: LessonCoverInput): string {
  const key = `${lesson.id ?? 'custom'}:${lesson.title ?? ''}:${lesson.era ?? ''}`;
  const hash = stableHash(key);
  const theme = PALETTE_POOL[hash % PALETTE_POOL.length];
  const angle = 115 + (hash % 45);
  const badge = escapeXml(getLessonBadgeCode(lesson));
  const era = escapeXml(lesson.era || 'Lịch sử 9');
  const rawTitle = (lesson.title || 'Bài học Lịch sử').trim();
  const titleLine = escapeXml(rawTitle.length > 54 ? `${rawTitle.slice(0, 51)}…` : rawTitle);
  const motif = renderMotifPaths(theme.motif, theme.accent, hash);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" width="960" height="540">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%" gradientTransform="rotate(${angle} 0.5 0.5)">
      <stop offset="0%" stop-color="${theme.bgStart}"/>
      <stop offset="100%" stop-color="${theme.bgEnd}"/>
    </linearGradient>
    <radialGradient id="glow" cx="72%" cy="32%" r="62%">
      <stop offset="0%" stop-color="${theme.accent}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${theme.bgStart}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="960" height="540" fill="url(#g)"/>
  <rect width="960" height="540" fill="url(#glow)"/>
  <rect x="20" y="20" width="920" height="500" rx="8" fill="none" stroke="${theme.accent}" stroke-opacity="0.4" stroke-width="1.5"/>
  ${motif}
  <text x="54" y="96" fill="${theme.accent}" font-family="'Be Vietnam Pro', system-ui, sans-serif" font-size="22" font-weight="600" letter-spacing="2">${badge} • ${era}</text>
  <line x1="54" y1="118" x2="210" y2="118" stroke="${theme.accent}" stroke-opacity="0.65" stroke-width="2"/>
  <text x="54" y="458" fill="#F7F3EA" font-family="'Lora', Georgia, serif" font-size="30" font-weight="700">${titleLine}</text>
</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
