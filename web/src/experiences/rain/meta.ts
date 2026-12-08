import type { LegendItem } from '../types';

/** Título y leyenda disponibles sin cargar el módulo (para lazyExperience). */
export const RAIN_META: { id: string; title: string; legend: LegendItem[] } = {
  id: 'lluvia',
  title: 'Lluvia de frases',
  legend: [
    { gesture: 'open_palm', text: 'Abre la mano: tu palma es una canasta que atrapa lo que cae.' },
    { gesture: 'fist', text: 'Cierra el puño para abrir lo atrapado y leer la frase.' },
    { gesture: 'point', text: 'Toca una cápsula de luz con el índice para reventarla.' },
    { gesture: 'peace', text: 'Haz la señal de paz para cambiar el clima.' },
  ],
};
