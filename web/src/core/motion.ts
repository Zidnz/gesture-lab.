/**
 * Gestos de movimiento y de dos manos, sobre los puntos suavizados del motor:
 *  - Corazón con las manos: puntas de índices juntas arriba y de pulgares juntas abajo.
 *  - Deslizar (izquierda, derecha, arriba, abajo) por la velocidad del centro de la palma.
 *  - Aplauso: las dos palmas se acercan rápido hasta casi tocarse.
 *
 * Todas las distancias se miden en un espacio isótropo (x multiplicado por el aspecto del cuadro,
 * igual que la normalización del contrato) y se dividen entre el tamaño de la mano
 * (muñeca -> nudillo medio). Así los umbrales no dependen de la distancia a la cámara ni del
 * aspecto del video.
 */
import type { GestureLabel } from './types';

export interface MotionHand {
  slot: 0 | 1;
  /** 63 floats en coordenadas de pantalla normalizadas (vista espejo). */
  screen: ArrayLike<number>;
  label: GestureLabel;
}

export type SwipeDir = 'left' | 'right' | 'up' | 'down';

export interface HeartShape {
  /** Puntas de índices (arriba) y pulgares (abajo), en coordenadas de pantalla normalizadas. */
  top: [number, number];
  bottom: [number, number];
  /** Contorno aproximado del corazón entre las manos (pantalla normalizada), en sentido horario desde arriba. */
  outline: [number, number][];
  center: [number, number];
}

export type MotionEvent =
  | { type: 'heart'; phase: 'start' | 'end'; t: number; shape: HeartShape | null }
  | { type: 'swipe'; dir: SwipeDir; slot: 0 | 1; label: GestureLabel; speed: number; t: number }
  | { type: 'clap'; t: number; at: [number, number] };

export interface MotionOptions {
  /** Tiempo mínimo que se sostiene el corazón antes de contarlo (ms). */
  heartHoldMs: number;
  /** Tiempo sin corazón antes de darlo por terminado (ms). */
  heartReleaseMs: number;
  /** Distancia máxima entre puntas (en tamaños de mano) para que se "toquen". Al soltar se usa 1.4x. */
  heartTouch: number;
  /** Velocidad (tamaños de mano por segundo) que dispara un deslizamiento. */
  swipeSpeed: number;
  /** Velocidad por debajo de la cual se vuelve a armar el detector (histéresis). */
  swipeRearm: number;
  /** Desplazamiento mínimo de la ventana (tamaños de mano). */
  swipeMinTravel: number;
  swipeCooldownMs: number;
  /** Las palmas deben pasar de más de `clapFar` a menos de `clapNear` tamaños de mano en `clapWindowMs`. */
  clapFar: number;
  clapNear: number;
  clapWindowMs: number;
  clapCooldownMs: number;
}

export const DEFAULT_MOTION: MotionOptions = {
  heartHoldMs: 350,
  heartReleaseMs: 300,
  heartTouch: 0.55,
  swipeSpeed: 5.5,
  swipeRearm: 2,
  swipeMinTravel: 1.3,
  swipeCooldownMs: 650,
  clapFar: 2.1,
  clapNear: 1.15,
  clapWindowMs: 450,
  clapCooldownMs: 800,
};

const SWIPE_WINDOW_MS = 180;
const PALM = [0, 5, 9, 13, 17];

type V2 = [number, number];

