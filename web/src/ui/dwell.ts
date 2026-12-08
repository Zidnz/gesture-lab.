/**
 * Lógica pura del cursor de mano (sin DOM, probada en tests/handCursor.test.ts):
 * - mapZone: recorta la zona activa al centro del cuadro para no estirar el brazo.
 * - DwellTracker: permanencia sobre un objetivo con histéresis y enfriamiento tras cada click.
 */

export interface Zone {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export const DEFAULT_ZONE: Zone = { x0: 0.18, x1: 0.82, y0: 0.14, y1: 0.72 };

/** Lleva un punto normalizado del cuadro a la pantalla (0..1) usando solo la zona central. */
export function mapZone(x: number, y: number, z: Zone = DEFAULT_ZONE): [number, number] {
  const c = (v: number) => Math.max(0, Math.min(1, v));
  return [c((x - z.x0) / (z.x1 - z.x0)), c((y - z.y0) / (z.y1 - z.y0))];
}

export interface DwellOptions {
  /** Tiempo sobre un objetivo para hacer click (ms). */
  dwellMs?: number;
  /** Tiempo que un objetivo nuevo debe sostenerse antes de reemplazar al actual (ms). */
  switchMs?: number;
  /** Espera tras un click antes de volver a cargar (ms). */
  cooldownMs?: number;
}

export interface DwellResult<T> {
  target: T | null;
  /** 0..1 progreso del anillo. */
  progress: number;
  /** Objetivo al que hay que hacer click en este cuadro, si hay. */
  fire: T | null;
}

export class DwellTracker<T> {
  readonly dwellMs: number;
  readonly switchMs: number;
  readonly cooldownMs: number;
  private current: T | null = null;
  private since = 0;
  private pending: T | null = null;
  private pendingSince = 0;
  private cooldownUntil = 0;
  private lastPinch = false;

  constructor(opts: DwellOptions = {}) {
    this.dwellMs = opts.dwellMs ?? 900;
    this.switchMs = opts.switchMs ?? 120;
    this.cooldownMs = opts.cooldownMs ?? 1100;
  }

  /**
   * @param hit objetivo bajo el cursor (o null)
   * @param insideCurrent el cursor sigue dentro del objetivo actual ampliado por el margen de histéresis
   * @param pinch pellizco activo (click inmediato en el flanco de subida)
   * @param armed si es false (p. ej. la mano no apunta) el anillo no avanza
   */
  update(t: number, hit: T | null, insideCurrent: boolean, pinch = false, armed = true): DwellResult<T> {
    const pinchEdge = pinch && !this.lastPinch;
    this.lastPinch = pinch;
    if (!(this.current !== null && insideCurrent) && hit !== this.current) {
      // Histéresis en el tiempo: el nuevo objetivo debe sostenerse un momento (salir a "nada" es inmediato).
      if (hit === null) {
        this.set(null, t);
      } else {
        if (this.pending !== hit) {
          this.pending = hit;
          this.pendingSince = t;
        }
        if (this.current === null || t - this.pendingSince >= this.switchMs) this.set(hit, t);
      }
    } else {
      this.pending = null;
    }
    const cur = this.current;
    if (cur === null) return { target: null, progress: 0, fire: null };
    if (t < this.cooldownUntil) {
      this.since = t;
      return { target: cur, progress: 0, fire: null };
    }
    if (this.since < this.cooldownUntil) this.since = this.cooldownUntil;
    if (pinchEdge) return this.fired(cur, t);
    if (!armed) {
      this.since = t;
      return { target: cur, progress: 0, fire: null };
    }
    const progress = Math.min(1, (t - this.since) / this.dwellMs);
    if (progress >= 1) return this.fired(cur, t);
    return { target: cur, progress, fire: null };
  }

  reset(): void {
    this.set(null, 0);
    this.lastPinch = false;
  }

  private set(v: T | null, t: number): void {
    this.current = v;
    this.since = t;
    this.pending = null;
  }

  private fired(cur: T, t: number): DwellResult<T> {
    this.cooldownUntil = t + this.cooldownMs;
    this.since = t;
    return { target: cur, progress: 1, fire: cur };
  }
}
