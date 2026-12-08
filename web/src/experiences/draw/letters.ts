/**
 * Reconocedor de letras escritas en el aire (A-Z y 0-9), en TypeScript puro y sin dependencias.
 *
 * Método: el trazo (uno o varios) se normaliza (caja envolvente, escala que conserva proporción,
 * centrado), se rasteriza con grosor fijo en una rejilla de 32x32, se difumina y se compara por
 * correlación contra plantillas. Las plantillas salen de esqueletos de trazo central definidos aquí
 * (las líneas que se siguen al escribir cada carácter) y de su versión "de un solo trazo", en la que
 * se dibujan también los movimientos entre trazos, como pasa al escribir sin levantar el dedo.
 * Se generan una sola vez, al primer uso, en el navegador o en las pruebas.
 */

export type Pt = readonly [number, number];
export type Strokes = readonly (readonly Pt[])[];

export const GRID = 32;
const MARGIN = 3;
const THICK = 1.6;

export interface Candidate {
  char: string;
  score: number;
}

export interface Recognition {
  /** Mejor candidato, top-3 ordenado y si la confianza alcanza para escribirlo sin preguntar. */
  best: Candidate;
  top: Candidate[];
  confident: boolean;
}

/** Arco de elipse (grados; 0 = derecha, 90 = abajo, porque y crece hacia abajo). */
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}

const P = (...pts: Pt[]): Pt[] => pts;

