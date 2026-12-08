/** Utilidades compartidas por las experiencias: gestos sostenidos y anillos de progreso. */
import type { GestureEngine, TrackedHand } from '../core/engine';
import type { GestureLabel } from '../core/types';

/**
 * Detecta un gesto sostenido durante `ms` milisegundos en cualquier mano.
 * Devuelve el avance (0..1) del gesto en curso, o 0.
 */
export class HoldDetector {
  private since = 0;
  private fired = false;
  progress = 0;
  hand: TrackedHand | null = null;

  constructor(
    readonly label: GestureLabel,
    readonly ms: number,
    private readonly onFire: (hand: TrackedHand) => void,
  ) {}

  update(hands: readonly TrackedHand[], t: number): void {
    const hand = hands.find((h) => h.label === this.label) ?? null;
    this.hand = hand;
    if (!hand) {
      this.since = 0;
      this.fired = false;
      this.progress = 0;
      return;
    }
    if (this.since === 0) this.since = t;
    this.progress = this.fired ? 0 : Math.min(1, (t - this.since) / this.ms);
    if (!this.fired && this.progress >= 1) {
      this.fired = true;
      this.progress = 0;
      this.onFire(hand);
    }
  }

  bind(engine: GestureEngine): () => void {
    return engine.bus.on('frame', (f) => this.update(f.hands, f.t));
  }
}

export function drawHoldRing(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fraction: number, color: string): void {
  if (fraction <= 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + fraction * Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Lee un color del sistema de diseño. */
export function token(name: string, el: Element = document.body): string {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

/** Centro de la palma (promedio de muñeca y nudillos) en coordenadas normalizadas de pantalla. */
export function palmCenter(hand: TrackedHand): [number, number] {
  const s = hand.screen;
  let x = 0;
  let y = 0;
  for (const i of [0, 5, 9, 13, 17]) {
    x += s[i * 3]!;
    y += s[i * 3 + 1]!;
  }
  return [x / 5, y / 5];
}
