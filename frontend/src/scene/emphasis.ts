// Which route the narration is on right now. Pure (no three.js, no DOM): look.ts reads it to draw the
// active arrow thick and glowing and the finished ones muted, and the GLSL in look.ts repeats the same
// formula (`emphasis()` in the arrow shader), so keep the two in step.
import type { Scene } from '../lib/lesson-schema';

type Route = Pick<Scene['routes'][number], 'from' | 'to'>;

/** How long (in timeline progress) a route with no duration counts as "being narrated". */
export const INSTANT_WINDOW = 0.08;
/** After a route finishes it stays emphasised for this share of its own duration, then fades to muted. */
export const AFTERGLOW = 1.6;
/** The active arrow is this much (1 + EMPHASIS_GROWTH) times as wide and as long in the head. */
export const EMPHASIS_GROWTH = 0.9;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Progress through the route's own window, uncapped: < 0 before it starts, 1 at its end, > 1 after. */
export function routeWindow(route: Route, time: number): number {
  const duration = route.to - route.from;
  return (time - route.from) / (duration > 0 ? duration : INSTANT_WINDOW);
}

/** 0 before the route starts, 1 while it is narrated, easing back to 0 once it is done. */
export function routeEmphasis(route: Route, time: number): number {
  const raw = routeWindow(route, time);
  return smooth(0, 0.02, raw) * (1 - smooth(1, AFTERGLOW, raw));
}

/** 0 until the route finishes, 1 once it is long past: finished arrows stay on the table but muted. */
export function routeMuted(route: Route, time: number): number {
  return smooth(1, AFTERGLOW, routeWindow(route, time));
}

/** The routes being narrated at `time` (emphasis above a small threshold). */
export function activeRoutes<T extends Route>(routes: readonly T[], time: number): T[] {
  return routes.filter((r) => routeEmphasis(r, time) > 0.05);
}