/** Esqueletos de cada carácter en una caja de alto 1 (y hacia abajo). */
export const SKELETONS: Record<string, Strokes[]> = {
  A: [[P([0, 1], [0.4, 0], [0.8, 1]), P([0.18, 0.6], [0.62, 0.6])]],
  B: [
    [
      P([0, 0], [0, 1]),
      [...P([0, 0], [0.38, 0]), ...arc(0.38, 0.24, 0.24, 0.24, -90, 90), [0, 0.48]],
      [...P([0, 0.48], [0.42, 0.48]), ...arc(0.42, 0.74, 0.26, 0.26, -90, 90), [0, 1]],
    ],
  ],
  C: [[arc(0.42, 0.5, 0.42, 0.5, -40, -320)]],
  D: [[P([0, 0], [0, 1]), [...P([0, 0], [0.25, 0]), ...arc(0.25, 0.5, 0.45, 0.5, -90, 90), [0, 1]]]],
  E: [[P([0.6, 0], [0, 0], [0, 1], [0.6, 1]), P([0, 0.5], [0.45, 0.5])]],
  F: [[P([0.6, 0], [0, 0], [0, 1]), P([0, 0.48], [0.45, 0.48])]],
  G: [[[...arc(0.42, 0.5, 0.42, 0.5, -40, -360), [0.84, 0.72]], P([0.84, 0.52], [0.48, 0.52])]],
  H: [[P([0, 0], [0, 1]), P([0.65, 0], [0.65, 1]), P([0, 0.5], [0.65, 0.5])]],
  I: [[P([0, 0], [0, 1])], [P([0.25, 0], [0.25, 1]), P([0, 0], [0.5, 0]), P([0, 1], [0.5, 1])]],
  J: [[[...P([0.55, 0], [0.55, 0.72]), ...arc(0.28, 0.72, 0.27, 0.28, 0, 180)]], [P([0.2, 0], [0.8, 0]), [...P([0.55, 0], [0.55, 0.72]), ...arc(0.28, 0.72, 0.27, 0.28, 0, 180)]]],
  K: [[P([0, 0], [0, 1]), P([0.6, 0], [0, 0.55]), P([0.2, 0.42], [0.62, 1])]],
  L: [[P([0, 0], [0, 1], [0.55, 1])]],
  M: [[P([0, 1], [0, 0], [0.4, 0.62], [0.8, 0], [0.8, 1])]],
  N: [[P([0, 1], [0, 0], [0.68, 1], [0.68, 0])]],
  O: [[arc(0.42, 0.5, 0.42, 0.5, -90, 270, 24)]],
  P: [[P([0, 1], [0, 0]), [...P([0, 0], [0.32, 0]), ...arc(0.32, 0.26, 0.28, 0.26, -90, 90), [0, 0.52]]]],
  Q: [[arc(0.42, 0.5, 0.42, 0.5, -90, 270, 24), P([0.5, 0.72], [0.9, 1.04])]],
  R: [[P([0, 1], [0, 0]), [...P([0, 0], [0.32, 0]), ...arc(0.32, 0.26, 0.28, 0.26, -90, 90), [0, 0.52]], P([0.25, 0.52], [0.62, 1])]],
  S: [[[...arc(0.32, 0.25, 0.32, 0.25, -15, -270), ...arc(0.32, 0.75, 0.32, 0.25, -90, 165)]]],
  T: [[P([0, 0], [0.72, 0]), P([0.36, 0], [0.36, 1])]],
  U: [[[...P([0, 0], [0, 0.62]), ...arc(0.33, 0.62, 0.33, 0.38, 180, 0), [0.66, 0]]]],
  V: [[P([0, 0], [0.36, 1], [0.72, 0])]],
  W: [[P([0, 0], [0.22, 1], [0.46, 0.3], [0.7, 1], [0.92, 0])]],
  X: [[P([0, 0], [0.7, 1]), P([0.7, 0], [0, 1])]],
  Y: [[P([0, 0], [0.36, 0.5], [0.72, 0]), P([0.36, 0.5], [0.36, 1])]],
  Z: [[P([0, 0], [0.66, 0], [0, 1], [0.66, 1])]],
  '0': [[arc(0.3, 0.5, 0.3, 0.5, -90, 270, 24)]],
  '1': [[P([0.08, 0.22], [0.4, 0], [0.4, 1])]],
  '2': [[[...arc(0.32, 0.3, 0.32, 0.3, -165, 15), [0, 1], [0.7, 1]]]],
  '3': [[[...arc(0.3, 0.25, 0.3, 0.25, -160, 90), ...arc(0.3, 0.75, 0.32, 0.25, -90, 160)]]],
  '4': [[P([0.5, 1], [0.5, 0], [0, 0.68], [0.72, 0.68])]],
  '5': [[[...P([0.62, 0], [0.06, 0], [0.02, 0.44]), ...arc(0.3, 0.68, 0.32, 0.32, -125, 150)]]],
  '6': [[[...P([0.58, 0.02], [0.3, 0.1], [0.07, 0.38]), ...arc(0.32, 0.72, 0.32, 0.28, 180, 540, 20)]]],
  '7': [[P([0, 0], [0.66, 0], [0.24, 1])]],
  '8': [[arc(0.3, 0.24, 0.25, 0.24, 90, 450, 18), arc(0.3, 0.74, 0.3, 0.26, -90, 270, 18)]],
  '9': [[arc(0.3, 0.3, 0.3, 0.3, 0, 360, 18), P([0.6, 0.3], [0.56, 1])]],
};

export const CHARS = Object.keys(SKELETONS);

/** Une los trazos en uno solo, con el salto entre el final de uno y el inicio del siguiente. */
export function connect(strokes: Strokes): Strokes {
  return [strokes.flatMap((s) => s)];
}

/** Rasteriza a GRID x GRID con escala que conserva proporción, y difumina (dos pasadas de caja). */
export function rasterize(strokes: Strokes, thick = THICK): Float32Array {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of strokes)
    for (const [x, y] of s) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  const img = new Float32Array(GRID * GRID);
  if (!isFinite(minX)) return img;
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const k = (GRID - 1 - 2 * MARGIN) / span;
  const ox = (GRID - 1 - (maxX - minX) * k) / 2;
  const oy = (GRID - 1 - (maxY - minY) * k) / 2;
  const map = (p: Pt): Pt => [(p[0] - minX) * k + ox, (p[1] - minY) * k + oy];
  for (const s of strokes) {
    if (s.length === 1) segment(img, map(s[0]!), map(s[0]!), thick);
    for (let i = 1; i < s.length; i++) segment(img, map(s[i - 1]!), map(s[i]!), thick);
  }
  return blur(blur(img));
}

