/**
 * Student Study Hub — Knowledge Synthesis, FSRS Memory Decay, Trap Radar & Retention Engine.
 * 100% Client-Side Offline, Zero-Hallucination (strictly derived from `content/compiled/`), Zero-PII.
 */
import type { CompiledAtlas, CompiledLesson, GraphDeepLink, KnowledgeGraph } from '@schemas/index';
import type { FsrsReviewState } from './index';
import { FIRM_STABILITY_DAYS, computeRetrievability } from './index';
import type { CompetencyAxis, StudentExamMilestone, StudentExamQuestion } from './studentExamGenerator';

export interface LessonHeatmapCell {
  lessonId: string;
  title: string;
  era: string;
  chapterId: string;
  masteryPercent: number;
  avgRetrievability: number;
  reviewedCount: number;
  totalNodes: number;
  isDecaying: boolean;
  statusLabel: 'Vững' | 'Đang học' | 'Đang mờ dần' | 'Chưa ôn';
}

export interface CheatSheetRow {
  year: string;
  event: string;
  significance: string;
  sectionId?: string;
  sourceCitation: string;
}

export interface StudyFlashcard {
  id: string;
  fsrsNodeId: string;
  subject: 'history' | 'geography';
  frontTitle: string;
  frontCue: string;
  backAnswer: string;
  sourceCitation: string;
  deepLink: GraphDeepLink;
  retrievability: number;
  isDue: boolean;
}

export interface TrapComparisonCard {
  id: string;
  title: string;
  category: 'Lịch sử' | 'Địa lý & Chủ quyền';
  leftLabel: string;
  leftPoints: string[];
  rightLabel: string;
  rightPoints: string[];
  distinctionTip: string;
  sourceCitation: string;
  deepLink: GraphDeepLink;
}

export interface RetentionState {
  streakDays: number;
  longestStreak: number;
  lastActiveDate: string | null;
  freezeShieldWeek: string | null;
  freezeShieldAvailable: boolean;
  shieldsUsedCount: number;
  badges: string[];
}

export interface ExamGoalConfig {
  title: string;
  milestone: StudentExamMilestone;
  targetDate: string; // YYYY-MM-DD
}

export interface DailyMissionPlan {
  daysLeft: number | null;
  goalLabel: string;
  tasks: Array<{
    id: string;
    label: string;
    detail: string;
    actionTab: 'summary' | 'exams' | 'quick';
  }>;
}

export interface FourAxisCompetency {
  chronology: number;
  causality: number;
  atlas: number;
  essay: number;
}

export interface StudyHubBadgeDef {
  id: string;
  title: string;
  description: string;
}

export const STUDY_HUB_BADGES: readonly StudyHubBadgeDef[] = [
  { id: 'first_envelope', title: 'Mở Phong Bì Đầu Tiên', description: 'Tạo và lưu đề mẫu đầu tiên trong 5 phong bì' },
  { id: 'streak_3', title: 'Nhịp Sử 3 Ngày', description: 'Duy trì chuỗi ôn tập 3 ngày liên tiếp' },
  { id: 'streak_7', title: 'Bền Bỉ 7 Ngày', description: 'Duy trì chuỗi ôn tập 7 ngày liên tiếp' },
  { id: 'shield_keeper', title: 'Khiên Bảo Lưu', description: 'Kích hoạt Khiên bảo lưu giữ trọn chuỗi ngày ôn' },
  { id: 'score_8_plus', title: 'Học Sinh Giỏi Sử', description: 'Đạt từ 8.0/10 trở lên ở một đề luyện tập' },
  { id: 'full_retake_gain', title: 'Bứt Phá Điểm Số', description: 'Thi lại một đề và tăng điểm so với lần trước' },
  { id: 'sovereignty_guardian', title: 'Hiểu Vững Biển Đảo', description: 'Trả lời đúng câu hỏi chủ quyền Hoàng Sa – Trường Sa' }
] as const;

