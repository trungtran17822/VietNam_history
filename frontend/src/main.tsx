import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createHashHistory, createRouter } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initStorage } from './lib/storage';
import { routeTree } from './routeTree.gen';
import './styles.css';
import './classroom.css';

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

// Page changes run inside document.startViewTransition (styles.css "Route transitions"); search-only
// changes such as the atlas query do not, so the map never freezes behind a snapshot.
const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultPreload: 'intent',
  scrollRestoration: true,
  defaultViewTransition: { types: ({ pathChanged }) => (pathChanged ? ['page'] : false) }
});
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

// Only the class session talks to a server; lesson data is local.
const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true, staleTime: 0 } } });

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

// CS-04: cache the app shell so a second visit (or a whole class opening the same lesson) loads from the device.
// Only in a production build: the dev server must never serve a stale page.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      /* no service worker (private mode, old browser): the app works without it */
    });
  });
}
