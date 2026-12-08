import { describe, expect, it } from 'vitest';
import { basketWidth, RainWorld, WEATHERS } from '../src/experiences/rain/rainWorld';

/** Generador pseudoaleatorio determinista (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function world(opts = {}) {
  let n = 0;
  const w = new RainWorld({ capacity: 24, ...opts }, () => `frase ${++n}`, seeded(7));
  w.resize(800, 600);
  return w;
}

describe('RainWorld: pool', () => {
  it('nunca crea objetos fuera del pool y los reutiliza', () => {
    const w = world();
    const ref = w.drops.slice();
    for (let i = 0; i < 2000; i++) w.step(1 / 60, i / 60, null);
    expect(w.drops.length).toBe(24);
    expect(w.drops.every((d, i) => d === ref[i])).toBe(true);
    expect(w.activeCount).toBeLessThanOrEqual(24);
    expect(w.activeCount).toBeGreaterThan(0);
  });

  it('acquire devuelve null cuando el pool está lleno', () => {
    const w = world({ capacity: 3 });
    expect(w.spawn('petal')).not.toBeNull();
    expect(w.spawn('petal')).not.toBeNull();
    expect(w.spawn('capsule')).not.toBeNull();
    expect(w.spawn('petal')).toBeNull();
  });

  it('lo que sale de la pantalla se libera', () => {
    const w = world();
    const d = w.spawn('petal')!;
    d.y = 700;
    w.step(1 / 60, 0, null);
    expect(d.active).toBe(false);
  });

  it('salen cápsulas con frase sin pasar del máximo en el aire', () => {
    const w = world({ maxCapsules: 2, capsuleEvery: 0.5 });
    for (let i = 0; i < 300; i++) w.step(1 / 60, i / 60, null);
    const caps = w.drops.filter((d) => d.active && d.kind === 'capsule');
    expect(caps.length).toBeGreaterThan(0);
    expect(caps.length).toBeLessThanOrEqual(2);
    expect(caps.every((c) => c.phrase.startsWith('frase'))).toBe(true);
  });

  it('un dt enorme (pestaña en segundo plano) no teletransporta objetos', () => {
    const w = world();
    const d = w.spawn('capsule')!;
    const y0 = d.y;
    w.step(5, 0, null);
    expect(d.y - y0).toBeLessThan(10);
  });
});

describe('RainWorld: canasta', () => {
  it('atrapa una cápsula dentro del ancho de la palma y la arrastra', () => {
    const w = world({ capsuleEvery: 999, ambientRate: 0 });
    const d = w.spawn('capsule')!;
    d.x = 410;
    d.y = 290;
    const basket = { x: 400, y: 300, width: 160 };
    const got = w.catchInto(basket);
    expect(got).toEqual([d]);
    expect(d.caught).toBe(true);
    basket.x = 200;
    for (let i = 0; i < 30; i++) w.step(1 / 60, i / 60, basket);
    expect(Math.abs(d.x - (200 + d.ox))).toBeLessThan(2);
  });

  it('no atrapa fuera del ancho ni muy por debajo de la palma', () => {
    const w = world({ capsuleEvery: 999, ambientRate: 0 });
    const lejos = w.spawn('capsule')!;
    lejos.x = 600;
    lejos.y = 300;
    const abajo = w.spawn('capsule')!;
    abajo.x = 400;
    abajo.y = 420;
    expect(w.catchInto({ x: 400, y: 300, width: 160 })).toEqual([]);
  });

  it('las estrellas fugaces no se atrapan', () => {
    const w = world({ capsuleEvery: 999, ambientRate: 0 });
    const s = w.spawn('star')!;
    s.x = 400;
    s.y = 300;
    w.catchInto({ x: 400, y: 300, width: 200 });
    expect(s.caught).toBe(false);
  });

  it('abrir la canasta devuelve las frases y libera todo lo atrapado', () => {
    const w = world({ capsuleEvery: 999, ambientRate: 0 });
    const a = w.spawn('capsule')!;
    const p = w.spawn('petal')!;
    for (const d of [a, p]) {
      d.x = 400;
      d.y = 295;
    }
    w.catchInto({ x: 400, y: 300, width: 160 });
    expect(w.caughtCapsules()).toEqual([a]);
    expect(w.openBasket()).toEqual([a.phrase]);
    expect(a.active || p.active).toBe(false);
    expect(w.openBasket()).toEqual([]);
  });

  it('sin canasta, lo atrapado vuelve a caer', () => {
    const w = world({ capsuleEvery: 999, ambientRate: 0 });
    const a = w.spawn('capsule')!;
    a.x = 400;
    a.y = 295;
    w.catchInto({ x: 400, y: 300, width: 160 });
    w.step(1 / 60, 0, null);
    expect(a.caught).toBe(false);
    expect(a.vy).toBeGreaterThan(0);
  });

  it('el ancho de la canasta tiene límites razonables', () => {
    expect(basketWidth(10)).toBe(90);
    expect(basketWidth(80)).toBeCloseTo(192);
    expect(basketWidth(1000)).toBe(360);
  });
});

describe('RainWorld: toque y clima', () => {
  it('hitCapsule encuentra la cápsula más cercana bajo el dedo', () => {
    const w = world({ capsuleEvery: 999, ambientRate: 0 });
    const a = w.spawn('capsule')!;
    a.x = 100;
    a.y = 100;
    const b = w.spawn('capsule')!;
    b.x = 140;
    b.y = 100;
    expect(w.hitCapsule(130, 100)).toBe(b);
    expect(w.hitCapsule(500, 500)).toBeNull();
  });

  it('la señal de paz recorre los climas en ciclo', () => {
    const w = world();
    const seen = [w.weather];
    for (let i = 0; i < WEATHERS.length; i++) seen.push(w.nextWeather());
    expect(seen).toEqual(['petalos', 'corazones', 'estrellas', 'petalos']);
  });

  it('en nieve de corazones el ambiente son corazones', () => {
    const w = world({ capsuleEvery: 999 });
    w.weather = 'corazones';
    for (let i = 0; i < 120; i++) w.step(1 / 60, i / 60, null);
    const kinds = new Set(w.drops.filter((d) => d.active).map((d) => d.kind));
    expect([...kinds]).toEqual(['heart']);
  });
});
