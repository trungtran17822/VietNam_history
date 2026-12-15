import { createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense, useCallback } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { requireUser } from '../lib/guards';
import { decodeAtlasState, encodeAtlasState, type AtlasSearch } from '../features/atlas/search';

const LazyAtlasWorkspace = lazy(() => import('../features/atlas/AtlasWorkspace'));
const LazyIllustrationAtlas = lazy(() =>
  import('../features/atlas/IllustrationAtlas').then((m) => ({ default: m.IllustrationAtlas }))
);

function AtlasSkeleton() {
  return (
    <main
      aria-busy="true"
      className="mx-auto flex min-h-[70vh] max-w-4xl flex-col items-center justify-center gap-4 px-4 py-16 text-center"
    >
      <div className="h-12 w-12 animate-pulse rounded-full border-4 border-[#0A2920]/20 border-t-[#0A2920]" />
      <p className="font-serif text-lg font-semibold text-[#0A2920]">Đang tải Atlas Lịch sử & Địa lí Việt Nam…</p>
      <p className="text-xs text-[#0A2920]/70">Đang chuẩn bị bản đồ và danh sách địa danh.</p>
    </main>
  );
}

// #/atlas?place=<id>&kind=<kind,kind>&q=<text>: shareable state. No three.js on this route while the 3D map is on hold.
export const Route = createFileRoute('/atlas')({
  beforeLoad: requireUser(),
  validateSearch: (raw: Record<string, unknown>): AtlasSearch => encodeAtlasState(decodeAtlasState(raw)),
  component: AtlasRoute,
});

function AtlasRoute() {
  const View = isFeatureEnabled('enableAtlasRelief') ? LazyAtlasWorkspace : LazyIllustrationAtlas;
  const navigate = Route.useNavigate();
  const onSearch = useCallback((search: AtlasSearch, replace?: boolean) => {
    void navigate({ search, replace, resetScroll: false, viewTransition: false });
  }, [navigate]);
  return (
    <Suspense fallback={<AtlasSkeleton />}>
      <View search={Route.useSearch()} onSearch={onSearch} />
    </Suspense>
  );
}
