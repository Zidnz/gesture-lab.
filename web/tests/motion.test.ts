import { describe, expect, it } from 'vitest';
import { heartGeometry, MotionDetector, type MotionEvent, type MotionHand } from '../src/core/motion';
import { gesturePose } from '../src/core/replay/poses';
import { placeHand, VIRTUAL_H, VIRTUAL_W, type HandPlacement } from '../src/core/replay/synth';
import { clapHand, heartHands, type PlacedHand } from '../src/core/replay/twoHands';
import type { GestureLabel } from '../src/core/types';

/**
 * Convierte una mano sintética a coordenadas de pantalla normalizadas para un cuadro de W x H.
 * Las manos se colocan en el cuadro virtual de 1280x720; para otro aspecto se recentran en píxeles,
 * como si la misma escena se viera con otra cámara.
 */
function toScreen(h: PlacedHand, slot: 0 | 1, W = VIRTUAL_W, H = VIRTUAL_H, label: GestureLabel = 'none'): MotionHand {
  const pts = placeHand(h.pose, h.place);
  const sx = (W - VIRTUAL_W) / 2;
  const sy = (H - VIRTUAL_H) / 2;
  const screen = new Float32Array(63);
  pts.forEach((p, i) => {
    screen[i * 3] = (p[0] + sx) / W;
    screen[i * 3 + 1] = (p[1] + sy) / H;
    screen[i * 3 + 2] = p[2] / W;
  });
  return { slot, screen, label };
}

function heartPair(center: [number, number], height: number, gap = 0, W = VIRTUAL_W, H = VIRTUAL_H): MotionHand[] {
  return heartHands(center, height, gap).map((h, i) => toScreen(h, i as 0 | 1, W, H));
}

function openHand(side: 'right' | 'left', palm: [number, number], size = 150): PlacedHand {
  const g = gesturePose('open_palm');
  const place: HandPlacement = { side, wrist: [0, 0], size, roll: 0, yaw: 0, pitch: 0 };
  const pts = placeHand(g.pose, place);
  place.wrist = [palm[0] - (pts[0]![0] + pts[9]![0]) / 2 / VIRTUAL_W, palm[1] - (pts[0]![1] + pts[9]![1]) / 2 / VIRTUAL_H];
  return { pose: g.pose, place };
}

/** Corre el detector sobre una secuencia de cuadros a 30 fps. */
function run(det: MotionDetector, frames: MotionHand[][], aspect = VIRTUAL_W / VIRTUAL_H, t0 = 1000): MotionEvent[] {
  const out: MotionEvent[] = [];
  frames.forEach((hands, i) => out.push(...det.update(hands, aspect, t0 + i * 33)));
  return out;
}

describe('Corazón con las manos (geometría)', () => {
  it('se reconoce en distintos tamaños y posiciones', () => {
    for (const height of [0.18, 0.25, 0.32, 0.45]) {
      for (const center of [[0.5, 0.5], [0.35, 0.45], [0.65, 0.6]] as [number, number][]) {
        const [a, b] = heartPair(center, height);
        expect(heartGeometry(a!, b!, VIRTUAL_W / VIRTUAL_H), `alto ${height} en ${center}`).not.toBeNull();
      }
    }
  });

  it('no depende del aspecto del video (16:9, 4:3, vertical)', () => {
    for (const [W, H] of [[1280, 720], [960, 720], [720, 1280]] as [number, number][]) {
      const [a, b] = heartPair([0.5, 0.5], 0.3, 0, W, H).map((h) => h);
      // En vertical, el corazón ocupa menos alto relativo: la geometría usa distancias isótropas.
      expect(heartGeometry(a!, b!, W / H), `${W}x${H}`).not.toBeNull();
    }
  });

  it('no se reconoce con las manos separadas, invertidas o abiertas', () => {
    const aspect = VIRTUAL_W / VIRTUAL_H;
    const [a, b] = heartPair([0.5, 0.5], 0.3, 0.12);
    expect(heartGeometry(a!, b!, aspect)).toBeNull();
    // Invertido: pulgares arriba e índices abajo (y espejo vertical de la escena).
    const [c, d] = heartPair([0.5, 0.5], 0.3).map((m) => {
      const s = new Float32Array(m.screen);
      for (let i = 0; i < 21; i++) s[i * 3 + 1] = 1 - s[i * 3 + 1]!;
      return { ...m, screen: s };
    });
    expect(heartGeometry(c!, d!, aspect)).toBeNull();
    const e = toScreen(openHand('right', [0.6, 0.5]), 0);
    const f = toScreen(openHand('left', [0.4, 0.5]), 1);
    expect(heartGeometry(e, f, aspect)).toBeNull();
  });
});

