// Small shared pieces: authored SVG icons, modal, status chip, labelled field.
import { Link } from '@tanstack/react-router';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { Status } from '../lib/lesson-schema';
import { usePresence } from '../lib/use-motion';

// 24px stroke icons drawn for this app (no icon font, no emoji).
const PATHS = {
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8 5v14M16 5v14',
  rewind: 'M6 5v14M19 5.5v13L9 12z',
  next: 'M5 12h14M13 6l6 6-6 6',
  back: 'M19 12H5M11 6l-6 6 6 6',
  check: 'M5 12.5l4.5 4.5L19 7',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  sound: 'M4 9.5h4L13 5v14l-5-4.5H4zM16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12',
  mute: 'M4 9.5h4L13 5v14l-5-4.5H4zM17 9.5l5 5M22 9.5l-5 5',
  gauge: 'M4 16a8 8 0 1116 0M12 16l4-5',
  screen: 'M3.5 5h17v11h-17zM8 20h8M12 16v4',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20a7.5 7.5 0 0115 0',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  undo: 'M9 7L4.5 11.5 9 16M5 11.5h9a5 5 0 010 10h-2',
  redo: 'M15 7l4.5 4.5L15 16M19 11.5h-9a5 5 0 000 10h2',
  book: 'M5 4.5h11a3 3 0 013 3V20H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3',
  search: 'M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20',
  menu: 'M4 7h16M4 12h16M4 17h16',
  map: 'M3.5 6l5.5-2 6 2 5.5-2v14l-5.5 2-6-2-5.5 2zM9 4v14M15 6v14',
  warning: 'M12 4l9 16H3zM12 10v4.5M12 17.5v.5',
  chevron: 'M8 10l4 4 4-4',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  people: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14a6.5 6.5 0 013.5 6',
  sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 4.5v5M8 14.5v5',
  info: 'M12 11v5M12 7.5h.01M12 3a9 9 0 100 18 9 9 0 000-18z',
  stepPrev: 'M6 5v14M18 6l-8 6 8 6z',
  stepNext: 'M18 5v14M6 6l8 6-8 6z',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  film: 'M4 6.5h16v11H4zM8 6.5v11M16 6.5v11M4 10h4M16 10h4M4 14h4M16 14h4',
  layers: 'M12 4l8 4.5-8 4.5-8-4.5L12 4zM4 13l8 4.5 8-4.5M4 17l8 4.5 8-4.5',
  clock: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM12 7.5v5l3.5 2',
  more: 'M5 12a1.5 1.5 0 103 0 1.5 1.5 0 00-3 0zM10.5 12a1.5 1.5 0 103 0 1.5 1.5 0 00-3 0zM16 12a1.5 1.5 0 103 0 1.5 1.5 0 00-3 0z',
  spark: 'M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  target: 'M12 20.5a8.5 8.5 0 100-17 8.5 8.5 0 000 17zM12 16a4 4 0 100-8 4 4 0 000 8zM12 12h.01'
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'icon', label }: { name: IconName; className?: string; label?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>
      <path d={PATHS[name]} />
    </svg>
  );
}

const STATUS_CLASS: Record<string, string> = { 'Đã dạy': 'published', 'Đã lên lịch': 'scheduled', Nháp: 'draft' };
export function StatusChip({ status }: { status: Status | string }) {
  return <span className={`status-chip ${STATUS_CLASS[status] ?? 'draft'}`}>{status === 'Đã dạy' ? 'Đã phát hành' : status}</span>;
}

