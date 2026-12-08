/** Teoría mínima para el theremín: escala pentatónica cuantizada y lectura de la mano. */

/** Pentatónica mayor: suena bien con cualquier combinación de notas. */
export const PENTATONIC = [0, 2, 4, 7, 9] as const;
/** Do 4 en MIDI. */
export const BASE_MIDI = 60;
/** Dos octavas más la tónica de arriba. */
export const N_NOTES = PENTATONIC.length * 2 + 1;

const NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** MIDI de la nota `i` de la escala (0 = la más grave). */
export function scaleMidi(i: number, base = BASE_MIDI): number {
  const n = PENTATONIC.length;
  const oct = Math.floor(i / n);
  return base + oct * 12 + PENTATONIC[((i % n) + n) % n]!;
}

export function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export function noteName(m: number): string {
  return `${NAMES[((m % 12) + 12) % 12]} ${Math.floor(m / 12) - 1}`;
}

/**
 * Altura de la mano (0 = arriba, 1 = abajo, coordenadas de pantalla) -> índice de nota.
 * Usa histéresis: para cambiar de nota hay que pasar `margin` (fracción de una celda) más allá
 * del borde, así la nota no tiembla cuando la mano está justo en la frontera.
 */
export function quantizeHeight(y: number, prev: number, n = N_NOTES, margin = 0.3): number {
  // Se usa la franja central de la pantalla (8%..92%) para que los extremos sean alcanzables.
  const u = clamp01((0.92 - y) / 0.84);
  const pos = u * n - 0.5;
  const nearest = Math.max(0, Math.min(n - 1, Math.round(pos)));
  if (prev < 0 || prev >= n || nearest === prev) return nearest;
  if (Math.abs(pos - prev) < 0.5 + margin) return prev;
  return nearest;
}

/**
 * Apertura de la mano (0 = puño, 1 = abierta) a partir de 21 puntos [x,y,z,...]:
 * distancia media de las puntas de los dedos a la muñeca, relativa al tamaño de la palma.
 */
export function handOpenness(pts: ArrayLike<number>, aspect = 1): number {
  const dx = (i: number, j: number) => (pts[i * 3]! - pts[j * 3]!) * aspect;
  const dy = (i: number, j: number) => pts[i * 3 + 1]! - pts[j * 3 + 1]!;
  const dist = (i: number, j: number) => Math.hypot(dx(i, j), dy(i, j));
  const palm = dist(0, 9);
  if (palm < 1e-6) return 0;
  const tips = [8, 12, 16, 20];
  let s = 0;
  for (const t of tips) s += dist(t, 0);
  const ratio = s / tips.length / palm;
  // Puño cerrado ~0.95, mano abierta ~1.9.
  return clamp01((ratio - 1.05) / 0.7);
}

/** Con dos manos: la de la derecha en pantalla toca la nota y la otra modula. */
export function pickLeadHand<T extends { x: number }>(hands: readonly T[]): { lead: T | null; mod: T | null } {
  if (hands.length === 0) return { lead: null, mod: null };
  if (hands.length === 1) return { lead: hands[0]!, mod: null };
  const [a, b] = hands[0]!.x >= hands[1]!.x ? [hands[0]!, hands[1]!] : [hands[1]!, hands[0]!];
  return { lead: a, mod: b };
}
