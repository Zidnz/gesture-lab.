import type { LegendItem } from '../types';

export const HEART_META: { id: string; title: string; legend: LegendItem[] } = {
  id: 'corazon',
  title: 'Un corazón en tus manos',
  legend: [
    { gesture: 'pinch', text: 'Pellizca y arrastra para girarlo.' },
    { gesture: 'pinch', text: 'Pellizca con las dos manos y sepáralas o júntalas para cambiar su tamaño.' },
    { gesture: 'open_palm', text: 'Abre la mano para hacerlo estallar. Se vuelve a juntar solo.' },
    { gesture: 'open_palm', special: 'swipe', text: 'Desliza la mano para hacerlo girar rápido.' },
    { gesture: 'open_palm', special: 'clap', text: 'Aplaude para hacerlo estallar.' },
    { gesture: 'open_palm', special: 'heart_hands', text: 'Forma un corazón con las manos: late más rápido y te dice algo.' },
  ],
};
