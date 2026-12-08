/**
 * Detector de secuencias de gestos (p. ej. la señal de ayuda o la clave secreta).
 * Recibe la etiqueta estable de cada cuadro y emite progreso, error y éxito.
 */
import type { GestureLabel } from './types';

export interface SequenceSpec {
  id: string;
  steps: GestureLabel[];
  /** Tiempo máximo entre el final de un paso y el inicio del siguiente. */
  maxStepGapMs: number;
  /** Tiempo mínimo que cada paso debe sostenerse para contar. */
  minHoldMs: number;
  /** Si es true, un gesto distinto sostenido a mitad de la secuencia cuenta como error. */
  strict?: boolean;
}

export type SequenceEvent =
  | { type: 'progress'; id: string; step: number; total: number }
  | { type: 'holding'; id: string; step: number; fraction: number }
  | { type: 'mismatch'; id: string; expected: GestureLabel; got: GestureLabel; step: number }
  | { type: 'timeout'; id: string; step: number }
  | { type: 'complete'; id: string };

export class SequenceDetector {
  /** Pasos ya completados. */
  step = 0;
  private holdLabel: GestureLabel = 'none';
  private holdStart = 0;
  private lastStepAt = 0;
  private stepConsumed = false;

  constructor(readonly spec: SequenceSpec) {}

  reset(): void {
    this.step = 0;
    this.holdLabel = 'none';
    this.stepConsumed = false;
  }

  /** Alimenta la etiqueta estable de un cuadro. Devuelve los eventos que ocurrieron. */
  update(label: GestureLabel, tMs: number): SequenceEvent[] {
    const events: SequenceEvent[] = [];
    const { steps, minHoldMs, maxStepGapMs, id } = this.spec;
    if (label !== this.holdLabel) {
      this.holdLabel = label;
      this.holdStart = tMs;
      this.stepConsumed = false;
    }
    if (this.step > 0 && tMs - this.lastStepAt > maxStepGapMs && label !== steps[this.step - 1]) {
      events.push({ type: 'timeout', id, step: this.step });
      this.step = 0;
    }
    const expected = steps[this.step]!;
    const held = tMs - this.holdStart;
    if (label === expected && !this.stepConsumed) {
      events.push({ type: 'holding', id, step: this.step, fraction: Math.min(1, held / minHoldMs) });
      if (held >= minHoldMs) {
        this.stepConsumed = true;
        this.step++;
        this.lastStepAt = tMs;
        if (this.step >= steps.length) {
          events.push({ type: 'progress', id, step: this.step, total: steps.length });
          events.push({ type: 'complete', id });
          this.step = 0;
        } else {
          events.push({ type: 'progress', id, step: this.step, total: steps.length });
        }
      }
    } else if (
      this.spec.strict &&
      label !== 'none' &&
      label !== expected &&
      !this.stepConsumed &&
      (this.step === 0 ? false : label !== steps[this.step - 1]) &&
      held >= minHoldMs
    ) {
      this.stepConsumed = true;
      events.push({ type: 'mismatch', id, expected, got: label, step: this.step });
      this.step = 0;
    }
    if (this.step > 0 && label === steps[this.step - 1]) this.lastStepAt = tMs;
    return events;
  }
}
