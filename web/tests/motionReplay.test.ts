import { describe, expect, it } from 'vitest';
import { GestureEngine } from '../src/core/engine';
import { buildScenario, evaluateScenario, scenarioDuration } from '../src/core/replay/scenarios';
import { synthesizeRaw, VIRTUAL_H, VIRTUAL_W } from '../src/core/replay/synth';
import type { RawHand } from '../src/core/types';

/** Pasa un escenario completo por el motor real (mismo camino que la simulación en el navegador). */
function play(id: string) {
  const s = buildScenario(id)!;
  const engine = new GestureEngine();
  const events: string[] = [];
  engine.bus.on('heart', (e) => events.push(`heart:${e.phase}`));
  engine.bus.on('swipe', (e) => events.push(`swipe:${e.dir}`));
  engine.bus.on('clap', () => events.push('clap'));
  const total = scenarioDuration(s);
  for (let t = 0; t < total; t += 33) {
    const hands: RawHand[] = evaluateScenario(s, t).map((h) => {
      const landmarks = new Float32Array(63);
      const handedness = synthesizeRaw(h.pose, h.place, landmarks);
      return { landmarks, handedness, score: 0.98 };
    });
    engine.process({ timestamp: 1000 + t, aspect: VIRTUAL_W / VIRTUAL_H, hands, inferenceMs: 0 });
  }
  return events;
}

describe('Escenarios de simulación de gestos de movimiento', () => {
  it('hands: dos corazones y un aplauso', () => {
    const ev = play('hands');
    expect(ev.filter((e) => e === 'heart:start')).toHaveLength(2);
    expect(ev.filter((e) => e === 'clap')).toHaveLength(1);
    expect(ev.filter((e) => e.startsWith('swipe'))).toHaveLength(0);
  });

  it('swipes: izquierda, derecha, arriba y abajo', () => {
    expect(play('swipes')).toEqual(['swipe:left', 'swipe:right', 'swipe:up', 'swipe:down']);
  });

  it('album: deslizar a la izquierda y luego a la derecha', () => {
    const ev = play('album');
    expect(ev.filter((e) => e.startsWith('swipe'))).toEqual(['swipe:left', 'swipe:right']);
  });
});
