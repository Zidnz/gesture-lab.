import { describe, expect, it } from 'vitest';
import { recognize, type Pt } from '../src/experiences/draw/letters';
import { VIRTUAL_H, VIRTUAL_W } from '../src/core/replay/synth';
import { letterPath, writeScenario } from '../src/experiences/draw/writeScenario';

const lettersOnly = (c: string) => c >= 'A' && c <= 'Z';

describe('escenario de simulación del modo Escribir', () => {
  it('las trayectorias de cada letra se reconocen como esa letra', () => {
    for (const ch of 'MORCHITEAQUIEROMAR') {
      const path = letterPath(ch, 0.5, 0.55, 0.32);
      const pts: Pt[] = [];
      // En pantalla, x normalizada se multiplica por el ancho: se deshace la proporción del video virtual.
      for (let i = 0; i <= 80; i++) {
        const [x, y] = path(i / 80);
        pts.push([(x * VIRTUAL_W) / VIRTUAL_H, y]);
      }
      expect(recognize([pts], { allowed: lettersOnly })!.best.char).toBe(ch);
    }
  });

  it('arma segmentos de puño, índice y pulgar arriba', () => {
    const s = writeScenario('OMAR');
    expect(s.segments.filter((g) => g.right?.g === 'point')).toHaveLength(4);
    expect(s.segments.some((g) => g.right?.g === 'thumbs_up')).toBe(true);
  });
});
