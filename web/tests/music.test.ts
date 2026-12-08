import { describe, expect, it } from 'vitest';
import { PlayerGestures, type HandSample } from '../src/experiences/music/gestureControls';
import { handOpenness, midiToFreq, N_NOTES, noteName, pickLeadHand, quantizeHeight, scaleMidi } from '../src/experiences/music/scale';
import { buildQueue, parseYouTube, planStep, playerErrorText } from '../src/experiences/music/youtube';

const V = 'dQw4w9WgXcQ';
const L = 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG';

describe('parseYouTube', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${V}`, { videoId: V }],
    [`https://youtube.com/watch?v=${V}&t=42s`, { videoId: V }],
    [`https://m.youtube.com/watch?v=${V}`, { videoId: V }],
    [`https://music.youtube.com/watch?v=${V}&feature=share`, { videoId: V }],
    [`https://youtu.be/${V}`, { videoId: V }],
    [`https://youtu.be/${V}?si=abcDEF123`, { videoId: V }],
    [`youtu.be/${V}`, { videoId: V }],
    [`https://www.youtube.com/shorts/${V}`, { videoId: V }],
    [`https://www.youtube.com/embed/${V}`, { videoId: V }],
    [`https://www.youtube.com/live/${V}?feature=share`, { videoId: V }],
    [V, { videoId: V }],
    [`https://www.youtube.com/playlist?list=${L}`, { listId: L }],
    [`https://www.youtube.com/watch?v=${V}&list=${L}&index=3`, { videoId: V, listId: L }],
    [`  https://youtu.be/${V}  `, { videoId: V }],
  ])('%s', (url, expected) => {
    expect(parseYouTube(url)).toEqual(expected);
  });

  it.each([
    '',
    'hola',
    'https://vimeo.com/123456',
    'https://www.youtube.com/watch?v=corto',
    'https://www.youtube.com/@canal',
    'https://evil.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
    'javascript:alert(1)',
  ])('rechaza %s', (url) => {
    expect(parseYouTube(url)).toBeNull();
  });

  it('ignora los mixes automáticos (RD...) pero conserva el video', () => {
    expect(parseYouTube(`https://www.youtube.com/watch?v=${V}&list=RD${V}`)).toEqual({ videoId: V });
  });
});

describe('buildQueue y planStep', () => {
  it('agrupa videos sueltos consecutivos y separa listas', () => {
    const B = 'aaaaaaaaaaa';
    const C = 'bbbbbbbbbbb';
    const { entries, invalid } = buildQueue([`https://youtu.be/${V}`, `https://youtu.be/${B}`, `https://www.youtube.com/playlist?list=${L}`, `https://youtu.be/${C}`, 'basura', `https://youtu.be/${V}?t=1`]);
    expect(entries).toEqual([
      { kind: 'videos', ids: [V, B] },
      { kind: 'list', id: L },
      { kind: 'videos', ids: [C, V] },
    ]);
    expect(invalid).toEqual(['basura']);
  });

  it('una lista con video de inicio lo recuerda', () => {
    expect(buildQueue([`https://www.youtube.com/watch?v=${V}&list=${L}`]).entries).toEqual([{ kind: 'list', id: L, startVideo: V }]);
  });

  it('vacío no produce entradas', () => {
    expect(buildQueue([]).entries).toEqual([]);
    expect(buildQueue(['', '  ']).entries).toEqual([]);
  });

  it('siguiente dentro de la lista y luego al siguiente elemento, dando la vuelta', () => {
    expect(planStep(1, { entry: 0, entries: 3, index: 0, length: 4 })).toEqual({ type: 'within' });
    expect(planStep(1, { entry: 0, entries: 3, index: 3, length: 4 })).toEqual({ type: 'entry', entry: 1 });
    expect(planStep(1, { entry: 2, entries: 3, index: 0, length: 1 })).toEqual({ type: 'entry', entry: 0 });
    expect(planStep(-1, { entry: 0, entries: 3, index: 0, length: 4 })).toEqual({ type: 'entry', entry: 2 });
    expect(planStep(-1, { entry: 1, entries: 3, index: 2, length: 4 })).toEqual({ type: 'within' });
    expect(planStep(1, { entry: 0, entries: 1, index: 4, length: 5 })).toEqual({ type: 'entry', entry: 0 });
  });

  it('textos de error claros', () => {
    expect(playerErrorText(150)).toMatch(/fuera de YouTube/);
    expect(playerErrorText(999)).toMatch(/YouTube/);
  });
});

