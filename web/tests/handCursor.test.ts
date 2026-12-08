import { describe, expect, it } from 'vitest';
import { DwellTracker, mapZone } from '../src/ui/dwell';

describe('mapZone', () => {
  it('recorta la zona central y limita a 0..1', () => {
    const [mx, my] = mapZone(0.5, 0.43);
    expect(mx).toBeCloseTo(0.5);
    expect(my).toBeCloseTo(0.5);
    expect(mapZone(0, 0)).toEqual([0, 0]);
    expect(mapZone(1, 1)).toEqual([1, 1]);
    expect(mapZone(0.82, 0.72)[0]).toBeCloseTo(1);
  });
});

describe('DwellTracker', () => {
  it('llena el anillo y hace click a los 900 ms, luego enfría', () => {
    const d = new DwellTracker<string>();
    expect(d.update(0, 'a', false).target).toBe('a');
    expect(d.update(450, 'a', true).progress).toBeCloseTo(0.5);
    const r = d.update(900, 'a', true);
    expect(r.fire).toBe('a');
    // Enfriamiento: no vuelve a disparar enseguida.
    expect(d.update(1500, 'a', true).fire).toBeNull();
    expect(d.update(1999, 'a', true).progress).toBe(0);
    expect(d.update(2000 + 900, 'a', true).fire).toBe('a');
  });

  it('histéresis: dentro del margen conserva el objetivo aunque el punto toque otro', () => {
    const d = new DwellTracker<string>();
    d.update(0, 'a', false);
    expect(d.update(300, 'b', true).target).toBe('a');
    expect(d.update(600, null, true).target).toBe('a');
    expect(d.update(900, 'b', true).fire).toBe('a');
  });

  it('un objetivo nuevo debe sostenerse antes de reemplazar al actual', () => {
    const d = new DwellTracker<string>({ switchMs: 120 });
    d.update(0, 'a', false);
    expect(d.update(100, 'b', false).target).toBe('a');
    expect(d.update(250, 'b', false).target).toBe('b');
    expect(d.update(260, 'b', true).progress).toBeLessThan(0.05);
  });

  it('salir a nada reinicia el progreso', () => {
    const d = new DwellTracker<string>();
    d.update(0, 'a', false);
    d.update(500, 'a', true);
    expect(d.update(600, null, false).target).toBeNull();
    d.update(700, 'a', false);
    expect(d.update(800, 'a', true).progress).toBeCloseTo(100 / 900);
  });

  it('pellizco = click inmediato (solo en el flanco)', () => {
    const d = new DwellTracker<string>();
    d.update(0, 'a', false);
    expect(d.update(50, 'a', true, true).fire).toBe('a');
    expect(d.update(1300, 'a', true, true).fire).toBeNull();
  });

  it('sin armar (mano que no apunta) el anillo no avanza', () => {
    const d = new DwellTracker<string>();
    d.update(0, 'a', false, false, false);
    expect(d.update(2000, 'a', true, false, false).fire).toBeNull();
    expect(d.update(2001, 'a', true, false, true).progress).toBeLessThan(0.01);
  });
});
