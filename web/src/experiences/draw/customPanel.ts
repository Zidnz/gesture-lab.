/**
 * Panel de personalización del dibujo libre: pincel, color, grosor, fondo y simetría.
 * Todo control se puede elegir con mouse/toque o con pellizco encima (ver `targets`).
 */
import { h } from '../../ui/dom';
import { BACKGROUNDS, BRUSHES, PALETTE, SYMMETRIES, drawStamp, isStamp, type Background, type Brush, type Symmetry } from './brushes';

export interface DrawSettings {
  brush: Brush;
  color: string;
  width: number;
  background: Background;
  symmetry: Symmetry;
}

export interface PinchTarget {
  el: HTMLElement;
  /** Continuo: se aplica en cada cuadro mientras dura el pellizco (deslizadores). */
  continuous?: boolean;
  apply: (clientX: number, clientY: number) => void;
}

export const MIN_WIDTH = 2;
export const MAX_WIDTH = 28;

const UNDO_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>';

export class CustomPanel {
  readonly el: HTMLElement;
  readonly targets: PinchTarget[] = [];
  private brushBtns = new Map<Brush, HTMLButtonElement>();
  private bgBtns = new Map<Background, HTMLButtonElement>();
  private symBtns = new Map<Symmetry, HTMLButtonElement>();
  private colorBtns = new Map<string, HTMLButtonElement>();
  private range: HTMLInputElement;
  private picker: HTMLInputElement;
  private widthOut: HTMLElement;

  constructor(
    s: DrawSettings,
    private on: { change: (p: Partial<DrawSettings>) => void; undo: () => void; save: () => void; close: () => void },
  ) {
    const section = (title: string, ...kids: HTMLElement[]) => h('section', { class: 'dc-section' }, h('h3', { class: 'dc-title' }, title), ...kids);
    const btn = (label: string, cls: string, fn: () => void, extra: Record<string, string> = {}) => {
      const b = h('button', { type: 'button', class: cls, 'aria-pressed': 'false', ...extra }, label);
      b.addEventListener('click', fn);
      this.targets.push({ el: b, apply: fn });
      return b;
    };

    // Pinceles con vista previa dibujada en canvas.
    const brushGrid = h('div', { class: 'dc-grid dc-brushes' });
    for (const b of BRUSHES) {
      const el = btn('', 'dc-chip dc-brush', () => this.on.change({ brush: b.id }), { 'aria-label': `Pincel ${b.name}` });
      el.append(this.preview(b.id), h('span', {}, b.name));
      this.brushBtns.set(b.id, el);
      brushGrid.append(el);
    }

    // Colores.
    const colorRow = h('div', { class: 'dc-colors' });
    for (const c of PALETTE) {
      const el = btn('', 'dc-color', () => this.on.change({ color: c }), { style: `--swatch:${c}`, 'aria-label': `Color ${c}` });
      this.colorBtns.set(c, el);
      colorRow.append(el);
    }
    // Tira de tono: con pellizco o arrastrando se elige un color libre.
    const hue = h('div', { class: 'dc-hue', role: 'slider', 'aria-label': 'Tono libre', tabindex: '0', 'aria-valuemin': '0', 'aria-valuemax': '360' });
    const pickHue = (clientX: number) => {
      const r = hue.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
      this.on.change({ color: hslHex(t * 360, 0.85, 0.72) });
    };
    hue.addEventListener('pointerdown', (e) => {
      hue.setPointerCapture(e.pointerId);
      pickHue(e.clientX);
    });
    hue.addEventListener('pointermove', (e) => {
      if (hue.hasPointerCapture(e.pointerId)) pickHue(e.clientX);
    });
    this.targets.push({ el: hue, continuous: true, apply: (x) => pickHue(x) });
    this.picker = h('input', { type: 'color', class: 'dc-picker', 'aria-label': 'Color libre', value: s.color });
    this.picker.addEventListener('input', () => this.on.change({ color: this.picker.value }));

    // Grosor.
    this.range = h('input', { type: 'range', class: 'dc-range', min: String(MIN_WIDTH), max: String(MAX_WIDTH), step: '1', value: String(s.width), 'aria-label': 'Grosor' });
    this.range.addEventListener('input', () => this.on.change({ width: Number(this.range.value) }));
    this.targets.push({
      el: this.range,
      continuous: true,
      apply: (x) => {
        const r = this.range.getBoundingClientRect();
        const t = Math.min(1, Math.max(0, (x - r.left) / Math.max(1, r.width)));
        this.on.change({ width: Math.round(MIN_WIDTH + t * (MAX_WIDTH - MIN_WIDTH)) });
      },
    });
    this.widthOut = h('span', { class: 'dc-width-out' });

    const bgRow = h('div', { class: 'dc-grid dc-bgs' });
    for (const b of BACKGROUNDS) {
      const el = btn(b.name, `dc-chip dc-bg dc-bg-${b.id}`, () => this.on.change({ background: b.id }));
      this.bgBtns.set(b.id, el);
      bgRow.append(el);
    }
    const symRow = h('div', { class: 'dc-seg' });
    for (const m of SYMMETRIES) {
      const el = btn(m.name, 'dc-seg-btn', () => this.on.change({ symmetry: m.id }));
      this.symBtns.set(m.id, el);
      symRow.append(el);
    }

    const undo = btn('', 'btn btn-ghost btn-sm dc-undo', () => this.on.undo(), { 'aria-label': 'Deshacer último trazo' });
    undo.removeAttribute('aria-pressed');
    undo.innerHTML = `${UNDO_SVG}<span>Deshacer</span>`;
    const save = btn('Guardar PNG', 'btn btn-primary btn-sm', () => this.on.save());
    save.removeAttribute('aria-pressed');
    const close = btn('Cerrar', 'dc-close', () => this.on.close(), { 'aria-label': 'Cerrar personalización' });
    close.removeAttribute('aria-pressed');

    this.el = h(
      'aside',
      { class: 'draw-custom glass', role: 'dialog', 'aria-label': 'Personalizar dibujo', 'aria-hidden': 'true' },
      h('header', { class: 'dc-head' }, h('h2', {}, 'Personalizar'), close),
      h('div', { class: 'dc-body' },
        section('Pincel', brushGrid),
        section('Color', colorRow, h('div', { class: 'dc-free' }, hue, this.picker)),
        section('Grosor', h('div', { class: 'dc-width' }, this.range, this.widthOut)),
        section('Fondo', bgRow),
        section('Simetría', symRow),
      ),
      h('footer', { class: 'dc-foot' }, undo, save),
    );
    this.sync(s);
  }

