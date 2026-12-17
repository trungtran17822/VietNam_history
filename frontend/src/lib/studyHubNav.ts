export type StudyHubTab = 'summary' | 'quick' | 'exams';

export interface StudyHubTabMeta {
  id: StudyHubTab;
  label: string;
}

export const STUDY_HUB_TABS: readonly StudyHubTabMeta[] = [
  { id: 'summary', label: 'Sổ tay kiến thức' },
  { id: 'quick', label: 'Ôn tập nhanh 5 phút' },
  { id: 'exams', label: 'Đấu trường 5 đề mẫu' }
] as const;

export interface PrimaryNavItem {
  to: '/student' | '/teacher' | '/atlas' | '/review' | '/copilot' | '/guide';
  label: string;
}

export interface PrimaryNavFlags {
  enableAdaptiveReview: boolean;
  enablePracticeHub: boolean;
  enableTeacherCopilot: boolean;
}

/**
 * Resolve the primary top-bar navigation items for the signed-in role.
 * Students always see at most 3 consolidated items: Bài đã học, Atlas Việt Nam, Tổng hợp & Luyện đề (/review).
 * The 5-minute adaptive review lives as a tab inside `/review` instead of a separate top-level nav link.
 */
export function buildPrimaryNavItems(
  role: 'student' | 'teacher',
  flags: PrimaryNavFlags
): PrimaryNavItem[] {
  const hub: PrimaryNavItem['to'] = role === 'teacher' ? '/teacher' : '/student';
  const items: PrimaryNavItem[] = [
    { to: hub, label: role === 'teacher' ? 'Quản lý bài giảng' : 'Bài đã học' },
    { to: '/atlas', label: 'Atlas Việt Nam' }
  ];

  if (flags.enableAdaptiveReview || flags.enablePracticeHub) {
    items.push({ to: '/review', label: 'Tổng hợp & Luyện đề' });
  }

  if (role === 'teacher' && flags.enableTeacherCopilot) {
    items.push({ to: '/copilot', label: 'Trợ lý soạn bài' });
    items.push({ to: '/guide', label: 'Hướng dẫn' });
  }

  return items;
}

/** Normalize URL `?tab=` parameter for `/review` into one of the 3 valid Study Hub tabs. */
export function normalizeStudyHubTab(raw: unknown): StudyHubTab {
  if (raw === 'summary' || raw === 'quick' || raw === 'exams') return raw;
  return 'summary';
}

/** Parse and sanitize TanStack Router search object for `/review`. */
export function validateStudyHubSearch(search: Record<string, unknown>): { tab?: StudyHubTab } {
  const raw = search.tab;
  if (raw === 'summary' || raw === 'quick' || raw === 'exams') {
    return { tab: raw };
  }
  return {};
}

export interface DueCardInput {
  reps?: number;
  stability?: number;
  lastReviewedAt?: string;
  dueAt?: string;
  nextReviewAt?: string;
}

/** Count FSRS cards that are currently due or decaying (retrievability < 72%). */
export function countDueReviewCards(
  fsrsCards: Record<string, DueCardInput>,
  now: Date = new Date()
): number {
  const nowMs = now.getTime();
  let count = 0;
  for (const card of Object.values(fsrsCards)) {
    if ((card.reps ?? 0) <= 0) continue;
    const dueRaw = card.dueAt ?? card.nextReviewAt;
    const dueMs = dueRaw ? Date.parse(dueRaw) : Number.POSITIVE_INFINITY;
    const stability = Math.max(0.1, card.stability ?? 0.5);
    const lastMs = card.lastReviewedAt ? Date.parse(card.lastReviewedAt) : nowMs;
    const elapsedDays = Number.isFinite(lastMs) ? Math.max(0, (nowMs - lastMs) / 86_400_000) : 0;
    const retrievability = 1 / (1 + elapsedDays / (9 * stability));
    if (dueMs <= nowMs || retrievability < 0.72) {
      count++;
    }
  }
  return count;
}

const REMEDIATION_RETURN_KEY = 'cham_su_review_return_tab_v1';
const REMEDIATION_TTL_MS = 15 * 60 * 1000;

export function saveRemediationReturnTab(tab: StudyHubTab): void {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') return;
  try {
    window.sessionStorage.setItem(REMEDIATION_RETURN_KEY, JSON.stringify({ tab, ts: Date.now() }));
  } catch {
    // Ignore private-mode storage restrictions
  }
}

export function readRemediationReturnTab(): StudyHubTab | null {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(REMEDIATION_RETURN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { tab?: unknown; ts?: unknown };
    if (typeof parsed.ts !== 'number' || Date.now() - parsed.ts > REMEDIATION_TTL_MS) {
      window.sessionStorage.removeItem(REMEDIATION_RETURN_KEY);
      return null;
    }
    if (parsed.tab === 'summary' || parsed.tab === 'quick' || parsed.tab === 'exams') {
      return parsed.tab;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearRemediationReturnTab(): void {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') return;
  try {
    window.sessionStorage.removeItem(REMEDIATION_RETURN_KEY);
  } catch {
    // Ignore storage restrictions
  }
}
