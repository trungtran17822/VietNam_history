// Pure helpers behind the motion system (styles: src/motion.css, hooks: lib/use-motion.ts).
// No DOM, no React: everything here is unit-tested in motion.test.ts.

export type Direction = 'forward' | 'back' | 'none';

/** Which way content should travel when an ordered control (tab, stage, nav item) moves from `from` to `to`. */
export function directionOf(from: number, to: number): Direction {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to < 0 || from === to) return 'none';
  return to > from ? 'forward' : 'back';
}

/** Position of a key in an ordered list; -1 when it is missing (so `directionOf` answers 'none'). */
export function indexOfKey(keys: readonly string[], key: string): number {
  return keys.indexOf(key);
}

/**
 * How deep a path sits in the app: the login page is 0, the dashboards and other top-level pages 1, a lesson 2
 * and a lesson's edit / preview / 6-stage views 3. Going to a deeper page is "forward", to a shallower one "back".
 */
export function routeDepth(pathname: string | undefined): number {
  if (!pathname) return 0;
  const parts = pathname.split('?')[0]!.split('/').filter(Boolean);
  if (parts.length === 0) return 0;
  if (parts[0] === 'lesson') return Math.min(parts.length, 3); // /lesson/x = 2, /lesson/x/edit = 3
  return 1;
}

export type RouteDirection = 'forward' | 'back' | 'lateral';

export function routeDirection(from: string | undefined, to: string): RouteDirection {
  if (from === undefined) return 'lateral';
  const a = routeDepth(from);
  const b = routeDepth(to);
  if (b > a) return 'forward';
  if (b < a) return 'back';
  return 'lateral';
}

/** Stagger: delay of the i-th entering item. Capped so a long list never takes more than `maxMs` to settle. */
export function staggerDelay(index: number, stepMs = 22, maxMs = 100): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  return Math.min(Math.round(index * stepMs), maxMs);
}

/** How long an exit animation is held before unmounting; zero when the person asked for reduced motion. */
export function exitDuration(ms: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : Math.max(0, Math.round(ms));
}

export interface Box { x: number; y: number; w: number; h: number }

/** CSS custom properties that place the sliding indicator; hidden (opacity 0) when there is no active item. */
export function indicatorVars(box: Box | null): Record<string, string> {
  if (!box || box.w <= 0 || box.h <= 0) return { '--ind-o': '0' };
  const px = (n: number) => `${Math.round(n * 100) / 100}px`;
  return { '--ind-x': px(box.x), '--ind-y': px(box.y), '--ind-w': px(box.w), '--ind-h': px(box.h), '--ind-o': '1' };
}
