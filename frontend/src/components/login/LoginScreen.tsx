// The classroom sign-in: a lacquer brand panel (headline + the heroes' photo reel) beside a paper panel whose one main
// action is a tap per role (demo accounts), then the class code, then the account form folded away. Below 740 px the
// panels stack as headline → sign-in → reel, so the buttons are reached first on a phone.
import { useRouter, useRouterState } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { login, quickLogin, type Role } from '../../lib/auth';
import { hasTeacherCode, isConfigured, teacherRoleLocked } from '../../lib/class-session';
import { hubOf } from '../../lib/guards';
import { playTransition } from '../../lib/transition';
import { useIndicator } from '../../lib/use-motion';
import { Icon, Modal, type IconName } from '../ui';
import { JoinClassForm } from '../JoinClassForm';
import { HeroCredits, HeroReel } from './HeroReel';
import { TeacherCodeDialog } from './TeacherCodeDialog';
import './login.css';

const ROLES: { role: Role; label: string; short: string; copy: string; icon: IconName }[] = [
  { role: 'teacher', label: 'Giáo viên', icon: 'screen', short: 'Soạn bài, dạy trên sa bàn', copy: 'Soạn bài, điều khiển sa bàn và mở phiên cho lớp.' },
  { role: 'student', label: 'Học sinh', icon: 'book', short: 'Học bài, ôn luyện', copy: 'Xem bài đã phát hành và thử phương án của em.' }
];

/** The curtain title: the dashboard's own heading. */
const HUB_TITLE: Record<Role, string> = { teacher: 'Bài giảng', student: 'Bài học' };

const stagger = (i: number) => ({ '--i': i }) as CSSProperties;

export interface LoginScreenProps {
  /** The role in the URL (`#/?role=student`); the form starts on it and follows back/forward. */
  role: Role;
  /** Start with the account form unfolded (the URL named a role, so the reader came for the form). */
  formOpen?: boolean;
  /** Keeps the URL in step with the chosen role, without a history entry. */
  onRoleChange: (role: Role) => void;
  /** Called after a successful sign-in: go to the requested page or the role's dashboard. */
  onSignedIn: (role: Role) => void;
}

