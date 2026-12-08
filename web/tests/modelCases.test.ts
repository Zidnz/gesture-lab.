import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ModelClassifier } from '../src/core/classifier/model';
import { normalize } from '../src/core/normalize';

// Fixtures del contrato: un modelo exportado por ml/ (entrenado con datos sintéticos)
// y las probabilidades que NumPy calculó para 19 casos. La inferencia en TypeScript
// debe reproducirlas para que un modelo entrenado en Python funcione igual en el navegador.
const fixturesDir = resolve(import.meta.dirname, '../../contracts/fixtures');
const model = JSON.parse(readFileSync(resolve(fixturesDir, 'model_fixture.json'), 'utf8'));
const fixture = JSON.parse(readFileSync(resolve(fixturesDir, 'model_cases.json'), 'utf8')) as {
  cases: {
    landmarks: number[][];
    handedness: 'Left' | 'Right';
    aspect: number;
    features: number[];
    probabilities: number[];
    label: string;
  }[];
};

describe('ModelClassifier contra los casos exportados por ml/', () => {
  const clf = new ModelClassifier(model);

  it('hay casos para comparar', () => {
    expect(fixture.cases.length).toBeGreaterThan(0);
  });

  it.each(fixture.cases.map((c, i) => [i, c] as const))('caso %i: mismas features, probabilidades y etiqueta', (_i, c) => {
    const features = normalize(c.landmarks, c.handedness, c.aspect);
    features.forEach((v, j) => expect(Math.abs(v - (c.features[j] ?? Number.NaN))).toBeLessThan(1e-6));

    const input = { landmarks: c.landmarks.flat(), handedness: c.handedness, aspect: c.aspect };
    const probs = clf.predictProba(input);
    probs.forEach((p, j) => expect(Math.abs(p - (c.probabilities[j] ?? Number.NaN))).toBeLessThan(1e-6));
    expect(clf.classify(input).label).toBe(c.label);
  });
});
