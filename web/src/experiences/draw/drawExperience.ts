/**
 * Dibujar en el aire: el índice extendido dibuja trazos de neón sobre el video.
 * Pellizco sobre la paleta elige color o grosor (en otro lugar, pasa al siguiente color);
 * mano abierta sostenida borra con animación; pulgar arriba sostenido guarda un PNG.
 */
import { pt, type TrackedHand } from '../../core/engine';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { toast } from '../../ui/toast';
import { drawHoldRing, HoldDetector, palmCenter, token } from '../hold';
import type { Experience, ExperienceContext } from '../types';
import { handCursor } from '../../ui/handCursor';
import { WriteMode } from './writeMode';
import { MODE_CSS } from './writeStyles';
import { calligraphyWidths, drawStamp, hash01, inkColor, isStamp, paintBackground, rainbowHue, stampPositions, StrokeHistory, symmetryCopies, BACKGROUNDS, BRUSHES, type Background, type Brush, type Symmetry } from './brushes';
import { CUSTOM_CSS, CustomPanel, type DrawSettings, type PinchTarget } from './customPanel';

interface Stroke {
  color: string;
  width: number;
  /** Puntos normalizados al tamaño del escenario: [x0, y0, x1, y1, ...]. */
  pts: number[];
  /** Pincel: neón, arcoíris, brillos, caligrafía o sellos estampados a lo largo del trazo. */
  brush?: Brush;
  /** Ejes de simetría con que se dibujó (1 = sin espejo). */
  sym?: Symmetry;
}

const SIGNATURE = 'Omar y morchi · 13 meses';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const WIDTHS = [4, 8, 14];
const MAX_POINTS = 600;

export class DrawExperience implements Experience {
  readonly id = 'dibujar';
  readonly title = 'Dibujar en el aire';
  readonly legend = [
    { gesture: 'point' as const, text: 'Dibuja con la punta del índice.' },
    { gesture: 'pinch' as const, text: 'Pellizca sobre la paleta para elegir color o grosor; en otro lugar, cambia al siguiente color.' },
    { gesture: 'open_palm' as const, text: 'Sostén la mano abierta para borrar.' },
    { gesture: 'open_palm' as const, special: 'swipe' as const, text: 'O desliza la mano abierta hacia arriba para borrar de golpe.' },
    { gesture: 'thumbs_up' as const, text: 'Sostén el pulgar arriba para guardar la imagen.' },
    { gesture: 'peace' as const, text: 'Sostén la señal de paz para abrir o cerrar el panel de personalización.' },
    { gesture: 'fist' as const, text: 'Sostén el puño para deshacer el último trazo.' },
    { gesture: 'point' as const, text: 'Modo Escribir: una letra a la vez; baja el dedo o haz una pausa para que se reconozca.' },
    { gesture: 'open_palm' as const, text: 'Modo Escribir: mano abierta pone un espacio.' },
    { gesture: 'fist' as const, text: 'Modo Escribir: puño sostenido un par de segundos (o deslizar a la izquierda) borra la última letra.' },
    { gesture: 'thumbs_up' as const, text: 'Modo Escribir: pulgar arriba termina la palabra.' },
  ];

  private d = new Disposer();
  private ctx!: ExperienceContext;
  private strokesCanvas!: HTMLCanvasElement;
  private liveCanvas!: HTMLCanvasElement;
  private sctx!: CanvasRenderingContext2D;
  private lctx!: CanvasRenderingContext2D;
  private history = new StrokeHistory<Stroke>();
  private bgCanvas!: HTMLCanvasElement;
  private background: Background = 'video';
  private symmetry: Symmetry = 1;
  private panel!: CustomPanel;
  private panelTargets: PinchTarget[] = [];
  private panelPinch = new Map<number, HTMLElement | null>();
  private togglePanel!: HoldDetector;
  private undoHold!: HoldDetector;
  private customBtn!: HTMLButtonElement;
  private actions: HTMLElement | null = null;
  private current: Stroke | null = null;
  private currentSlot = -1;
  private colors: string[] = [];
  private color = '';
  private width = WIDTHS[1]!;
  private particles: Particle[] = [];
  private swatches: { el: HTMLButtonElement; kind: 'color' | 'width'; value: string | number }[] = [];
  private palette!: HTMLElement;
  private pinchState = new Map<number, { start: number; touched: boolean }>();
  private raf = 0;
  private erase!: HoldDetector;
  private save!: HoldDetector;
  private pointerStroke: Stroke | null = null;
  private brush: Brush = 'line';
  private mode: 'draw' | 'write' = 'draw';
  private writer: WriteMode | null = null;

