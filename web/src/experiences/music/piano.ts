/**
 * Piano en el aire, lógica pura (probada en tests/music.test.ts): distribución de las teclas
 * (una octava y media, Do 4 a Fa 5) en coordenadas normalizadas de pantalla y detección de
 * pulsaciones de las puntas de los dedos con velocidad según qué tan rápido bajan.
 */

export interface PianoKey {
  midi: number;
  black: boolean;
  /** Rectángulo normalizado (0..1) en pantalla. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export const KEYBOARD = { x0: 0.08, x1: 0.92, y0: 0.6, y1: 0.93 } as const;
const WHITE_STEPS = [0, 2, 4, 5, 7, 9, 11];
const BLACK_AFTER: Record<number, number> = { 0: 1, 2: 3, 5: 6, 7: 8, 9: 10 };

/** Teclas de Do 4 (60) a Fa 5 (77): 11 blancas y 7 negras. */
export function buildKeys(first = 60, whites = 11): PianoKey[] {
  const keys: PianoKey[] = [];
  const w = (KEYBOARD.x1 - KEYBOARD.x0) / whites;
  for (let i = 0; i < whites; i++) {
    const oct = Math.floor(i / 7);
    const step = WHITE_STEPS[i % 7]!;
    const midi = first + oct * 12 + step;
    const x0 = KEYBOARD.x0 + i * w;
    keys.push({ midi, black: false, x0, x1: x0 + w, y0: KEYBOARD.y0, y1: KEYBOARD.y1 });
    const b = BLACK_AFTER[step];
    if (b !== undefined && i < whites - 1) {
      const cx = x0 + w;
      keys.push({ midi: first + oct * 12 + b, black: true, x0: cx - w * 0.32, x1: cx + w * 0.32, y0: KEYBOARD.y0, y1: KEYBOARD.y0 + (KEYBOARD.y1 - KEYBOARD.y0) * 0.58 });
    }
  }
  return keys;
}

/** Índice de la tecla bajo el punto (las negras tienen prioridad), o -1. */
export function hitKey(keys: readonly PianoKey[], x: number, y: number): number {
  let white = -1;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!;
    if (x < k.x0 || x > k.x1 || y < k.y0 || y > k.y1) continue;
    if (k.black) return i;
    white = i;
  }
  return white;
}

export interface Tip {
  id: number;
  x: number;
  y: number;
}

export interface Strike {
  key: number;
  /** 0.25..1 */
  velocity: number;
  tip: number;
}

interface TipState {
  y: number;
  t: number;
  down: boolean;
  key: number;
}

/**
 * Cada punta que entra bajando a una tecla la toca una vez. Para volver a tocar hay que subir
 * por encima del teclado (con margen) o deslizarse a otra tecla (glissando).
 */
export class PressDetector {
  private tips = new Map<number, TipState>();
  constructor(
    private readonly keys: readonly PianoKey[],
    private readonly minSpeed = 0.25,
    private readonly releaseMargin = 0.025,
  ) {}

  update(tips: readonly Tip[], t: number): Strike[] {
    const out: Strike[] = [];
    const seen = new Set<number>();
    for (const tip of tips) {
      seen.add(tip.id);
      const st = this.tips.get(tip.id);
      const key = hitKey(this.keys, tip.x, tip.y);
      if (!st) {
        this.tips.set(tip.id, { y: tip.y, t, down: key >= 0, key });
        continue;
      }
      const dt = Math.max(1, t - st.t) / 1000;
      const vy = (tip.y - st.y) / dt;
      if (!st.down) {
        if (key >= 0 && vy >= this.minSpeed) {
          st.down = true;
          st.key = key;
          out.push({ key, velocity: velocityFor(vy), tip: tip.id });
        }
      } else if (tip.y < KEYBOARD.y0 - this.releaseMargin) {
        st.down = false;
        st.key = -1;
      } else if (key >= 0 && key !== st.key) {
        st.key = key;
        out.push({ key, velocity: 0.45, tip: tip.id });
      }
      st.y = tip.y;
      st.t = t;
    }
    for (const id of [...this.tips.keys()]) if (!seen.has(id)) this.tips.delete(id);
    return out;
  }

  reset(): void {
    this.tips.clear();
  }
}

/** Velocidad de bajada (alturas de pantalla por segundo) a intensidad 0.25..1. */
export function velocityFor(vy: number): number {
  return Math.max(0.25, Math.min(1, 0.25 + vy / 2.4));
}
