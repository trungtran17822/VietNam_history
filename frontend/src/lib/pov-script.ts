/**
 * First-Person POV Script Resolver (v3.0 — 40-Minute Full-Bleed Cinema POV & 3D Hybrid Companion).
 * - Supports 2 pacing modes:
 *     * `quick`: concise 40–55 word first-person narration synced 1:1 with `timelineSteps(lesson)`.
 *     * `class40m`: full 15–18 scene curriculum (5–6 Chapters × 3 Beats: Cause → Events → Consequence),
 *       140–210 word first-person narration, interactive hotspots, and `chapterCheckpoint` discussion stops.
 * - Uses real illustrated 16:9 `.webp` scenes / lesson cover artwork (ZERO crude geometric blocks).
 */
import type { ChapterCheckpoint, ClassPacingSummary } from '@schemas/index';
import type { Lesson } from './lesson-schema';
import { chapterAt, stepProgress, timelineSteps } from './timeline';

export type PovMood = 'worried' | 'determined' | 'passionate' | 'hopeful';
export type PovMotion = 'zoom_in_slow' | 'pan_right_slow' | 'zoom_out_slow' | 'pan_left_slow';
export type PovBeatType = 'cause' | 'events' | 'consequence';
export type PovPacingMode = 'quick' | 'class40m';

export type PovVisualTheme =
  | 'winter_siege'
  | 'ration_card'
  | 'nep_market'
  | 'union_founding'
  | 'industrial_boom'
  | 'great_patriotic_war'
  | 'victory_dawn'
  | 'documentary_archive';

export interface PovLoreChip {
  label: string;
  detail: string;
  pageRef: string;
  x?: number;
  y?: number;
}

export interface PovSceneData {
  year: string;
  chapterIndex?: number;
  chapterTitle?: string;
  beatType?: PovBeatType;
  phaseLabel?: string;
  title: string;
  firstPersonLine: string;
  narration?: string;
  quickSummaryNarration?: string;
  mood: PovMood;
  motion: PovMotion;
  visualTheme: PovVisualTheme;
  imageUrl?: string;
  infographic?: {
    eyebrow: string;
    metric: string;
    subtext?: string;
  };
  loreChips: PovLoreChip[];
  chapterCheckpoint?: ChapterCheckpoint;
  linked3DPhaseIndex?: number;
  textbookSource?: string;
  durationSec?: number;
}

export interface PovNarratorProfile {
  name: string;
  role: string;
  era: string;
  location: string;
  portraits?: Partial<Record<PovMood, string>>;
}

export interface LessonPovConfig {
  videoUrl?: string;
  filmTitle?: string;
  lessonDurationTargetMin?: number;
  classPacingSummary?: ClassPacingSummary;
  narrator: PovNarratorProfile;
  scenes: PovSceneData[];
  scenes40m?: PovSceneData[];
}

export interface ResolvedPovLesson {
  videoUrl?: string;
  filmTitle: string;
  lessonDurationTargetMin: number;
  classPacingSummary: ClassPacingSummary;
  narrator: PovNarratorProfile;
  scenes: PovSceneData[];
  has40mCurriculum: boolean;
}

const MOTIONS: readonly PovMotion[] = [
  'zoom_in_slow',
  'pan_right_slow',
  'zoom_out_slow',
  'pan_left_slow'
];

function inferMoodFromText(text: string): PovMood {
  const t = text.toLowerCase();
  if (/chiến tranh|khủng hoảng|nạn đói|xâm lược|nội chiến|thiệt hại|hạn chế|chia cắt/.test(t)) {
    return 'worried';
  }
  if (/thắng lợi|độc lập|hoà bình|hòa bình|khai sinh|phục hồi|đổi mới|thành tựu|hội nhập/.test(t)) {
    return 'hopeful';
  }
  if (/tổng khởi nghĩa|phản công|tiến công|cách mạng|đấu tranh|kháng chiến/.test(t)) {
    return 'passionate';
  }
  return 'determined';
}

function inferThemeFromText(text: string): PovVisualTheme {
  const t = text.toLowerCase();
  if (/nep|buôn bán|thuế lương thực|chợ|thị trường/.test(t)) return 'nep_market';
  if (/công nghiệp|thép|điện|kế hoạch 5 năm|thuỷ điện|thủy điện/.test(t)) return 'industrial_boom';
  if (/thành lập liên xô|tuyên ngôn|hiến pháp|quốc hội/.test(t)) return 'union_founding';
  if (/vệ quốc|phát xít|xâm lược|chiến tranh thế giới/.test(t)) return 'great_patriotic_war';
  if (/thắng lợi|kết thúc|độc lập|giải phóng/.test(t)) return 'victory_dawn';
  if (/nội chiến|bạch vệ|cộng sản thời chiến/.test(t)) return 'winter_siege';
  return 'documentary_archive';
}