describe('escala pentatónica', () => {
  it('notas de Do mayor pentatónica', () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => scaleMidi(i))).toEqual([60, 62, 64, 67, 69, 72]);
    expect(scaleMidi(N_NOTES - 1)).toBe(84);
    expect(midiToFreq(69)).toBeCloseTo(440);
    expect(noteName(60)).toBe('Do 4');
    expect(noteName(67)).toBe('Sol 4');
  });

  it('arriba es agudo y abajo es grave, siempre dentro de la escala', () => {
    expect(quantizeHeight(0.05, -1)).toBe(N_NOTES - 1);
    expect(quantizeHeight(0.97, -1)).toBe(0);
    for (let y = 0; y <= 1; y += 0.01) {
      const i = quantizeHeight(y, -1);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(N_NOTES);
    }
  });

  it('la histéresis evita que la nota tiemble en la frontera', () => {
    // Frontera entre dos notas: pos = 4.5.
    const cell = 0.84 / N_NOTES;
    const yBorder = 0.92 - 5 * cell;
    const a = quantizeHeight(yBorder + 0.01 * cell, 4);
    const b = quantizeHeight(yBorder - 0.01 * cell, 4);
    expect(a).toBe(4);
    expect(b).toBe(4);
    expect(quantizeHeight(yBorder - 0.5 * cell, 4)).toBe(5);
  });

  it('apertura: puño cerca de 0 y mano abierta cerca de 1', () => {
    const hand = (reach: number) => {
      const p = new Float32Array(63);
      // Muñeca en (0.5, 0.8); nudillo medio a 0.1 hacia arriba; puntas a `reach` palmas.
      p[1] = 0.8;
      p[0] = 0.5;
      p[9 * 3] = 0.5;
      p[9 * 3 + 1] = 0.7;
      for (const t of [8, 12, 16, 20]) {
        p[t * 3] = 0.5;
        p[t * 3 + 1] = 0.8 - 0.1 * reach;
      }
      return p;
    };
    expect(handOpenness(hand(0.9))).toBe(0);
    expect(handOpenness(hand(1.9))).toBeGreaterThan(0.95);
    expect(handOpenness(hand(1.4))).toBeGreaterThan(0.3);
    expect(handOpenness(new Float32Array(63))).toBe(0);
  });

  it('con dos manos la de la derecha en pantalla toca y la otra modula', () => {
    const a = { x: 0.2, id: 'izq' };
    const b = { x: 0.8, id: 'der' };
    expect(pickLeadHand([a, b])).toEqual({ lead: b, mod: a });
    expect(pickLeadHand([b, a])).toEqual({ lead: b, mod: a });
    expect(pickLeadHand([a])).toEqual({ lead: a, mod: null });
    expect(pickLeadHand([])).toEqual({ lead: null, mod: null });
  });
});

