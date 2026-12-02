// The HTML overlay of the sand table: place labels (some open a popover), the bottom-left legend and the popover.
// No WebGL here; silk-map.ts owns the camera and says where each label stands in the world.
// Vietnamese text is never drawn in the canvas: these are DOM elements positioned over it.
import { Vector3 } from 'three';
import type { Camera } from 'three';

export type LabelSpec = { text: string; info?: string | undefined; pos: Vector3 };
type Side = 'a' | 'b';
type Rect = { x0: number; y0: number; x1: number; y1: number };
type Label = { el: HTMLElement; pos: Vector3; w: number; h: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const overlap = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

export class Overlay {
  readonly legend: HTMLElement;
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
      container.appendChild(label);
      made.push({ info: Boolean(info), label: { el: label, pos: spec.pos, w: 0, h: 0 } });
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
    this.legend.append(row, el('div', 'lesson-scene-caveat', caveat));
    container.appendChild(this.legend);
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
    taken.push({ x0: this.legend.offsetLeft, y0: this.legend.offsetTop, x1: this.legend.offsetLeft + this.legend.offsetWidth, y1: this.legend.offsetTop + this.legend.offsetHeight });
    for (const L of this.labels) {
      const style = L.el.style;
      v.copy(L.pos).project(camera);
      if (!(v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1)) { style.display = 'none'; continue; } // out of frame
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
        shown = true;
        break;
      }
      if (!shown) style.display = 'none'; // lower priority loses
    }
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
    for (const l of this.labels) l.el.remove();
    this.legend.remove();
  }
}