  mount(ctx: ExperienceContext): void {
    // El índice dibuja aquí: el cursor de mano global no debe disparar clics mientras se traza.
    handCursor.suspend(true);
    this.ctx = ctx;
    const { stage, engine, hud } = ctx;
    this.colors = [token('--accent'), token('--accent-2'), token('--accent-3'), token('--success'), '#6fd6ff', token('--text')];
    this.color = this.colors[0]!;
    this.bgCanvas = stage.createLayer('draw-bg');
    this.strokesCanvas = stage.createLayer('draw-strokes');
    this.liveCanvas = stage.createLayer('draw-live');
    this.sctx = this.strokesCanvas.getContext('2d')!;
    this.lctx = this.liveCanvas.getContext('2d')!;
    this.d.add(() => {
      this.bgCanvas.remove();
      this.strokesCanvas.remove();
      this.liveCanvas.remove();
    });
    this.d.add(
      stage.onResize(() => {
        this.paintBg();
        this.redrawStrokes();
      }),
    );

    // Paleta flotante.
    const colorBtns = this.colors.map((c, i) => {
      const el = h('button', { class: 'swatch', type: 'button', style: `--swatch:${c}`, 'aria-label': `Color ${i + 1}`, 'aria-pressed': String(i === 0) });
      el.addEventListener('click', () => this.pick('color', c));
      this.swatches.push({ el, kind: 'color', value: c });
      return el;
    });
    const widthBtns = WIDTHS.map((w, i) => {
      const el = h('button', { class: 'swatch swatch-width', type: 'button', style: `--dot:${4 + w}px`, 'aria-label': ['Trazo fino', 'Trazo medio', 'Trazo grueso'][i], 'aria-pressed': String(w === this.width) });
      el.addEventListener('click', () => this.pick('width', w));
      this.swatches.push({ el, kind: 'width', value: w });
      return el;
    });
    const saveBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Guardar PNG', html: `${icon('download', 16)}<span>Guardar PNG</span>` });
    saveBtn.addEventListener('click', () => void this.savePng());
    const clearBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Borrar todo', html: `${icon('trash', 16)}<span>Borrar</span>` });
    clearBtn.addEventListener('click', () => this.eraseAll());
    this.palette = h('div', { class: 'draw-palette glass', role: 'toolbar', 'aria-label': 'Paleta' }, h('div', { class: 'swatch-group' }, ...colorBtns), h('span', { class: 'palette-sep', 'aria-hidden': 'true' }), h('div', { class: 'swatch-group' }, ...widthBtns));
    // Panel de personalización (botón, señal de paz sostenida o pellizco sobre el botón).
    const customStyle = h('style', {}, CUSTOM_CSS);
    document.head.append(customStyle);
    this.panel = new CustomPanel(this.settings(), {
      change: (p) => this.applySettings(p),
      undo: () => this.undo(),
      save: () => void this.savePng(),
      close: () => this.setPanel(false),
    });
    this.panel.setOpen(false);
    this.customBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-expanded': 'false', 'aria-label': 'Personalizar', html: `${icon('brush', 16)}<span>Personalizar</span>` });
    this.customBtn.addEventListener('click', () => this.setPanel(!this.panel.isOpen));
    const undoBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Deshacer último trazo', html: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg><span>Deshacer</span>' });
    undoBtn.addEventListener('click', () => this.undo());
    this.panelTargets = [{ el: this.customBtn, apply: () => this.setPanel(!this.panel.isOpen) }, { el: undoBtn, apply: () => this.undo() }, ...this.panel.targets];
    const actions = h('div', { class: 'draw-actions' }, this.customBtn, undoBtn, clearBtn, saveBtn);
    this.actions = actions;
    hud.append(this.palette, actions, this.panel.el);
    this.d.add(() => {
      this.palette.remove();
      actions.remove();
      this.panel.el.remove();
      customStyle.remove();
    });

    // Selector de modo: dibujo libre o escribir letras.
    const modeStyle = h('style', {}, MODE_CSS);
    document.head.append(modeStyle);
    const drawTab = h('button', { type: 'button', 'aria-pressed': 'true' }, 'Dibujar');
    const writeTab = h('button', { type: 'button', 'aria-pressed': 'false' }, 'Escribir');
    const modeBar = h('div', { class: 'draw-mode glass', role: 'group', 'aria-label': 'Modo' }, drawTab, writeTab);
    const setMode = (m: 'draw' | 'write') => {
      if (m === this.mode) return;
      this.mode = m;
      drawTab.setAttribute('aria-pressed', String(m === 'draw'));
      writeTab.setAttribute('aria-pressed', String(m === 'write'));
      this.palette.classList.toggle('is-hidden', m === 'write');
      actions.classList.toggle('is-hidden', m === 'write');
      if (m === 'write') this.setPanel(false);
      this.bgCanvas.style.visibility = m === 'write' ? 'hidden' : '';
      surface.style.display = m === 'write' ? 'none' : '';
      this.liveCanvas.style.visibility = m === 'write' ? 'hidden' : '';
      if (this.current) this.commit(this.current);
      this.current = null;
      this.currentSlot = -1;
      if (m === 'write') {
        this.writer = new WriteMode(ctx);
        this.writer.mount();
        hud.append(modeBar);
      } else {
        this.writer?.unmount();
        this.writer = null;
      }
    };
    drawTab.addEventListener('click', () => setMode('draw'));
    writeTab.addEventListener('click', () => setMode('write'));
    this.d.add(() => {
      this.writer?.unmount();
      this.writer = null;
      modeBar.remove();
      modeStyle.remove();
    });
    // Atajo para pruebas y capturas: ?modo=escribir abre directo el modo Escribir.
    const startWrite = new URLSearchParams(location.search).get('modo') === 'escribir';

    // Gestos sostenidos.
    this.erase = new HoldDetector('open_palm', 1000, () => this.mode === 'draw' && this.eraseAll());
    this.save = new HoldDetector('thumbs_up', 1200, () => this.mode === 'draw' && void this.savePng());
    this.togglePanel = new HoldDetector('peace', 900, () => this.mode === 'draw' && this.setPanel(!this.panel.isOpen));
    this.undoHold = new HoldDetector('fist', 1600, () => this.mode === 'draw' && this.undo());
    this.d.add(this.erase.bind(engine));
    this.d.add(this.save.bind(engine));
    this.d.add(this.togglePanel.bind(engine));
    this.d.add(this.undoHold.bind(engine));
    this.d.add(engine.bus.on('frame', (f) => this.onFrame(f.hands)));
    // Deslizar la mano abierta hacia arriba borra todo (con el índice no, para no borrar al dibujar rápido).
    this.d.add(
      engine.bus.on('swipe', (e) => {
        if (this.mode === 'draw' && e.dir === 'up' && e.label === 'open_palm') this.eraseAll();
      }),
    );

    // Respaldo con mouse o dedo sobre la pantalla.
    const surface = h('div', { class: 'draw-surface', 'aria-hidden': 'true' });
    hud.prepend(surface);
    hud.append(modeBar);
    this.d.add(() => surface.remove());
    // Atajos para capturas: ?panel=1&pincel=tulip&fondo=sky&simetria=8.
    const q = new URLSearchParams(location.search);
    const qb = q.get('pincel');
    const qf = q.get('fondo');
    const qs = Number(q.get('simetria'));
    if (qb && BRUSHES.some((b) => b.id === qb)) this.brush = qb as Brush;
    if (qf && BACKGROUNDS.some((b) => b.id === qf)) this.background = qf as Background;
    if (qs === 2 || qs === 4 || qs === 8) this.symmetry = qs;
    this.applySettings({});
    if (q.get('panel') === '1') this.setPanel(true);
    if (startWrite) setMode('write');
    this.d.listen(surface, 'pointerdown', (e) => {
      const ev = e as PointerEvent;
      surface.setPointerCapture(ev.pointerId);
      this.pointerStroke = this.newStroke();
      this.addPoint(this.pointerStroke, ev.offsetX, ev.offsetY);
    });
    this.d.listen(surface, 'pointermove', (e) => {
      const ev = e as PointerEvent;
      if (this.pointerStroke) this.addPoint(this.pointerStroke, ev.offsetX, ev.offsetY);
    });
    const endPointer = () => {
      if (this.pointerStroke) this.commit(this.pointerStroke);
      this.pointerStroke = null;
    };
    this.d.listen(surface, 'pointerup', endPointer);
    this.d.listen(surface, 'pointercancel', endPointer);

    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.renderLive();
    };
    loop();
    this.d.add(() => cancelAnimationFrame(this.raf));
  }

  unmount(): void {
    handCursor.suspend(false);
    this.d.dispose();
    this.history.clear();
    this.particles = [];
    this.swatches = [];
    this.panelTargets = [];
    this.panelPinch.clear();
    this.pinchState.clear();
  }

  private settings(): DrawSettings {
    return { brush: this.brush, color: this.color, width: this.width, background: this.background, symmetry: this.symmetry };
  }

  private applySettings(p: Partial<DrawSettings>): void {
    const bgChanged = p.background !== undefined && p.background !== this.background;
    if (p.brush) this.brush = p.brush;
    if (p.color) this.color = p.color;
    if (p.width) this.width = p.width;
    if (p.background) this.background = p.background;
    if (p.symmetry) this.symmetry = p.symmetry;
    for (const s of this.swatches) s.el.setAttribute('aria-pressed', String(s.kind === 'color' ? s.value === this.color : s.value === this.width));
    this.panel?.sync(this.settings());
    // Sobre papel claro los botones fantasma se pierden: se les da fondo oscuro.
    this.actions?.classList.toggle('on-light', this.background === 'paper');
    if (bgChanged || p.background === undefined) this.paintBg();
    if (bgChanged) this.redrawStrokes();
  }

  private pick(kind: 'color' | 'width', value: string | number): void {
    this.applySettings(kind === 'color' ? { color: value as string } : { width: value as number });
  }

  private newStroke(): Stroke {
    return { color: this.color, width: this.width, pts: [], brush: this.brush, sym: this.symmetry };
  }

  private setPanel(open: boolean): void {
    if (!this.panel) return;
    this.panel.setOpen(open);
    this.customBtn.setAttribute('aria-expanded', String(open));
    this.palette.classList.toggle('is-hidden', open || this.mode === 'write');
  }

  private paintBg(): void {
    if (!this.bgCanvas) return;
    const { width: W, height: H, dpr } = this.ctx.stage;
    const c = this.bgCanvas.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintBackground(c, this.background, W, H);
  }

  private undo(): void {
    if (this.current) {
      this.current = null;
      this.currentSlot = -1;
      return;
    }
    const s = this.history.undo();
    if (!s) {
      toast('No hay trazos que deshacer', 'info', 1200);
      return;
    }
    this.redrawStrokes();
    toast('Trazo deshecho', 'info', 900);
  }

  private onFrame(hands: readonly TrackedHand[]): void {
    if (this.mode !== 'draw') return;
    const { stage } = this.ctx;
    // Trazo con el índice.
    let drawer = hands.find((hh) => hh.label === 'point');
    if (drawer && this.panel.isOpen) {
      const [nx, ny] = pt(drawer, 8);
      const [x, y] = stage.toPx(nx, ny);
      const sr = stage.el.getBoundingClientRect();
      const pr = this.panel.el.getBoundingClientRect();
      if (x + sr.left >= pr.left - 12 && x + sr.left <= pr.right + 12 && y + sr.top >= pr.top - 12 && y + sr.top <= pr.bottom + 12) drawer = undefined;
    }
    if (drawer && (this.currentSlot === -1 || this.currentSlot === drawer.slot)) {
      const [nx, ny] = pt(drawer, 8);
      const [x, y] = stage.toPx(nx, ny);
      if (!this.current) {
        this.current = this.newStroke();
        this.currentSlot = drawer.slot;
      }
      this.addPoint(this.current, x, y);
      if (this.current.pts.length / 2 > MAX_POINTS) {
        // Trazos muy largos se consolidan para no redibujar miles de puntos por cuadro.
        const last = this.current;
        this.commit(last);
        this.current = { ...last, pts: last.pts.slice(-4) };
      }
    } else if (this.current) {
      // Los últimos cuadros suelen ser la mano cambiando de gesto: se recortan para no dejar colas.
      this.current.pts.length = Math.max(0, this.current.pts.length - 6);
      this.commit(this.current);
      this.current = null;
      this.currentSlot = -1;
    }

    // Pellizco: tocar o arrastrar sobre la paleta elige; un pellizco breve fuera de ella pasa al siguiente color.
    const stageRect = stage.el.getBoundingClientRect();
    for (const hand of hands) {
      const pinching = hand.label === 'pinch';
      const state = this.pinchState.get(hand.slot);
      const [px, py] = this.pinchPoint(hand);
      const cx = px + stageRect.left;
      const cy = py + stageRect.top;
      const hovered = this.panel.isOpen ? null : this.swatchAt(cx, cy);
      for (const sw of this.swatches) sw.el.classList.toggle('is-hover', sw === hovered);
      const target = this.targetAt(cx, cy);
      for (const t of this.panelTargets) t.el.classList.toggle('is-hover', t === target);
      if (pinching && target) {
        // Botones: una vez por pellizco; deslizadores: continuo mientras dura.
        const prevEl = this.panelPinch.get(hand.slot);
        if (target.continuous || prevEl !== target.el) target.apply(cx, cy);
        this.panelPinch.set(hand.slot, target.el);
        this.pinchState.set(hand.slot, { start: performance.now(), touched: true });
        continue;
      }
      if (!pinching) this.panelPinch.delete(hand.slot);
      if (pinching) {
        const st = state ?? { start: performance.now(), touched: false };
        if (hovered) {
          this.pick(hovered.kind, hovered.value);
          st.touched = true;
        }
        this.pinchState.set(hand.slot, st);
      } else if (state) {
        this.pinchState.delete(hand.slot);
        if (!state.touched && performance.now() - state.start < 900) {
          const i = this.colors.indexOf(this.color);
          this.pick('color', this.colors[(i + 1) % this.colors.length]!);
        }
      }
    }
    if (hands.length === 0) {
      for (const s of this.swatches) s.el.classList.remove('is-hover');
      for (const t of this.panelTargets) t.el.classList.remove('is-hover');
    }
  }

  private pinchPoint(hand: TrackedHand): [number, number] {
    const [ax, ay] = pt(hand, 4);
    const [bx, by] = pt(hand, 8);
    return this.ctx.stage.toPx((ax + bx) / 2, (ay + by) / 2);
  }

  private swatchAt(clientX: number, clientY: number) {
    for (const s of this.swatches) {
      const r = s.el.getBoundingClientRect();
      const pad = 10;
      if (clientX >= r.left - pad && clientX <= r.right + pad && clientY >= r.top - pad && clientY <= r.bottom + pad) return s;
    }
    return null;
  }

  private targetAt(clientX: number, clientY: number): PinchTarget | null {
    for (const t of this.panelTargets) {
      if (t.el !== this.customBtn && !this.panel.isOpen) continue;
      const r = t.el.getBoundingClientRect();
      if (r.width === 0) continue;
      const pad = 6;
      if (clientX >= r.left - pad && clientX <= r.right + pad && clientY >= r.top - pad && clientY <= r.bottom + pad) return t;
    }
    return null;
  }

  private addPoint(stroke: Stroke, x: number, y: number): void {
    const { width: W, height: H } = this.ctx.stage;
    const n = stroke.pts.length;
    if (n >= 2) {
      const dx = x - stroke.pts[n - 2]! * W;
      const dy = y - stroke.pts[n - 1]! * H;
      if (dx * dx + dy * dy < 4) return;
    }
    stroke.pts.push(x / W, y / H);
  }

  private commit(stroke: Stroke): void {
    if (stroke.pts.length < 4) return;
    this.history.push(stroke);
    this.paintStroke(this.sctx, stroke);
  }

  /** Pinta un trazo y sus copias de simetría. */
  private paintStroke(c: CanvasRenderingContext2D, s: Stroke, alpha = 1): void {
    const { width: W, height: H, dpr } = this.ctx.stage;
    if (s.pts.length < 4) return;
    c.save();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    // Sobre papel claro el neón aditivo se perdería: se pinta como tinta oscura.
    const ink = this.background === 'paper';
    c.globalCompositeOperation = ink ? 'source-over' : 'lighter';
    const color = ink ? inkColor(s.color) : s.color;
    for (const pts of symmetryCopies(s.pts, s.sym ?? 1, W, H)) {
      c.globalAlpha = alpha;
      this.paintOne(c, s, pts, color, ink, alpha);
    }
    c.restore();
  }

  private pathOf(p: readonly number[]): Path2D {
    const { width: W, height: H } = this.ctx.stage;
    const path = new Path2D();
    path.moveTo(p[0]! * W, p[1]! * H);
    for (let i = 2; i < p.length - 2; i += 2) {
      const mx = ((p[i]! + p[i + 2]!) / 2) * W;
      const my = ((p[i + 1]! + p[i + 3]!) / 2) * H;
      path.quadraticCurveTo(p[i]! * W, p[i + 1]! * H, mx, my);
    }
    path.lineTo(p[p.length - 2]! * W, p[p.length - 1]! * H);
    return path;
  }

  private paintOne(c: CanvasRenderingContext2D, s: Stroke, p: readonly number[], color: string, ink: boolean, alpha: number): void {
    const { width: W, height: H } = this.ctx.stage;
    const brush = s.brush ?? 'line';
    if (isStamp(brush)) {
      const size = (s.width * 1.6 + 10) * (brush === 'penguin' ? 1.4 : 1);
      c.shadowColor = color;
      c.shadowBlur = ink || brush === 'penguin' ? 0 : size * 0.5;
      // Los sellos se pintan normales para que el pingüino conserve sus colores.
      c.globalCompositeOperation = 'source-over';
      for (const [x, y] of stampPositions(p, W, H, size * 1.25)) {
        c.save();
        c.translate(x, y);
        c.rotate((hash01(x, y) - 0.5) * 0.7);
        drawStamp(c, brush, size, color);
        c.restore();
      }
      c.shadowBlur = 0;
      return;
    }
    if (brush === 'rainbow' || brush === 'calligraphy') {
      const widths = brush === 'calligraphy' ? calligraphyWidths(p, W, H, s.width) : null;
      let dist = 0;
      for (let i = 2; i < p.length; i += 2) {
        const x0 = p[i - 2]! * W, y0 = p[i - 1]! * H, x1 = p[i]! * W, y1 = p[i + 1]! * H;
        dist += Math.hypot(x1 - x0, y1 - y0);
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
        if (widths) {
          c.strokeStyle = color;
          c.lineWidth = widths[i / 2 - 1]!;
          c.globalAlpha = alpha;
          c.stroke();
        } else {
          const hue = rainbowHue(dist);
          c.strokeStyle = ink ? `hsl(${hue} 70% 42%)` : `hsl(${hue} 95% 68%)`;
          c.globalAlpha = alpha * (ink ? 1 : 0.45);
          c.lineWidth = s.width * 1.7;
          c.stroke();
          c.globalAlpha = alpha;
          c.lineWidth = s.width;
          c.stroke();
        }
      }
      return;
    }
    const path = this.pathOf(p);
    if (brush === 'glitter') {
      c.strokeStyle = color;
      c.globalAlpha = alpha * 0.55;
      c.lineWidth = Math.max(1.5, s.width * 0.45);
      c.stroke(path);
      c.globalAlpha = alpha;
      const spark = ink ? ['#8a5a00', inkColor('#ff6fae'), color] : ['#fff1c9', '#ffd27f', '#ffffff', color];
      let n = 0;
      for (const [x, y] of stampPositions(p, W, H, Math.max(3, s.width * 0.45))) {
        const r1 = hash01(x, y);
        const r2 = hash01(y, x + 1);
        const ox = (r1 - 0.5) * s.width * 2.4;
        const oy = (r2 - 0.5) * s.width * 2.4;
        const k = 0.8 + r1 * s.width * 0.28;
        c.fillStyle = spark[n++ % spark.length]!;
        if (r2 > 0.82) {
          // Destello de cuatro puntas.
          c.beginPath();
          c.moveTo(x + ox, y + oy - k * 2.4);
          c.lineTo(x + ox + k * 0.5, y + oy);
          c.lineTo(x + ox, y + oy + k * 2.4);
          c.lineTo(x + ox - k * 0.5, y + oy);
          c.closePath();
          c.moveTo(x + ox - k * 2.4, y + oy);
          c.lineTo(x + ox, y + oy - k * 0.5);
          c.lineTo(x + ox + k * 2.4, y + oy);
          c.lineTo(x + ox, y + oy + k * 0.5);
          c.closePath();
          c.fill();
        } else {
          c.fillRect(x + ox - k / 2, y + oy - k / 2, k, k);
        }
      }
      return;
    }
    // Neón: halo de color con desenfoque + núcleo claro.
    c.shadowColor = color;
    c.shadowBlur = ink ? 0 : s.width * 2.4;
    c.strokeStyle = color;
    c.lineWidth = s.width * 1.6;
    c.globalAlpha = alpha * (ink ? 0.25 : 0.55);
    c.stroke(path);
    c.shadowBlur = ink ? 0 : s.width;
    c.globalAlpha = alpha;
    c.lineWidth = s.width;
    c.stroke(path);
    c.shadowBlur = 0;
    if (!ink) {
      c.strokeStyle = 'rgba(255,255,255,0.85)';
      c.lineWidth = Math.max(1.5, s.width * 0.35);
      c.stroke(path);
    }
  }

  private redrawStrokes(): void {
    if (!this.sctx) return;
    this.sctx.setTransform(1, 0, 0, 1, 0, 0);
    this.sctx.clearRect(0, 0, this.strokesCanvas.width, this.strokesCanvas.height);
    for (const s of this.history.all) this.paintStroke(this.sctx, s);
  }

  private renderLive(): void {
    const c = this.lctx;
    const { dpr, width: W, height: H } = this.ctx.stage;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.liveCanvas.width, this.liveCanvas.height);
    if (this.current) this.paintStroke(c, this.current);
    if (this.pointerStroke) this.paintStroke(c, this.pointerStroke);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Cursor sobre la punta del índice o la pinza.
    const f = this.ctx.engine.last;
    if (f) {
      for (const hand of f.hands) {
        if (hand.label === 'point') {
          const [x, y] = this.ctx.stage.toPx(...pt(hand, 8));
          c.fillStyle = this.color;
          c.shadowColor = this.color;
          c.shadowBlur = 16;
          c.beginPath();
          c.arc(x, y, this.width * 0.7 + 3, 0, Math.PI * 2);
          c.fill();
          c.shadowBlur = 0;
        } else if (hand.label === 'pinch') {
          const [x, y] = this.pinchPoint(hand);
          c.strokeStyle = this.color;
          c.lineWidth = 2.5;
          c.beginPath();
          c.arc(x, y, 14, 0, Math.PI * 2);
          c.stroke();
        }
      }
    }
    for (const det of this.mode === 'draw' ? [this.erase, this.save, this.togglePanel, this.undoHold] : []) {
      if (det.hand && det.progress > 0) {
        const [x, y] = this.ctx.stage.toPx(...palmCenter(det.hand));
        const col = det === this.erase ? token('--danger') : det === this.save ? token('--success') : det === this.undoHold ? token('--accent-2') : token('--accent');
        drawHoldRing(c, x, y, 46, det.progress, col);
      }
    }

    // Partículas del borrado.
    if (this.particles.length) {
      c.globalCompositeOperation = 'lighter';
      for (const p of this.particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy -= 0.03;
        p.vx *= 0.985;
        p.life -= 1 / 55;
        if (p.life <= 0) continue;
        c.globalAlpha = p.life;
        c.fillStyle = p.color;
        c.beginPath();
        c.arc(p.x * W, p.y * H, 2 + p.life * 2.5, 0, Math.PI * 2);
        c.fill();
      }
      this.particles = this.particles.filter((p) => p.life > 0);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
  }

  private eraseAll(): void {
    if (this.history.length === 0 && !this.current) return;
    if (!prefersReducedMotion()) {
      // Cada trazo se deshace en chispas antes de desaparecer.
      for (const s of this.history.all) {
        const step = Math.max(2, Math.floor(s.pts.length / 60) * 2);
        for (let i = 0; i < s.pts.length; i += step)
          this.particles.push({ x: s.pts[i]!, y: s.pts[i + 1]!, vx: (Math.random() - 0.5) * 0.004, vy: (Math.random() - 0.8) * 0.004, life: 0.7 + Math.random() * 0.3, color: s.color });
      }
      this.strokesCanvas.classList.add('is-erasing');
      window.setTimeout(() => {
        this.strokesCanvas.classList.remove('is-erasing');
        this.redrawStrokes();
      }, 650);
    }
    this.history.clear();
    this.current = null;
    this.currentSlot = -1;
    if (prefersReducedMotion()) this.redrawStrokes();
    toast('Dibujo borrado', 'info', 1200);
  }

  /** Compone el video (en espejo, como se ve) con los trazos y descarga un PNG. */
  private async savePng(): Promise<void> {
    const { stage } = this.ctx;
    if (this.current) {
      this.commit(this.current);
      this.current = null;
    }
    const out = document.createElement('canvas');
    out.width = this.strokesCanvas.width;
    out.height = this.strokesCanvas.height;
    const c = out.getContext('2d')!;
    c.fillStyle = token('--bg');
    c.fillRect(0, 0, out.width, out.height);
    const media = stage.media;
    if (this.background !== 'video') c.drawImage(this.bgCanvas, 0, 0);
    else if (media) {
      const mw = media instanceof HTMLVideoElement ? media.videoWidth : media.width;
      const mh = media instanceof HTMLVideoElement ? media.videoHeight : media.height;
      const s = Math.max(out.width / mw, out.height / mh);
      const dw = mw * s;
      const dh = mh * s;
      c.save();
      if (media.classList.contains('is-mirrored')) {
        c.translate(out.width, 0);
        c.scale(-1, 1);
      }
      c.globalAlpha = 0.9;
      c.drawImage(media, (out.width - dw) / 2, (out.height - dh) / 2, dw, dh);
      c.restore();
    }
    c.drawImage(this.strokesCanvas, 0, 0);
    // Firma pequeña en la esquina inferior derecha.
    const dpr = stage.dpr;
    c.save();
    c.font = `italic 600 ${Math.round(15 * dpr)}px Fraunces, Georgia, serif`;
    c.textAlign = 'right';
    c.textBaseline = 'bottom';
    const light = this.background === 'paper';
    c.shadowColor = light ? 'rgba(255,255,255,0.8)' : 'rgba(10,4,24,0.75)';
    c.shadowBlur = 6 * dpr;
    c.fillStyle = light ? '#5b2fb3' : '#f5eeff';
    c.fillText(SIGNATURE, out.width - 18 * dpr, out.height - 14 * dpr);
    c.restore();
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'));
    if (!blob) return;
    const a = h('a', { href: URL.createObjectURL(blob), download: `dibujo-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png` });
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Imagen guardada', 'success');
  }
}
