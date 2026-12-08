import type { GestureLabel } from '../core/types';

/** Formato de web/public/personal/config.json (ver web/personal.example/config.example.json). */
export interface PersonalConfig {
  /** Nombre de ella, para el saludo. */
  herName: string;
  /** Quién firma. */
  fromName: string;
  /** Fecha de inicio de la relación, AAAA-MM-DD. */
  startDate: string;
  letter: { title: string; body: string; signature?: string };
  /** Rutas de fotos relativas a la carpeta personal/ (o URLs blob si se cargaron en el navegador). */
  photos: string[];
  /** Secuencia de gestos que desbloquea la carta. */
  secretSequence: GestureLabel[];
  /** Pista opcional que se muestra al pedirla. */
  secretHint?: string;
  /** Frases que aparecen en las experiencias. Vacío = frases de ejemplo (personal/phrases.ts). */
  phrases?: string[];
  /** Pie de foto opcional por foto, en el mismo orden que photos. */
  captions?: string[];
  /** Links de canciones de Spotify (open.spotify.com/track/... o spotify:track:...) para la música. */
  spotify?: string[];
  /** Títulos de las canciones, en el mismo orden que spotify. Si falta uno se muestra "Canción N". */
  songTitles?: string[];
}

export interface PersonalContent extends PersonalConfig {
  /** De dónde salió el contenido. */
  origin: 'file' | 'browser' | 'demo';
}

export const DEFAULT_START = '2025-11-08';
export const DEFAULT_SEQUENCE: GestureLabel[] = ['peace', 'thumbs_up', 'open_palm'];
