import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalize, normalizeInto } from '../src/core/normalize';

interface Fixture {
  tolerance: number;
  cases: { handedness: 'Left' | 'Right'; aspect: number; landmarks: number[][]; expected: number[] }[];
}

const fixture = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../contracts/fixtures/normalize_cases.json'), 'utf8')) as Fixture;

describe('normalize (contrato)', () => {
  it('hay casos dorados', () => {
    expect(fixture.cases.length).toBeGreaterThan(0);
  });

  fixture.cases.forEach((c, i) => {
    it(`caso ${i} (${c.handedness}, aspect ${c.aspect.toFixed(3)}) coincide con la referencia de Python`, () => {
      const out = normalize(c.landmarks, c.handedness, c.aspect);
      expect(out.length).toBe(63);
      for (let k = 0; k < 63; k++) expect(Math.abs(out[k]! - c.expected[k]!)).toBeLessThanOrEqual(fixture.tolerance);
    });
  });

  it('la variante con Float32Array reutilizable también cumple con tolerancia de float32', () => {
    const out = new Float32Array(63);
    for (const c of fixture.cases) {
      normalizeInto(c.landmarks.flat(), c.handedness, c.aspect, out);
      for (let k = 0; k < 63; k++) expect(Math.abs(out[k]! - c.expected[k]!)).toBeLessThan(1e-5);
    }
  });

  it('rechaza entradas inválidas', () => {
    expect(() => normalize([[0, 0, 0]], 'Right')).toThrow();
    expect(() => normalize(fixture.cases[0]!.landmarks, 'Up' as never)).toThrow();
    expect(() => normalize(fixture.cases[0]!.landmarks, 'Right', 0)).toThrow();
  });

  it('los fixtures cubren varias relaciones de aspecto', () => {
    expect(new Set(fixture.cases.map((c) => c.aspect.toFixed(3))).size).toBeGreaterThanOrEqual(3);
  });
});
