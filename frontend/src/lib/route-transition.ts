// Which page changes run inside document.startViewTransition (main.tsx, styles.css "Route transitions").
//
// A view transition captures the old page before the new one may render. The atlas relief map is a
// very large clipped raster with vector coast and borders; on a software rasteriser (school PCs without
// GPU acceleration, SwiftShader in CI) one frame of it takes seconds, and the lesson opened from an atlas
// card appeared only after that capture (CI run 49725268952: more than 8 s). Changes into or out of
// such a page skip the transition and swap at once; search-only changes never animate.

/** Route paths whose page is too heavy to snapshot for a transition. */
const HEAVY_PATHS = ['/atlas'];

const isHeavy = (pathname: string | undefined) =>
  pathname !== undefined && HEAVY_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export interface LocationChange {
  fromLocation?: { pathname: string };
  toLocation: { pathname: string };
  pathChanged: boolean;
}

/** View-transition types for TanStack Router's `defaultViewTransition.types`; false = no transition. */
export function pageTransitionTypes({ fromLocation, toLocation, pathChanged }: LocationChange): string[] | false {
  if (!pathChanged) return false;
  if (isHeavy(fromLocation?.pathname) || isHeavy(toLocation.pathname)) return false;
  return ['page'];
}
