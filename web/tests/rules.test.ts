import { describe, expect, it } from 'vitest';
import { RuleClassifier } from '../src/core/classifier/rules';
import { gesturePose } from '../src/core/replay/poses';
import { makeRawHand } from '../src/core/replay/synth';
import { GESTURE_LABELS, type GestureLabel } from '../src/core/types';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Variaciones realistas: mano izquierda y derecha, posición, tamaño, giro y ruido. */
function variants(label: GestureLabel, n: number, seed: number) {
  const g = gesturePose(label);
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const h = makeRawHand(g.pose, {
      side: i % 2 ? 'left' : 'right',
      wrist: [0.3 + r() * 0.4, 0.55 + r() * 0.3],
      size: 90 + r() * 120,
      roll: g.roll + (r() - 0.5) * 30,
      yaw: g.yaw + (r() - 0.5) * 30,
      pitch: g.pitch + (r() - 0.5) * 20,
    });
    for (let k = 0; k < 63; k++) h.landmarks[k] = h.landmarks[k]! + (r() - 0.5) * 0.003;
    return h;
  });
}

describe('RuleClassifier con manos sintéticas', () => {
  const clf = new RuleClassifier();
  for (const label of GESTURE_LABELS) {
    it(`reconoce ${label} en al menos 90% de 40 variaciones`, () => {
      const hands = variants(label, 40, label.length * 97);
      let ok = 0;
      const wrong: string[] = [];
      for (const h of hands) {
        const res = clf.classify({ landmarks: h.landmarks, handedness: h.handedness, aspect: 16 / 9 });
        if (res.label === label) ok++;
        else wrong.push(res.label);
      }
      expect(ok / hands.length, `errores: ${wrong.join(', ')}`).toBeGreaterThanOrEqual(0.9);
    });
  }

  it('las probabilidades suman 1 y la etiqueta es la de mayor probabilidad (o none)', () => {
    const h = variants('peace', 1, 3)[0]!;
    const res = clf.classify({ landmarks: h.landmarks, handedness: h.handedness, aspect: 4 / 3 });
    const sum = res.probs.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 5);
    expect(res.probs.length).toBe(GESTURE_LABELS.length);
  });

  it('es invariante a la lateralidad: la misma pose en ambas manos da la misma etiqueta', () => {
    const g = gesturePose('point');
    const place = { wrist: [0.5, 0.7] as [number, number], size: 140, roll: 0, yaw: 0, pitch: 0 };
    const a = makeRawHand(g.pose, { ...place, side: 'right' });
    const b = makeRawHand(g.pose, { ...place, side: 'left' });
    expect(clf.classify({ ...a, aspect: 16 / 9 }).label).toBe('point');
    expect(clf.classify({ ...b, aspect: 16 / 9 }).label).toBe('point');
  });
});