export function LoginScreen({ role: roleFromUrl, formOpen: formOpenAtStart = false, onRoleChange, onSignedIn }: LoginScreenProps) {
  const router = useRouter();
  // The radios answer at once; the URL follows (a search-only navigation lands a moment later).
  const [role, setRole] = useState<Role>(roleFromUrl);
  useEffect(() => setRole(roleFromUrl), [roleFromUrl]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<{ message: string; field?: 'username' | 'password' } | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(formOpenAtStart);
  const navigating = useRouterState({ select: (s) => s.status === 'pending' });
  const usernameInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const segmentRef = useIndicator<HTMLDivElement>(role);
  const activeRole = ROLES.find((item) => item.role === role)!;
  const busy = submitted && navigating;
  // The sign-in waiting for a teacher code (locked sites only).
  const [codeFor, setCodeFor] = useState<(() => void) | null>(null);
  const closeCode = useCallback(() => setCodeFor(null), []);
  // Ask the server early, so the tap on "Giáo viên" does not wait for it.
  useEffect(() => void teacherRoleLocked(), []);

  /** Runs `signIn` at once for a student or an unlocked device; otherwise asks for the teacher code first. */
  const asRole = async (as: Role, signIn: () => void) => {
    if (as === 'teacher' && !hasTeacherCode() && (await teacherRoleLocked())) setCodeFor(() => signIn);
    else signIn();
  };

  // While the reader fills the form, fetch the dashboard's code-split chunk (TanStack Router's loadRouteChunk), so
  // the page after the sign-in opens without a loading bar. Idle-time only; a failed fetch is retried on navigation.
  useEffect(() => {
    const route = router.routesById[hubOf(role)];
    if (!route) return;
    const preload = () => Promise.resolve().then(() => router.loadRouteChunk(route)).catch(() => undefined);
    const timer = window.setTimeout(() => void preload(), 400);
    return () => window.clearTimeout(timer);
  }, [role, router]);

  const chooseRole = (next: Role) => {
    setRole(next);
    setError(null);
    onRoleChange(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!username.trim()) {
      setError({ message: 'Nhập tên đăng nhập.', field: 'username' });
      usernameInput.current?.focus();
      return;
    }
    if (!password.trim()) {
      setError({ message: 'Nhập mật khẩu.', field: 'password' });
      passwordInput.current?.focus();
      return;
    }
    void asRole(role, () => {
      const result = login(role, username, password);
      if (result.ok) enter(role);
      else setError({ message: result.message });
    });
  };

  const enter = (as: Role) => {
    setSubmitted(true);
    playTransition(HUB_TITLE[as]);
    onSignedIn(as);
  };

  const quick = (as: Role) =>
    void asRole(as, () => {
      if (quickLogin(as).ok) enter(as);
    });

  const loadSample = () => {
    setUsername('admin');
    setPassword('123');
    setError(null);
    submitButton.current?.focus();
  };

  return (
    <main id="view-login" className="app-view lg-shell">
      <aside className="lg-brand" aria-label="Về Chạm Sử">
        <div className="lg-inset lg-top">
          <a href="./" className="lg-logo lg-rise" style={stagger(0)} aria-label="Chạm Sử, về trang triển lãm">
            <span className="lg-logo-mark"><img src="./logo-icon.png" alt="" width={40} height={40} /></span>
            <span className="lg-logo-word">Chạm Sử</span>
          </a>
        </div>

        <div className="lg-mid">
          <div className="lg-inset lg-hero">
            <h2 className="lg-hero-title lg-rise" style={stagger(1)}>Lịch sử, trên sa bàn.</h2>
            <p className="lg-hero-copy lg-rise" style={stagger(2)}>
              Theo dõi diễn biến, đọc tư liệu và thử một cách làm khác trong cùng bài học.
            </p>
          </div>
          <HeroReel onShowCredits={() => setCreditsOpen(true)} />
        </div>

        <div className="lg-inset lg-bottom">
          <p className="lg-legal">Chạm Sử · bản thử nghiệm dành cho lớp học</p>
        </div>
      </aside>

      <section className="lg-auth" aria-labelledby="login-title">
        <div className="lg-panel">
          <h1 id="login-title" className="lg-title lg-rise" style={stagger(2)}>Vào lớp học</h1>
          <p className="lg-sub lg-rise" style={stagger(3)}>Chọn vai trò. Một chạm là vào.</p>

          <div className="lg-quick lg-rise" style={stagger(4)} role="group" aria-label="Vào nhanh theo vai trò">
            {ROLES.map((item) => (
              <button key={item.role} type="button" id={`btn-quick-${item.role}`} className="lg-quick-role" onClick={() => quick(item.role)} disabled={busy}>
                <span className="lg-quick-icon" aria-hidden="true"><Icon name={item.icon} /></span>
                <span className="lg-quick-text">
                  <strong>{item.label}</strong>
                  <span>{item.short}</span>
                </span>
                <Icon name="next" className="icon lg-quick-go" />
              </button>
            ))}
          </div>

          {isConfigured() && (
            <div className="lg-join lg-rise" style={stagger(5)}>
              <p className="lg-divider"><span>Học sinh đang trong lớp?</span></p>
              <JoinClassForm beforeOpen={() => {
                const ok = quickLogin('student').ok;
                if (ok) playTransition('Vào lớp');
                return ok;
              }} />
            </div>
          )}

          <details className="lg-account lg-rise" style={stagger(6)} open={formOpen} onToggle={(e) => setFormOpen(e.currentTarget.open)}>
            <summary>Đăng nhập bằng tài khoản</summary>
            <form className="lg-form" onSubmit={submit} noValidate>
              <fieldset className="lg-roles">
                <legend className="sr-only">Vai trò</legend>
                <div ref={segmentRef} className="lg-segment ind-host ind-pill">
                  {ROLES.map((item) => (
                    <label key={item.role} className={`lg-role${role === item.role ? ' active' : ''}`} data-selected={role === item.role}>
                      <input
                        type="radio"
                        name="role"
                        id={`tab-login-${item.role}`}
                        value={item.role}
                        checked={role === item.role}
                        onChange={() => chooseRole(item.role)}
                        aria-labelledby={`role-label-${item.role}`}
                        aria-describedby="role-desc"
                      />
                      <Icon name={item.icon} className="icon lg-role-icon" />
                      <span id={`role-label-${item.role}`}>{item.label}</span>
                    </label>
                  ))}
                </div>
                <p id="role-desc" className="lg-role-desc" aria-live="polite">{activeRole.copy}</p>
              </fieldset>

              <div className="lg-field">
                <label className="lg-label" htmlFor="login-username">Tên đăng nhập</label>
                <div className="lg-control">
                  <Icon name="user" className="icon lg-control-icon" />
                  <input
                    ref={usernameInput}
                    id="login-username"
                    className="lg-input"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="Nhập tên đăng nhập"
                    value={username}
                    aria-invalid={error?.field === 'username' || undefined}
                    aria-describedby={error ? 'login-error' : undefined}
                    onChange={(e) => { setUsername(e.target.value); setError(null); }}
                  />
                </div>
              </div>

              <div className="lg-field">
                <label className="lg-label" htmlFor="login-password">Mật khẩu</label>
                <div className="lg-control">
                  <Icon name="lock" className="icon lg-control-icon" />
                  <input
                    ref={passwordInput}
                    id="login-password"
                    className="lg-input lg-input-password"
                    type={visible ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Nhập mật khẩu"
                    value={password}
                    aria-invalid={error?.field === 'password' || undefined}
                    aria-describedby={error ? 'login-error' : undefined}
                    onChange={(e) => { setPassword(e.target.value); setError(null); }}
                  />
                  <button
                    type="button"
                    className="lg-reveal"
                    onClick={() => setVisible(!visible)}
                    aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    aria-pressed={visible}
                    aria-controls="login-password"
                  >
                    {visible ? <EyeOff /> : <Icon name="eye" />}
                  </button>
                </div>
              </div>

              <div className="lg-row">
                <span className="lg-hint">Tài khoản thử nghiệm <code>admin / 123</code></span>
                <button type="button" className="lg-link" onClick={loadSample}>Điền tài khoản mẫu</button>
              </div>

              {error && <p id="login-error" className="lg-error" role="alert">{error.message}</p>}

              <div>
                <button ref={submitButton} type="submit" id="btn-submit-login" className="lg-cta" aria-busy={busy || undefined} disabled={busy}>
                  <span>{busy ? 'Đang mở lớp học…' : `Đăng nhập với vai trò ${activeRole.label.toLowerCase()}`}</span>
                  <Icon name="next" />
                </button>
              </div>
            </form>
          </details>

          <div className="lg-or lg-rise" style={stagger(7)} role="separator"><span>hoặc</span></div>
          <a className="lg-alt lg-rise" style={stagger(8)} href="./">
            <Icon name="layers" /> Xem triển lãm Ngàn năm sử Việt
          </a>
        </div>
      </section>

      <Modal id="lg-credits" open={creditsOpen} title="Nguồn ảnh và tư liệu" onClose={() => setCreditsOpen(false)}>
        <HeroCredits />
      </Modal>
      <TeacherCodeDialog open={codeFor !== null} onClose={closeCode} onUnlocked={() => { codeFor?.(); setCodeFor(null); }} />
    </main>
  );
}

function EyeOff() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.7 5.1A10 10 0 0112 5c6 0 9.5 7 9.5 7a15 15 0 01-2 2.8M6.6 6.6C4 8.3 2.5 12 2.5 12S6 19 12 19a9.6 9.6 0 005.4-1.6M14.1 14.1a3 3 0 01-4.2-4.2M3 3l18 18" />
    </svg>
  );
}
