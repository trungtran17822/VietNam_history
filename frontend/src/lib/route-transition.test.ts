import { describe, expect, it } from 'vitest';
import { pageTransitionTypes } from './route-transition';

const at = (pathname: string) => ({ pathname });

describe('pageTransitionTypes', () => {
  it('animates an ordinary page change', () => {
    expect(pageTransitionTypes({ fromLocation: at('/teacher'), toLocation: at('/lesson/x'), pathChanged: true })).toEqual(['page']);
    expect(pageTransitionTypes({ toLocation: at('/teacher'), pathChanged: true })).toEqual(['page']);
  });

  it('never animates a search-only change', () => {
    expect(pageTransitionTypes({ fromLocation: at('/atlas'), toLocation: at('/atlas'), pathChanged: false })).toBe(false);
    expect(pageTransitionTypes({ fromLocation: at('/teacher'), toLocation: at('/teacher'), pathChanged: false })).toBe(false);
  });

  it('skips the transition into and out of the atlas', () => {
    expect(pageTransitionTypes({ fromLocation: at('/atlas'), toLocation: at('/lesson/ngoc-hoi-ha-hoi-1789'), pathChanged: true })).toBe(false);
    expect(pageTransitionTypes({ fromLocation: at('/lesson/x'), toLocation: at('/atlas'), pathChanged: true })).toBe(false);
  });

  it('matches the atlas path only, not a look-alike prefix', () => {
    expect(pageTransitionTypes({ fromLocation: at('/atlas-old'), toLocation: at('/teacher'), pathChanged: true })).toEqual(['page']);
  });
});