describe('MotionDetector: corazón sostenido', () => {
  it('se activa solo tras el tiempo mínimo y termina al soltar', () => {
    const det = new MotionDetector();
    const heart = heartPair([0.5, 0.5], 0.3);
    const apart = heartPair([0.5, 0.5], 0.3, 0.25);
    // 200 ms de corazón (menos que el mínimo): no cuenta.
    let ev = run(det, [...Array(6).fill(heart), ...Array(15).fill(apart)]);
    expect(ev.filter((e) => e.type === 'heart')).toHaveLength(0);
    ev = run(det, [...Array(20).fill(heart), ...Array(20).fill(apart)], undefined, 5000);
    const hearts = ev.filter((e) => e.type === 'heart');
    expect(hearts.map((e) => (e.type === 'heart' ? e.phase : ''))).toEqual(['start', 'end']);
  });

  it('tolera la pérdida breve de una mano sin terminar el corazón', () => {
    const det = new MotionDetector();
    const heart = heartPair([0.5, 0.5], 0.3);
    const ev = run(det, [...Array(20).fill(heart), [heart[0]!], [heart[0]!], ...Array(10).fill(heart)]);
    expect(ev.filter((e) => e.type === 'heart')).toHaveLength(1);
  });
});

describe('MotionDetector: deslizar', () => {
  const sweep = (from: [number, number], to: [number, number], frames: number, size = 150) =>
    Array.from({ length: frames }, (_, i) => {
      const u = i / (frames - 1);
      return [toScreen(openHand('right', [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u], size), 0, VIRTUAL_W, VIRTUAL_H, 'open_palm')];
    });
  const still = (p: [number, number], n: number) => sweep(p, p, n);

  for (const size of [100, 150, 220]) {
    it(`detecta un deslizamiento a la derecha una sola vez (mano de ${size} px)`, () => {
      const det = new MotionDetector();
      const k = size / 150;
      const ev = run(det, [...still([0.3, 0.5], 8), ...sweep([0.5 - 0.25 * k, 0.5], [0.5 + 0.25 * k, 0.5], 8, size), ...still([0.5 + 0.25 * k, 0.5], 10)]);
      const sw = ev.filter((e) => e.type === 'swipe');
      expect(sw).toHaveLength(1);
      expect(sw[0]!.type === 'swipe' && sw[0]!.dir).toBe('right');
    });
  }

  it('distingue izquierda, arriba y abajo', () => {
    const cases: [[number, number], [number, number], string][] = [
      [[0.7, 0.5], [0.3, 0.5], 'left'],
      [[0.5, 0.8], [0.5, 0.2], 'up'],
      [[0.5, 0.2], [0.5, 0.8], 'down'],
    ];
    for (const [a, b, dir] of cases) {
      const det = new MotionDetector();
      const sw = run(det, [...still(a, 6), ...sweep(a, b, 8), ...still(b, 8)]).filter((e) => e.type === 'swipe');
      expect(sw.map((e) => (e.type === 'swipe' ? e.dir : ''))).toEqual([dir]);
    }
  });

  it('no dispara con movimientos lentos ni dos veces en un barrido largo', () => {
    const det = new MotionDetector();
    expect(run(det, sweep([0.3, 0.5], [0.7, 0.5], 60)).filter((e) => e.type === 'swipe')).toHaveLength(0);
    const det2 = new MotionDetector();
    // Barrido rápido y largo (más de una ventana): un solo evento.
    expect(run(det2, sweep([0.1, 0.5], [0.9, 0.5], 14)).filter((e) => e.type === 'swipe')).toHaveLength(1);
  });

  it('se rearma después del enfriamiento', () => {
    const det = new MotionDetector();
    const ev = run(det, [...sweep([0.3, 0.5], [0.7, 0.5], 7), ...still([0.7, 0.5], 25), ...sweep([0.7, 0.5], [0.3, 0.5], 7), ...still([0.3, 0.5], 5)]);
    expect(ev.filter((e) => e.type === 'swipe').map((e) => (e.type === 'swipe' ? e.dir : ''))).toEqual(['right', 'left']);
  });
});

describe('MotionDetector: aplauso', () => {
  const approach = (from: number, to: number, frames: number) =>
    Array.from({ length: frames }, (_, i) => {
      const half = from + (to - from) * (i / (frames - 1));
      return [toScreen(clapHand('right', 0.5 + half, 0.5), 0), toScreen(clapHand('left', 0.5 - half, 0.5), 1)];
    });

  it('detecta un aplauso rápido, una sola vez y sin deslizamientos', () => {
    const det = new MotionDetector();
    const ev = run(det, [...approach(0.2, 0.2, 5), ...approach(0.2, 0.03, 6), ...approach(0.03, 0.03, 10)]);
    expect(ev.filter((e) => e.type === 'clap')).toHaveLength(1);
    expect(ev.filter((e) => e.type === 'swipe')).toHaveLength(0);
  });

  it('no cuenta juntar las manos despacio', () => {
    const det = new MotionDetector();
    const ev = run(det, approach(0.2, 0.03, 45));
    expect(ev.filter((e) => e.type === 'clap')).toHaveLength(0);
  });

  it('cuenta dos aplausos separados', () => {
    const det = new MotionDetector();
    const one = [...approach(0.2, 0.03, 6), ...approach(0.03, 0.2, 8), ...approach(0.2, 0.2, 20)];
    const ev = run(det, [...approach(0.2, 0.2, 5), ...one, ...one]);
    expect(ev.filter((e) => e.type === 'clap')).toHaveLength(2);
  });
});