/** Punto i de la mano en el espacio isótropo. */
function iso(hand: MotionHand, i: number, aspect: number): V2 {
  return [hand.screen[i * 3]! * aspect, hand.screen[i * 3 + 1]!];
}
function dist(a: V2, b: V2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
function mid(a: V2, b: V2): V2 {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
/** Tamaño de la mano: muñeca -> nudillo medio, en el espacio isótropo. */
export function handSize(hand: MotionHand, aspect: number): number {
  return Math.max(1e-4, dist(iso(hand, 0, aspect), iso(hand, 9, aspect)));
}
function palmIso(hand: MotionHand, aspect: number): V2 {
  let x = 0;
  let y = 0;
  for (const i of PALM) {
    x += hand.screen[i * 3]! * aspect;
    y += hand.screen[i * 3 + 1]!;
  }
  return [x / PALM.length, y / PALM.length];
}

/**
 * Evalúa la geometría del corazón en un cuadro. Devuelve la forma o null.
 * `looser` relaja los umbrales (histéresis cuando el corazón ya está activo).
 */
export function heartGeometry(a: MotionHand, b: MotionHand, aspect: number, touch = DEFAULT_MOTION.heartTouch): HeartShape | null {
  const size = (handSize(a, aspect) + handSize(b, aspect)) / 2;
  const ia = iso(a, 8, aspect);
  const ib = iso(b, 8, aspect);
  const ta = iso(a, 4, aspect);
  const tb = iso(b, 4, aspect);
  // Las puntas de los índices se tocan, y las de los pulgares también.
  if (dist(ia, ib) > touch * size || dist(ta, tb) > touch * size) return null;
  const top = mid(ia, ib);
  const bottom = mid(ta, tb);
  const dx = bottom[0] - top[0];
  const dy = bottom[1] - top[1];
  // Índices arriba, pulgares abajo, con un corazón de altura razonable y casi vertical.
  if (dy < 0.6 * size || Math.abs(dx) > 0.8 * dy) return null;
  // Cada mano queda de un lado del eje del corazón (si no, son manos cruzadas o encimadas).
  const axis: V2 = [dx / dy, 1];
  const side = (p: V2) => (p[0] - top[0]) * axis[1] - (p[1] - top[1]) * axis[0];
  const pa = palmIso(a, aspect);
  const pb = palmIso(b, aspect);
  if (Math.sign(side(pa)) === Math.sign(side(pb))) return null;
  // Los nudillos de los índices forman los lóbulos: deben estar más afuera que las puntas.
  const ka = iso(a, 5, aspect);
  const kb = iso(b, 5, aspect);
  if (Math.abs(side(ka)) < 0.25 * size || Math.abs(side(kb)) < 0.25 * size) return null;

  const toScreen = (p: V2): [number, number] => [p[0] / aspect, p[1]];
  // Contorno: punta de arriba -> dedos de la mano derecha en pantalla -> pulgar -> abajo -> pulgar e índice de la otra.
  const [right, left] = side(pa) > 0 ? [a, b] : [b, a];
  const chain = (h: MotionHand, ids: number[]) => ids.map((i) => toScreen(iso(h, i, aspect)));
  const outline: [number, number][] = [
    toScreen(top),
    ...chain(right, [7, 6, 5, 2, 3]),
    toScreen(bottom),
    ...chain(left, [3, 2, 5, 6, 7]),
  ];
  const c = mid(top, bottom);
  return { top: toScreen(top), bottom: toScreen(bottom), outline, center: toScreen(c) };
}

interface PalmSample {
  t: number;
  x: number;
  y: number;
  size: number;
}

class SwipeTracker {
  private samples: PalmSample[] = [];
  private armed = true;
  private lastFire = -Infinity;

  reset(): void {
    this.samples.length = 0;
    this.armed = true;
  }

  update(p: V2, size: number, t: number, o: MotionOptions): { dir: SwipeDir; speed: number } | null {
    this.samples.push({ t, x: p[0], y: p[1], size });
    while (this.samples.length > 2 && t - this.samples[0]!.t > SWIPE_WINDOW_MS) this.samples.shift();
    const first = this.samples[0]!;
    const dt = (t - first.t) / 1000;
    if (dt < 0.06) return null;
    const avgSize = this.samples.reduce((s, x) => s + x.size, 0) / this.samples.length;
    const dx = (p[0] - first.x) / avgSize;
    const dy = (p[1] - first.y) / avgSize;
    const speed = Math.hypot(dx, dy) / dt;
    if (!this.armed) {
      if (speed < o.swipeRearm && t - this.lastFire > o.swipeCooldownMs) this.armed = true;
      return null;
    }
    if (speed < o.swipeSpeed || Math.hypot(dx, dy) < o.swipeMinTravel || t - this.lastFire < o.swipeCooldownMs) return null;
    // Debe ser claramente horizontal o vertical.
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (Math.max(ax, ay) < 1.8 * Math.min(ax, ay)) return null;
    this.armed = false;
    this.lastFire = t;
    const dir: SwipeDir = ax > ay ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    return { dir, speed };
  }
}

export class MotionDetector {
  readonly opts: MotionOptions;
  /** true mientras se sostiene el corazón (después del tiempo mínimo). */
  heartActive = false;
  /** Avance 0..1 del corazón en formación (antes de activarse). */
  heartProgress = 0;
  /** Última forma válida del corazón (para dibujar el contorno). */
  heartShape: HeartShape | null = null;
  private heartSince = 0;
  private heartLostAt = 0;
  private readonly swipes: [SwipeTracker, SwipeTracker] = [new SwipeTracker(), new SwipeTracker()];
  private clapHistory: { t: number; d: number }[] = [];
  private lastClap = -Infinity;
  private clapArmed = true;

  constructor(opts: Partial<MotionOptions> = {}) {
    this.opts = { ...DEFAULT_MOTION, ...opts };
  }

  reset(): void {
    this.heartActive = false;
    this.heartProgress = 0;
    this.heartShape = null;
    this.heartSince = 0;
    this.swipes.forEach((s) => s.reset());
    this.clapHistory.length = 0;
    this.clapArmed = true;
  }

  /** Procesa un cuadro y devuelve los eventos que ocurrieron. */
  update(hands: readonly MotionHand[], aspect: number, t: number): MotionEvent[] {
    const o = this.opts;
    const out: MotionEvent[] = [];
    const two = hands.length >= 2 ? [hands[0]!, hands[1]!] : null;

    // Corazón: geometría + tiempo mínimo sostenido + tolerancia a pérdidas breves.
    const shape = two ? heartGeometry(two[0]!, two[1]!, aspect, this.heartActive ? o.heartTouch * 1.4 : o.heartTouch) : null;
    if (shape) {
      this.heartShape = shape;
      this.heartLostAt = 0;
      if (this.heartSince === 0) this.heartSince = t;
      this.heartProgress = Math.min(1, (t - this.heartSince) / o.heartHoldMs);
      if (!this.heartActive && t - this.heartSince >= o.heartHoldMs) {
        this.heartActive = true;
        this.heartProgress = 1;
        out.push({ type: 'heart', phase: 'start', t, shape });
      }
    } else {
      if (this.heartLostAt === 0) this.heartLostAt = t;
      if (t - this.heartLostAt >= o.heartReleaseMs || !this.heartActive) {
        if (this.heartActive) out.push({ type: 'heart', phase: 'end', t, shape: null });
        this.heartActive = false;
        this.heartSince = 0;
        this.heartProgress = 0;
        if (t - this.heartLostAt >= o.heartReleaseMs) this.heartShape = null;
      }
    }

    // Aplauso: distancia entre palmas que cae rápido.
    if (two) {
      const size = (handSize(two[0]!, aspect) + handSize(two[1]!, aspect)) / 2;
      const pa = palmIso(two[0]!, aspect);
      const pb = palmIso(two[1]!, aspect);
      const d = dist(pa, pb) / size;
      this.clapHistory.push({ t, d });
      while (this.clapHistory.length > 2 && t - this.clapHistory[0]!.t > o.clapWindowMs) this.clapHistory.shift();
      if (!this.clapArmed && d > (o.clapNear + o.clapFar) / 2) this.clapArmed = true;
      const maxD = Math.max(...this.clapHistory.map((s) => s.d));
      if (this.clapArmed && !this.heartActive && d < o.clapNear && maxD > o.clapFar && t - this.lastClap > o.clapCooldownMs) {
        this.clapArmed = false;
        this.lastClap = t;
        const m = mid(pa, pb);
        out.push({ type: 'clap', t, at: [m[0] / aspect, m[1]] });
      }
    } else {
      this.clapHistory.length = 0;
    }

    // Deslizar: por mano; no durante el corazón ni mientras las dos manos se acercan o se alejan
    // entre sí (eso es un aplauso o un gesto de dos manos, no un deslizamiento).
    const closing = this.clapHistory.length > 1 && Math.max(...this.clapHistory.map((s) => Math.abs(s.d - this.clapHistory[this.clapHistory.length - 1]!.d))) > 0.6;
    const seen = [false, false];
    for (const hand of hands) {
      seen[hand.slot] = true;
      const tracker = this.swipes[hand.slot];
      if (this.heartActive || this.heartProgress > 0 || closing) {
        tracker.reset();
        continue;
      }
      const r = tracker.update(palmIso(hand, aspect), handSize(hand, aspect), t, o);
      if (r) out.push({ type: 'swipe', dir: r.dir, slot: hand.slot, label: hand.label, speed: r.speed, t });
    }
    seen.forEach((s, i) => {
      if (!s) this.swipes[i]!.reset();
    });
    return out;
  }
}
