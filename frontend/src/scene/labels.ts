// The HTML overlay of the sand table: place labels (some open a popover), the bottom-left legend and the popover.
// No WebGL here; silk-map.ts owns the camera and says where each label stands in the world.
// Vietnamese text is never drawn in the canvas: these are DOM elements positioned over it.
import { Vector3 } from 'three';
import type { Camera } from 'three';

export type LabelSpec = { text: string; info?: string | undefined; pos: Vector3 };
type Side = 'a' | 'b';
type Rect = { x0: number; y0: number; x1: number; y1: number };
type Label = { el: HTMLElement; dot: HTMLElement; pos: Vector3; w: number; h: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const overlap = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const SVG = 'http://www.w3.org/2000/svg';
/** Small inline SVG (the legend keys and the compass); `html` is trusted, static markup. */
const svg = (className: string, viewBox: string, html: string, label?: string) => {
  const node = document.createElementNS(SVG, 'svg');
  node.setAttribute('class', className);
  node.setAttribute('viewBox', viewBox);
  if (label) { node.setAttribute('role', 'img'); node.setAttribute('aria-label', label); } else node.setAttribute('aria-hidden', 'true');
  node.innerHTML = html;
  return node;
};
// World lengths tried for the scale bar, shortest first: the first that is wide enough on screen wins.
const SCALE_STEPS = [10, 20, 40, 80, 160];

export class Overlay {
  readonly legend: HTMLElement;
  private compass: HTMLElement;
  private needle: HTMLElement;
  private scaleBar: HTMLElement;
  private labels: Label[] = [];
  private swatches = {} as Record<Side, HTMLElement>;
  private popover: HTMLElement | null = null;
  private popoverTrigger: HTMLElement | null = null;

  constructor(private container: HTMLElement, specs: LabelSpec[], names: Record<Side, string>, colors: Record<Side, string>, caveat: string) {
    document.addEventListener('keydown', this.onKey);
    document.addEventListener('pointerdown', this.onOutside);
    const made: { label: Label; info: boolean }[] = [];
    for (const spec of specs) {
      const text = spec.text.normalize('NFC'), info = spec.info?.normalize('NFC');
      if (!info && (/bị bao vây/i.test(text) || text.length > 26)) continue; // Player lists these under the table
      const label = el('span', 'lesson-scene-label', text);
      if (info) {
        label.classList.add('lesson-scene-label-info');
        label.setAttribute('role', 'button');
        label.setAttribute('aria-haspopup', 'dialog');
        label.tabIndex = 0;
        label.addEventListener('click', (e) => { e.stopPropagation(); this.openPopover(text, info, label); });
        label.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          this.openPopover(text, info, label);
        });
      }
      const dot = el('i', 'lesson-scene-anchor');
      dot.setAttribute('aria-hidden', 'true');
      container.append(dot, label);
      made.push({ info: Boolean(info), label: { el: label, dot, pos: spec.pos, w: 0, h: 0 } });
    }
    this.labels = [...made.filter((m) => m.info), ...made.filter((m) => !m.info)].map((m) => m.label); // info labels win collisions
    // bottom-left key: a swatch and the name of each side, then the caveat (names only on narrow frames)
    this.legend = el('div', 'lesson-scene-legend');
    const row = el('div', 'lesson-scene-legend-row');
    for (const side of ['a', 'b'] as const) {
      const swatch = el('span', 'lesson-scene-swatch');
      swatch.style.background = colors[side];
      this.swatches[side] = swatch;
      const item = el('span', '');
      item.append(swatch, names[side]);
      row.append(item);
    }
    // what the arrows and the dashes mean
    const keys = el('div', 'lesson-scene-legend-row lesson-scene-keys');
    const arrow = el('span', '');
    arrow.append(svg('lesson-scene-key', '0 0 30 12', '<path d="M1 6h20" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M19 0.5 29 6 19 11.5z" fill="currentColor"/>'), 'Hướng tiến công');
    const dashed = el('span', '');
    dashed.append(svg('lesson-scene-key', '0 0 30 12', '<path d="M1 6h6M12 6h6M23 6h6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'), 'Nét đứt: dự kiến, minh họa');
    keys.append(arrow, dashed);
    this.legend.append(row, keys, el('div', 'lesson-scene-caveat', caveat));
    container.appendChild(this.legend);

    // compass rose (B = Bắc, north turns with the camera) and a scale bar, bottom right
    this.compass = el('div', 'lesson-scene-compass');
    this.compass.title = 'Hướng Bắc';
    const dial = svg('lesson-scene-rose', '-20 -20 40 40',
      '<circle r="17.5" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-opacity="0.55" stroke-width="1"/>' +
      '<path d="M0 -15 4.6 0 0 3 -4.6 0z" fill="#9e2a22"/><path d="M0 15 4.6 0 0 -3 -4.6 0z" fill="currentColor" fill-opacity="0.55"/>' +
      '<path d="M-15 0 0 -2.4 15 0 0 2.4z" fill="currentColor" fill-opacity="0.28"/>' +
      '<circle r="1.6" fill="currentColor"/>', 'La bàn: mũi đỏ chỉ hướng Bắc');
    const north = el('span', 'lesson-scene-north', 'B');
    north.setAttribute('aria-hidden', 'true');
    this.needle = el('div', 'lesson-scene-rose-wrap');
    this.needle.append(dial, north);
    this.scaleBar = el('div', 'lesson-scene-scale');
    this.scaleBar.setAttribute('aria-label', 'Tỷ lệ minh họa');
    this.scaleBar.append(el('span', 'lesson-scene-scale-bar'), el('span', 'lesson-scene-scale-text', 'Tỷ lệ minh họa'));
    this.compass.append(this.needle, this.scaleBar);
    container.appendChild(this.compass);
  }

  setColor(side: Side, color: string) {
    this.swatches[side].style.background = color;
  }

  /** The frame changed size: names only on narrow frames, labels measured again. */
  resize(width: number) {
    this.legend.classList.toggle('is-narrow', width < 520);
    for (const l of this.labels) l.w = 0;
  }

  /** Puts every label where its world point projects, pushing it up or down until it clears the others and the legend. */
  update(camera: Camera) {
    const W = this.container.clientWidth, H = this.container.clientHeight, v = new Vector3();
    const taken: Rect[] = [{ x0: W - 46, y0: 0, x1: W, y1: 46 }]; // Player's (i) button
    const own = (e: HTMLElement) => ({ x0: e.offsetLeft, y0: e.offsetTop, x1: e.offsetLeft + e.offsetWidth, y1: e.offsetTop + e.offsetHeight });
    taken.push(own(this.legend), own(this.compass));
    // the player's toolbars sit over the table (view tools top-left, full screen and info top-right): labels keep clear
    const box = this.container.getBoundingClientRect();
    for (const bar of this.container.closest('.player-frame')?.querySelectorAll<HTMLElement>('.scene-tools, [role="toolbar"]') ?? []) {
      const r = bar.getBoundingClientRect();
      if (r.width && r.height) taken.push({ x0: r.left - box.left - 4, y0: r.top - box.top - 4, x1: r.right - box.left + 4, y1: r.bottom - box.top + 4 });
    }
    this.orient(camera, W, H);
    for (const L of this.labels) {
      const style = L.el.style;
      v.copy(L.pos).project(camera);
      if (!(v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1)) { style.display = 'none'; L.dot.style.display = 'none'; continue; } // out of frame
      if (!L.w) {
        style.display = 'block';
        [L.w, L.h] = [L.el.offsetWidth + 2, L.el.offsetHeight + 2];
      }
      const ax = (v.x * 0.5 + 0.5) * W, ay = (-v.y * 0.5 + 0.5) * H, hw = L.w / 2, cx = clamp(ax, hw + 2, W - hw - 2), step = L.h + 3;
      let shown = false;
      for (const k of [0, -1, 1, -2, 2, -3, 3]) {
        const r: Rect = { x0: cx - hw, y0: ay + k * step - 12 - L.h, x1: cx + hw, y1: ay + k * step - 12 };
        if (r.y0 < 2 || r.y1 > H - 2 || taken.some((t) => overlap(r, t))) continue;
        taken.push(r);
        style.display = 'block';
        style.left = `${cx}px`;
        style.top = `${ay + k * step}px`;
        // a leader line from the label down to its anchor, however far the label was pushed
        style.setProperty('--lead', `${Math.max(0, 12 - k * step)}px`);
        L.dot.style.display = 'block';
        L.dot.style.left = `${ax}px`;
        L.dot.style.top = `${ay}px`;
        shown = true;
        break;
      }
      if (!shown) { style.display = 'none'; L.dot.style.display = 'none'; } // lower priority loses
    }
  }

  /** North on screen (the table's -z) turns the compass; the scale bar spans a round world length at the table's centre. */
  private orient(camera: Camera, W: number, H: number) {
    const a = new Vector3(0, 0, 0).project(camera), b = new Vector3(0, 0, -30).project(camera);
    const dx = (b.x - a.x) * 0.5 * W, dy = -(b.y - a.y) * 0.5 * H;
    if (Math.hypot(dx, dy) > 0.5) this.needle.style.transform = `rotate(${Math.atan2(dx, -dy)}rad)`;
    let px = 0;
    for (const len of SCALE_STEPS) {
      const p = new Vector3(-len / 2, 0, 0).project(camera), q = new Vector3(len / 2, 0, 0).project(camera);
      px = Math.hypot((q.x - p.x) * 0.5 * W, (q.y - p.y) * 0.5 * H);
      if (px >= 46) break;
    }
    (this.scaleBar.firstElementChild as HTMLElement).style.width = `${Math.round(clamp(px, 30, 130))}px`;
  }

  private openPopover(title: string, info: string, trigger: HTMLElement) {
    this.closePopover(false);
    const card = el('div', 'lesson-scene-popover'), close = el('button', 'lesson-scene-popover-close', '×');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', title);
    close.type = 'button';
    close.setAttribute('aria-label', 'Đóng');
    close.addEventListener('click', (e) => { e.stopPropagation(); this.closePopover(); });
    card.append(close, el('strong', 'lesson-scene-popover-title', title), el('p', '', info));
    card.addEventListener('pointerdown', (e) => e.stopPropagation());
    card.addEventListener('wheel', (e) => e.stopPropagation());
    this.container.appendChild(card);
    this.popover = card;
    this.popoverTrigger = trigger;
    close.focus();
  }

  private closePopover(restoreFocus = true) {
    this.popover?.remove();
    this.popover = null;
    if (restoreFocus && this.popoverTrigger?.isConnected) this.popoverTrigger.focus();
    this.popoverTrigger = null;
  }

  private onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && this.popover) this.closePopover(); };
  private onOutside = (e: PointerEvent) => {
    if (this.popover && !(e.target as Element | null)?.closest('.lesson-scene-popover, .lesson-scene-label-info')) this.closePopover(false);
  };

  destroy() {
    document.removeEventListener('keydown', this.onKey);
    document.removeEventListener('pointerdown', this.onOutside);
    this.closePopover(false);
    for (const l of this.labels) { l.el.remove(); l.dot.remove(); }
    this.legend.remove();
    this.compass.remove();
  }
}
