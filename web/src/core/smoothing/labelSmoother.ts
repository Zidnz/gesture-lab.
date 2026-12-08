/**
 * Estabiliza la etiqueta de gesto: votación ponderada por confianza en una ventana
 * deslizante + histéresis (una etiqueta nueva debe ganar con margen durante varios
 * cuadros seguidos para reemplazar a la actual). Evita parpadeos entre gestos parecidos.
 */
import { GESTURE_LABELS, type GestureLabel } from '../types';

export interface LabelSmootherOptions {
  /** Tamaño de la ventana de votación, en cuadros. */
  window: number;
  /** Fracción mínima del voto para que una etiqueta sea candidata. */
  enterShare: number;
  /** Cuadros consecutivos que la candidata debe sostenerse para tomar el lugar. */
  enterFrames: number;
  /** Si la etiqueta actual cae por debajo de esta fracción, se libera a "none". */
  exitShare: number;
}

const DEFAULTS: LabelSmootherOptions = { window: 6, enterShare: 0.55, enterFrames: 2, exitShare: 0.3 };

export class LabelSmoother {
  readonly opts: LabelSmootherOptions;
  private readonly labels: Int8Array;
  private readonly weights: Float32Array;
  private readonly tally = new Float32Array(GESTURE_LABELS.length);
  private head = 0;
  private count = 0;
  private candidate = -1;
  private candidateFrames = 0;
  current: GestureLabel = 'none';
  /** Fracción del voto de la etiqueta actual. */
  share = 0;

  constructor(opts: Partial<LabelSmootherOptions> = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.labels = new Int8Array(this.opts.window);
    this.weights = new Float32Array(this.opts.window);
  }

  reset(): void {
    this.head = 0;
    this.count = 0;
    this.candidate = -1;
    this.candidateFrames = 0;
    this.current = 'none';
    this.share = 0;
  }

  push(label: GestureLabel, confidence: number): GestureLabel {
    const w = this.opts.window;
    this.labels[this.head] = GESTURE_LABELS.indexOf(label);
    this.weights[this.head] = Math.max(0.05, confidence);
    this.head = (this.head + 1) % w;
    this.count = Math.min(w, this.count + 1);

    this.tally.fill(0);
    let total = 0;
    for (let i = 0; i < this.count; i++) {
      this.tally[this.labels[i]!] = this.tally[this.labels[i]!]! + this.weights[i]!;
      total += this.weights[i]!;
    }
    let best = 0;
    for (let i = 1; i < this.tally.length; i++) if (this.tally[i]! > this.tally[best]!) best = i;
    const bestShare = total > 0 ? this.tally[best]! / total : 0;
    const curIdx = GESTURE_LABELS.indexOf(this.current);
    const curShare = total > 0 ? this.tally[curIdx]! / total : 0;

    if (best !== curIdx && bestShare >= this.opts.enterShare) {
      if (this.candidate === best) this.candidateFrames++;
      else {
        this.candidate = best;
        this.candidateFrames = 1;
      }
      if (this.candidateFrames >= this.opts.enterFrames) {
        this.current = GESTURE_LABELS[best]!;
        this.candidate = -1;
        this.candidateFrames = 0;
      }
    } else if (best === curIdx) {
      this.candidate = -1;
      this.candidateFrames = 0;
    }
    if (this.current !== 'none' && curShare < this.opts.exitShare && GESTURE_LABELS[best] !== this.current) {
      // La etiqueta actual perdió soporte y nadie la reemplazó con margen.
      this.current = bestShare >= this.opts.enterShare ? GESTURE_LABELS[best]! : 'none';
    }
    this.share = total > 0 ? this.tally[GESTURE_LABELS.indexOf(this.current)]! / total : 0;
    return this.current;
  }
}
