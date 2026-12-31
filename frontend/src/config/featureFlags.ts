/**
 * Runtime Feature Flags for Chạm Sử.
 * Resolution priority (lowest -> highest):
 *   1. DEFAULT_FEATURE_FLAGS (all enabled by default)
 *   2. localStorage override (`cham_su_feature_flags_v1` JSON map or `ff_<key>` keys)
 *   3. URL query override (`?ff_<key>=1|0` in search or hash query string)
 */

export const FEATURE_FLAG_KEYS = [
  'enableAtlasRelief',
  'enableAdaptiveRender',
  'enableSceneControls',
  'enableMotionOptimization',
  'enableOfflinePwa',
  'enableEdgeAiWorker',
  'enableOnDeviceTts',
  'enableAdaptiveReview',
  'enablePracticeHub',
  'enableTeacherCopilot',
  'enableQaFunnel',
  'enableMicroRubric',
  'enableCurriculumPreview'
] as const;

export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];
export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export const FEATURE_FLAGS_STORAGE_KEY = 'cham_su_feature_flags_v1';

export const DEFAULT_FEATURE_FLAGS: Readonly<FeatureFlags> = Object.freeze({
  enableAtlasRelief: true,
  enableAdaptiveRender: true,
  enableSceneControls: true,
  enableMotionOptimization: true,
  enableOfflinePwa: true,
  enableEdgeAiWorker: true,
  enableOnDeviceTts: true,
  enableAdaptiveReview: true,
  enablePracticeHub: true,
  enableTeacherCopilot: true,
  enableQaFunnel: true,
  enableMicroRubric: true,
  enableCurriculumPreview: true
});

function parseFlagValue(raw: string | null | undefined): boolean | undefined {
  if (raw === null || raw === undefined) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') return true;
  if (normalized === '0' || normalized === 'false') return false;
  return undefined;
}

function readLocalStorageFlags(): Partial<FeatureFlags> {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return {};
  }
  const overrides: Partial<FeatureFlags> = {};
  try {
    const rawJson = window.localStorage.getItem(FEATURE_FLAGS_STORAGE_KEY);
    if (rawJson) {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        for (const key of FEATURE_FLAG_KEYS) {
          const val = parsed[key];
          if (typeof val === 'boolean') {
            overrides[key] = val;
          } else if (typeof val === 'string') {
            const coerced = parseFlagValue(val);
            if (coerced !== undefined) overrides[key] = coerced;
          }
        }
      }
    }
    for (const key of FEATURE_FLAG_KEYS) {
      const direct = parseFlagValue(window.localStorage.getItem(`ff_${key}`));
      if (direct !== undefined) {
        overrides[key] = direct;
      }
    }
  } catch {
    // Ignore restricted/corrupted storage; fall back cleanly to defaults and URL overrides.
  }
  return overrides;
}

function readQueryFlags(searchOverride?: string): Partial<FeatureFlags> {
  const overrides: Partial<FeatureFlags> = {};
  const queryStrings: string[] = [];

  if (typeof searchOverride === 'string') {
    queryStrings.push(searchOverride);
  } else if (typeof window !== 'undefined' && window.location) {
    if (window.location.search) {
      queryStrings.push(window.location.search);
    }
    // Hash-routed URLs may carry query params after `#/route?ff_...=0`.
    const hash = window.location.hash ?? '';
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      queryStrings.push(hash.slice(qIdx));
    }
  }

  for (const qs of queryStrings) {
    const params = new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : qs);
    for (const key of FEATURE_FLAG_KEYS) {
      const parsed = parseFlagValue(params.get(`ff_${key}`));
      if (parsed !== undefined) {
        overrides[key] = parsed;
      }
    }
  }

  return overrides;
}

/**
 * Resolve every feature flag using: default -> localStorage -> URL query `?ff_<key>=1|0`.
 */
export function resolveFeatureFlags(searchOverride?: string): FeatureFlags {
  return {
    ...DEFAULT_FEATURE_FLAGS,
    ...readLocalStorageFlags(),
    ...readQueryFlags(searchOverride)
  };
}

/**
 * Check whether a single feature flag is enabled.
 */
export function isFeatureEnabled(key: FeatureFlagKey, searchOverride?: string): boolean {
  return resolveFeatureFlags(searchOverride)[key];
}

/**
 * Persist a localStorage override for a single feature flag.
 */
export function setFeatureFlagOverride(key: FeatureFlagKey, value: boolean): FeatureFlags {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      const current = readLocalStorageFlags();
      current[key] = value;
      window.localStorage.setItem(FEATURE_FLAGS_STORAGE_KEY, JSON.stringify(current));
    } catch {
      // Storage unavailable (private mode or quota full): ignore write failure safely.
    }
  }
  return resolveFeatureFlags();
}

/**
 * Clear all localStorage feature flag overrides.
 */
export function resetFeatureFlagOverrides(): FeatureFlags {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      window.localStorage.removeItem(FEATURE_FLAGS_STORAGE_KEY);
      for (const key of FEATURE_FLAG_KEYS) {
        window.localStorage.removeItem(`ff_${key}`);
      }
    } catch {
      // Ignore storage restrictions.
    }
  }
  return resolveFeatureFlags();
}
