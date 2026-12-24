// The 404 page (TanStack Router notFoundComponent): adapted from the "fun 404" template. Two tall 4s and, as the 0,
// an ivory oval with the Đông Sơn drum face turning in it. Under them: what was not found, lessons that look like
// what the reader meant (typed links, preloaded on hover), a way home and a way back.
import { Link, useCanGoBack, useLocation, useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { currentUser } from '../../lib/auth';
import { hubOf } from '../../lib/guards';
import { lessonIdOf, suggestLessons } from '../../lib/not-found';
import { getAllLessons, isVisibleForStudent } from '../../lib/storage';
import { Icon } from '../ui';
import './not-found.css';

/** `notFound({ data })` from a lesson loader names the lesson that is missing. */
export type NotFoundData = { lessonId?: string };

function Four() {
  // A block 4 drawn as one path (no font dependency); stretched tall like the template's scaled glyphs.
  return (
    <svg className="nf-four" viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden="true">
      <path fillRule="evenodd" d="M52 0H84V88H100V112H84V140H52V112H0V84ZM52 42V88H23.5Z" />
    </svg>
  );
}

export default function NotFoundPage({ data }: { data?: unknown }) {
  const location = useLocation();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const user = currentUser();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const firstMenuItem = useRef<HTMLAnchorElement>(null);
  const missingLesson = (data as NotFoundData | undefined)?.lessonId ?? lessonIdOf(location.pathname);

  const role = user?.role;
  const suggestions = useMemo(() => {
    if (!role) return [];
    const lessons = getAllLessons().filter((lesson) => role === 'teacher' || isVisibleForStudent(lesson));
    return suggestLessons(location.pathname, lessons, 3);
  }, [location.pathname, role]);

  useEffect(() => {
    const previous = document.title;
    document.title = 'Không tìm thấy trang · Chạm Sử';
    return () => { document.title = previous; };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    firstMenuItem.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      menuButton.current?.focus();
    };
  }, [menuOpen]);

  const home = user ? hubOf(user.role) : '/';
  const homeLabel = user ? (user.role === 'teacher' ? 'Về Quản lý bài giảng' : 'Về Bài đã học') : 'Về trang đăng nhập';
  // The app header carries the navigation once signed in; signed out, the page brings its own.
  const ownNav = !user;

  return (
    <main id="view-not-found" className="app-view nf-page" data-own-nav={ownNav || undefined}>
      <div className="nf-bg" aria-hidden="true">
        <div className="nf-digits">
          <Four />
          <span className="nf-zero"><span className="nf-drum" /></span>
          <Four />
        </div>
      </div>

      {ownNav && (
        <nav className="nf-nav" aria-label="Chạm Sử">
          <a href="./" className="nf-logo" aria-label="Chạm Sử, về trang triển lãm">
            <img src="./logo-icon.png" alt="" width={36} height={36} />
            <span>Chạm Sử</span>
          </a>
          <div className="nf-nav-links">
            <a href="./" className="nf-pill">Trang triển lãm</a>
            <Link to="/" className="nf-pill">Giáo viên vào lớp</Link>
            <Link to="/" search={{ role: 'student' }} className="nf-pill">Học sinh vào lớp</Link>
          </div>
          <button ref={menuButton} type="button" className="nf-menu-btn" onClick={() => setMenuOpen(true)} aria-expanded={menuOpen} aria-controls="nf-menu">
            <Icon name="menu" />
            <span className="nf-menu-btn-text">Menu</span>
          </button>
        </nav>
      )}

      {ownNav && (
        <div id="nf-menu" className={`nf-menu${menuOpen ? ' open' : ''}`} inert={!menuOpen} aria-hidden={!menuOpen}>
          <div className="nf-menu-backdrop" onClick={() => setMenuOpen(false)} />
          <div className="nf-menu-panel" role="dialog" aria-modal="true" aria-label="Menu">
            <div className="nf-menu-head">
              <span className="nf-logo"><img src="./logo-icon.png" alt="" width={36} height={36} /><span>Chạm Sử</span></span>
              <button type="button" className="nf-menu-close" onClick={() => setMenuOpen(false)} aria-label="Đóng menu">
                <Icon name="close" />
              </button>
            </div>
            <div className="nf-menu-items">
              <a ref={firstMenuItem} href="./" className="nf-menu-item">Trang triển lãm</a>
              <Link to="/" className="nf-menu-item" onClick={() => setMenuOpen(false)}>Giáo viên vào lớp</Link>
              <Link to="/" search={{ role: 'student' }} className="nf-menu-item" onClick={() => setMenuOpen(false)}>Học sinh vào lớp</Link>
            </div>
            <div className="nf-menu-bottom">
              <Link to="/" className="nf-menu-home" onClick={() => setMenuOpen(false)}><Icon name="back" /> Về trang đăng nhập</Link>
            </div>
          </div>
        </div>
      )}

      <div className="nf-bottom">
        <h1 className="nf-heading">{missingLesson ? 'Bài học này chưa có trong sử sách.' : 'Trang này chưa có trong sử sách.'}</h1>
        <p className="nf-sub">
          {missingLesson
            ? <>Không có bài học <code>{missingLesson}</code>. Có thể bài đã bị xoá hoặc đường dẫn gõ nhầm.</>
            : <>Không tìm thấy <code>#{location.pathname}</code>. Có thể đường dẫn đã cũ hoặc gõ nhầm.</>}
        </p>

        {suggestions.length > 0 && (
          <nav className="nf-suggest" aria-labelledby="nf-suggest-title">
            <p id="nf-suggest-title">Có phải bạn muốn mở:</p>
            <ul>
              {suggestions.map((lesson) => (
                <li key={lesson.id}>
                  <Link to="/lesson/$id" params={{ id: lesson.id }} preload="intent" className="nf-suggest-link">
                    <Icon name="book" /> <span>{lesson.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <div className="nf-actions">
          <Link to={home} className="nf-btn nf-btn-primary" preload="intent">
            <Icon name="back" /> {homeLabel}
          </Link>
          {canGoBack && (
            <button type="button" className="nf-btn nf-btn-ghost" onClick={() => router.history.back()}>
              Quay lại trang trước
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
