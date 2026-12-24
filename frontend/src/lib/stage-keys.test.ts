import { describe, expect, it } from 'vitest';
import { stepKeyDelta } from './stage-keys';

const key = (k: string, over: Record<string, unknown> = {}) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, target: null, ...over }) as Parameters<typeof stepKeyDelta>[0];
const inField = { closest: (sel: string) => (sel.includes('input') ? {} : null) };

describe('clicker keys in the 6-stage loop', () => {
  it('PageDown goes forward, PageUp goes back', () => {
    expect(stepKeyDelta(key('PageDown'))).toBe(1);
    expect(stepKeyDelta(key('PageUp'))).toBe(-1);
  });
  it('arrows, modified keys, handled keys and typing in a field never move the step', () => {
    expect(stepKeyDelta(key('ArrowRight'))).toBe(0);
    expect(stepKeyDelta(key('PageDown', { ctrlKey: true }))).toBe(0);
    expect(stepKeyDelta(key('PageDown', { defaultPrevented: true }))).toBe(0);
    expect(stepKeyDelta(key('PageDown', { target: inField }))).toBe(0);
  });
});
