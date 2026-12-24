import { describe, expect, it } from 'vitest';
import { rippleGeometry } from './ripple';

describe('rippleGeometry', () => {
  const rect = { width: 6, height: 8, left: 15, top: 30 };

  it('centres the circle on the press relative to the host', () => {
    expect(rippleGeometry(rect, 18, 34)).toEqual({ size: 10, left: -2, top: -1 });
  });

  it.each([[15, 30], [21, 38], [15, 38], [21, 30]])('covers the opposite corner from (%i, %i)', (x, y) => {
    expect(rippleGeometry(rect, x, y)).toEqual({ size: 20, left: x - rect.left - 10, top: y - rect.top - 10 });
  });
});
