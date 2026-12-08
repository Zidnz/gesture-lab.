import { describe, expect, it } from 'vitest';
import { calligraphyWidths, hash01, inkColor, isStamp, rainbowHue, stampPositions, StrokeHistory, symmetryCopies } from '../src/experiences/draw/brushes';
import { hslHex } from '../src/experiences/draw/customPanel';

const W = 800;
const H = 600;
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('simetría del dibujo', () => {
  const pts = [0.6, 0.3, 0.7, 0.4];

  it('sin espejo devuelve una copia idéntica', () => {
    const out = symmetryCopies(pts, 1, W, H);
    expect(out).toEqual([pts]);
    expect(out[0]).not.toBe(pts);
  });

  it('2 ejes refleja respecto al centro vertical', () => {
    const out = symmetryCopies(pts, 2, W, H);
    expect(out).toHaveLength(2);
    close(out[1]![0]!, 0.4);
    close(out[1]![1]!, 0.3);
  });

  it('4 ejes produce los reflejos horizontal, vertical y la rotación', () => {
    const out = symmetryCopies(pts, 4, W, H);
    expect(out).toHaveLength(4);
    const firsts = out.map((c) => [Number(c[0]!.toFixed(6)), Number(c[1]!.toFixed(6))]);
    expect(firsts).toEqual(expect.arrayContaining([[0.6, 0.3], [0.4, 0.3], [0.4, 0.7], [0.6, 0.7]]));
  });

  it('8 ejes conserva la distancia al centro en píxeles', () => {
    const out = symmetryCopies(pts, 8, W, H);
    expect(out).toHaveLength(8);
    const r0 = Math.hypot(0.6 * W - W / 2, 0.3 * H - H / 2);
    for (const c of out) expect(Math.hypot(c[0]! * W - W / 2, c[1]! * H - H / 2)).toBeCloseTo(r0, 6);
    const keys = new Set(out.map((c) => `${c[0]!.toFixed(4)},${c[1]!.toFixed(4)}`));
    expect(keys.size).toBe(8);
  });
});

describe('deshacer', () => {
  it('quita solo el último trazo y avisa cuando no hay', () => {
    const h = new StrokeHistory<string>();
    h.push('a');
    h.push('b');
    expect(h.undo()).toBe('b');
    expect(h.all).toEqual(['a']);
    expect(h.undo()).toBe('a');
    expect(h.undo()).toBeNull();
    expect(h.length).toBe(0);
  });

  it('borrar todo vacía el historial', () => {
    const h = new StrokeHistory<number>();
    h.push(1);
    h.push(2);
    expect(h.clear()).toEqual([1, 2]);
    expect(h.length).toBe(0);
  });
});

describe('pinceles', () => {
  it('el arcoíris cambia de tono con la distancia y se mantiene en 0..360', () => {
    expect(rainbowHue(0)).toBe(270);
    expect(rainbowHue(100)).not.toBe(rainbowHue(0));
    for (const d of [0, 50, 513, 9999]) {
      expect(rainbowHue(d)).toBeGreaterThanOrEqual(0);
      expect(rainbowHue(d)).toBeLessThan(360);
    }
  });

  it('la caligrafía adelgaza cuando el trazo va rápido', () => {
    const slow: number[] = [];
    const fast: number[] = [];
    for (let i = 0; i < 20; i++) {
      slow.push((100 + i * 3) / W, 0.5);
      fast.push((100 + i * 40) / W, 0.5);
    }
    const ws = calligraphyWidths(slow, W, H, 10);
    const wf = calligraphyWidths(fast, W, H, 10);
    expect(ws).toHaveLength(19);
    expect(ws.at(-1)!).toBeGreaterThan(wf.at(-1)!);
    expect(Math.min(...wf)).toBeGreaterThanOrEqual(3);
  });

  it('los sellos se reparten a distancia regular', () => {
    const pos = stampPositions([0, 0, 100 / W, 0], W, H, 25);
    expect(pos.map(([x]) => Math.round(x))).toEqual([0, 25, 50, 75, 100]);
    expect(stampPositions([], W, H, 10)).toEqual([]);
    expect(isStamp('penguin')).toBe(true);
    expect(isStamp('tulip')).toBe(true);
    expect(isStamp('rainbow')).toBe(false);
  });

  it('el brillo es estable al redibujar', () => {
    expect(hash01(3.5, 7.25)).toBe(hash01(3.5, 7.25));
    expect(hash01(1, 2)).toBeGreaterThanOrEqual(0);
    expect(hash01(1, 2)).toBeLessThan(1);
  });

  it('la tinta sobre papel oscurece el color y respeta formatos desconocidos', () => {
    const lum = (hex: string) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
    expect(inkColor('#ffd27f')).toMatch(/^#[0-9a-f]{6}$/);
    expect(lum(inkColor('#ffd27f'))).toBeLessThan(lum('#ffd27f'));
    expect(inkColor('red')).toBe('red');
  });

  it('el color libre convierte HSL a hex', () => {
    expect(hslHex(0, 1, 0.5)).toBe('#ff0000');
    expect(hslHex(120, 1, 0.5)).toBe('#00ff00');
    expect(hslHex(240, 1, 0.5)).toBe('#0000ff');
  });
});
