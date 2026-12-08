/**
 * Modo Escribir de "Dibujar en el aire": una letra a la vez con el índice (o mouse/dedo).
 * Al bajar el dedo o hacer una pausa de ~700 ms, la letra se reconoce y sube a la línea de texto;
 * si la confianza es baja aparecen tres burbujas para elegir. Mano abierta = espacio,
 * puño sostenido o deslizar a la izquierda = borrar letra, pulgar arriba = terminar la palabra.
 * Si el texto coincide con una palabra sorpresa, hay fuegos artificiales, frase y pingüino.
 */
import { pt, type TrackedHand } from '../../core/engine';
import { pickPhrase } from '../../personal/phrases';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { penguin } from '../../ui/penguin';
import { toast } from '../../ui/toast';
import { Fireworks } from '../fx/fireworks';
import { PhraseBanner } from '../fx/phrase';
import { drawHoldRing, HoldDetector, palmCenter, token } from '../hold';
import type { ExperienceContext } from '../types';
import { recognize, warmUp, type Candidate, type Pt } from './letters';
import { surpriseTargets, WordBuffer } from './words';
import { WRITE_CSS } from './writeStyles';

/** Tiempo sin trazar (dedo abajo o quieto) tras el cual se reconoce la letra. */
export const LETTER_PAUSE_MS = 700;
const STILL_PX = 6;
const DWELL_MS = 650;
const lettersOnly = (c: string) => c >= 'A' && c <= 'Z';

interface Fading {
  strokes: Pt[][];
  t0: number;
}

export class WriteMode {
  private d = new Disposer();
  private canvas!: HTMLCanvasElement;
  private c!: CanvasRenderingContext2D;
  private fw!: Fireworks;
  private strokes: Pt[][] = [];
  private current: Pt[] | null = null;
  private currentSlot = -1;
  private lastInk = 0;
  private still: { x: number; y: number; t: number } | null = null;
  private waitMove: Pt | null = null;
  private pointerDown = false;
  private fading: Fading[] = [];
  private buffer: WordBuffer;
  private textEl!: HTMLElement;
  private choicesEl!: HTMLElement;
  private choices: { el: HTMLButtonElement; char: string | null }[] = [];
  private dwell: { el: HTMLButtonElement; t: number } | null = null;
  private penguinEl!: HTMLElement;
  private hintEl!: HTMLElement;
  private banner = new PhraseBanner('write-phrase');
  private phrase: string | undefined;
  private holds: HoldDetector[] = [];
  private raf = 0;
  private last = 0;

  constructor(private readonly ctx: ExperienceContext) {
    this.buffer = new WordBuffer(surpriseTargets(ctx.personal.phrases ?? []));
  }

