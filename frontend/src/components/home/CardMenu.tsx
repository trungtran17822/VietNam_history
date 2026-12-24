// "⋯" menu: the rarely used actions of a card or page, so each one shows a single main action.
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { usePresence } from '../../lib/use-motion';
import { Icon, type IconName } from '../ui';

export type MenuAction = {
  label: string;
  icon?: IconName;
  onSelect: () => void;
  danger?: boolean;
  hidden?: boolean;
};

export function CardMenu({ label, actions, className = '', children, onOpenChange }: {
  label: string;
  actions: MenuAction[];
  className?: string;
  /** Extra content under the actions (e.g. a control that manages its own state). */
  children?: ReactNode;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState(false);
  const presence = usePresence(open);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const moveFocus = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
    next?.focus();
  };

  return (
    <div ref={root} className={`card-menu ${className}`} data-open={open || undefined}>
      <button
        ref={button}
        type="button"
        className="btn btn-quiet btn-sm card-menu-button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
      </button>
      {presence.present && (
        <div id={menuId} className="menu-popover card-menu-popover" role="menu" aria-label={label} data-state={presence.closing ? 'closing' : 'open'} onKeyDown={moveFocus}>
          {actions.filter((a) => !a.hidden).map((action) => (
            <button
              key={action.label}
              type="button"
              role="menuitem"
              className={`menu-item${action.danger ? ' is-danger' : ''}`}
              onClick={() => {
                setOpen(false);
                action.onSelect();
              }}
            >
              <span className="flex items-center gap-2">{action.icon && <Icon name={action.icon} />} {action.label}</span>
            </button>
          ))}
          {children}
        </div>
      )}
    </div>
  );
}