describe('PlayerGestures', () => {
  const H = (label: HandSample['label'], x = 0.5, y = 0.5, slot = 0): HandSample => ({ slot, label, x, y });

  /** Corre una secuencia de cuadros a 30 fps y junta las órdenes. */
  function run(g: PlayerGestures, frames: (HandSample[] | ((t: number) => HandSample[]))[], t0 = 1000) {
    const out: ReturnType<PlayerGestures['update']> = [];
    frames.forEach((f, i) => {
      const t = t0 + i * 33;
      out.push(...g.update(typeof f === 'function' ? f(t) : f, t));
    });
    return out;
  }

  it('paz alterna reproducir y pausar una vez por flanco', () => {
    const g = new PlayerGestures();
    const cmds = run(g, [[H('none')], [H('peace')], [H('peace')], [H('peace')], [H('none')]]);
    expect(cmds).toEqual([{ type: 'toggle' }]);
  });

  it('paz repetida muy rápido no alterna dos veces', () => {
    const g = new PlayerGestures();
    const cmds = run(g, [[H('peace')], [H('none')], [H('peace')]]);
    expect(cmds.filter((c) => c.type === 'toggle')).toHaveLength(1);
  });

  it('pulgar arriba da me gusta', () => {
    const g = new PlayerGestures();
    expect(run(g, [[H('none')], [H('thumbs_up')], [H('thumbs_up')]])).toEqual([{ type: 'like' }]);
  });

  it('deslizar a la derecha es siguiente y a la izquierda anterior', () => {
    const right = new PlayerGestures();
    const framesR = Array.from({ length: 10 }, (_, i) => [H('open_palm', 0.3 + i * 0.04, 0.5)]);
    expect(run(right, framesR)).toEqual([{ type: 'next' }]);
    const left = new PlayerGestures();
    const framesL = Array.from({ length: 10 }, (_, i) => [H('none', 0.7 - i * 0.04, 0.5)]);
    expect(run(left, framesL)).toEqual([{ type: 'prev' }]);
  });

  it('un movimiento lento o vertical no es deslizamiento', () => {
    const slow = new PlayerGestures();
    const framesSlow = Array.from({ length: 60 }, (_, i) => [H('point', 0.3 + i * 0.005, 0.5)]);
    expect(run(slow, framesSlow).filter((c) => c.type === 'next' || c.type === 'prev')).toEqual([]);
    const vertical = new PlayerGestures();
    const framesV = Array.from({ length: 10 }, (_, i) => [H('point', 0.5 + i * 0.025, 0.2 + i * 0.06)]);
    expect(run(vertical, framesV)).toEqual([]);
  });

  it('el puño no desliza', () => {
    const g = new PlayerGestures();
    const frames = Array.from({ length: 10 }, (_, i) => [H('fist', 0.3 + i * 0.05, 0.5)]);
    expect(run(g, frames)).toEqual([]);
  });

  it('mano abierta sostenida y subiendo sube el volumen; bajando lo baja', () => {
    const g = new PlayerGestures(50);
    const still = Array.from({ length: 16 }, () => [H('open_palm', 0.5, 0.6)]);
    const up = Array.from({ length: 15 }, (_, i) => [H('open_palm', 0.5, 0.6 - (i + 1) * 0.01)]);
    const cmds = run(g, [...still, ...up]);
    const vols = cmds.filter((c) => c.type === 'volume').map((c) => (c as { value: number }).value);
    expect(vols.length).toBeGreaterThan(3);
    expect(vols[vols.length - 1]).toBe(74);
    expect(g.volume).toBe(74);
    const down = Array.from({ length: 30 }, (_, i) => [H('open_palm', 0.5, 0.45 + (i + 1) * 0.02)]);
    run(g, down, 3000);
    expect(g.volume).toBeLessThan(74);
    expect(g.volume).toBeGreaterThanOrEqual(0);
  });

  it('el volumen no se mueve antes de sostener la mano abierta', () => {
    const g = new PlayerGestures(50);
    const quick = Array.from({ length: 8 }, (_, i) => [H('open_palm', 0.5, 0.6 - i * 0.02)]);
    expect(run(g, quick)).toEqual([]);
  });

  it('el volumen queda entre 0 y 100', () => {
    const g = new PlayerGestures(95);
    const still = Array.from({ length: 16 }, () => [H('open_palm', 0.5, 0.9)]);
    const up = Array.from({ length: 20 }, (_, i) => [H('open_palm', 0.5, 0.9 - (i + 1) * 0.04)]);
    run(g, [...still, ...up]);
    expect(g.volume).toBe(100);
  });

  it('dos manos se siguen por separado y una mano perdida se olvida', () => {
    const g = new PlayerGestures();
    const cmds = run(g, [[H('none', 0.2, 0.5, 0), H('none', 0.8, 0.5, 1)], [H('peace', 0.2, 0.5, 0), H('thumbs_up', 0.8, 0.5, 1)], [], [H('peace', 0.2, 0.5, 0)]], 5000);
    expect(cmds).toEqual([{ type: 'toggle' }, { type: 'like' }]);
  });
});
