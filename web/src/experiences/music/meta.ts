import type { LegendItem } from '../types';

/** Título y leyenda disponibles sin cargar el módulo (para lazyExperience). */
export const MUSIC_META: { id: string; title: string; legend: LegendItem[] } = {
  id: 'musica',
  title: 'Música con las manos',
  legend: [
    { gesture: 'open_palm', text: 'Theremín: sube o baja la mano para cambiar la nota; ábrela o ciérrala para el volumen. La otra mano cambia el brillo y el eco.' },
    { gesture: 'peace', text: 'Nuestras canciones: reproduce o pausa.' },
    { gesture: 'open_palm', text: 'Nuestras canciones: desliza a la derecha o a la izquierda para la siguiente o la anterior.' },
    { gesture: 'thumbs_up', text: 'Nuestras canciones: un corazón y el pingüino baila.' },
  ],
};
