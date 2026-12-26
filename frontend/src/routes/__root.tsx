import { Link, Outlet, createRootRoute, useNavigate, useRouterState, type NotFoundRouteProps } from '@tanstack/react-router';
import { HelpCircle } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { currentUser, logout } from '../lib/auth';
import { forgetTeacherCode, isConfigured } from '../lib/class-session';
import { isAudioOn, toggleAudio } from '../lib/audio';
import { isFeatureEnabled } from '../config/featureFlags';
import { buildPrimaryNavItems } from '../lib/studyHubNav';
import { deviceSummary, setQuality, togglePresentation, useQuality } from '../lib/prefs';
import { endTransition, useTransitionState } from '../lib/transition';
import { Icon, PROTOTYPE_NOTICE } from '../components/ui';
import { useIndicator, usePresence } from '../lib/use-motion';

const TeacherAssistant = lazy(() => import('../components/TeacherAssistant'));
const LazyTeacherUiWalkthrough = lazy(() =>
  import('../components/teacher-guide/TeacherUiWalkthrough').then((m) => ({ default: m.TeacherUiWalkthrough }))
);
const LazyFeedbackDialog = lazy(() => import('../components/FeedbackDialog'));
const LazyDevDebugHud = lazy(() =>
  import('../components/DevDebugHud').then((m) => ({ default: m.DevDebugHud }))
);
// The 404 page has its own chunk (and CSS): it never weighs on the first load.
const LazyNotFoundPage = lazy(() => import('../components/not-found/NotFoundPage'));
const LazyDeviceBenchmarkPanel = lazy(() =>
  import('../features/benchmark/DeviceBenchmarkPanel').then((m) => ({ default: m.DeviceBenchmarkPanel }))
);

function isQueryParamEnabled(key: string): boolean {
  if (typeof window === 'undefined') return false;
  const check = (qs: string) => new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : qs).get(key) === '1';
  if (window.location.search && check(window.location.search)) return true;
  const hash = window.location.hash ?? '';
  const idx = hash.indexOf('?');
  return idx >= 0 && check(hash.slice(idx));
}

export const Route = createRootRoute({ component: RootLayout, notFoundComponent: NotFound });

const LOGO = './logo-icon.png';

function RootLayout() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const showHeader = path !== '/' && path !== '/fonttest' && Boolean(currentUser());
  const showDebugHud = isQueryParamEnabled('debug');
  const showBenchmark = isQueryParamEnabled('bench');
  const [feedback, setFeedback] = useState(false);
  const openFeedback = useCallback(() => setFeedback(true), []);
  const closeFeedback = useCallback(() => setFeedback(false), []);
  return (
    <>
      <aside className="global-notice-strip" aria-label="Lưu ý về nội dung">{PROTOTYPE_NOTICE}</aside>
      {showHeader && <Header onFeedback={openFeedback} />}
      <Outlet />
      {showHeader && currentUser()?.role === 'teacher' && isFeatureEnabled('enableTeacherCopilot') && (
        <Suspense fallback={null}><TeacherAssistant /></Suspense>
      )}
      <footer className="app-footer">
        <p>{PROTOTYPE_NOTICE}. Số liệu mô phỏng là giá trị minh họa từ các giả định của bài học, không phải sự thật lịch sử.</p>
        <p className="mt-1">Chạm Sử · bản thử nghiệm dành cho lớp học</p>
        {isConfigured() && (
          <button type="button" id="btn-feedback" className="btn btn-quiet btn-sm mt-1 underline" onClick={openFeedback}>Báo lỗi, góp ý</button>
        )}
      </footer>
      {feedback && <Suspense fallback={null}><LazyFeedbackDialog onClose={closeFeedback} /></Suspense>}
      <CinematicTransition />
      <RouteProgress />
      {showDebugHud && (
        <Suspense fallback={null}>
          <LazyDevDebugHud />
        </Suspense>
      )}
      {showBenchmark && (
        <Suspense fallback={null}>
          <LazyDeviceBenchmarkPanel />
        </Suspense>
      )}
    </>
  );
}

/** A thin bar while a route chunk or loader is pending; quick navigations (< 120 ms) never show it. */
function RouteProgress() {
  const pending = useRouterState({ select: (s) => s.status === 'pending' });
  const [phase, setPhase] = useState<'idle' | 'loading' | 'done'>('idle');
  useEffect(() => {
    if (pending) {
      const timer = setTimeout(() => setPhase('loading'), 120);
      return () => clearTimeout(timer);
    }
    setPhase((p) => (p === 'loading' ? 'done' : 'idle'));
  }, [pending]);
  useEffect(() => {
    if (phase !== 'done') return;
    const timer = setTimeout(() => setPhase('idle'), 420);
    return () => clearTimeout(timer);
  }, [phase]);
  return <div className="route-progress" data-phase={phase} aria-hidden="true" />;
}

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return ref;
}

