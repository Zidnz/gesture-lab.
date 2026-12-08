/**
 * Motor de gestos: recibe cuadros de cualquier HandSource, asigna cada mano a un "slot"
 * estable, clasifica, suaviza puntos (One Euro) y etiquetas (ventana + histéresis),
 * detecta la señal de ayuda y publica todo por un bus de eventos tipado.
 */
import { RuleClassifier, type Classifier } from './classifier';
import { EventBus } from './events';
import { MotionDetector, type HeartShape, type SwipeDir } from './motion';
import { SequenceDetector, type SequenceEvent } from './sequence';
import { LabelSmoother } from './smoothing/labelSmoother';
import { OneEuroVec } from './smoothing/oneEuro';
import type { HandSource } from './source';
import { CONTRACT, GESTURE_LABELS, isGestureLabel, type GestureLabel, type HandFrame, type Handedness } from './types';

export interface TrackedHand {
  slot: 0 | 1;
  present: boolean;
  handedness: Handedness;
  /** Landmarks crudos del último cuadro (63 floats, coordenadas de MediaPipe). */
  raw: Float32Array;
  /** Landmarks suavizados en coordenadas de pantalla normalizadas (ya espejados si la vista es espejo). */
  screen: Float32Array;
  /** Etiqueta estable (suavizada). */
  label: GestureLabel;
  /** Etiqueta del clasificador en este cuadro, sin suavizar. */
  rawLabel: GestureLabel;
  confidence: number;
  probs: Float32Array;
  /** Momento en que empezó la etiqueta estable actual (ms). */
  labelSince: number;
}

export interface EngineFrame {
  t: number;
  hands: readonly TrackedHand[];
  fps: number;
  inferenceMs: number;
  /** Ancho / alto del cuadro de origen. */
  aspect: number;
}

export interface EngineEvents {
  frame: EngineFrame;
  gesture: { hand: TrackedHand; label: GestureLabel; prev: GestureLabel; t: number };
  handlost: { slot: 0 | 1 };
  sequence: SequenceEvent & { slot: 0 | 1 };
  /** Corazón con las dos manos: inicio (tras sostenerlo) y fin. */
  heart: { phase: 'start' | 'end'; t: number; shape: HeartShape | null };
  /** Deslizamiento rápido de una mano. */
  swipe: { dir: SwipeDir; slot: 0 | 1; label: GestureLabel; speed: number; t: number };
  /** Las dos palmas se juntaron rápido. `at` en coordenadas de pantalla normalizadas. */
  clap: { t: number; at: [number, number] };
}

const LOST_AFTER_FRAMES = 4;

class Slot {
  readonly hand: TrackedHand;
  readonly filter = new OneEuroVec(63, { minCutoff: 1.4, beta: 12, dCutoff: 1 });
  readonly smoother = new LabelSmoother();
  readonly sequences: SequenceDetector[];
  missing = 0;
  wx = 0;
  wy = 0;

  constructor(slot: 0 | 1) {
    this.hand = {
      slot,
      present: false,
      handedness: slot === 0 ? 'Right' : 'Left',
      raw: new Float32Array(63),
      screen: new Float32Array(63),
      label: 'none',
      rawLabel: 'none',
      confidence: 0,
      probs: new Float32Array(GESTURE_LABELS.length),
      labelSince: 0,
    };
    this.sequences = CONTRACT.sequences.map(
      (s) => new SequenceDetector({ id: s.id, steps: s.steps.filter(isGestureLabel), maxStepGapMs: s.max_step_gap_ms, minHoldMs: s.min_hold_ms }),
    );
  }

  reset(): void {
    this.filter.reset();
    this.smoother.reset();
    this.sequences.forEach((s) => s.reset());
    this.hand.present = false;
    this.hand.label = 'none';
    this.hand.rawLabel = 'none';
    this.missing = 0;
  }
}

export class GestureEngine {
  readonly bus = new EventBus<EngineEvents>();
  /** Gestos de movimiento y de dos manos (corazón, deslizar, aplauso). Su estado se puede leer en cada cuadro. */
  readonly motion = new MotionDetector();
  classifier: Classifier = new RuleClassifier();
  private readonly slots: [Slot, Slot] = [new Slot(0), new Slot(1)];
  private readonly present: TrackedHand[] = [];
  private readonly screenTmp = new Float32Array(63);
  private source: HandSource | null = null;
  private fps = 0;
  private lastT = 0;
  last: EngineFrame | null = null;

  attach(source: HandSource): void {
    this.detach();
    this.source = source;
    source.onFrame = (f) => this.process(f);
  }

  detach(): void {
    if (this.source) this.source.onFrame = null;
    this.source = null;
    this.slots.forEach((s) => s.reset());
    this.motion.reset();
  }

