import { describe, expect, it } from 'vitest';
import { ModelClassifier, validateModel, type ModelJson } from '../src/core/classifier/model';
import { normalize } from '../src/core/normalize';
import { gesturePose } from '../src/core/replay/poses';
import { makeRawHand } from '../src/core/replay/synth';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32 - 0.5;
  };
}

/** Modelo pequeño generado en la prueba: 63 -> 8 (relu) -> 6 (tanh) -> 3 (softmax). */
function tinyModel(labels = ['open_palm', 'fist', 'peace']): ModelJson {
  const r = rng(7);
  const dense = (i: number, o: number, activation: ModelJson['layers'][number]['activation']) => ({
    W: Array.from({ length: i }, () => Array.from({ length: o }, () => r())),
    b: Array.from({ length: o }, () => r() * 0.1),
    activation,
  });
  return {
    format: 'gesture-lab-mlp',
    version: 1,
    input_dim: 63,
    labels,
    scaler: { mean: Array.from({ length: 63 }, () => r() * 0.2), scale: Array.from({ length: 63 }, () => 0.5 + Math.abs(r())) },
    layers: [dense(63, 8, 'relu'), dense(8, 6, 'tanh'), dense(6, labels.length, 'softmax')],
    metadata: { trained_at: '2026-12-08T00:00:00Z', n_samples: 0, metrics: {}, confidence_threshold: 0.0 },
  };
}

/** Implementación de referencia, directa y sin optimizar. */
function reference(m: ModelJson, x: number[]): number[] {
  let v = x.map((xi, i) => (xi - m.scaler.mean[i]!) / m.scaler.scale[i]!);
  for (const layer of m.layers) {
    const out = layer.b.map((b, j) => b + v.reduce((acc, vi, i) => acc + vi * layer.W[i]![j]!, 0));
    if (layer.activation === 'relu') v = out.map((o) => Math.max(0, o));
    else if (layer.activation === 'tanh') v = out.map(Math.tanh);
    else if (layer.activation === 'softmax') {
      const mx = Math.max(...out);
      const e = out.map((o) => Math.exp(o - mx));
      const s = e.reduce((a, b) => a + b, 0);
      v = e.map((x2) => x2 / s);
    } else v = out;
  }
  return v;
}

describe('ModelClassifier', () => {
  const m = tinyModel();
  const clf = new ModelClassifier(m);

  it('reproduce la inferencia de referencia', () => {
    for (const label of ['open_palm', 'fist', 'peace', 'pinch'] as const) {
      const h = makeRawHand(gesturePose(label).pose, { side: 'right', wrist: [0.5, 0.7], size: 150, roll: 0, yaw: 0, pitch: 0 });
      const pts = Array.from({ length: 21 }, (_, i) => [h.landmarks[i * 3]!, h.landmarks[i * 3 + 1]!, h.landmarks[i * 3 + 2]!]);
      const expected = reference(m, Array.from(normalize(pts, h.handedness, 16 / 9)));
      const got = clf.predictProba({ landmarks: h.landmarks, handedness: h.handedness, aspect: 16 / 9 });
      expected.forEach((e, i) => expect(got[i]!).toBeCloseTo(e, 9));
      const res = clf.classify({ landmarks: h.landmarks, handedness: h.handedness, aspect: 16 / 9 });
      const best = expected.indexOf(Math.max(...expected));
      expect(res.label).toBe(m.labels[best]);
      expect(res.probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    }
  });

  it('devuelve none si la confianza no supera el umbral del modelo', () => {
    const strict = new ModelClassifier({ ...m, metadata: { ...m.metadata, confidence_threshold: 0.999 } });
    const h = makeRawHand(gesturePose('fist').pose, { side: 'left', wrist: [0.5, 0.7], size: 150, roll: 0, yaw: 0, pitch: 0 });
    expect(strict.classify({ ...h, aspect: 1 }).label).toBe('none');
  });

  it('rechaza modelos mal formados con mensajes claros', () => {
    expect(() => validateModel({ ...m, format: 'otro' })).toThrow(/format/);
    expect(() => validateModel({ ...m, input_dim: 42 })).toThrow(/input_dim/);
    expect(() => validateModel({ ...m, labels: ['a', 'b'] })).toThrow(/salidas/);
    const bad = structuredClone(m);
    bad.layers[1]!.W.pop();
    expect(() => validateModel(bad)).toThrow(/capa 1/);
  });
});
