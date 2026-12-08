/**
 * Título y leyenda de las experiencias que se cargan bajo demanda. Viven aquí para que el
 * marco pueda mostrarlos al instante, antes de descargar el módulo de cada experiencia.
 */
import type { LegendItem } from './types';

export interface ExperienceMeta {
  id: string;
  title: string;
  legend: LegendItem[];
}

export const HANDS_META: ExperienceMeta = {
  id: 'manos',
  title: 'Corazón con las manos',
  legend: [
    { gesture: 'open_palm', special: 'heart_hands', text: 'Junta las puntas de los índices arriba y las de los pulgares abajo para formar un corazón.' },
    { gesture: 'open_palm', special: 'clap', text: 'Junta las dos palmas rápido para lanzar más fuegos artificiales.' },
  ],
};

export const ALBUM_META: ExperienceMeta = {
  id: 'album',
  title: 'Nuestro álbum',
  legend: [
    { gesture: 'open_palm', special: 'swipe', text: 'Desliza la mano a la izquierda o a la derecha para pasar de página.' },
    { gesture: 'pinch', text: 'Pellizca y separa o junta los dedos para acercar la foto.' },
    { gesture: 'peace', text: 'Muestra u oculta el pie de foto.' },
    { gesture: 'open_palm', text: 'Sostén la mano abierta para iniciar o detener la presentación.' },
  ],
};

// Lluvia y Música definen su propia leyenda junto a su implementación.
export { RAIN_META } from './rain/meta';
export { MUSIC_META } from './music/meta';
