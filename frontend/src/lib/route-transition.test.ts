import { describe, expect, it } from 'vitest';
import { pageTransitionTypes } from './route-transition';

const at = (pathname: string) => ({ pathname });

describe('pageTransitionTypes', () => {
  it('animates an ordinary page change', () => {
    expect(pageTransitionTypes({ fromLocation: at('/teacher'), toLocation: at('/lesson/x'), pathChanged: true })).toEqual(['page', 'forward']);
    expect(pageTransitionTypes({ toLocation: at('/teacher'), pathChanged: true })).toEqual(['page', 'lateral']);
  });

  it('tells the direction: deeper is forward, shallower is back, same level is lateral', () => {
    expect(pageTransitionTypes({ fromLocation: at('/lesson/x'), toLocation: at('/lesson/x/interactive'), pathChanged: true })).toEqual(['page', 'forward']);
    expect(pageTransitionTypes({ fromLocation: at('/lesson/x/interactive'), toLocation: at('/lesson/x'), pathChanged: true })).toEqual(['page', 'back']);
    expect(pageTransitionTypes({ fromLocation: at('/lesson/x'), toLocation: at('/teacher'), pathChanged: true })).toEqual(['page', 'back']);
    expect(pageTransitionTypes({ fromLocation: at('/teacher'), toLocation: at('/practice'), pathChanged: true })).toEqual(['page', 'lateral']);
  });

  it('never animates a search-only change', () => {
    expect(pageTransitionTypes({ fromLocation: at('/atlas'), toLocation: at('/atlas'), pathChanged: false })).toBe(false);
    expect(pageTransitionTypes({ fromLocation: at('/teacher'), toLocation: at('/teacher'), pathChanged: false })).toBe(false);
  });

  it('skips the transition into and out of the atlas', () => {
    expect(pageTransitionTypes({ fromLocation: at('/atlas'), toLocation: at('/lesson/ngoc-hoi-ha-hoi-1789'), pathChanged: true })).toBe(false);
    expect(pageTransitionTypes({ fromLocation: at('/lesson/x'), toLocation: at('/atlas'), pathChanged: true })).toBe(false);
  });

  it('never animates on low graphics', () => {
    expect(pageTransitionTypes({ fromLocation: at('/teacher'), toLocation: at('/lesson/x'), pathChanged: true }, true)).toBe(false);
    expect(pageTransitionTypes({ fromLocation: at('/teacher'), toLocation: at('/lesson/x'), pathChanged: true }, false)).toEqual(['page', 'forward']);
  });

  it('matches the atlas path only, not a look-alike prefix', () => {
    expect(pageTransitionTypes({ fromLocation: at('/atlas-old'), toLocation: at('/teacher'), pathChanged: true })).toEqual(['page', 'lateral']);
  });
});
