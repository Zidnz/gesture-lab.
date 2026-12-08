/**
 * Control del reproductor con gestos, sin DOM: recibe cuadros con la etiqueta y el centro de
 * la palma de cada mano y emite órdenes. Detecta flancos (cambio de etiqueta), deslizamientos
 * horizontales rápidos y el volumen con la mano abierta subiendo o bajando.
 */
import type { GestureLabel } from '../../core/types';

export interface HandSample {
  slot: number;
  label: GestureLabel;
  /** Centro de la palma en coordenadas de pantalla normalizadas (ya en espejo). */
  x: number;
  y: number;
}

export type PlayerCommand = { type: 'toggle' } | { type: 'next' } | { type: 'prev' } | { type: 'like' } | { type: 'volume'; value: number };

export interface ControlOptions {
  /** Ventana de tiempo para un deslizamiento (ms). */
  swipeWindowMs?: number;
  /** Distancia horizontal mínima (fracción del ancho). */
  swipeMinDx?: number;
  /** Espera después de un deslizamiento (ms). */
  swipeCooldownMs?: number;
  /** Tiempo con la mano abierta quieta antes de controlar el volumen (ms). */
  volumeHoldMs?: number;
  /** Puntos de volumen por unidad de altura de pantalla. */
  volumeGain?: number;
  toggleCooldownMs?: number;
  likeCooldownMs?: number;
}

const DEFAULTS: Required<ControlOptions> = {
  swipeWindowMs: 450,
  swipeMinDx: 0.2,
  swipeCooldownMs: 800,
  volumeHoldMs: 450,
  volumeGain: 160,
  toggleCooldownMs: 900,
  likeCooldownMs: 1500,
};

/** Etiquetas con las que se acepta un deslizamiento (la mano en movimiento se clasifica mal). */
const SWIPE_LABELS: ReadonlySet<GestureLabel> = new Set(['open_palm', 'none', 'palm_thumb_tucked', 'point', 'peace']);

interface Track {
  label: GestureLabel;
  since: number;
  /** Historia reciente de (t, x, y) para deslizamientos. */
  hist: { t: number; x: number; y: number }[];
  /** Ancla del volumen: altura y volumen al empezar. */
  anchorY: number;
  anchorVol: number;
  anchored: boolean;
}

export class PlayerGestures {
  readonly opts: Required<ControlOptions>;
  volume: number;
  private tracks = new Map<number, Track>();
  private lastSwipe = -Infinity;
  private lastToggle = -Infinity;
  private lastLike = -Infinity;

  constructor(initialVolume = 70, opts: ControlOptions = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.volume = initialVolume;
  }

  /** true mientras la mano abierta está controlando el volumen (para dibujar el indicador). */
  get adjustingVolume(): boolean {
    for (const tr of this.tracks.values()) if (tr.anchored) return true;
    return false;
  }

  update(hands: readonly HandSample[], t: number): PlayerCommand[] {
    const out: PlayerCommand[] = [];
    const o = this.opts;
    const seen = new Set<number>();
    for (const hand of hands) {
      seen.add(hand.slot);
      let tr = this.tracks.get(hand.slot);
      if (!tr) {
        tr = { label: 'none', since: t, hist: [], anchorY: 0, anchorVol: 0, anchored: false };
        this.tracks.set(hand.slot, tr);
      }
      const prev = tr.label;
      if (hand.label !== prev) {
        tr.label = hand.label;
        tr.since = t;
        tr.anchored = false;
        if (hand.label === 'peace' && t - this.lastToggle >= o.toggleCooldownMs) {
          this.lastToggle = t;
          out.push({ type: 'toggle' });
        }
        if (hand.label === 'thumbs_up' && t - this.lastLike >= o.likeCooldownMs) {
          this.lastLike = t;
          out.push({ type: 'like' });
        }
      }

      // Deslizamiento: desplazamiento horizontal grande y rápido, más horizontal que vertical.
      if (SWIPE_LABELS.has(hand.label)) {
        tr.hist.push({ t, x: hand.x, y: hand.y });
        while (tr.hist.length > 0 && t - tr.hist[0]!.t > o.swipeWindowMs) tr.hist.shift();
        const first = tr.hist[0]!;
        const dx = hand.x - first.x;
        const dy = hand.y - first.y;
        if (t - this.lastSwipe >= o.swipeCooldownMs && Math.abs(dx) >= o.swipeMinDx && Math.abs(dx) > 2 * Math.abs(dy)) {
          this.lastSwipe = t;
          tr.hist.length = 0;
          tr.anchored = false;
          // Un deslizamiento puede cerrar la mano en "paz" por error: se anula esa orden.
          const i = out.findIndex((c) => c.type === 'toggle');
          if (i >= 0) out.splice(i, 1);
          out.push({ type: dx > 0 ? 'next' : 'prev' });
          continue;
        }
      } else {
        tr.hist.length = 0;
      }

      // Volumen: mano abierta sostenida y sin deslizamiento reciente.
      if (hand.label === 'open_palm' && t - tr.since >= o.volumeHoldMs && t - this.lastSwipe >= o.swipeCooldownMs) {
        if (!tr.anchored) {
          tr.anchored = true;
          tr.anchorY = hand.y;
          tr.anchorVol = this.volume;
        } else {
          const dy = tr.anchorY - hand.y;
          if (Math.abs(dy) >= 0.03) {
            const v = Math.round(Math.max(0, Math.min(100, tr.anchorVol + dy * o.volumeGain)));
            if (v !== this.volume) {
              this.volume = v;
              out.push({ type: 'volume', value: v });
            }
          }
        }
      } else if (hand.label !== 'open_palm') {
        tr.anchored = false;
      }
    }
    for (const slot of [...this.tracks.keys()]) if (!seen.has(slot)) this.tracks.delete(slot);
    return out;
  }

  reset(): void {
    this.tracks.clear();
  }
}
