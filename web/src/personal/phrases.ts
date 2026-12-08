/**
 * Frases de ejemplo para las experiencias (lluvia de frases, corazón con las manos, álbum).
 * Son genéricas a propósito: el autor las reemplaza desde "Cargar recuerdos".
 */
export const DEFAULT_PHRASES: readonly string[] = [
  'Contigo hasta los días nublados se ven bonitos.',
  'Mi lugar favorito sigue siendo a tu lado.',
  'Gracias por cada risa que me regalas.',
  'Eres mi persona favorita para no hacer nada.',
  'Me encanta cómo te brillan los ojos cuando algo te emociona.',
  'Cada mes contigo se siente como el primero.',
  'Todavía me pones nervioso, y me gusta.',
  'Lo mejor de mi semana siempre tiene tu nombre.',
  'Me haces querer ser mejor, sin pedírmelo.',
  'Contigo aprendí que la calma también se siente.',
  'Si pudiera repetir un día, elegiría cualquiera contigo.',
  'Tu abrazo es mi lugar seguro.',
  'Me gusta tu forma de ver el mundo.',
  'Eres la casualidad más bonita que me ha pasado.',
  'Quiero más carruseles, más tardes y más tú.',
  'Te elegiría otra vez, todas las veces.',
];

/** Frase al azar, evitando repetir la anterior. */
export function pickPhrase(phrases: readonly string[], previous?: string): string {
  const pool = phrases.length > 0 ? phrases : DEFAULT_PHRASES;
  if (pool.length === 1) return pool[0]!;
  let p = previous;
  while (p === previous) p = pool[Math.floor(Math.random() * pool.length)];
  return p!;
}