  get isOpen(): boolean {
    return this.el.classList.contains('is-open');
  }

  setOpen(open: boolean): void {
    this.el.classList.toggle('is-open', open);
    this.el.setAttribute('aria-hidden', String(!open));
    this.el.inert = !open;
  }

  sync(s: DrawSettings): void {
    for (const [id, el] of this.brushBtns) el.setAttribute('aria-pressed', String(id === s.brush));
    for (const [id, el] of this.bgBtns) el.setAttribute('aria-pressed', String(id === s.background));
    for (const [id, el] of this.symBtns) el.setAttribute('aria-pressed', String(id === s.symmetry));
    for (const [c, el] of this.colorBtns) el.setAttribute('aria-pressed', String(c.toLowerCase() === s.color.toLowerCase()));
    if (/^#[0-9a-f]{6}$/i.test(s.color)) this.picker.value = s.color;
    this.range.value = String(s.width);
    this.widthOut.textContent = `${s.width}px`;
    this.el.style.setProperty('--dc-color', s.color);
  }

  private preview(b: Brush): HTMLCanvasElement {
    const cv = h('canvas', { class: 'dc-preview', width: '96', height: '48', 'aria-hidden': 'true' });
    const c = cv.getContext('2d');
    if (!c) return cv;
    c.scale(2, 2);
    const col = '#c9a2ff';
    if (isStamp(b)) {
      for (let i = 0; i < 3; i++) {
        c.save();
        c.translate(9 + i * 15, 12 + (i % 2 ? -3 : 3));
        drawStamp(c, b, b === 'penguin' ? 17 : 12, b === 'tulip' ? '#ff9fd0' : b === 'star' ? '#ffd27f' : b === 'heart' ? '#ff6fae' : col);
        c.restore();
      }
      return cv;
    }
    c.lineCap = 'round';
    const pts: [number, number][] = [];
    for (let i = 0; i <= 20; i++) pts.push([4 + i * 2, 12 + Math.sin(i / 3) * 6]);
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1]!;
      const [x1, y1] = pts[i]!;
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      c.strokeStyle = b === 'rainbow' ? `hsl(${(i * 18 + 270) % 360} 90% 70%)` : col;
      c.lineWidth = b === 'calligraphy' ? 1 + Math.abs(Math.cos(i / 3)) * 4 : 3;
      if (b === 'line') {
        c.shadowColor = col;
        c.shadowBlur = 5;
      }
      c.stroke();
    }
    if (b === 'glitter') {
      c.fillStyle = '#fff1c9';
      for (let i = 0; i < 9; i++) c.fillRect(6 + i * 4.5, 6 + ((i * 7) % 13), 1.6, 1.6);
    }
    return cv;
  }
}

