/**
 * Tulipán propio en SVG, de trazo suave tipo crayón (bordes redondeados, capas
 * semitransparentes y un relleno granulado opcional). Se usa en el inicio, la carta y la
 * sorpresa oculta. Sin dependencias: devuelve marcado listo para innerHTML.
 */
export interface TulipOptions {
  /** Alto en px (el ancho es 0.5 del alto). */
  size?: number;
  /** Color principal del pétalo y su tono claro. */
  petal?: string;
  light?: string;
  /** Altura relativa del tallo (1 = normal). */
  stem?: number;
  className?: string;
}

export const TULIP_COLORS: readonly [string, string][] = [
  ['#c9a2ff', '#efe0ff'],
  ['#ff8cc6', '#ffd9ec'],
  ['#b98cff', '#e6d4ff'],
  ['#ff9fb8', '#ffe1ea'],
  ['#e08cff', '#f6dcff'],
];

export function tulip(opts: TulipOptions = {}): string {
  const size = opts.size ?? 120;
  const petal = opts.petal ?? '#c9a2ff';
  const light = opts.light ?? '#efe0ff';
  const k = Math.max(0.6, Math.min(1.6, opts.stem ?? 1));
  // El tallo crece hacia arriba desde y=200; la flor queda en la punta.
  const top = 200 - 120 * k;
  const cls = `tulip ${opts.className ?? ''}`.trim();
  return `<svg class="${cls}" viewBox="0 ${top - 62} 100 ${262 - top}" width="${(size * 0.5).toFixed(0)}" height="${size}" aria-hidden="true" focusable="false">
<g class="tulip-stem" stroke-linecap="round" stroke-linejoin="round">
<path d="M50 200 C49 ${170 - 10 * k} 52 ${top + 40} 50 ${top}" stroke="#7fbf8f" stroke-width="5.5" fill="none"/>
<path d="M50 200 C49 ${170 - 10 * k} 52 ${top + 40} 50 ${top}" stroke="#b9e3c2" stroke-width="1.6" fill="none" opacity=".7"/>
<path class="tulip-leaf-l" d="M49 196 C30 ${186 - 18 * k} 22 ${160 - 30 * k} 26 ${140 - 34 * k} C38 ${158 - 24 * k} 46 ${172 - 12 * k} 49 186Z" fill="#8fd0a0" stroke="#6aa87a" stroke-width="1.4"/>
<path class="tulip-leaf-r" d="M51 198 C68 ${190 - 14 * k} 78 ${170 - 24 * k} 76 ${150 - 30 * k} C64 ${166 - 20 * k} 56 ${178 - 10 * k} 51 190Z" fill="#9cdcad" stroke="#6aa87a" stroke-width="1.4"/>
</g>
<g class="tulip-head" transform="translate(50 ${top})">
<path d="M-22 -30 C-26 -8 -16 8 0 10 C16 8 26 -8 22 -30 C14 -20 8 -22 0 -40 C-8 -22 -14 -20 -22 -30Z" fill="${petal}" stroke="${petal}" stroke-width="3" stroke-linejoin="round" opacity=".95"/>
<path d="M-12 -34 C-16 -12 -8 6 0 8 C-4 -6 -6 -20 -12 -34Z" fill="${light}" opacity=".75"/>
<path d="M12 -34 C16 -12 8 6 0 8 C4 -6 6 -20 12 -34Z" fill="#fff" opacity=".28"/>
<path d="M-22 -30 C-26 -8 -16 8 0 10 C16 8 26 -8 22 -30" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.2" stroke-dasharray="3 4"/>
</g>
</svg>`;
}