  get mirrored(): boolean {
    return this.source?.mirrored ?? true;
  }

  setClassifier(c: Classifier): void {
    this.classifier = c;
    this.slots.forEach((s) => s.smoother.reset());
  }

  process(frame: HandFrame): void {
    const t = frame.timestamp;
    if (this.lastT > 0) {
      const inst = 1000 / Math.max(1, t - this.lastT);
      this.fps = this.fps ? this.fps * 0.9 + inst * 0.1 : inst;
    }
    this.lastT = t;
    const mirrored = this.mirrored;

    // Asignación de manos a slots: por cercanía de la muñeca con el cuadro anterior,
    // y si no hay historia, por lateralidad.
    const used = [false, false];
    const assignment: (0 | 1)[] = [];
    frame.hands.forEach((h, i) => {
      const wx = h.landmarks[0]!;
      const wy = h.landmarks[1]!;
      let best: 0 | 1 = h.handedness === 'Right' ? 0 : 1;
      let bestD = Infinity;
      for (const k of [0, 1] as const) {
        const s = this.slots[k];
        if (used[k] || !s.hand.present) continue;
        const d = Math.hypot(s.wx - wx, s.wy - wy);
        if (d < bestD && d < 0.25) {
          bestD = d;
          best = k;
        }
      }
      if (used[best]) best = best === 0 ? 1 : 0;
      used[best] = true;
      assignment[i] = best;
    });

    this.present.length = 0;
    frame.hands.forEach((h, i) => {
      const slot = this.slots[assignment[i]!];
      const hand = slot.hand;
      slot.missing = 0;
      slot.wx = h.landmarks[0]!;
      slot.wy = h.landmarks[1]!;
      hand.present = true;
      hand.handedness = h.handedness;
      hand.raw.set(h.landmarks);
      for (let k = 0; k < 21; k++) {
        this.screenTmp[k * 3] = mirrored ? 1 - h.landmarks[k * 3]! : h.landmarks[k * 3]!;
        this.screenTmp[k * 3 + 1] = h.landmarks[k * 3 + 1]!;
        this.screenTmp[k * 3 + 2] = h.landmarks[k * 3 + 2]!;
      }
      hand.screen.set(slot.filter.filter(this.screenTmp, t));
      const res = this.classifier.classify({ landmarks: h.landmarks, handedness: h.handedness, aspect: frame.aspect });
      hand.rawLabel = res.label;
      hand.confidence = res.confidence;
      hand.probs.set(res.probs);
      const prev = hand.label;
      const stable = slot.smoother.push(res.label, res.confidence);
      if (stable !== prev) {
        hand.label = stable;
        hand.labelSince = t;
        this.bus.emit('gesture', { hand, label: stable, prev, t });
      }
      for (const seq of slot.sequences) for (const ev of seq.update(stable, t)) this.bus.emit('sequence', { ...ev, slot: hand.slot });
      this.present.push(hand);
    });

    for (const s of this.slots) {
      if (!s.hand.present || used[s.hand.slot]) continue;
      s.missing++;
      if (s.missing >= LOST_AFTER_FRAMES) {
        const prev = s.hand.label;
        s.reset();
        if (prev !== 'none') this.bus.emit('gesture', { hand: s.hand, label: 'none', prev, t });
        this.bus.emit('handlost', { slot: s.hand.slot });
      } else {
        // Mantiene la mano unos cuadros para tolerar pérdidas breves del detector.
        this.present.push(s.hand);
      }
    }
    this.present.sort((a, b) => a.slot - b.slot);
    for (const ev of this.motion.update(this.present, frame.aspect, t)) {
      if (ev.type === 'heart') this.bus.emit('heart', { phase: ev.phase, t: ev.t, shape: ev.shape });
      else if (ev.type === 'swipe') this.bus.emit('swipe', { dir: ev.dir, slot: ev.slot, label: ev.label, speed: ev.speed, t: ev.t });
      else this.bus.emit('clap', { t: ev.t, at: ev.at });
    }
    this.last = { t, hands: this.present, fps: this.fps, inferenceMs: frame.inferenceMs, aspect: frame.aspect };
    this.bus.emit('frame', this.last);
  }
}

/** Utilidades para leer puntos de una mano en coordenadas de pantalla normalizadas. */
export function pt(hand: TrackedHand, i: number): [number, number] {
  return [hand.screen[i * 3]!, hand.screen[i * 3 + 1]!];
}
export function handsByScreenX(hands: readonly TrackedHand[]): TrackedHand[] {
  return [...hands].sort((a, b) => a.screen[0]! - b.screen[0]!);
}