/** HSL (h en grados, s y l en 0..1) a #rrggbb. */
export function hslHex(hh: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + hh / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export const CUSTOM_CSS = `
.draw-custom {
  position: absolute;
  z-index: 9;
  top: calc(max(var(--space-3), env(safe-area-inset-top)) + 112px);
  right: var(--space-4);
  bottom: calc(max(var(--space-4), env(safe-area-inset-bottom)) + 52px);
  width: min(340px, calc(100vw - 2 * var(--space-4)));
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
  opacity: 0;
  transform: translateX(16px);
  pointer-events: none;
  transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out);
}
.draw-custom.is-open { opacity: 1; transform: none; pointer-events: auto; }
.dc-head { display: flex; align-items: center; justify-content: space-between; padding: var(--space-3) var(--space-4) var(--space-2); }
.dc-head h2 { margin: 0; font: 600 var(--text-lg) var(--font-display); background: var(--grad-text); -webkit-background-clip: text; background-clip: text; color: transparent; }
.dc-close { min-height: 32px; padding: 0 var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-pill); background: transparent; color: var(--text-muted); font: 500 var(--text-xs) var(--font-body); cursor: pointer; }
.dc-body { flex: 1; overflow-y: auto; padding: 0 var(--space-4); scrollbar-width: thin; }
.dc-section { padding: var(--space-2) 0; }
.dc-title { margin: 0 0 var(--space-2); font: 600 var(--text-xs) var(--font-body); letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); }
.dc-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--space-2); }
.dc-bgs { grid-template-columns: repeat(2, 1fr); }
.dc-chip {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  min-height: 44px; padding: var(--space-1);
  border: 1px solid var(--border); border-radius: var(--radius-md);
  background: var(--surface-glass); color: var(--text);
  font: 500 var(--text-xs) var(--font-body); cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-spring), border-color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}
.dc-preview { width: 48px; height: 24px; }
.dc-chip[aria-pressed='true'], .dc-seg-btn[aria-pressed='true'] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 22%, transparent); box-shadow: var(--glow); }
.dc-chip.is-hover, .dc-color.is-hover, .dc-seg-btn.is-hover, .dc-hue.is-hover, .dc-range.is-hover, .draw-custom .btn.is-hover, .dc-close.is-hover { outline: 2px solid var(--accent-2); outline-offset: 2px; }
.dc-bg { min-height: 40px; }
.dc-bg-slate { background: linear-gradient(160deg, #2a2140, #100b1c); }
.dc-bg-paper { background: #efe6ff; color: #2a1244; }
.dc-bg-sky { background: radial-gradient(circle at 30% 30%, #ffd27f 0 1px, transparent 2px), radial-gradient(circle at 70% 60%, #fff 0 1px, transparent 2px), linear-gradient(#0b0620, #3b1d5e); }
.dc-colors { display: grid; grid-template-columns: repeat(7, 1fr); gap: var(--space-2); }
.dc-color { aspect-ratio: 1; width: 100%; max-width: 36px; border-radius: 50%; border: 2px solid transparent; background: var(--swatch); box-shadow: 0 0 10px color-mix(in srgb, var(--swatch) 55%, transparent); cursor: pointer; transition: transform var(--dur-fast) var(--ease-spring); }
.dc-color[aria-pressed='true'] { border-color: var(--text); transform: scale(1.12); }
.dc-free { display: flex; align-items: center; gap: var(--space-2); margin-top: var(--space-2); }
.dc-hue { flex: 1; height: 28px; border-radius: var(--radius-pill); background: linear-gradient(90deg, hsl(0 85% 72%), hsl(60 85% 72%), hsl(120 85% 72%), hsl(180 85% 72%), hsl(240 85% 72%), hsl(300 85% 72%), hsl(360 85% 72%)); border: 1px solid var(--border); cursor: crosshair; touch-action: none; }
.dc-picker { width: 40px; height: 32px; padding: 0; border: 1px solid var(--border); border-radius: var(--radius-sm); background: transparent; cursor: pointer; }
.dc-width { display: flex; align-items: center; gap: var(--space-3); }
.dc-range { flex: 1; accent-color: var(--dc-color, var(--accent)); min-height: 32px; }
.dc-width-out { min-width: 40px; font: 500 var(--text-sm) var(--font-mono); color: var(--text-muted); text-align: right; }
.dc-seg { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 4px; border-radius: var(--radius-pill); background: var(--surface-glass); border: 1px solid var(--border); }
.dc-seg-btn { min-height: 34px; border: 1px solid transparent; border-radius: var(--radius-pill); background: transparent; color: var(--text); font: 500 var(--text-xs) var(--font-body); cursor: pointer; }
.dc-foot { display: flex; gap: var(--space-2); justify-content: space-between; padding: var(--space-3) var(--space-4); border-top: 1px solid var(--border); }
.dc-foot .btn { flex: 1; justify-content: center; }
.draw-custom button:focus-visible, .dc-hue:focus-visible, .dc-range:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
.draw-bg { pointer-events: none; }
.draw-actions.on-light .btn { background: rgba(26, 15, 51, 0.78); color: #f7f1ff; border-color: transparent; }
/* Deja espacio al pingüino acompañante de la esquina. */
.draw-actions { right: calc(var(--space-4) + 64px); flex-wrap: wrap; justify-content: flex-end; }
@media (max-width: 720px) {
  .draw-actions { left: var(--space-3); right: 68px; }
  .draw-actions .btn span { display: none; }
  .draw-actions .btn { min-width: 44px; min-height: 44px; justify-content: center; }
  .draw-custom { top: auto; left: var(--space-3); right: var(--space-3); width: auto; bottom: calc(max(var(--space-3), env(safe-area-inset-bottom)) + 52px); max-height: 58vh; transform: translateY(16px); }
  .dc-grid { grid-template-columns: repeat(4, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .draw-custom, .dc-chip, .dc-color { transition: none; }
  .draw-custom { transform: none; }
}
`;
