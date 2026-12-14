import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  FEATURE_FLAGS_STORAGE_KEY,
  isFeatureEnabled,
  resetFeatureFlagOverrides,
  resolveFeatureFlags,
  setFeatureFlagOverride
} from './featureFlags';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

describe('featureFlags', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: storage,
        location: { search: '', hash: '' }
      }
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: originalWindow
    });
  });

  it('defaults all 10 flags to true', () => {
    expect(FEATURE_FLAG_KEYS).toHaveLength(10);
    const flags = resolveFeatureFlags();
    expect(flags).toEqual(DEFAULT_FEATURE_FLAGS);
    for (const key of FEATURE_FLAG_KEYS) {
      expect(flags[key]).toBe(true);
    }
  });

  it('applies priority default -> localStorage -> URL query ?ff_<key>=1|0', () => {
    setFeatureFlagOverride('enableAdaptiveRender', false);
    setFeatureFlagOverride('enableOnDeviceTts', false);
    expect(isFeatureEnabled('enableAdaptiveRender')).toBe(false);
    expect(isFeatureEnabled('enableOnDeviceTts')).toBe(false);

    // URL query overrides localStorage
    const resolved = resolveFeatureFlags('?ff_enableAdaptiveRender=1&ff_enableMicroRubric=0');
    expect(resolved.enableAdaptiveRender).toBe(true);
    expect(resolved.enableOnDeviceTts).toBe(false);
    expect(resolved.enableMicroRubric).toBe(false);
    expect(resolved.enableEdgeAiWorker).toBe(true);

    resetFeatureFlagOverrides();
    expect(window.localStorage.getItem(FEATURE_FLAGS_STORAGE_KEY)).toBeNull();
    expect(isFeatureEnabled('enableOnDeviceTts')).toBe(true);
  });

  it('reads hash query parameters for hash-routed URLs', () => {
    (window.location as { search: string; hash: string }).hash = '#/lesson/bai-1-lien-xo?ff_enableOfflinePwa=0&ff_enableQaFunnel=1';
    const resolved = resolveFeatureFlags();
    expect(resolved.enableOfflinePwa).toBe(false);
    expect(resolved.enableQaFunnel).toBe(true);
  });
});
