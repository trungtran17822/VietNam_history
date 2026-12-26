import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createHashHistory, createRouter } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorPage } from './components/ErrorPage';
import { isFeatureEnabled } from './config/featureFlags';
import { installErrorCapture } from './lib/feedback';
import { deviceProfile, subscribeQuality } from './lib/prefs';
import { installRipple } from './lib/ripple';
import { pageTransitionTypes } from './lib/route-transition';
import { initStorage } from './lib/storage';
import { routeTree } from './routeTree.gen';
import './styles.css';
import './classroom.css';
import './motion.css';

// TanStack Router only awaits `updateCallbackDone` of the transition it starts. When the browser skips a
// transition (the viewport was resized or the page hidden while it was captured, a newer navigation took
// its place) it rejects `ready` with InvalidStateError / AbortError / TimeoutError and nobody listens, so
// the page reports "Transition was aborted because of invalid state. Viewport size changed" as an unhandled
// rejection although the navigation itself went through. Treat those three as the normal "skipped" outcome.
// Any other rejection is re-thrown unchanged, and an error thrown by the update callback still reaches
// the router through `updateCallbackDone`, which is left alone.
function tolerateSkippedViewTransitions() {
  const doc = document as Document & { startViewTransition?: (...args: unknown[]) => ViewTransition };
  const original = doc.startViewTransition;
  if (typeof original !== 'function') return;
  const skipped = (reason: unknown) =>
    reason instanceof DOMException && ['AbortError', 'InvalidStateError', 'TimeoutError'].includes(reason.name);
  doc.startViewTransition = function (this: Document, ...args: unknown[]) {
    const transition = original.apply(this, args);
    for (const key of ['ready', 'finished'] as const) {
      transition[key].catch((reason: unknown) => {
        if (!skipped(reason)) throw reason;
      });
    }
    return transition;
  };
}
tolerateSkippedViewTransitions();

installErrorCapture();

const syncMotionQuality = () => {
  document.documentElement.dataset.motion = deviceProfile().quality === 'low' ? 'lite' : 'full';
};
syncMotionQuality();
subscribeQuality(syncMotionQuality);
if (isFeatureEnabled('enableMotionOptimization')) {
  document.documentElement.classList.add('interaction-motion');
  installRipple();
}

// Page changes run inside document.startViewTransition (styles.css "Route transitions"); search-only
// changes such as the atlas query do not, so the map never freezes behind a snapshot. Changes into or
// out of the atlas skip it too: capturing the relief map takes seconds without GPU raster
// (lib/route-transition.ts). On low graphics (no GPU, weak GPU, or "Đồ hoạ: Thấp") no page change animates.
const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultPreload: 'intent',
  defaultErrorComponent: ErrorPage,
  scrollRestoration: true,
  defaultViewTransition: { types: (change) => pageTransitionTypes(change, deviceProfile().quality === 'low') }
});
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

// Only the class session talks to a server; lesson data is local.
const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true, staleTime: 0 } } });

// CS-00 hotfix: a lazy route chunk can fail to load when the browser holds an old page (a stale service worker
// cache, or a tab left open across a deploy) and the new deploy has replaced the chunk: "Failed to fetch
// dynamically imported module". The service worker no longer caches HTML, but a tab opened before the fix, or a
// flaky network, can still hit it. Reload once (guarded by a session flag, so a real outage never loops) to pick
// up the current page and its chunks.
function recoverFromStaleChunk() {
  const KEY = 'cham_su_chunk_reload';
  const stale = (reason: unknown) => {
    const text = reason instanceof Error ? `${reason.name} ${reason.message}` : String(reason);
    return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(text);
  };
  const reloadOnce = () => {
    try {
      if (sessionStorage.getItem(KEY)) return; // already reloaded once this session: a real failure, not a stale chunk
      sessionStorage.setItem(KEY, '1');
    } catch {
      return; // no sessionStorage: do not risk a reload loop
    }
    location.reload();
  };
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    reloadOnce();
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (stale(event.reason)) reloadOnce();
  });
}
recoverFromStaleChunk();

async function start() {
  // v1 links were '#lesson/<id>'.
  if (/^#lesson\//.test(location.hash)) location.replace(`#/${location.hash.slice(1)}`);
  await initStorage();
  createRoot(document.getElementById('app')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>
  );
}
start();

// CS-04 + Phase 4 + Phase 10: cache the app shell & verified compiled packs when enableOfflinePwa is enabled.
// Only register Service Worker in Secure Contexts (HTTPS / localhost); on HTTP LAN (`http://192.168.x.x`),
// the app gracefully degrades to IndexedDB Offline Cache without throwing or warning.
if (
  import.meta.env.PROD &&
  isFeatureEnabled('enableOfflinePwa') &&
  typeof window !== 'undefined' &&
  window.isSecureContext &&
  'serviceWorker' in navigator
) {
  const registerSw = () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      /* Graceful fallback: LAN Offline (IndexedDB) remains active */
    });
  };
  if (document.readyState === 'complete') {
    registerSw();
  } else {
    window.addEventListener('load', registerSw, { once: true });
  }
}
