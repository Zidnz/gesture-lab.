import { describe, expect, it } from 'vitest';
import { PlayerGestures, type HandSample } from '../src/experiences/music/gestureControls';
import { handOpenness, midiToFreq, N_NOTES, noteName, pickLeadHand, quantizeHeight, scaleMidi } from '../src/experiences/music/scale';
import { buildSongs, parseSpotifyTrack } from '../src/experiences/music/spotify';

const T = '4uLU6hMCjMI75M1A2tKUQC';
const U = `spotify:track:${T}`;

describe('parseSpotifyTrack', () => {
  it.each([
    [`https://open.spotify.com/track/${T}`],
    [`https://open.spotify.com/track/${T}?si=a1b2c3d4e5f6`],
    [`open.spotify.com/track/${T}`],
    [`https://open.spotify.com/intl-es/track/${T}?si=xyz`],
    [`https://open.spotify.com/embed/track/${T}`],
    [`spotify:track:${T}`],
    [`  https://open.spotify.com/track/${T}  `],
  ])('%s', (url) => {
    expect(parseSpotifyTrack(url)).toBe(U);
  });

  it.each([
    '',
    'hola',
    `https://open.spotify.com/album/${T}`,
    `https://open.spotify.com/playlist/${T}`,
    'https://open.spotify.com/track/corto',
    `spotify:album:${T}`,
    `https://open.spotify.com.evil.com/track/${T}`,
    `https://evil.com/track/${T}`,
    `https://www.youtube.com/watch?v=dQw4w9WgXcQ`,
    'javascript:alert(1)',
  ])('rechaza %s', (url) => {
    expect(parseSpotifyTrack(url)).toBeNull();
  });
});

describe('buildSongs', () => {
  it('usa los títulos en el mismo orden y "Canción N" si faltan', () => {
    const B = 'aaaaaaaaaaaaaaaaaaaaaa';
    const { songs, invalid } = buildSongs([`https://open.spotify.com/track/${T}`, 'basura', `spotify:track:${B}`], ['Nuestra canción', 'ignorado']);
    expect(songs).toEqual([
      { uri: U, title: 'Nuestra canción' },
      { uri: `spotify:track:${B}`, title: 'Canción 2' },
    ]);
    expect(invalid).toEqual(['basura']);
  });

  it('sin links no hay canciones', () => {
    expect(buildSongs([]).songs).toEqual([]);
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

describe('CompanionState', () => {
  it('saluda al ver la mano, celebra, mira y se duerme a los 10 s sin mano', async () => {
    const { CompanionState } = await import('../src/ui/companion');
    const s = new CompanionState(0);
    s.hands(1, 100);
    s.tick(100);
    expect(s.variant).toBe('wave');
    s.tick(2000);
    expect(s.variant).toBe('plain');
    s.celebrate(2100);
    s.tick(2200);
    expect(s.variant).toBe('celebrate');
    s.swipe('left', 2200);
    expect(s.look).toBe('left');
    s.tick(3200);
    expect(s.look).toBeNull();
    s.hands(0, 4000);
    s.tick(9000);
    expect(s.variant).toBe('plain');
    s.tick(12_100);
    expect(s.variant).toBe('sleep');
  });
});

describe('piano en el aire', () => {
  it('una octava y media: 11 blancas y 7 negras, Do 4 a Fa 5', async () => {
    const { buildKeys } = await import('../src/experiences/music/piano');
    const keys = buildKeys();
    expect(keys.filter((k) => !k.black)).toHaveLength(11);
    expect(keys.filter((k) => k.black)).toHaveLength(7);
    expect(Math.min(...keys.map((k) => k.midi))).toBe(60);
    expect(Math.max(...keys.map((k) => k.midi))).toBe(77);
  });

  it('las negras tienen prioridad y fuera del teclado no hay tecla', async () => {
    const { buildKeys, hitKey, KEYBOARD } = await import('../src/experiences/music/piano');
    const keys = buildKeys();
    const black = keys.findIndex((k) => k.black);
    const k = keys[black]!;
    expect(hitKey(keys, (k.x0 + k.x1) / 2, k.y0 + 0.01)).toBe(black);
    expect(keys[hitKey(keys, (k.x0 + k.x1) / 2, KEYBOARD.y1 - 0.01)]!.black).toBe(false);
    expect(hitKey(keys, 0.5, 0.2)).toBe(-1);
  });

  it('una punta que baja rápido toca una vez, más fuerte si baja más rápido, y se rearma al subir', async () => {
    const { buildKeys, PressDetector, velocityFor } = await import('../src/experiences/music/piano');
    const keys = buildKeys();
    const p = new PressDetector(keys);
    const x = (keys[0]!.x0 + keys[0]!.x1) / 2;
    expect(p.update([{ id: 1, x, y: 0.5 }], 0)).toEqual([]);
    const hit = p.update([{ id: 1, x, y: 0.85 }], 100);
    expect(hit).toHaveLength(1);
    expect(hit[0]!.key).toBe(0);
    expect(p.update([{ id: 1, x, y: 0.86 }], 200)).toEqual([]);
    p.update([{ id: 1, x, y: 0.5 }], 300);
    expect(p.update([{ id: 1, x, y: 0.7 }], 400)).toHaveLength(1);
    // Bajar despacio no toca.
    const q = new PressDetector(keys);
    q.update([{ id: 2, x, y: 0.58 }], 0);
    expect(q.update([{ id: 2, x, y: 0.61 }], 1000)).toEqual([]);
    expect(velocityFor(3)).toBeGreaterThan(velocityFor(0.5));
    expect(velocityFor(100)).toBe(1);
  });
});