  mount(): void {
    const { stage, engine, hud } = this.ctx;
    warmUp();
    const style = h('style', {}, WRITE_CSS);
    document.head.append(style);
    this.canvas = stage.createLayer('draw-write');
    this.c = this.canvas.getContext('2d')!;
    const fxCanvas = stage.createLayer('draw-write-fx');
    this.fw = new Fireworks(fxCanvas);
    this.d.add(() => {
      style.remove();
      this.canvas.remove();
      fxCanvas.remove();
    });

    const surface = h('div', { class: 'draw-surface write-surface', 'aria-hidden': 'true' });
    this.textEl = h('div', { class: 'write-text', 'aria-live': 'polite', 'aria-label': 'Texto escrito' });
    const line = h('div', { class: 'write-line glass' }, this.textEl, h('span', { class: 'write-caret', 'aria-hidden': 'true' }));
    this.choicesEl = h('div', { class: 'write-choices', role: 'group', 'aria-label': 'Elige la letra' });
    this.penguinEl = h('div', { class: 'write-penguin', 'aria-hidden': 'true', html: penguin({ size: 92, bow: true, wave: true }) });
    const hint = (this.hintEl = h('p', { class: 'write-hint glass' }, 'Escribe una letra con el índice. Baja el dedo o haz una pausa para que la reconozca.'));
    const btn = (label: string, ic: Parameters<typeof icon>[0] | null, fn: () => void, cls = 'btn-ghost') => {
      const b = h('button', { class: `btn ${cls} btn-sm`, type: 'button', html: `${ic ? icon(ic, 16) : ''}<span>${label}</span>` });
      b.addEventListener('click', fn);
      return b;
    };
    const actions = h(
      'div',
      { class: 'draw-actions write-actions' },
      btn('Espacio', null, () => this.space()),
      btn('Borrar letra', 'back', () => this.backspace()),
      btn('Terminar', 'sparkle', () => this.finish(), 'btn-primary'),
    );
    hud.append(surface, line, this.choicesEl, hint, this.banner.el, this.penguinEl, actions);
    this.d.add(() => {
      for (const el of [surface, line, this.choicesEl, hint, this.banner.el, this.penguinEl, actions]) el.remove();
    });
    this.renderText();

    // Mouse o dedo sobre la pantalla.
    this.d.listen(surface, 'pointerdown', (e) => {
      const ev = e as PointerEvent;
      if (this.choices.length) return;
      surface.setPointerCapture(ev.pointerId);
      this.pointerDown = true;
      this.current = [[ev.offsetX, ev.offsetY]];
      this.strokes.push(this.current);
      this.lastInk = performance.now();
    });
    this.d.listen(surface, 'pointermove', (e) => {
      const ev = e as PointerEvent;
      if (this.pointerDown && this.current) this.addPoint(ev.offsetX, ev.offsetY);
    });
    const up = () => {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      this.current = null;
      this.lastInk = performance.now();
    };
    this.d.listen(surface, 'pointerup', up);
    this.d.listen(surface, 'pointercancel', up);

    this.holds = [
      new HoldDetector('open_palm', 700, () => this.space()),
      // Más largo que la pausa de letra: cerrar la mano un momento para "levantar el dedo" no borra nada.
      new HoldDetector('fist', 1600, () => this.backspace()),
      new HoldDetector('thumbs_up', 900, () => this.finish()),
    ];
    for (const hd of this.holds) this.d.add(hd.bind(engine));
    this.d.add(engine.bus.on('frame', (f) => this.onFrame(f.hands)));
    this.d.add(
      engine.bus.on('swipe', (e) => {
        if (e.dir === 'left' && (e.label === 'open_palm' || e.label === 'fist')) this.backspace();
      }),
    );

    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
      this.last = now;
      this.tick(now);
      this.render(now);
      this.fw.unit = Math.max(0.6, Math.min(1.6, Math.min(stage.width, stage.height) / 700));
      this.fw.step(dt, stage.dpr);
    };
    this.raf = requestAnimationFrame(loop);
    this.d.add(() => cancelAnimationFrame(this.raf));
  }

  unmount(): void {
    this.d.dispose();
    this.fw?.clear();
    this.strokes = [];
    this.fading = [];
    this.choices = [];
  }

  /** Inyecta trazos ya hechos (px del escenario) y reconoce: para pruebas y capturas. */
  injectLetter(strokes: Pt[][]): void {
    this.strokes = strokes.map((s) => [...s]);
    this.recognizeNow();
  }

  get text(): string {
    return this.buffer.text;
  }

  private addPoint(x: number, y: number): void {
    const s = this.current!;
    const p = s[s.length - 1];
    if (p && Math.hypot(x - p[0], y - p[1]) < 2) return;
    s.push([x, y]);
    this.lastInk = performance.now();
  }

  private onFrame(hands: readonly TrackedHand[]): void {
    const { stage } = this.ctx;
    const drawer = hands.find((hh) => hh.label === 'point');
    const now = performance.now();
    if (this.choices.length) {
      this.hoverChoices(drawer ?? null, now);
      return;
    }
    if (drawer && (this.currentSlot === -1 || this.currentSlot === drawer.slot)) {
      const [x, y] = stage.toPx(...pt(drawer, 8));
      if (this.waitMove) {
        // Tras reconocer por pausa, el siguiente trazo empieza cuando el dedo se mueve.
        if (Math.hypot(x - this.waitMove[0], y - this.waitMove[1]) < STILL_PX * 3) return;
        this.waitMove = null;
      }
      if (!this.current) {
        this.current = [[x, y]];
        this.strokes.push(this.current);
        this.currentSlot = drawer.slot;
        this.lastInk = now;
      } else this.addPoint(x, y);
      // Pausa con el dedo quieto: reconoce sin necesidad de bajarlo.
      if (!this.still || Math.hypot(x - this.still.x, y - this.still.y) > STILL_PX) this.still = { x, y, t: now };
      else if (now - this.still.t > LETTER_PAUSE_MS && this.inkLength() > 30) {
        this.current.length = Math.max(1, this.current.length - 2);
        this.waitMove = [x, y];
        this.recognizeNow();
      }
    } else if (this.current && !this.pointerDown) {
      // Los últimos cuadros suelen ser la mano cambiando de gesto: se recortan.
      this.current.length = Math.max(1, this.current.length - 3);
      this.current = null;
      this.currentSlot = -1;
      this.still = null;
      this.lastInk = now;
    }
  }

  /** Con el dedo levantado, tras la pausa se reconoce lo acumulado (permite letras de varios trazos). */
  private tick(now: number): void {
    if (this.current || this.pointerDown || this.strokes.length === 0 || this.choices.length) return;
    if (now - this.lastInk >= LETTER_PAUSE_MS) this.recognizeNow();
  }

  private inkLength(): number {
    let L = 0;
    for (const s of this.strokes) for (let i = 1; i < s.length; i++) L += Math.hypot(s[i]![0] - s[i - 1]![0], s[i]![1] - s[i - 1]![1]);
    return L;
  }

  private recognizeNow(): void {
    const strokes = this.strokes;
    this.strokes = [];
    this.current = null;
    this.currentSlot = -1;
    this.still = null;
    if (this.inkLength0(strokes) < 18) return; // un toque o temblor, no una letra
    const res = recognize(strokes, { allowed: lettersOnly });
    if (!res) return;
    this.fading.push({ strokes, t0: performance.now() });
    if (res.confident) this.accept(res.best.char);
    else this.showChoices(res.top);
  }

  private inkLength0(strokes: Pt[][]): number {
    let L = 0;
    for (const s of strokes) for (let i = 1; i < s.length; i++) L += Math.hypot(s[i]![0] - s[i - 1]![0], s[i]![1] - s[i - 1]![1]);
    return L;
  }

  private accept(ch: string): void {
    const surprise = this.buffer.add(ch);
    this.renderText(true);
    if (surprise) this.celebrate(surprise);
  }

  private showChoices(top: Candidate[]): void {
    this.choicesEl.replaceChildren();
    this.choices = [];
    const label = h('p', { class: 'write-choices-label' }, 'No estoy seguro. ¿Cuál es?');
    this.choicesEl.append(label);
    const row = h('div', { class: 'write-choices-row' });
    for (const cand of top) {
      const b = h('button', { class: 'write-bubble', type: 'button', 'aria-label': `Letra ${cand.char}` }, cand.char);
      b.addEventListener('click', () => this.pickChoice(cand.char));
      this.choices.push({ el: b, char: cand.char });
      row.append(b);
    }
    const x = h('button', { class: 'write-bubble write-bubble-x', type: 'button', 'aria-label': 'Ninguna, descartar', html: icon('close', 22) });
    x.addEventListener('click', () => this.pickChoice(null));
    this.choices.push({ el: x, char: null });
    row.append(x);
    this.choicesEl.append(row);
    this.choicesEl.classList.add('is-open');
  }

  private pickChoice(ch: string | null): void {
    this.choicesEl.classList.remove('is-open');
    this.choicesEl.replaceChildren();
    this.choices = [];
    this.dwell = null;
    // Evita que el dedo que eligió empiece una letra nueva en el mismo lugar.
    const f = this.ctx.engine.last?.hands.find((hh) => hh.label === 'point');
    if (f) this.waitMove = this.ctx.stage.toPx(...pt(f, 8));
    if (ch) this.accept(ch);
  }

  /** Señalar una burbuja un momento la elige. */
  private hoverChoices(hand: TrackedHand | null, now: number): void {
    let hovered: HTMLButtonElement | null = null;
    if (hand) {
      const r = this.ctx.stage.el.getBoundingClientRect();
      const [x, y] = this.ctx.stage.toPx(...pt(hand, 8));
      const cx = x + r.left, cy = y + r.top;
      for (const ch of this.choices) {
        const b = ch.el.getBoundingClientRect();
        if (cx >= b.left - 12 && cx <= b.right + 12 && cy >= b.top - 12 && cy <= b.bottom + 12) hovered = ch.el;
      }
    }
    for (const ch of this.choices) {
      ch.el.classList.toggle('is-hover', ch.el === hovered);
      ch.el.style.setProperty('--dwell', ch.el === hovered && this.dwell ? String(Math.min(1, (now - this.dwell.t) / DWELL_MS)) : '0');
    }
    if (!hovered) {
      this.dwell = null;
      return;
    }
    if (!this.dwell || this.dwell.el !== hovered) this.dwell = { el: hovered, t: now };
    else if (now - this.dwell.t >= DWELL_MS) {
      const pick = this.choices.find((c) => c.el === hovered)!;
      this.pickChoice(pick.char);
    }
  }

  private space(): void {
    if (this.choices.length) return;
    this.buffer.space();
    this.renderText();
  }

  private backspace(): void {
    if (this.choices.length) {
      this.pickChoice(null);
      return;
    }
    if (this.strokes.length) {
      this.strokes = [];
      this.current = null;
      return;
    }
    this.buffer.backspace();
    this.renderText();
  }

  private finish(): void {
    if (this.choices.length) return;
    if (this.strokes.length) this.recognizeNow();
    const { text, surprise } = this.buffer.finish();
    if (!text) return;
    if (surprise) this.celebrate(surprise);
    else toast(`Escribiste: ${text}`, 'success', 2200);
    // La palabra se queda un momento y luego se limpia la línea.
    window.setTimeout(() => this.renderText(), surprise ? 2600 : 1200);
  }

  private celebrate(word: string): void {
    const { stage } = this.ctx;
    const W = stage.width, H = stage.height;
    const reduce = prefersReducedMotion();
    this.fw.burst(W * 0.5, H * 0.42, Math.min(W, H) * 0.28);
    if (!reduce) {
      const t1 = window.setTimeout(() => this.fw.burst(W * 0.25, H * 0.35, Math.min(W, H) * 0.2), 380);
      const t2 = window.setTimeout(() => this.fw.burst(W * 0.75, H * 0.38, Math.min(W, H) * 0.2), 720);
      this.d.add(() => {
        clearTimeout(t1);
        clearTimeout(t2);
      });
    }
    this.phrase = pickPhrase(this.ctx.personal.phrases ?? [], this.phrase);
    this.banner.show(this.phrase);
    this.textEl.parentElement?.classList.add('is-love');
    this.penguinEl.classList.remove('is-on');
    void this.penguinEl.offsetWidth;
    this.penguinEl.classList.add('is-on');
    const t = window.setTimeout(() => {
      this.penguinEl.classList.remove('is-on');
      this.banner.hide();
      this.textEl.parentElement?.classList.remove('is-love');
    }, 6500);
    this.d.add(() => clearTimeout(t));
    this.textEl.dataset.surprise = word;
  }

  private renderText(animateLast = false): void {
    const text = this.buffer.text;
    const spans = [...text].map((ch, i) =>
      h('span', { class: `write-char${ch === ' ' ? ' is-space' : ''}${animateLast && i === text.length - 1 ? ' is-new' : ''}` }, ch === ' ' ? ' ' : ch),
    );
    if (!text) spans.push(h('span', { class: 'write-placeholder' }, 'Escribe en el aire'));
    this.hintEl?.classList.toggle('is-hidden', text.length > 0);
    this.textEl.replaceChildren(...spans);
  }

  private render(now: number): void {
    const c = this.c;
    const { dpr } = this.ctx.stage;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const accent = token('--accent');
    const fadeMs = prefersReducedMotion() ? 1 : 520;
    this.fading = this.fading.filter((f) => now - f.t0 < fadeMs);
    for (const f of this.fading) {
      const u = (now - f.t0) / fadeMs;
      this.paint(f.strokes, accent, 1 - u, 1 + u * 0.25);
    }
    this.paint(this.strokes, accent, 1, 1);

    const f = this.ctx.engine.last;
    if (f) {
      for (const hand of f.hands) {
        if (hand.label !== 'point') continue;
        const [x, y] = this.ctx.stage.toPx(...pt(hand, 8));
        c.fillStyle = token('--accent-2');
        c.shadowColor = token('--accent-2');
        c.shadowBlur = 16;
        c.beginPath();
        c.arc(x, y, 8, 0, Math.PI * 2);
        c.fill();
        c.shadowBlur = 0;
      }
    }
    const colors = [token('--accent'), token('--danger'), token('--success')];
    this.holds.forEach((hd, i) => {
      if (hd.hand && hd.progress > 0) {
        const [x, y] = this.ctx.stage.toPx(...palmCenter(hd.hand));
        drawHoldRing(c, x, y, 46, hd.progress, colors[i]!);
      }
    });
  }

  /** Trazo de neón lila; al desvanecerse crece un poco y se apaga. */
  private paint(strokes: Pt[][], color: string, alpha: number, scale: number): void {
    if (!strokes.length || alpha <= 0) return;
    const c = this.c;
    let cx = 0, cy = 0, n = 0;
    for (const s of strokes)
      for (const p of s) {
        cx += p[0];
        cy += p[1];
        n++;
      }
    cx /= n || 1;
    cy /= n || 1;
    c.save();
    c.translate(cx, cy);
    c.scale(scale, scale);
    c.translate(-cx, -cy);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.globalCompositeOperation = 'lighter';
    for (const pass of [
      { w: 16, a: 0.35, blur: 22, col: color },
      { w: 8, a: 1, blur: 10, col: color },
      { w: 3, a: 0.9, blur: 0, col: '#ffffff' },
    ]) {
      c.globalAlpha = alpha * pass.a;
      c.strokeStyle = pass.col;
      c.shadowColor = color;
      c.shadowBlur = pass.blur;
      c.lineWidth = pass.w;
      for (const s of strokes) {
        if (!s.length) continue;
        c.beginPath();
        c.moveTo(s[0]![0], s[0]![1]);
        if (s.length === 1) c.lineTo(s[0]![0] + 0.1, s[0]![1]);
        for (let i = 1; i < s.length; i++) c.lineTo(s[i]![0], s[i]![1]);
        c.stroke();
      }
    }
    c.restore();
  }
}
