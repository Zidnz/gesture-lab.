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

interface Stroke {
  color: string;
  width: number;
  /** Puntos normalizados al tamaño del escenario: [x0, y0, x1, y1, ...]. */
  pts: number[];
  /** Pincel: línea de neón, o figuras estampadas a lo largo del trazo. */
  brush?: Brush;
}

type Brush = 'line' | 'heart' | 'star';
const BRUSHES: { id: Brush; name: string }[] = [
  { id: 'line', name: 'Línea' },
  { id: 'heart', name: 'Corazones' },
  { id: 'star', name: 'Estrellas' },
];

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
  private strokes: Stroke[] = [];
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
    this.strokesCanvas = stage.createLayer('draw-strokes');
    this.liveCanvas = stage.createLayer('draw-live');
    this.sctx = this.strokesCanvas.getContext('2d')!;
    this.lctx = this.liveCanvas.getContext('2d')!;
    this.d.add(() => {
      this.strokesCanvas.remove();
      this.liveCanvas.remove();
    });
    this.d.add(stage.onResize(() => this.redrawStrokes()));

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
    const saveBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: `${icon('download', 16)}<span>Guardar PNG</span>` });
    saveBtn.addEventListener('click', () => void this.savePng());
    const clearBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: `${icon('trash', 16)}<span>Borrar</span>` });
    clearBtn.addEventListener('click', () => this.eraseAll());
    this.palette = h('div', { class: 'draw-palette glass', role: 'toolbar', 'aria-label': 'Paleta' }, h('div', { class: 'swatch-group' }, ...colorBtns), h('span', { class: 'palette-sep', 'aria-hidden': 'true' }), h('div', { class: 'swatch-group' }, ...widthBtns));
    const brushBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Cambiar pincel' }, 'Trazo: Línea');
    brushBtn.addEventListener('click', () => {
      const i = BRUSHES.findIndex((b) => b.id === this.brush);
      const next = BRUSHES[(i + 1) % BRUSHES.length]!;
      this.brush = next.id;
      brushBtn.textContent = `Trazo: ${next.name}`;
    });
    const actions = h('div', { class: 'draw-actions' }, brushBtn, clearBtn, saveBtn);
    hud.append(this.palette, actions);
    this.d.add(() => {
      this.palette.remove();
      actions.remove();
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
    this.d.add(this.erase.bind(engine));
    this.d.add(this.save.bind(engine));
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
    if (startWrite) setMode('write');
    this.d.listen(surface, 'pointerdown', (e) => {
      const ev = e as PointerEvent;
      surface.setPointerCapture(ev.pointerId);
      this.pointerStroke = { color: this.color, width: this.width, pts: [], brush: this.brush };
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
    this.strokes = [];
    this.particles = [];
    this.swatches = [];
  }

  private pick(kind: 'color' | 'width', value: string | number): void {
    if (kind === 'color') this.color = value as string;
    else this.width = value as number;
    for (const s of this.swatches) if (s.kind === kind) s.el.setAttribute('aria-pressed', String(s.value === value));
  }

  private onFrame(hands: readonly TrackedHand[]): void {
    if (this.mode !== 'draw') return;
    const { stage } = this.ctx;
    // Trazo con el índice.
    const drawer = hands.find((hh) => hh.label === 'point');
    if (drawer && (this.currentSlot === -1 || this.currentSlot === drawer.slot)) {
      const [nx, ny] = pt(drawer, 8);
      const [x, y] = stage.toPx(nx, ny);
      if (!this.current) {
        this.current = { color: this.color, width: this.width, pts: [], brush: this.brush };
        this.currentSlot = drawer.slot;
      }
      this.addPoint(this.current, x, y);
      if (this.current.pts.length / 2 > MAX_POINTS) {
        // Trazos muy largos se consolidan para no redibujar miles de puntos por cuadro.
        const last = this.current;
        this.commit(last);
        this.current = { color: last.color, width: last.width, pts: last.pts.slice(-4) };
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
      const hovered = this.swatchAt(px + stageRect.left, py + stageRect.top);
      for (const sw of this.swatches) sw.el.classList.toggle('is-hover', sw === hovered);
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
    if (hands.length === 0) for (const s of this.swatches) s.el.classList.remove('is-hover');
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
    this.strokes.push(stroke);
    this.paintStroke(this.sctx, stroke);
  }

  /** Trazo de neón: halo de color con desenfoque + núcleo claro. Curvas por puntos medios. */
  private paintStroke(c: CanvasRenderingContext2D, s: Stroke, alpha = 1): void {
    const { width: W, height: H, dpr } = this.ctx.stage;
    const p = s.pts;
    if (p.length < 4) return;
    c.save();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalAlpha = alpha;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const path = new Path2D();
    path.moveTo(p[0]! * W, p[1]! * H);
    for (let i = 2; i < p.length - 2; i += 2) {
      const mx = ((p[i]! + p[i + 2]!) / 2) * W;
      const my = ((p[i + 1]! + p[i + 3]!) / 2) * H;
      path.quadraticCurveTo(p[i]! * W, p[i + 1]! * H, mx, my);
    }
    path.lineTo(p[p.length - 2]! * W, p[p.length - 1]! * H);
    c.globalCompositeOperation = 'lighter';
    if (s.brush && s.brush !== 'line') {
      this.stampStroke(c, s, alpha);
      c.restore();
      return;
    }
    c.shadowColor = s.color;
    c.shadowBlur = s.width * 2.4;
    c.strokeStyle = s.color;
    c.lineWidth = s.width * 1.6;
    c.globalAlpha = alpha * 0.55;
    c.stroke(path);
    c.shadowBlur = s.width;
    c.globalAlpha = alpha;
    c.lineWidth = s.width;
    c.stroke(path);
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = Math.max(1.5, s.width * 0.35);
    c.stroke(path);
    c.restore();
  }

  /** Estampa corazones o estrellas a lo largo del trazo, con el mismo brillo de neón. */
  private stampStroke(c: CanvasRenderingContext2D, s: Stroke, alpha: number): void {
    const { width: W, height: H } = this.ctx.stage;
    const p = s.pts;
    const size = s.width * 1.6 + 8;
    const gap = size * 1.25;
    let acc = gap;
    c.shadowColor = s.color;
    c.shadowBlur = size * 0.8;
    c.fillStyle = s.color;
    c.globalAlpha = alpha;
    for (let i = 2; i < p.length; i += 2) {
      const x0 = p[i - 2]! * W, y0 = p[i - 1]! * H, x1 = p[i]! * W, y1 = p[i + 1]! * H;
      const seg = Math.hypot(x1 - x0, y1 - y0);
      let d = gap - acc;
      while (d <= seg) {
        const u = seg > 0 ? d / seg : 0;
        const x = x0 + (x1 - x0) * u;
        const y = y0 + (y1 - y0) * u;
        // Giro pseudoaleatorio estable por posición, para que al redibujar quede igual.
        const rot = Math.sin(x * 12.9898 + y * 78.233) * 0.35;
        c.save();
        c.translate(x, y);
        c.rotate(rot);
        c.beginPath();
        if (s.brush === 'heart') {
          const k = size / 2;
          c.moveTo(0, k * 0.7);
          c.bezierCurveTo(-k * 1.5, -k * 0.3, -k * 0.6, -k * 1.3, 0, -k * 0.5);
          c.bezierCurveTo(k * 0.6, -k * 1.3, k * 1.5, -k * 0.3, 0, k * 0.7);
        } else {
          for (let j = 0; j < 10; j++) {
            const r = j % 2 ? size * 0.22 : size * 0.55;
            const a = -Math.PI / 2 + (j * Math.PI) / 5;
            c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
        }
        c.closePath();
        c.fill();
        c.restore();
        d += gap;
      }
      acc = seg - (d - gap);
    }
    c.shadowBlur = 0;
  }

  private redrawStrokes(): void {
    if (!this.sctx) return;
    this.sctx.setTransform(1, 0, 0, 1, 0, 0);
    this.sctx.clearRect(0, 0, this.strokesCanvas.width, this.strokesCanvas.height);
    for (const s of this.strokes) this.paintStroke(this.sctx, s);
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
    for (const det of this.mode === 'draw' ? [this.erase, this.save] : []) {
      if (det.hand && det.progress > 0) {
        const [x, y] = this.ctx.stage.toPx(...palmCenter(det.hand));
        drawHoldRing(c, x, y, 46, det.progress, det === this.erase ? token('--danger') : token('--success'));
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
    if (this.strokes.length === 0 && !this.current) return;
    if (!prefersReducedMotion()) {
      // Cada trazo se deshace en chispas antes de desaparecer.
      for (const s of this.strokes) {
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
    this.strokes = [];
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
    if (media) {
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
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'));
    if (!blob) return;
    const a = h('a', { href: URL.createObjectURL(blob), download: `dibujo-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png` });
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Imagen guardada', 'success');
  }
}
