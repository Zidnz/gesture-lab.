/** Contenido de demostración neutro: se usa si no hay recuerdos cargados. */
import { DEFAULT_SEQUENCE, DEFAULT_START, type PersonalContent } from './types';

const PALETTES: [string, string, string][] = [
  ['#ff7aa8', '#9d8cff', '#140d1c'],
  ['#ffc66d', '#ff7aa8', '#2a1430'],
  ['#7ee0b5', '#9d8cff', '#131a2a'],
  ['#9d8cff', '#ffc66d', '#1f1530'],
];

/** Genera imágenes de degradado (sin fotos reales) como data URL. */
export function demoPhotos(): string[] {
  return PALETTES.map(([a, b, bg], i) => {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 1000;
    const x = c.getContext('2d')!;
    x.fillStyle = bg;
    x.fillRect(0, 0, 800, 1000);
    const g = x.createLinearGradient(0, 0, 800, 1000);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    x.globalAlpha = 0.85;
    x.fillStyle = g;
    x.beginPath();
    x.arc(400 + Math.cos(i) * 120, 420, 330, 0, Math.PI * 2);
    x.fill();
    x.globalAlpha = 0.35;
    for (let k = 0; k < 14; k++) {
      x.beginPath();
      x.arc((k * 197 + i * 61) % 800, (k * 331 + i * 97) % 1000, 20 + ((k * 13) % 60), 0, Math.PI * 2);
      x.fillStyle = k % 2 ? a : '#ffffff';
      x.fill();
    }
    x.globalAlpha = 1;
    x.fillStyle = 'rgba(255,255,255,0.92)';
    x.font = '600 54px Fraunces, Georgia, serif';
    x.textAlign = 'center';
    x.fillText(`Recuerdo ${i + 1}`, 400, 880);
    x.font = '400 28px Inter, system-ui, sans-serif';
    x.fillStyle = 'rgba(255,255,255,0.7)';
    x.fillText('Aquí aparecerán tus fotos', 400, 930);
    return c.toDataURL('image/jpeg', 0.86);
  });
}

export function demoContent(): PersonalContent {
  return {
    origin: 'demo',
    herName: '',
    fromName: '',
    startDate: DEFAULT_START,
    letter: {
      title: 'Una carta de ejemplo',
      body:
        'Este es un texto de demostración.\n\nCuando cargues tus recuerdos, aquí aparecerá la carta que escribiste, letra por letra, como si alguien la estuviera tecleando en este momento.\n\nTodo se guarda solo en este navegador.',
      signature: '',
    },
    photos: [],
    secretSequence: [...DEFAULT_SEQUENCE],
    secretHint: 'Paz, pulgar arriba y mano abierta.',
  };
}
