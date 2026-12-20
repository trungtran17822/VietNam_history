// React hooks of the motion system (pure rules: lib/motion.ts, styles: src/motion.css).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { directionOf, exitDuration, indicatorVars, type Direction } from './motion';

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** The item a tab bar, stepper or nav marks as current. */
const ACTIVE_SELECTOR = '[aria-selected="true"], [aria-current="step"], [aria-current="page"], [data-status="active"], [aria-pressed="true"], .active';

/**
 * A sliding indicator for a row of items: put the returned ref and the classes `ind-host ind-pill` (a pill behind
 * the active item) or `ind-host ind-underline` (a rule under it) on the container. The hook measures the active
 * item and writes `--ind-x/--ind-y/--ind-w/--ind-h` on the container; motion.css glides between them. Pass any
 * value that changes when the active item does (`activeKey`). Without JS, or before the first measurement, the
 * items keep their own active style (the container only gets `data-ind="on"` once the indicator is placed).
 */
export function useIndicator<T extends HTMLElement = HTMLElement>(activeKey: unknown): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const placed = useRef(false);
  const lastKey = useRef('');

  const place = useCallback((animate: boolean) => {
    const host = ref.current;
    if (!host) return;
    const active = host.querySelector<HTMLElement>(ACTIVE_SELECTOR);
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const box = active && active.offsetParent !== null
      ? { x: active.offsetLeft, y: active.offsetTop, w: active.offsetWidth, h: active.offsetHeight }
      : null;
    // A ResizeObserver reports once when it starts observing; an unchanged box must not turn into a jump.
    const key = box ? `${box.x}|${box.y}|${box.w}|${box.h}` : '';
    if (key === lastKey.current && (placed.current || !box)) return;
    lastKey.current = key;
    for (const [name, value] of Object.entries(indicatorVars(box))) host.style.setProperty(name, value);
    if (!box) { host.removeAttribute('data-ind'); placed.current = false; return; }
    if (animate && placed.current) { host.dataset.ind = 'on'; return; }
    // First placement, or a resize: jump without a glide, then enable transitions on the next frame.
    host.dataset.ind = 'snap';
    placed.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => { if (host.dataset.ind === 'snap') host.dataset.ind = 'on'; }));
  }, []);

  useIsoLayoutEffect(() => { place(true); }, [activeKey, place]);

  useEffect(() => {
    const host = ref.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => place(false));
    observer.observe(host);
    for (const child of Array.from(host.children)) observer.observe(child);
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    fonts?.ready.then(() => place(false)).catch(() => {});
    return () => observer.disconnect();
  }, [place, activeKey]);

  return ref;
}

/**
 * Direction of the last change of an ordered index (tab, stage). Use it as `data-dir` on the panel so the
 * content comes from the right when moving forward and from the left when moving back.
 */
export function useDirection(index: number): Direction {
  const [state, setState] = useState<{ index: number; dir: Direction }>({ index, dir: 'none' });
  if (state.index !== index) setState({ index, dir: directionOf(state.index, index) });
  return state.dir;
}

/**
 * Keep something mounted long enough to play its exit animation. `present` is what to render; `closing` is true
 * while the exit runs (put it on `data-state`). With reduced motion the exit is skipped.
 */
export function usePresence(open: boolean, exitMs = 140): { present: boolean; closing: boolean } {
  const [present, setPresent] = useState(open);
  useIsoLayoutEffect(() => {
    if (open) { setPresent(true); return; }
    const ms = exitDuration(exitMs, prefersReducedMotion());
    if (ms === 0) { setPresent(false); return; }
    const timer = setTimeout(() => setPresent(false), ms);
    return () => clearTimeout(timer);
  }, [open, exitMs]);
  return { present: open || present, closing: !open && present };
}