function segment(img: Float32Array, a: Pt, b: Pt, r: number): void {
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r - 1));
  const x1 = Math.min(GRID - 1, Math.ceil(Math.max(a[0], b[0]) + r + 1));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r - 1));
  const y1 = Math.min(GRID - 1, Math.ceil(Math.max(a[1], b[1]) + r + 1));
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      let t = len2 > 0 ? ((x - a[0]) * dx + (y - a[1]) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
      const v = d <= r ? 1 : d <= r + 1 ? r + 1 - d : 0;
      const i = y * GRID + x;
      if (v > img[i]!) img[i] = v;
    }
}

function blur(src: Float32Array): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      let s = 0;
      for (let k = -1; k <= 1; k++) s += src[y * GRID + Math.min(GRID - 1, Math.max(0, x + k))]!;
      tmp[y * GRID + x] = s / 3;
    }
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      let s = 0;
      for (let k = -1; k <= 1; k++) s += tmp[Math.min(GRID - 1, Math.max(0, y + k)) * GRID + x]!;
      out[y * GRID + x] = s / 3;
    }
  return out;
}

/** Vector centrado y de norma 1, para que el producto punto sea la correlación de Pearson. */
function standardize(img: Float32Array): Float32Array {
  let m = 0;
  for (const v of img) m += v;
  m /= img.length;
  let n = 0;
  const out = new Float32Array(img.length);
  for (let i = 0; i < img.length; i++) {
    const v = img[i]! - m;
    out[i] = v;
    n += v * v;
  }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < out.length; i++) out[i]! /= n;
  return out;
}

interface Template {
  char: string;
  vec: Float32Array;
}

let templates: Template[] | null = null;

/** Variantes por esqueleto: multitrazo y conectado, proporción estrecha/normal/ancha. */
export function buildTemplates(): Template[] {
  const out: Template[] = [];
  for (const char of CHARS) {
    for (const sk of SKELETONS[char]!) {
      const forms = sk.length > 1 ? [sk, connect(sk)] : [sk];
      for (const f of forms)
        for (const sx of [0.8, 1, 1.25]) {
          const scaled = f.map((s) => s.map(([x, y]) => [x * sx, y] as Pt));
          out.push({ char, vec: standardize(rasterize(scaled)) });
        }
    }
  }
  return out;
}

/** Calienta las plantillas (se llama al montar el modo Escribir para no trabar el primer trazo). */
export function warmUp(): void {
  templates ??= buildTemplates();
}

const DIGIT_PENALTY = 0.03;
export const MIN_SCORE = 0.5;
export const MIN_MARGIN = 0.035;

export interface RecognizeOptions {
  /** Restringe el alfabeto (p. ej. solo letras). */
  allowed?: (c: string) => boolean;
}

/** Reconoce el carácter. Devuelve null si no hay trazo útil. */
export function recognize(strokes: Strokes, opts: RecognizeOptions = {}): Recognition | null {
  const pts = strokes.reduce((n, s) => n + s.length, 0);
  if (pts < 2) return null;
  warmUp();
  const vec = standardize(rasterize(strokes));
  const best = new Map<string, number>();
  for (const t of templates!) {
    if (opts.allowed && !opts.allowed(t.char)) continue;
    let s = 0;
    for (let i = 0; i < vec.length; i++) s += vec[i]! * t.vec[i]!;
    // En palabras las letras son mucho más probables que los dígitos con forma parecida (O/0, I/1, S/5).
    if (t.char >= '0' && t.char <= '9') s -= DIGIT_PENALTY;
    if (s > (best.get(t.char) ?? -Infinity)) best.set(t.char, s);
  }
  const top = [...best.entries()].map(([char, score]) => ({ char, score })).sort((a, b) => b.score - a.score).slice(0, 3);
  if (top.length === 0) return null;
  const margin = top.length > 1 ? top[0]!.score - top[1]!.score : 1;
  return { best: top[0]!, top, confident: top[0]!.score >= MIN_SCORE && margin >= MIN_MARGIN };
}
