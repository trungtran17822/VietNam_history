type Rect = { width: number; height: number; left: number; top: number };

export function rippleGeometry(rect: Rect, x: number, y: number) {
  const dx = x - rect.left;
  const dy = y - rect.top;
  const radius = Math.hypot(Math.max(dx, rect.width - dx), Math.max(dy, rect.height - dy));
  return { size: radius * 2, left: dx - radius, top: dy - radius };
}

const hosts = '.btn,.lg-quick-role,.lg-cta,button.chip,a.chip,.seg-item,.variable-option,.hub-tile,.menu-item,.tab,.lesson-anchor-pill,.btn-cam-pill';

export function installRipple() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || reduced.matches || document.documentElement.dataset.motion === 'lite') return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('canvas,#section-visual-stage,:disabled,[aria-disabled="true"]')) return;
    const host = target.closest<HTMLElement>(hosts);
    if (!host || host.matches('input,select,textarea') || host.closest('fieldset:disabled')) return;

    const rect = host.getBoundingClientRect();
    const { size, left, top } = rippleGeometry(rect, event.clientX, event.clientY);
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    let layer = host.querySelector(':scope > .ripple-layer');
    if (!layer) {
      layer = document.createElement('span');
      layer.className = 'ripple-layer';
      host.append(layer);
    }
    if (layer.childElementCount >= 2) layer.firstElementChild?.remove();
    const ink = document.createElement('span');
    ink.className = 'ripple';
    ink.setAttribute('aria-hidden', 'true');
    Object.assign(ink.style, { width: size + 'px', height: size + 'px', left: left + 'px', top: top + 'px' });
    layer.append(ink);
  }, { passive: true });

  function clearInk(event: AnimationEvent) {
    if (event.animationName !== 'press-ripple' || !(event.target instanceof Element)) return;
    const layer = event.target.parentElement;
    if (!layer?.classList.contains('ripple-layer')) return;
    event.target.remove();
    if (!layer.childElementCount) layer.remove();
  }
  document.addEventListener('animationend', clearInk, { passive: true });
  document.addEventListener('animationcancel', clearInk, { passive: true });
}