/** Dialog with focus moved in on open, Escape to close and focus returned to the opener. */
export function Modal({ id, open, title, onClose, children, footer }: { id: string; open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const { present, closing } = usePresence(open, 160);
  // While the exit animation runs the caller has usually cleared its state already; show what was there.
  const last = useRef({ title, children, footer });
  if (open) last.current = { title, children, footer };
  const shown = open ? { title, children, footer } : last.current;
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const first = panel.current?.querySelector<HTMLElement>('input, textarea, select, button:not([data-close])') ?? panel.current;
    first?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [open, onClose]);
  return (
    <div id={id} className={`modal-backdrop${open ? ' active' : ''}${closing ? ' closing' : ''}`} aria-hidden={!open} onMouseDown={(e) => open && e.target === e.currentTarget && onClose()}>
      {present && (
        <div ref={panel} className="modal-panel" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
          <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
            <h2 id={titleId} className="t-xl font-semibold">{shown.title}</h2>
            <button type="button" className="btn btn-quiet btn-sm btn-close-modal" data-close onClick={onClose} aria-label="Đóng">
              <Icon name="close" />
            </button>
          </div>
          <div className="px-5 py-4">{shown.children}</div>
          {shown.footer && <div className="flex flex-wrap justify-end gap-3 border-t border-rule px-5 py-4">{shown.footer}</div>}
        </div>
      )}
    </div>
  );
}

export function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint block">{hint}</span>}
    </label>
  );
}

/** A shortcut tile on the dashboards: icon, a two-word name and one short line. */
export function HubTile({ to, search, icon, title, hint, badge, className = '' }: {
  to: '/atlas' | '/copilot' | '/review' | '/guide' | '/curriculum';
  search?: Record<string, string>;
  icon: IconName;
  title: string;
  hint: string;
  badge?: string;
  className?: string;
}) {
  return (
    <Link to={to} search={search as never} className={`hub-tile card-lift ${className}`}>
      <span className="hub-tile-icon" aria-hidden="true"><Icon name={icon} /></span>
      <span className="hub-tile-text">
        <span className="hub-tile-title">{title}</span>
        <span className="hub-tile-hint">{hint}</span>
      </span>
      {badge && <span className="hub-tile-badge">{badge}</span>}
      <Icon name="next" className="icon hub-tile-go" />
    </Link>
  );
}

/** Dashboard entry to the atlas (both roles). */
export function AtlasCard() {
  return <HubTile to="/atlas" icon="map" title="Atlas Việt Nam" hint="Tỉnh thành, biển đảo, địa danh" className="atlas-card" />;
}

export const SIMULATION_NOTICE = 'ĐÂY LÀ MÔ PHỎNG DỰA TRÊN Ý KIẾN CỦA HỌC SINH VÀ SỰ KIỆN THỰC TẾ, KHÔNG PHẢI SỰ THẬT LỊCH SỬ.';
// Under the notice on the comparison screen: the indicators are classroom assumptions, not the textbook's conclusion.
export const SIMULATION_NOTICE_NOTE = '* Chỉ số là giả định sư phạm minh hoạ, không phải kết luận của sách giáo khoa.';
export const PROTOTYPE_NOTICE = 'Nội dung minh họa, chưa được chuyên gia duyệt';

/** Minimalist Đông Sơn bronze drum sun & Lạc bird watermark (4–5% opacity in bottom-right of lesson cards). */
export function DongSonWatermark({ className = '' }: { className?: string }) {
  return (
    <svg
      className={`pointer-events-none select-none ${className}`}
      viewBox="0 0 160 160"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.2}
      aria-hidden="true"
    >
      <circle cx="80" cy="80" r="72" strokeDasharray="3 4" />
      <circle cx="80" cy="80" r="56" />
      <circle cx="80" cy="80" r="38" />
      <circle cx="80" cy="80" r="14" />
      {/* 12-ray Đông Sơn sun star */}
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i * Math.PI) / 6;
        const x1 = 80 + Math.cos(a) * 16;
        const y1 = 80 + Math.sin(a) * 16;
        const x2 = 80 + Math.cos(a) * 35;
        const y2 = 80 + Math.sin(a) * 35;
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={1.4} />;
      })}
      {/* Stylized Lạc birds orbiting the outer ring */}
      {[0, 90, 180, 270].map((deg) => (
        <g key={deg} transform={`rotate(${deg} 80 80)`}>
          <path d="M68 22 C74 17, 84 17, 94 22 L88 26 L76 26 Z" fill="currentColor" fillOpacity={0.35} />
          <path d="M94 22 L102 20" strokeWidth={1.3} />
        </g>
      ))}
    </svg>
  );
}

/** Minimalist Đông Sơn sun emblem for stepper completion/active indicators. */
export function DongSonProgressIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" fill="currentColor" fillOpacity={0.2} />
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" />
    </svg>
  );
}
