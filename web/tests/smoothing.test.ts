import { describe, expect, it } from 'vitest';
import { LabelSmoother } from '../src/core/smoothing/labelSmoother';
import { OneEuroVec } from '../src/core/smoothing/oneEuro';
import { SequenceDetector } from '../src/core/sequence';
import type { GestureLabel } from '../src/core/types';

describe('OneEuroVec', () => {
  it('reduce el ruido de una señal quieta', () => {
    const f = new OneEuroVec(1);
    let maxDev = 0;
    for (let i = 0; i < 200; i++) {
      const v = f.filter([0.5 + (i % 2 ? 0.01 : -0.01)], i * 33)[0]!;
      if (i > 20) maxDev = Math.max(maxDev, Math.abs(v - 0.5));
    }
    expect(maxDev).toBeLessThan(0.006);
  });

  it('sigue un movimiento rápido con poco retraso', () => {
    const f = new OneEuroVec(1);
    let v = 0;
    for (let i = 0; i < 30; i++) v = f.filter([i * 0.02], i * 33)[0]!;
    expect(Math.abs(v - 29 * 0.02)).toBeLessThan(0.08);
  });
});

describe('LabelSmoother', () => {
  it('ignora parpadeos de un cuadro', () => {
    const s = new LabelSmoother();
    const seq: GestureLabel[] = ['peace', 'peace', 'peace', 'peace', 'fist', 'peace', 'peace', 'point', 'peace'];
    const out = seq.map((l) => s.push(l, 0.9));
    expect(out.slice(3)).toEqual(Array(6).fill('peace'));
  });

  it('cambia de etiqueta cuando el nuevo gesto se sostiene', () => {
    const s = new LabelSmoother();
    for (let i = 0; i < 8; i++) s.push('peace', 0.9);
    let last: GestureLabel = 'peace';
    for (let i = 0; i < 8; i++) last = s.push('open_palm', 0.9);
    expect(last).toBe('open_palm');
  });
});

describe('SequenceDetector', () => {
  const spec = { id: 'help_signal', steps: ['palm_thumb_tucked', 'fist_over_thumb'] as GestureLabel[], maxStepGapMs: 2000, minHoldMs: 300 };

  function run(d: SequenceDetector, frames: [GestureLabel, number][]) {
    const evs = [];
    for (let t = 0, i = 0; i < frames.length; i++) {
      const [label, dur] = frames[i]!;
      for (let k = 0; k < dur; k += 33, t += 33) evs.push(...d.update(label, t));
    }
    return evs;
  }

  it('detecta la señal de ayuda completa', () => {
    const d = new SequenceDetector(spec);
    const evs = run(d, [['none', 300], ['palm_thumb_tucked', 500], ['none', 200], ['fist_over_thumb', 500]]);
    expect(evs.some((e) => e.type === 'complete')).toBe(true);
  });

  it('no la detecta si los pasos están demasiado separados', () => {
    const d = new SequenceDetector(spec);
    const evs = run(d, [['palm_thumb_tucked', 500], ['none', 2600], ['fist_over_thumb', 500]]);
    expect(evs.some((e) => e.type === 'complete')).toBe(false);
  });

  it('no cuenta pasos más cortos que min_hold_ms', () => {
    const d = new SequenceDetector(spec);
    const evs = run(d, [['palm_thumb_tucked', 150], ['fist_over_thumb', 500]]);
    expect(evs.some((e) => e.type === 'complete')).toBe(false);
  });

  it('en modo estricto reporta el error y reinicia', () => {
    const d = new SequenceDetector({ id: 's', steps: ['peace', 'thumbs_up', 'open_palm'], maxStepGapMs: 4000, minHoldMs: 300, strict: true });
    const evs = run(d, [['peace', 500], ['fist', 500]]);
    expect(evs.find((e) => e.type === 'mismatch')).toMatchObject({ expected: 'thumbs_up', got: 'fist' });
    expect(d.step).toBe(0);
  });
});