function toFirstPersonLine(year: string, event: string, sectionCaption?: string): string {
  const cleanEvent = event.trim().replace(/\.$/, '');
  if (/^(tôi|chúng tôi)\b/i.test(cleanEvent)) return `${cleanEvent}.`;
  const opener = year ? `Năm ${year}, tôi chứng kiến một bước ngoặt lịch sử: ` : 'Tôi tận mắt ghi lại sự kiện này: ';
  const tail = sectionCaption && !cleanEvent.includes(sectionCaption.slice(0, 20)) ? ` ${sectionCaption}` : '';
  return `${opener}${cleanEvent}.${tail}`.trim();
}

export type PovLessonInput = Pick<
  Lesson,
  'id' | 'title' | 'era' | 'timeline' | 'sections' | 'introSummary' | 'sourceCitation'
> & {
  videoUrl?: string;
  povConfig?: LessonPovConfig;
};

const DEFAULT_PACING: ClassPacingSummary = {
  warmupMin: 3,
  povNarrationMin: 20,
  hotspotExploreMin: 5,
  chapterDiscussionsMin: 7,
  wrapupPracticeMin: 5,
  totalMin: 40
};

/**
 * Resolve first-person narrator & POV scenes for the chosen pacing mode (`quick` vs `class40m`).
 * - In `quick` mode, scene count strictly mirrors `timelineSteps(lesson)` (preserving E2E step parity).
 * - In `class40m` mode, returns the full 15–18 scene 40-minute classroom curriculum (`scenes40m`) when available.
 */
export function resolveLessonPovScript(
  lesson: PovLessonInput,
  mode: PovPacingMode = 'quick'
): ResolvedPovLesson {
  const steps = timelineSteps(lesson);
  const count = steps.length;
  const authored = lesson.povConfig;

  const narrator: PovNarratorProfile = authored?.narrator ?? {
    name: 'Nhân chứng thời đại',
    role: 'Người ghi chép biên niên sử',
    era: lesson.era || 'Lịch sử lớp 9',
    location: 'Tư liệu SGK Chân trời sáng tạo'
  };

  const filmTitle = authored?.filmTitle || `Nhật ký thời đại · ${lesson.title}`;
  const has40mCurriculum = Boolean(authored?.scenes40m && authored.scenes40m.length >= 15);
  const classPacingSummary = authored?.classPacingSummary ?? DEFAULT_PACING;
  const lessonDurationTargetMin = authored?.lessonDurationTargetMin ?? 40;

  if (mode === 'class40m' && authored?.scenes40m && authored.scenes40m.length > 0) {
    return {
      videoUrl: authored.videoUrl || lesson.videoUrl,
      filmTitle,
      lessonDurationTargetMin,
      classPacingSummary,
      narrator,
      scenes: authored.scenes40m.map((sc) => ({
        ...sc,
        firstPersonLine: sc.narration || sc.firstPersonLine
      })),
      has40mCurriculum
    };
  }

  const scenes: PovSceneData[] = steps.map((step, i) => {
    const custom = authored?.scenes?.[i];
    if (custom) {
      return {
        ...custom,
        year: step.label || custom.year,
        firstPersonLine:
          mode === 'quick'
            ? custom.quickSummaryNarration || custom.firstPersonLine
            : custom.narration || custom.firstPersonLine
      };
    }

    const sec = lesson.sections.length
      ? lesson.sections[chapterAt(lesson.sections, stepProgress(i, count))]
      : null;

    return {
      year: step.label,
      phaseLabel: sec?.timeLabel || `Chặng ${i + 1}`,
      title: sec?.title || lesson.title,
      firstPersonLine: toFirstPersonLine(step.label, step.text, sec?.caption),
      mood: inferMoodFromText(step.text),
      motion: MOTIONS[i % MOTIONS.length],
      visualTheme: inferThemeFromText(step.text),
      infographic: step.label
        ? {
            eyebrow: sec?.timeLabel || 'Mốc sự kiện SGK',
            metric: step.label,
            subtext: step.text.length > 68 ? `${step.text.slice(0, 65)}…` : step.text
          }
        : undefined,
      loreChips: sec?.source?.quote
        ? [
            {
              label: sec.source.chapter || 'Trích dẫn SGK',
              detail: sec.source.quote,
              pageRef: sec.source.book || lesson.sourceCitation || 'SGK Lịch sử & Địa lí 9',
              x: 62,
              y: 44
            }
          ]
        : []
    };
  });

  return {
    videoUrl: authored?.videoUrl || lesson.videoUrl,
    filmTitle,
    lessonDurationTargetMin,
    classPacingSummary,
    narrator,
    scenes,
    has40mCurriculum
  };
}
