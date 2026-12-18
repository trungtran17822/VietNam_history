/**
 * Lazy-loaded Interactive Spotlight UI Walkthrough for Teachers (`React.lazy()`).
 * - Renders an SVG cutout overlay (0 `backdrop-filter: blur()`) with a crisp #C8A96A gold border
 *   directly around real interactive buttons/regions on the current screen.
 * - Never auto-opens on page load; strictly opened on user click.
 * - Keyboard accessible (`Escape`, `ArrowLeft`, `ArrowRight`), >= 44x44px touch targets, 0 horizontal overflow at 360px.
 */
import { Link, useRouterState } from '@tanstack/react-router';
import { BookOpen, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useState } from 'react';
import {
  detectWalkthroughArea,
  filterAvailableSteps,
  markTeacherWalkthroughSeen,
  nextStepIndex,
  prevStepIndex,
  resolveWalkthroughAnchor,
  WALKTHROUGH_AREA_LABELS,
  type WalkthroughStep
} from '../../lib/teacherWalkthroughSteps';

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function isVisibleElement(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function queryVisible(selector: string): Element | null {
  try {
    const matches = document.querySelectorAll(selector);
    for (const el of matches) {
      if (isVisibleElement(el)) return el;
    }
    return null;
  } catch {
    return null;
  }
}

export function TeacherUiWalkthrough({ onClose }: { onClose: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const maskId = useId();
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720
  }));

  const { area, steps } = useMemo(() => {
    const hasEl = (sel: string) => Boolean(queryVisible(sel));
    const detected = detectWalkthroughArea(pathname, hasEl);
    const available = filterAvailableSteps(detected, hasEl);
    return { area: detected, steps: available };
  }, [pathname]);

  const safeIdx = Math.min(stepIdx, Math.max(0, steps.length - 1));
  const activeStep: WalkthroughStep | null = steps[safeIdx] ?? null;

  const finishAndClose = useCallback(() => {
    markTeacherWalkthroughSeen();
    onClose();
  }, [onClose]);

  const measure = useCallback(
    (scrollIntoView: boolean) => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      if (!activeStep) {
        setRect(null);
        return;
      }
      const el = resolveWalkthroughAnchor(activeStep, queryVisible);
      if (!el) {
        setRect(null);
        return;
      }
      if (scrollIntoView) {
        const reduced =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({
          behavior: reduced ? 'auto' : 'smooth',
          block: 'center',
          inline: 'nearest'
        });
      }
      const r = el.getBoundingClientRect();
      const pad = 6;
      setRect({
        top: Math.max(4, r.top - pad),
        left: Math.max(4, r.left - pad),
        width: Math.min(window.innerWidth - 8, r.width + pad * 2),
        height: Math.min(window.innerHeight - 8, r.height + pad * 2)
      });
    },
    [activeStep]
  );

  useLayoutEffect(() => {
    measure(true);
    const t1 = window.setTimeout(() => measure(false), 260);
    const onReflow = () => measure(false);
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      window.clearTimeout(t1);
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [measure]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishAndClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (safeIdx >= steps.length - 1) finishAndClose();
        else setStepIdx((i) => nextStepIndex(i, steps.length));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIdx((i) => prevStepIndex(i, steps.length));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [safeIdx, steps.length, finishAndClose]);

  if (!activeStep) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Hướng dẫn giao diện giáo viên"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#071813]/75 p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) finishAndClose();
        }}
      >
        <div className="w-full max-w-sm rounded-2xl border-2 border-[#C8A96A] bg-[#FBF7EC] p-5 text-[#2A2622] shadow-2xl">
          <div className="flex items-start justify-between gap-2">
            <h2 className="font-heading text-lg font-bold text-[#0A2920]">Hướng dẫn nhanh giáo viên</h2>
            <button
              type="button"
              onClick={finishAndClose}
              aria-label="Đóng hướng dẫn"
              className="grid min-h-[44px] min-w-[44px] place-items-center rounded-lg text-[#0A2920] hover:bg-[#EFE5CD]"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#4A433B]">
            Màn hình này chưa có mục cần đánh dấu trực tiếp. Thầy cô có thể mở sổ tay chi tiết để tra cứu mọi nút chức năng.
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Link
              to="/guide"
              onClick={finishAndClose}
              className="btn btn-primary btn-sm min-h-[44px] no-underline"
            >
              <BookOpen size={16} aria-hidden="true" /> Mở sổ tay hướng dẫn
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Position explanation card cleanly above or below spotlight without horizontal overflow even at 360px
  const cardWidth = Math.min(340, Math.max(280, viewport.w - 24));
  const cardEstHeight = 250;
  let cardTop = 76;
  let cardLeft = Math.max(12, Math.round((viewport.w - cardWidth) / 2));

  if (rect) {
    const spaceBelow = viewport.h - (rect.top + rect.height) - 16;
    const spaceAbove = rect.top - 16;
    if (spaceBelow >= cardEstHeight || spaceBelow >= spaceAbove) {
      cardTop = Math.min(viewport.h - cardEstHeight - 12, rect.top + rect.height + 12);
    } else {
      cardTop = Math.max(12, rect.top - cardEstHeight - 12);
    }
    cardTop = Math.max(12, cardTop);
    const idealLeft = rect.left + rect.width / 2 - cardWidth / 2;
    cardLeft = Math.max(12, Math.min(viewport.w - cardWidth - 12, Math.round(idealLeft)));
  }

  const isLast = safeIdx >= steps.length - 1;

  return (
    <div
      id="teacher-ui-walkthrough"
      role="dialog"
      aria-modal="true"
      aria-labelledby="walkthrough-step-title"
      className="fixed inset-0 z-50 overflow-hidden"
    >
      {/* Full-viewport SVG cutout overlay (0 backdrop-filter: blur()) */}
      <svg
        width={viewport.w}
        height={viewport.h}
        viewBox={`0 0 ${viewport.w} ${viewport.h}`}
        className="fixed inset-0 h-full w-full"
        aria-hidden="true"
        onClick={finishAndClose}
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width={viewport.w} height={viewport.h} fill="white" />
            {rect && (
              <rect
                x={rect.left}
                y={rect.top}
                width={rect.width}
                height={rect.height}
                rx="12"
                ry="12"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width={viewport.w}
          height={viewport.h}
          fill="rgba(7, 24, 19, 0.72)"
          mask={`url(#${maskId})`}
        />
        {rect && (
          <rect
            x={rect.left}
            y={rect.top}
            width={rect.width}
            height={rect.height}
            rx="12"
            ry="12"
            fill="none"
            stroke="#C8A96A"
            strokeWidth="3"
          />
        )}
      </svg>

      {/* Crisp interactive spotlight card */}
      <article
        style={{
          top: `${cardTop}px`,
          left: `${cardLeft}px`,
          width: `${cardWidth}px`
        }}
        className="fixed z-10 max-w-[calc(100vw-24px)] rounded-2xl border-2 border-[#C8A96A] bg-[#FBF7EC] p-4 text-[#2A2622] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-[#0A2920] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#E6C77A]">
              Bước {safeIdx + 1} / {steps.length}
            </span>
            <span className="truncate text-xs font-semibold text-[#6B6256]">
              {WALKTHROUGH_AREA_LABELS[area]}
            </span>
          </div>
          <button
            type="button"
            onClick={finishAndClose}
            aria-label="Đóng hướng dẫn"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#0A2920] hover:bg-[#EFE5CD]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <h2
          id="walkthrough-step-title"
          className="mt-1 font-heading text-lg font-bold leading-snug text-[#0A2920]"
        >
          {activeStep.title}
        </h2>

        <dl className="mt-2.5 space-y-2 text-sm leading-relaxed">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#7A5C3E]">Tác dụng</dt>
            <dd className="mt-0.5 text-[#2A2622]">{activeStep.purpose}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#7A5C3E]">Cách làm</dt>
            <dd className="mt-0.5 text-[#2A2622]">{activeStep.howTo}</dd>
          </div>
        </dl>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#CDBF9F] pt-3">
          <Link
            to="/guide"
            hash={activeStep.guideTopicId}
            onClick={finishAndClose}
            className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[#0A2920] underline underline-offset-2"
          >
            <BookOpen size={14} aria-hidden="true" /> Sổ tay đầy đủ
          </Link>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={() => setStepIdx((i) => prevStepIndex(i, steps.length))}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#CDBF9F] bg-white px-3 text-xs font-semibold text-[#0A2920] hover:bg-[#EFE5CD] disabled:opacity-45"
            >
              <ChevronLeft size={16} aria-hidden="true" /> Quay lại
            </button>
            <button
              type="button"
              onClick={() => {
                if (isLast) finishAndClose();
                else setStepIdx((i) => nextStepIndex(i, steps.length));
              }}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-[#0A2920] px-3.5 text-xs font-semibold text-[#F7F3EA] hover:bg-[#144234]"
            >
              <span>{isLast ? 'Hoàn tất' : 'Tiếp theo'}</span>
              {!isLast && <ChevronRight size={16} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </article>
    </div>
  );
}

export default TeacherUiWalkthrough;
