import { describe, expect, it } from 'vitest';
import { CHARS, connect, recognize, SKELETONS, type Pt, type Strokes } from '../src/experiences/draw/letters';

/** Generador pseudoaleatorio con semilla (mulberry32), para que la exactitud sea reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Remuestrea un trazo a pasos de longitud fija (como llegan los cuadros de la cámara). */
function resample(s: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [s[0]!];
  let carry = 0;
  for (let i = 1; i < s.length; i++) {
    const [x0, y0] = s[i - 1]!;
    const [x1, y1] = s[i]!;
    const d = Math.hypot(x1 - x0, y1 - y0);
    let t = step - carry;
    while (t <= d) {
      out.push([x0 + ((x1 - x0) * t) / d, y0 + ((y1 - y0) * t) / d]);
      t += step;
    }
    carry = d - (t - step);
  }
  out.push(s[s.length - 1]!);
  return out;
}

/**
 * Trazo sintético "de mano": deformación afín aleatoria (giro, inclinación, proporción), ondulación
 * de baja frecuencia, temblor por punto, extremos que se pasan o se quedan cortos, escala y
 * posición en píxeles arbitrarias y, a veces, escrito sin levantar el dedo. No coincide con
 * ninguna plantilla (las plantillas no tienen giro, inclinación, ruido ni temblor).
 */
function handStroke(sk: Strokes, r: () => number, noise = 1): Strokes {
  const rot = (r() - 0.5) * 0.4 * noise; // +-11.5 grados
  const shear = (r() - 0.5) * 0.4 * noise;
  const sx = 0.8 + r() * 0.45;
  const size = 80 + r() * 200;
  const ox = r() * 400, oy = r() * 300;
  const ph1 = r() * 6.28, ph2 = r() * 6.28, amp = 0.035 * noise;
  const base = r() < 0.5 ? connect(sk) : sk;
  return base.map((s) => {
    const pts = resample(s, 0.03);
    // Sobrepaso o recorte en los extremos.
    const ext = (r() - 0.4) * 0.06 * noise;
    if (pts.length >= 2) {
      const [a, b] = [pts[0]!, pts[1]!];
      pts[0] = [a[0] + (a[0] - b[0]) * ext * 10, a[1] + (a[1] - b[1]) * ext * 10];
    }
    return pts.map(([x, y], i) => {
      const wx = x + Math.sin(i * 0.35 + ph1) * amp + (r() - 0.5) * 0.02 * noise;
      const wy = y + Math.sin(i * 0.29 + ph2) * amp + (r() - 0.5) * 0.02 * noise;
      const ax = wx * sx + wy * shear;
      const X = ax * Math.cos(rot) - wy * Math.sin(rot);
      const Y = ax * Math.sin(rot) + wy * Math.cos(rot);
      return [ox + X * size, oy + Y * size] as Pt;
    });
  });
}

function measure(seed: number, perChar: number, noise: number, allowed?: (c: string) => boolean) {
  const r = rng(seed);
  let ok = 0, top3 = 0, n = 0, confidentWrong = 0, confident = 0;
  const confusions: Record<string, number> = {};
  const chars = allowed ? CHARS.filter(allowed) : CHARS;
  for (const c of chars) {
    for (let k = 0; k < perChar; k++) {
      const sks = SKELETONS[c]!;
      const st = handStroke(sks[Math.floor(r() * sks.length)]!, r, noise);
      const res = recognize(st, allowed ? { allowed } : {})!;
      n++;
      if (res.best.char === c) ok++;
      else confusions[`${c}->${res.best.char}`] = (confusions[`${c}->${res.best.char}`] ?? 0) + 1;
      if (res.top.some((t) => t.char === c)) top3++;
      if (res.confident) {
        confident++;
        if (res.best.char !== c) confidentWrong++;
      }
    }
  }
  return { top1: ok / n, top3: top3 / n, n, confidentRate: confident / n, confidentWrongRate: confidentWrong / Math.max(1, confident), confusions };
}

const lettersOnly = (c: string) => c >= 'A' && c <= 'Z';

describe('reconocedor de letras', () => {
  it('reconoce letras A-Z con trazos sintéticos de mano (no plantillas)', () => {
    const m = measure(7, 20, 1, lettersOnly);
    console.info('[letras A-Z, ruido normal]', JSON.stringify({ ...m, confusions: undefined }), JSON.stringify(m.confusions));
    expect(m.top1).toBeGreaterThan(0.85);
    expect(m.top3).toBeGreaterThan(0.95);
    // Cuando dice estar seguro, casi no se equivoca.
    expect(m.confidentWrongRate).toBeLessThan(0.06);
  });

  it('alfabeto completo A-Z 0-9 y ruido fuerte', () => {
    const full = measure(11, 15, 1);
    const hard = measure(13, 15, 1.6, lettersOnly);
    console.info('[A-Z 0-9, ruido normal]', JSON.stringify({ ...full, confusions: undefined }), JSON.stringify(full.confusions));
    console.info('[A-Z, ruido fuerte x1.6]', JSON.stringify({ ...hard, confusions: undefined }));
    expect(full.top1).toBeGreaterThan(0.75);
    expect(hard.top1).toBeGreaterThan(0.6);
  });

  it('es invariante a posición y escala', () => {
    const t: Strokes = [[[0, 0], [0, 100], [60, 100]]];
    const big: Strokes = [[[500, 300], [500, 700], [740, 700]]];
    expect(recognize(t)!.best.char).toBe('L');
    expect(recognize(big)!.best.char).toBe('L');
  });

  it('devuelve null sin trazo útil y top-3 ordenado', () => {
    expect(recognize([])).toBeNull();
    expect(recognize([[[1, 1]]])).toBeNull();
    const r = recognize([[[0, 0], [0.7, 1]], [[0.7, 0], [0, 1]]])!;
    expect(r.best.char).toBe('X');
    expect(r.top.length).toBe(3);
    expect(r.top[0]!.score).toBeGreaterThanOrEqual(r.top[1]!.score);
  });
});