function Header({ onFeedback }: { onFeedback: () => void }) {
  const user = currentUser()!;
  const navigate = useNavigate();
  const quality = useQuality();
  const [menu, setMenu] = useState<'tools' | 'user' | null>(null);
  const [audio, setAudio] = useState(isAudioOn());
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const [walkthroughSeen, setWalkthroughSeen] = useState(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage?.getItem('cham_su_teacher_walkthrough_seen_v1') === '1';
    } catch {
      return false;
    }
  });
  const close = () => setMenu(null);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navRef = useIndicator<HTMLElement>(path);
  const toolsMenu = usePresence(menu === 'tools');
  const userMenu = usePresence(menu === 'user');
  const toolsRef = useDismiss(menu === 'tools', close);
  const userRef = useDismiss(menu === 'user', close);
  useEffect(() => {
    const leavePresentation = () => document.documentElement.classList.remove('presentation-mode');
    const onChange = () => { if (!document.fullscreenElement) leavePresentation(); };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      leavePresentation();
    };
  }, []);
  const hub = user.role === 'teacher' ? '/teacher' : '/student';
  const nav = buildPrimaryNavItems(user.role, {
    enableAdaptiveReview: isFeatureEnabled('enableAdaptiveReview'),
    enablePracticeHub: isFeatureEnabled('enablePracticeHub'),
    enableTeacherCopilot: isFeatureEnabled('enableTeacherCopilot')
  });
  // Keep a single unified "Hướng dẫn" spotlight button in Teacher mode (never duplicate a /guide nav link beside it).
  const desktopNav = user.role === 'teacher' ? nav.filter((item) => item.to !== '/guide') : nav;

  return (
    <>
      <header id="main-header" className="app-header">
        <div className="mx-auto flex h-16 max-w-[90rem] items-center gap-3 px-4">
          <Link to={hub} className="flex shrink-0 items-center gap-3 no-underline" aria-label="Chạm Sử, về trang chính">
            <img src={LOGO} alt="" width={40} height={40} className="h-10 w-10 shrink-0 object-contain" />
            <span className="font-heading text-xl font-bold whitespace-nowrap text-[#e8c26b]">Chạm Sử</span>
          </Link>
          <nav ref={navRef} className="hdr-nav ind-host ind-pill ml-2 hidden items-center gap-1 min-[68rem]:flex" aria-label="Điều hướng chính">
            {desktopNav.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="nav-link inline-flex min-h-[44px] items-center"
                activeOptions={{ exact: false, includeSearch: false }}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="relative ml-auto flex shrink-0 items-center gap-1">
            {user.role === 'teacher' && (
              <button
                type="button"
                id="btn-teacher-walkthrough"
                className="header-tool relative"
                aria-label="Hướng dẫn sử dụng giao diện giáo viên"
                aria-expanded={walkthroughOpen}
                title="Hướng dẫn sử dụng giao diện giáo viên"
                onClick={() => {
                  setMenu(null);
                  setWalkthroughOpen(true);
                }}
              >
                <HelpCircle size={18} aria-hidden="true" />
                <span className="hidden sm:inline">Hướng dẫn</span>
                {!walkthroughSeen && (
                  <span
                    className="absolute right-1.5 top-2 h-2 w-2 rounded-full bg-[#C8A96A]"
                    aria-hidden="true"
                  />
                )}
              </button>
            )}
            <div ref={toolsRef}>
            {/* Below 68rem the main nav lives in this menu, so it must look like a menu (☰ "Menu"), not like settings. */}
            <button type="button" className="header-tool" aria-label="Menu và tuỳ chọn" title="Menu và tuỳ chọn" aria-expanded={menu === 'tools'} aria-haspopup="true" onClick={() => setMenu(menu === 'tools' ? null : 'tools')}>
              <span className="inline-flex min-[68rem]:hidden"><Icon name="menu" /></span>
              <span className="hidden min-[68rem]:inline-flex"><Icon name="sliders" /></span>
              <span className="hidden sm:inline min-[68rem]:hidden">Menu</span>
              <span className="hidden min-[68rem]:inline">Tuỳ chọn</span>
            </button>
            {toolsMenu.present && (
              <div className="menu-popover" role="menu" data-state={toolsMenu.closing ? 'closing' : 'open'}>
                <div className="min-[68rem]:hidden">
                  {nav.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="menu-item min-h-[44px] no-underline"
                      activeOptions={{ exact: false, includeSearch: false }}
                      role="menuitem"
                      onClick={close}
                    >
                      {item.label}
                    </Link>
                  ))}
                  <div className="rule-top my-1" />
                </div>
                <button type="button" id="btn-toggle-audio" className="menu-item" role="menuitemcheckbox" aria-checked={audio} onClick={() => setAudio(toggleAudio())}>
                  <span className="flex items-center gap-2"><Icon name={audio ? 'sound' : 'mute'} /> Âm thanh sa bàn</span>
                  <span className="t-sm muted">{audio ? 'Bật' : 'Tắt'}</span>
                </button>
                <button type="button" id="btn-toggle-quality" className="menu-item" role="menuitem" onClick={() => setQuality(quality === 'high' ? 'low' : 'high')}>
                  <span className="flex items-center gap-2"><Icon name="gauge" /> Đồ hoạ</span>
                  <span className="t-sm muted">{quality === 'high' ? 'Cao' : 'Thấp (máy yếu)'}</span>
                </button>
                <p className="px-3 pb-1 t-xs muted" aria-live="polite">Thiết bị: {deviceSummary()}</p>
                <button type="button" id="btn-toggle-presentation" className="menu-item" role="menuitem" onClick={() => (togglePresentation(), close())}>
                  <span className="flex items-center gap-2"><Icon name="screen" /> Chiếu lên lớp</span>
                  <span className="t-sm muted">Esc để thoát</span>
                </button>
              </div>
            )}
          </div>
          <div ref={userRef}>
            <button type="button" className="header-tool classroom-user" aria-label={`Tài khoản ${user.roleLabel.toLowerCase()}`} aria-expanded={menu === 'user'} aria-haspopup="true" onClick={() => setMenu(menu === 'user' ? null : 'user')}>
              <Icon name="user" /> <span className="hidden sm:inline">{user.roleLabel}</span>
            </button>
            {userMenu.present && (
              <div className="menu-popover" role="menu" data-state={userMenu.closing ? 'closing' : 'open'}>
                <div className="px-3 py-2">
                  <p className="font-semibold">{user.displayName}</p>
                  <p className="t-sm muted">{user.roleLabel}</p>
                </div>
                {isConfigured() && (
                  <button type="button" id="btn-menu-feedback" className="menu-item" role="menuitem" onClick={() => (close(), onFeedback())}>
                    <span className="flex items-center gap-2"><Icon name="warning" /> Báo lỗi, góp ý</span>
                  </button>
                )}
                <button
                  type="button"
                  id="btn-logout"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    // The next person at a shared computer must not get the teacher role with one tap.
                    if (user.role === 'teacher') forgetTeacherCode();
                    logout();
                    navigate({ to: '/', search: {} });
                  }}
                >
                  <span className="flex items-center gap-2"><Icon name="logout" /> Đăng xuất</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
      {user.role === 'teacher' && walkthroughOpen && (
        <Suspense fallback={null}>
          <LazyTeacherUiWalkthrough
            onClose={() => {
              setWalkthroughOpen(false);
              setWalkthroughSeen(true);
            }}
          />
        </Suspense>
      )}
    </>
  );
}

function CinematicTransition() {
  const { active, title } = useTransitionState();
  return (
    <div id="cinematic-transition" className={`cinematic-transition${active ? ' active' : ''}`} aria-hidden={!active} role="presentation">
      {active && (
        <>
          <img src="./logo-full.png" alt="Chạm Sử" className="h-20 w-auto object-contain" />
          <h2 className="t-3xl font-semibold">{title}</h2>
          <span className="transition-rule" />
          <button type="button" id="btn-skip-transition" className="btn btn-quiet mt-4 !text-page underline" onClick={endTransition}>
            Bỏ qua · Đi đến bài học
          </button>
        </>
      )}
    </div>
  );
}

/** Any unknown path, and `notFound()` thrown by a loader (a lesson id that does not exist). */
function NotFound({ data }: NotFoundRouteProps) {
  return (
    <Suspense fallback={<main id="view-not-found" className="app-view nf-loading" aria-busy="true" />}>
      <LazyNotFoundPage data={data} />
    </Suspense>
  );
}
