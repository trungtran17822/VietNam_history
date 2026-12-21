import { describe, expect, it } from 'vitest';
import { activeRoutes, routeEmphasis, routeMuted, routeWindow } from './emphasis';

const route = { from: 0.2, to: 0.4 };

describe('route emphasis', () => {
  it('is off before the route starts and on while it is narrated', () => {
    expect(routeEmphasis(route, 0.1)).toBe(0);
    expect(routeEmphasis(route, 0.3)).toBe(1);
    expect(routeEmphasis(route, 0.39)).toBe(1);
  });

  it('eases off after the route ends and mutes it for good', () => {
    const mid = routeEmphasis(route, 0.4 + 0.2 * 0.3); // 30% of the route's duration after its end
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(routeEmphasis(route, 0.4 + 0.2 * 1.7)).toBe(0);
    expect(routeMuted(route, 0.3)).toBe(0);
    expect(routeMuted(route, 0.4 + 0.2 * 1.7)).toBe(1);
  });

  it('treats an instant route as narrated for a short window', () => {
    const instant = { from: 0.5, to: 0.5 };
    expect(routeEmphasis(instant, 0.52)).toBe(1);
    expect(routeEmphasis(instant, 0.9)).toBe(0);
    expect(routeWindow(instant, 0.5)).toBe(0);
  });

  it('lists the active routes', () => {
    const routes = [{ from: 0, to: 0.1 }, { from: 0.45, to: 0.6 }, { from: 0.7, to: 0.9 }];
    expect(activeRoutes(routes, 0.5)).toEqual([routes[1]]);
    expect(activeRoutes(routes, 0.95)).toEqual([routes[2]]);
  });
});
