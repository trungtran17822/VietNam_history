import { Link, createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense, useCallback, useMemo } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { requireUser } from '../lib/guards';
import { decodeAtlasState, encodeAtlasState, type AtlasSearch } from '../features/atlas/search';
import {
  STUDY_HUB_TABS,
  clearRemediationReturnTab,
  readRemediationReturnTab
} from '../lib/studyHubNav';
import { Icon } from '../components/ui';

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
      <p className="font-heading text-lg font-semibold text-[#0A2920]">Đang tải Atlas Lịch sử & Địa lí Việt Nam…</p>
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
  const search = Route.useSearch();
  const returnTab = useMemo(() => readRemediationReturnTab(), [search.place]);
  const returnLabel = returnTab
    ? STUDY_HUB_TABS.find((t) => t.id === returnTab)?.label ?? 'Tổng hợp & Luyện đề'
    : null;
  const onSearch = useCallback((nextSearch: AtlasSearch, replace?: boolean) => {
    void navigate({ search: nextSearch, replace, resetScroll: false, viewTransition: false });
  }, [navigate]);
  return (
    <>
      {returnTab && returnLabel && (
        <div className="no-print border-b border-[#C8A96A]/50 bg-[#0A2920] px-4 py-2 text-[#F7F3EA]">
          <div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[#F7F3EA]/85">
              Đang xem địa danh chữa lỗi từ <strong>{returnLabel}</strong>
            </span>
            <Link
              to="/review"
              search={{ tab: returnTab }}
              onClick={() => clearRemediationReturnTab()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#C8A96A]/75 bg-white/10 px-3 py-1.5 text-xs font-semibold text-[#E6C77A] no-underline hover:bg-white/20"
            >
              <Icon name="back" /> Quay lại {returnLabel}
            </Link>
          </div>
        </div>
      )}
      <Suspense fallback={<AtlasSkeleton />}>
        <View search={search} onSearch={onSearch} />
      </Suspense>
    </>
  );
}
