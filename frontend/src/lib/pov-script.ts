/**
 * First-Person POV Script Resolver for Storytime POV lessons.
 * - Reads authored `povConfig` directly from compiled lesson `runtimeV2` when present (e.g. Bài 1 Gold Standard).
 * - For all other timeline/Storytime lessons, deterministically wraps verified `timeline[]` & `sections[]`
 *   in a consistent first-person witness voice without fabricating any historical facts or years.
 */
import type { Lesson } from './lesson-schema';
import { chapterAt, stepProgress, timelineSteps } from './timeline';

export type PovMood = 'worried' | 'determined' | 'passionate' | 'hopeful';
export type PovMotion = 'zoom_in_slow' | 'pan_right_slow' | 'zoom_out_slow' | 'pan_left_slow';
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
}

export interface PovSceneData {
  year: string;
  title: string;
  firstPersonLine: string;
  mood: PovMood;
  motion: PovMotion;
  visualTheme: PovVisualTheme;
  infographic?: {
    eyebrow: string;
    metric: string;
    subtext?: string;
  };
  loreChips: PovLoreChip[];
  durationSec?: number;
}

export interface PovNarratorProfile {
  name: string;
  role: string;
  era: string;
  location: string;
}

export interface LessonPovConfig {
  videoUrl?: string;
  narrator: PovNarratorProfile;
  scenes: PovSceneData[];
}

export interface ResolvedPovLesson {
  videoUrl?: string;
  narrator: PovNarratorProfile;
  scenes: PovSceneData[];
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

/**
 * Resolve first-person narrator & per-scene POV script strictly aligned with `timelineSteps(lesson)`.
 * Always returns the exact same scene count as `timelineSteps(lesson)` so scrubber/dots stay 1:1.
 */
export function resolveLessonPovScript(lesson: PovLessonInput): ResolvedPovLesson {
  const steps = timelineSteps(lesson);
  const count = steps.length;
  const authored = lesson.povConfig;

  const narrator: PovNarratorProfile = authored?.narrator ?? {
    name: 'Nhân chứng thời đại',
    role: 'Người ghi chép biên niên sử',
    era: lesson.era || 'Lịch sử lớp 9',
    location: 'Tư liệu SGK Chân trời sáng tạo'
  };

  const scenes: PovSceneData[] = steps.map((step, i) => {
    const custom = authored?.scenes?.[i];
    if (custom) {
      return {
        ...custom,
        year: step.label || custom.year
      };
    }

    const sec = lesson.sections.length
      ? lesson.sections[chapterAt(lesson.sections, stepProgress(i, count))]
      : null;

    return {
      year: step.label,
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
              pageRef: sec.source.book || lesson.sourceCitation || 'SGK Lịch sử & Địa lí 9'
            }
          ]
        : []
    };
  });

  return {
    videoUrl: authored?.videoUrl || lesson.videoUrl,
    narrator,
    scenes
  };
}
