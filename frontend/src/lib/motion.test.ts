import { describe, expect, it } from 'vitest';
import { directionOf, exitDuration, indexOfKey, indicatorVars, routeDepth, routeDirection, staggerDelay } from './motion';

describe('directionOf', () => {
  it('moves forward to a later item and back to an earlier one', () => {
    expect(directionOf(0, 2)).toBe('forward');
    expect(directionOf(3, 1)).toBe('back');
  });
  it('is none for the same item or an unknown one', () => {
    expect(directionOf(2, 2)).toBe('none');
    expect(directionOf(-1, 2)).toBe('none');
    expect(directionOf(1, Number.NaN)).toBe('none');
  });
  it('works with indexOfKey', () => {
    const tabs = ['content', 'questions', 'simulation'];
    expect(directionOf(indexOfKey(tabs, 'content'), indexOfKey(tabs, 'simulation'))).toBe('forward');
    expect(directionOf(indexOfKey(tabs, 'content'), indexOfKey(tabs, 'missing'))).toBe('none');
  });
});

describe('routeDepth / routeDirection', () => {
  it('ranks login < dashboards < lesson < lesson sub-views', () => {
    expect(routeDepth('/')).toBe(0);
    expect(routeDepth('/teacher')).toBe(1);
    expect(routeDepth('/atlas')).toBe(1);
    expect(routeDepth('/lesson/ngoc-hoi')).toBe(2);
    expect(routeDepth('/lesson/ngoc-hoi/interactive')).toBe(3);
    expect(routeDepth('/lesson/ngoc-hoi/edit?x=1')).toBe(3);
    expect(routeDepth(undefined)).toBe(0);
  });
  it('goes forward when going deeper, back when coming up, lateral otherwise', () => {
    expect(routeDirection('/teacher', '/lesson/x')).toBe('forward');
    expect(routeDirection('/lesson/x', '/lesson/x/interactive')).toBe('forward');
    expect(routeDirection('/lesson/x/interactive', '/lesson/x')).toBe('back');
    expect(routeDirection('/lesson/x', '/teacher')).toBe('back');
    expect(routeDirection('/teacher', '/practice')).toBe('lateral');
    expect(routeDirection(undefined, '/teacher')).toBe('lateral');
  });
});

describe('staggerDelay', () => {
  it('grows by a step and is capped', () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(1)).toBe(22);
    expect(staggerDelay(2)).toBe(44);
    expect(staggerDelay(50)).toBe(100);
    expect(staggerDelay(-3)).toBe(0);
  });
  it('keeps the whole entrance within 300 ms with a 200 ms animation', () => {
    expect(staggerDelay(999) + 200).toBeLessThanOrEqual(300);
  });
});

describe('exitDuration', () => {
  it('is zero for reduced motion and never negative', () => {
    expect(exitDuration(140, true)).toBe(0);
    expect(exitDuration(140, false)).toBe(140);
    expect(exitDuration(-5, false)).toBe(0);
  });
});

describe('indicatorVars', () => {
  it('hides the indicator without an active item or with an empty box', () => {
    expect(indicatorVars(null)).toEqual({ '--ind-o': '0' });
    expect(indicatorVars({ x: 4, y: 0, w: 0, h: 20 })).toEqual({ '--ind-o': '0' });
  });
  it('places it on the box', () => {
    expect(indicatorVars({ x: 10.123, y: 2, w: 80, h: 44 })).toEqual({
      '--ind-x': '10.12px', '--ind-y': '2px', '--ind-w': '80px', '--ind-h': '44px', '--ind-o': '1'
    });
  });
});
