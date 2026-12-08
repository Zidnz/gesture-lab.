import { describe, expect, it } from 'vitest';
import { apply, invert, isConvex, orderQuad, quadArea, squareToQuad, type Pt } from '../src/experiences/portal/homography';

describe('homografía del portal', () => {
  const quad: Pt[] = [[100, 80], [420, 120], [400, 360], [90, 300]];
  const H = squareToQuad(quad[0]!, quad[1]!, quad[2]!, quad[3]!);

  it('lleva las esquinas del cuadrado unitario a las del cuadrilátero', () => {
    const corners: Pt[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    corners.forEach((c, i) => {
      const [x, y] = apply(H, c[0], c[1]);
      expect(x).toBeCloseTo(quad[i]![0], 6);
      expect(y).toBeCloseTo(quad[i]![1], 6);
    });
  });

  it('la inversa regresa al cuadrado', () => {
    const [u, v] = apply(invert(H), ...apply(H, 0.3, 0.7));
    expect(u).toBeCloseTo(0.3, 6);
    expect(v).toBeCloseTo(0.7, 6);
  });

  it('ordena puntos sueltos en sentido horario desde arriba a la izquierda', () => {
    const shuffled = [quad[2]!, quad[0]!, quad[3]!, quad[1]!];
    expect(orderQuad(shuffled)).toEqual(quad);
    expect(quadArea(orderQuad(shuffled))).toBeGreaterThan(0);
    expect(isConvex(quad)).toBe(true);
  });
});