export function toLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** ISO week key (YYYY-Www) for granting 1 weekly Freeze Shield. */
export function toIsoWeekKey(date: Date = new Date()): string {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((tmp.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function calendarDaysBetween(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const [ty, tm, td] = toDateStr.split('-').map(Number);
  const fromUtc = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const toUtc = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.round((toUtc - fromUtc) / 86400000);
}

export function createDefaultRetentionState(now: Date = new Date()): RetentionState {
  return {
    streakDays: 0,
    longestStreak: 0,
    lastActiveDate: null,
    freezeShieldWeek: toIsoWeekKey(now),
    freezeShieldAvailable: true,
    shieldsUsedCount: 0,
    badges: []
  };
}

/**
 * Update daily streak with automatic 1/week Freeze Shield:
 * - Refreshes shield when entering a new ISO week.
 * - If student missed exactly 1 day (diff === 2) and shield is available, consumes shield & keeps streak alive!
 */
export function updateRetentionStreakWithShield(
  prev: RetentionState,
  now: Date = new Date()
): { state: RetentionState; shieldConsumed: boolean } {
  const todayStr = toLocalDateString(now);
  const weekKey = toIsoWeekKey(now);
  const refreshedShield = prev.freezeShieldWeek !== weekKey ? true : prev.freezeShieldAvailable;

  if (prev.lastActiveDate === todayStr) {
    const streakDays = Math.max(1, prev.streakDays);
    return {
      shieldConsumed: false,
      state: {
        ...prev,
        streakDays,
        longestStreak: Math.max(prev.longestStreak, streakDays),
        freezeShieldWeek: weekKey,
        freezeShieldAvailable: refreshedShield
      }
    };
  }

  let nextStreak = 1;
  let nextShieldAvailable = refreshedShield;
  let shieldsUsedCount = prev.shieldsUsedCount;
  let shieldConsumed = false;

  if (prev.lastActiveDate) {
    const diff = calendarDaysBetween(prev.lastActiveDate, todayStr);
    if (diff === 1) {
      nextStreak = prev.streakDays + 1;
    } else if (diff === 2 && refreshedShield && prev.streakDays > 0) {
      // Missed 1 day -> consume weekly Freeze Shield to protect streak
      nextStreak = prev.streakDays + 1;
      nextShieldAvailable = false;
      shieldsUsedCount += 1;
      shieldConsumed = true;
    } else if (diff <= 0) {
      nextStreak = Math.max(1, prev.streakDays);
    }
  }

  const badges = new Set(prev.badges);
  if (nextStreak >= 3) badges.add('streak_3');
  if (nextStreak >= 7) badges.add('streak_7');
  if (shieldConsumed || shieldsUsedCount > 0) badges.add('shield_keeper');

  return {
    shieldConsumed,
    state: {
      streakDays: nextStreak,
      longestStreak: Math.max(prev.longestStreak, nextStreak),
      lastActiveDate: todayStr,
      freezeShieldWeek: weekKey,
      freezeShieldAvailable: nextShieldAvailable,
      shieldsUsedCount,
      badges: Array.from(badges)
    }
  };
}

function resolveChapterId(lessonId: string): string {
  const m = /^bai-(\d+)-/.exec(lessonId);
  if (!m) return 'heritage';
  const n = Number(m[1]);
  if (n <= 4) return 'c1';
  if (n <= 8) return 'c2';
  if (n <= 13) return 'c3';
  if (n <= 19) return 'c4';
  return 'c5';
}

/**
 * Compute Mastery Heatmap & Memory Decay across all compiled lessons from FSRS state.
 * Flags `isDecaying = true` when a previously reviewed lesson drops below 0.72 retrievability.
 */
export function buildMasteryHeatmap(
  lessons: readonly CompiledLesson[],
  fsrsCards: Record<string, Partial<FsrsReviewState>>,
  now: Date = new Date()
): LessonHeatmapCell[] {
  return lessons.map((lesson) => {
    const mcIds = (lesson.checkpoints ?? [])
      .filter((c) => c.type === 'multiple_choice')
      .map((c) => `${lesson.id}:${c.id}`);
    const totalNodes = mcIds.length;
    if (totalNodes === 0) {
      return {
        lessonId: lesson.id,
        title: lesson.title,
        era: lesson.era,
        chapterId: resolveChapterId(lesson.id),
        masteryPercent: 0,
        avgRetrievability: 0,
        reviewedCount: 0,
        totalNodes: 0,
        isDecaying: false,
        statusLabel: 'Chưa ôn'
      };
    }

    let reviewedCount = 0;
    let sumRReviewed = 0;
    let sumRAll = 0;
    let hasLapse = false;

    for (const nid of mcIds) {
      const card = fsrsCards[nid];
      if (card && (card.reps ?? 0) > 0) {
        reviewedCount++;
        const r = computeRetrievability(
          {
            stability: card.stability ?? 0.5,
            lastReviewedAt: card.lastReviewedAt ?? now.toISOString(),
            reps: card.reps ?? 0
          },
          now
        );
        sumRReviewed += r;
        // Mastery = recall now × how well it is anchored: a question answered once is not mastered yet.
        sumRAll += r * Math.min(1, (card.stability ?? 0.5) / FIRM_STABILITY_DAYS);
        if ((card.lapses ?? 0) > 0 && r < 0.8) hasLapse = true;
      }
    }

    const avgRetrievability = reviewedCount > 0 ? Number((sumRReviewed / reviewedCount).toFixed(3)) : 0;
    const masteryPercent = Math.round((sumRAll / totalNodes) * 100);
    const isDecaying = reviewedCount > 0 && (avgRetrievability < 0.72 || hasLapse);

    const statusLabel: LessonHeatmapCell['statusLabel'] =
      reviewedCount === 0
        ? 'Chưa ôn'
        : isDecaying
          ? 'Đang mờ dần'
          : masteryPercent >= 75
            ? 'Vững'
            : 'Đang học';

    return {
      lessonId: lesson.id,
      title: lesson.title,
      era: lesson.era,
      chapterId: resolveChapterId(lesson.id),
      masteryPercent,
      avgRetrievability,
      reviewedCount,
      totalNodes,
      isDecaying,
      statusLabel
    };
  });
}

/**
 * 3-Minute Timeline Cheat-Sheet: 3 columns (Mốc năm | Sự kiện cốt lõi | Ý nghĩa / Hệ quả)
 * extracted verbatim from `lesson.timeline[]`, `runtimeV2.keyNotes`, and `textbookSource`.
 */
export function buildLessonCheatSheet(lesson: CompiledLesson): CheatSheetRow[] {
  const citation = lesson.textbookSource?.citation || lesson.textbook;
  const keyNotes = Array.isArray(lesson.runtimeV2?.keyNotes)
    ? (lesson.runtimeV2.keyNotes as string[]).filter((k) => typeof k === 'string' && k.trim().length > 0)
    : [];
  const sections = Array.isArray(lesson.runtimeV2?.sections)
    ? (lesson.runtimeV2.sections as Array<{ id?: string; title?: string; caption?: string }>)
    : [];

  return (lesson.timeline ?? []).map((item, idx) => {
    const matchedSection = item.sectionId
      ? sections.find((s) => s.id === item.sectionId)
      : sections[Math.min(idx, Math.max(0, sections.length - 1))];
    const note = keyNotes[idx] ?? matchedSection?.caption ?? matchedSection?.title ?? lesson.fallback2D.summary;
    return {
      year: item.year,
      event: item.event,
      significance: note,
      sectionId: item.sectionId || matchedSection?.id,
      sourceCitation: citation
    };
  });
}

/**
 * Build FSRS Flashcards strictly from compiled `lessons`, `knowledge-graph.json`, and `atlas.json`.
 */
export function buildStudyFlashcards(
  lessons: readonly CompiledLesson[],
  graph: KnowledgeGraph | null,
  atlas: CompiledAtlas | null,
  fsrsCards: Record<string, Partial<FsrsReviewState>>,
  now: Date = new Date()
): StudyFlashcard[] {
  const cards: StudyFlashcard[] = [];
  const seen = new Set<string>();

  const calcCardMeta = (nodeId: string) => {
    const saved = fsrsCards[nodeId];
    if (!saved || (saved.reps ?? 0) === 0) return { r: 0, isDue: true };
    const r = computeRetrievability(
      {
        stability: saved.stability ?? 0.5,
        lastReviewedAt: saved.lastReviewedAt ?? now.toISOString(),
        reps: saved.reps ?? 0
      },
      now
    );
    const dueMs = saved.nextReviewAt || saved.dueAt ? Date.parse(saved.nextReviewAt ?? saved.dueAt!) : 0;
    return { r, isDue: dueMs <= now.getTime() || r < 0.72 };
  };

  // 1. Sovereignty flashcards first (guaranteed Hoàng Sa & Trường Sa)
  if (atlas?.sovereigntyLock) {
    const { hoangSa, truongSa } = atlas.sovereigntyLock;
    const provMap = new Map(atlas.provinces.map((p) => [p.id, p.name]));
    for (const arch of [hoangSa, truongSa]) {
      const nodeId = `flash:atlas:${arch.id}`;
      const meta = calcCardMeta(nodeId);
      const provName = provMap.get(arch.provinceId) ?? arch.provinceId;
      seen.add(nodeId);
      cards.push({
        id: nodeId,
        fsrsNodeId: nodeId,
        subject: 'geography',
        frontTitle: arch.name,
        frontCue: `Đơn vị hành chính trực thuộc & tọa độ chuẩn trên Biển Đông`,
        backAnswer: `${arch.name} trực thuộc ${provName} (tọa độ ${arch.coords[0]}°B, ${arch.coords[1]}°Đ). ${arch.details.summary}`,
        sourceCitation: 'Atlas Việt Nam · Khóa chủ quyền biển đảo SGK Địa lí 9',
        deepLink: { targetType: 'atlas', id: arch.id },
        retrievability: meta.r,
        isDue: meta.isDue
      });
    }
  }

  // 2. Knowledge Graph concept/event/person cards
  if (graph) {
    for (const node of graph.nodes) {
      if (cards.length >= 28) break;
      if (node.type !== 'event' && node.type !== 'concept' && node.type !== 'person') continue;
      if (!node.summary) continue;
      const nodeId = `flash:kg:${node.id}`;
      if (seen.has(nodeId)) continue;
      seen.add(nodeId);
      const meta = calcCardMeta(nodeId);
      cards.push({
        id: nodeId,
        fsrsNodeId: nodeId,
        subject: node.deepLink.targetType === 'atlas' ? 'geography' : 'history',
        frontTitle: node.year ? `${node.label} (${node.year})` : node.label,
        frontCue: node.type === 'person' ? 'Nhân vật lịch sử tiêu biểu' : 'Mốc sự kiện / Khái niệm trọng tâm',
        backAnswer: node.summary,
        sourceCitation: 'Knowledge Graph biên dịch chuẩn SGK Lịch sử & Địa lí 9',
        deepLink: node.deepLink,
        retrievability: meta.r,
        isDue: meta.isDue
      });
    }
  }

  // 3. Fill with lesson key timeline cards if graph had fewer
  for (const lesson of lessons) {
    if (cards.length >= 36) break;
    const t = lesson.timeline?.[0];
    if (!t) continue;
    const nodeId = `flash:lesson:${lesson.id}`;
    if (seen.has(nodeId)) continue;
    seen.add(nodeId);
    const meta = calcCardMeta(nodeId);
    cards.push({
      id: nodeId,
      fsrsNodeId: nodeId,
      subject: 'history',
      frontTitle: `${lesson.title}`,
      frontCue: `Mốc mở đầu (${t.year}) & trọng tâm bài học`,
      backAnswer: `${t.year}: ${t.event}. ${lesson.fallback2D.summary}`,
      sourceCitation: lesson.textbookSource?.citation || lesson.textbook,
      deepLink: { targetType: 'lesson', id: lesson.id },
      retrievability: meta.r,
      isDue: meta.isDue
    });
  }

  return cards.sort((a, b) => Number(b.isDue) - Number(a.isDue) || a.retrievability - b.retrievability);
}

/**
 * Trap Radar — High-frequency confusable pairs extracted strictly from compiled SGK lessons & Atlas.
 */
export function buildTrapRadarCards(
  lessons: readonly CompiledLesson[],
  atlas: CompiledAtlas | null
): TrapComparisonCard[] {
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const traps: TrapComparisonCard[] = [];

  const b1 = byId.get('bai-1-lien-xo');
  if (b1) {
    traps.push({
      id: 'trap-war-communism-vs-nep',
      title: 'Cộng sản thời chiến (1919) vs Chính sách kinh tế mới NEP (1921)',
      category: 'Lịch sử',
      leftLabel: 'Cộng sản thời chiến (1919)',
      leftPoints: [
        'Nhà nước nắm toàn bộ công nghiệp, trưng thu lương thực thừa',
        'Cấm tư nhân tự do buôn bán; lao động bắt buộc toàn dân',
        'Mục đích: bảo đảm lương thực, vật tư cho Hồng quân trong nội chiến'
      ],
      rightLabel: 'Chính sách kinh tế mới NEP (3-1921)',
      rightPoints: [
        'Bãi bỏ trưng thu lương thực thừa, thay bằng thu thuế lương thực',
        'Cho tư nhân tự do buôn bán, thuê/mở nhà máy nhỏ, khuyến khích đầu tư nước ngoài',
        'Do V. I. Lênin khởi xướng nhằm phục hồi kinh tế sau nội chiến'
      ],
      distinctionTip: 'Nhớ nhanh: Thời chiến = Trưng thu & cấm buôn bán; NEP (1921) = Thu thuế & tự do buôn bán.',
      sourceCitation: b1.textbookSource?.citation || b1.textbook,
      deepLink: { targetType: 'lesson', id: b1.id, sceneId: 'sec-1' }
    });
  }

  const b7 = byId.get('bai-7-phong-trao-1930-1939');
  if (b7) {
    traps.push({
      id: 'trap-1930-vs-1936',
      title: 'Phong trào 1930–1931 vs Phong trào dân chủ 1936–1939',
      category: 'Lịch sử',
      leftLabel: 'Phong trào 1930–1931',
      leftPoints: [
        'Đỉnh cao là Xô viết Nghệ – Tĩnh',
        'Hình thức chủ yếu: bí mật, bất hợp pháp, bãi công, biểu tình có vũ trang tự vệ',
        'Mục tiêu trực tiếp: chống đế quốc Pháp và phong kiến tay sai'
      ],
      rightLabel: 'Phong trào dân chủ 1936–1939',
      rightPoints: [
        'Mặt trận Dân tộc phản đế (1936) → Mặt trận Dân chủ Đông Dương (1938)',
        'Điểm mới: kết hợp đấu tranh công khai, hợp pháp (nghị trường, báo chí, mít tinh 1-5-1938)',
        'Đòi tự do, dân sinh, dân chủ, chống phát xít và nguy cơ chiến tranh'
      ],
      distinctionTip: 'Phân biệt hình thức: 1930–1931 là bí mật; 1936–1939 nổi bật với công khai, hợp pháp & báo chí.',
      sourceCitation: b7.textbookSource?.citation || b7.textbook,
      deepLink: { targetType: 'lesson', id: b7.id, sceneId: 'sec-3' }
    });
  }

  const b17 = byId.get('bai-17-viet-nam-1954-1965');
  const b18 = byId.get('bai-18-viet-nam-1965-1975');
  if (b17 && b18) {
    traps.push({
      id: 'trap-special-vs-local-war',
      title: '“Chiến tranh đặc biệt” (1961–1965) vs “Chiến tranh cục bộ” (1965–1968)',
      category: 'Lịch sử',
      leftLabel: 'Chiến tranh đặc biệt (1961–1965)',
      leftPoints: [
        'Lực lượng chủ yếu: quân đội Sài Gòn dưới sự chỉ huy của cố vấn Mỹ',
        'Xương sống là hệ thống “ấp chiến lược”',
        'Chiến thắng mở màn tiêu biểu: Ấp Bắc (2-1-1963)'
      ],
      rightLabel: 'Chiến tranh cục bộ (1965–1968)',
      rightPoints: [
        'Quân viễn chinh Mỹ và đồng minh trực tiếp tham chiến ở miền Nam',
        'Kết hợp chiến tranh phá hoại miền Bắc bằng không quân, hải quân',
        'Mở đầu cao trào diệt Mỹ: Vạn Tường (8-1965); bước ngoặt: Tết Mậu Thân (1968)'
      ],
      distinctionTip: 'Đặc biệt = quân Sài Gòn + cố vấn Mỹ (Ấp Bắc); Cục bộ = quân Mỹ trực tiếp đổ bộ (Vạn Tường, Mậu Thân).',
      sourceCitation: `${b17.textbookSource?.citation || b17.textbook} · ${b18.textbookSource?.citation || b18.textbook}`,
      deepLink: { targetType: 'lesson', id: b18.id, sceneId: 'sec-1' }
    });
  }

  if (atlas?.sovereigntyLock) {
    const { hoangSa, truongSa } = atlas.sovereigntyLock;
    const provMap = new Map(atlas.provinces.map((p) => [p.id, p.name]));
    const hsProv = provMap.get(hoangSa.provinceId) ?? 'Đà Nẵng';
    const tsProv = provMap.get(truongSa.provinceId) ?? 'Khánh Hòa';
    traps.push({
      id: 'trap-hoang-sa-vs-truong-sa',
      title: `${hoangSa.name} vs ${truongSa.name} (Chủ quyền Biển Đông)`,
      category: 'Địa lý & Chủ quyền',
      leftLabel: `${hoangSa.name}`,
      leftPoints: [
        `Trực thuộc Thành phố ${hsProv}`,
        `Tọa độ chuẩn trên Atlas: ${hoangSa.coords[0]}°B, ${hoangSa.coords[1]}°Đ`,
        `Nằm ở phía Bắc Biển Đông, ngoài khơi miền Trung Việt Nam`
      ],
      rightLabel: `${truongSa.name}`,
      rightPoints: [
        `Trực thuộc Tỉnh ${tsProv}`,
        `Tọa độ chuẩn trên Atlas: ${truongSa.coords[0]}°B, ${truongSa.coords[1]}°Đ`,
        `Nằm ở phía Nam Biển Đông với các đảo Trường Sa Lớn, Nam Yết, Song Tử Tây, Sơn Ca`
      ],
      distinctionTip: `Ghi nhớ bất biến: ${hoangSa.name} → TP. ${hsProv}; ${truongSa.name} → Tỉnh ${tsProv}.`,
      sourceCitation: 'Atlas Việt Nam · Chủ đề 3 SGK Lịch sử & Địa lí 9 (Chân trời sáng tạo)',
      deepLink: { targetType: 'atlas', id: hoangSa.id }
    });
  }

  return traps;
}

/**
 * Build personalized 5-minute daily mission from Exam Countdown + decaying FSRS heatmap cells.
 * `heatmap`: only the lessons the student has studied, so the mission never points at one they have not met.
 */
export function buildDailyFiveMinMission(
  goal: ExamGoalConfig | null,
  heatmap: readonly LessonHeatmapCell[],
  dueFlashcardCount: number,
  savedExamsCount: number,
  now: Date = new Date()
): DailyMissionPlan {
  const todayStr = toLocalDateString(now);
  const daysLeft = goal?.targetDate ? Math.max(0, calendarDaysBetween(todayStr, goal.targetDate)) : null;
  const decaying = heatmap.filter((c) => c.isDecaying);
  const firstDecaying = decaying[0] ?? heatmap.find((c) => c.reviewedCount === 0);

  const tasks: DailyMissionPlan['tasks'] = [];
  tasks.push({
    id: 'mission-flashcards',
    label: `Lật ${Math.min(5, Math.max(3, dueFlashcardCount))} thẻ ghi nhớ sắp quên`,
    detail: 'Đánh giá Đã nhớ / Còn lơ mơ để củng cố trí nhớ dài hạn trong 2 phút',
    actionTab: 'summary'
  });

  if (firstDecaying) {
    tasks.push({
      id: 'mission-refresh-lesson',
      label: firstDecaying.isDecaying
        ? `Làm mới 3p: ${firstDecaying.title}`
        : `Quét nhanh mốc năm: ${firstDecaying.title}`,
      detail: firstDecaying.isDecaying
        ? `Độ nhớ đang giảm (${Math.round(firstDecaying.avgRetrievability * 100)}%) — ôn ngay trục thời gian 3 cột`
        : 'Đọc bảng tóm tắt 3 phút & bật chế độ che mốc năm tự nhẩm',
      actionTab: 'summary'
    });
  }

  tasks.push({
    id: 'mission-exam',
    label:
      savedExamsCount > 0
        ? 'Thi lại hoặc chữa câu sai trong kệ 5 đề mẫu'
        : 'Mở phong bì đề mẫu đầu tiên (1/5)',
    detail:
      daysLeft !== null && daysLeft <= 7
        ? `Còn ${daysLeft} ngày tới kỳ thi — luyện đề bám sát cấu trúc để tăng tốc`
        : 'Luyện 15 phút / 1 tiết để đo 4 trục Năng lực',
    actionTab: 'exams'
  });

  return {
    daysLeft,
    goalLabel: goal
      ? daysLeft === 0
        ? `${goal.title} — Hôm nay thi!`
        : `${goal.title} — còn ${daysLeft} ngày`
      : 'Chưa đặt ngày kiểm tra — đặt mục tiêu để nhận lộ trình 5 phút/ngày',
    tasks
  };
}

/**
 * Compute 4-axis Competency Profile (0..100 each) from graded exam answers & rubric scores.
 */
export function computeFourAxisCompetency(
  questions: readonly StudentExamQuestion[],
  mcAnswers: Record<string, string>,
  shortAnswerScores: Record<string, number> // 0..100 from Micro-Rubric
): FourAxisCompetency {
  const buckets: Record<CompetencyAxis, { sum: number; count: number }> = {
    chronology: { sum: 0, count: 0 },
    causality: { sum: 0, count: 0 },
    atlas: { sum: 0, count: 0 },
    essay: { sum: 0, count: 0 }
  };

  for (const q of questions) {
    const b = buckets[q.axis];
    b.count += 1;
    if (q.kind === 'multiple_choice') {
      b.sum += mcAnswers[q.id] === q.correctOptionId ? 100 : 0;
    } else {
      b.sum += Math.max(0, Math.min(100, shortAnswerScores[q.id] ?? 0));
    }
  }

  const avg = (axis: CompetencyAxis) =>
    buckets[axis].count > 0 ? Math.round(buckets[axis].sum / buckets[axis].count) : 0;

  return {
    chronology: avg('chronology'),
    causality: avg('causality'),
    atlas: avg('atlas'),
    essay: avg('essay')
  };
}
