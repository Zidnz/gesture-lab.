/**
 * Pingüino propio en SVG (redondeado, con moño lila). Se usa como marca del sitio, en las
 * tarjetas del inicio, como DJ en la música y como compañero en las experiencias.
 * Variantes: normal, corazón, audífonos, saludando, durmiendo, celebrando y con tulipán.
 */

export type PenguinVariant = 'plain' | 'heart' | 'headphones' | 'wave' | 'sleep' | 'celebrate' | 'tulip';

export const PENGUIN_VARIANTS: readonly PenguinVariant[] = ['plain', 'heart', 'headphones', 'wave', 'sleep', 'celebrate', 'tulip'];

export interface PenguinOptions {
  size?: number;
  /** Moño lila en la cabeza. */
  bow?: boolean;
  /** Ala derecha levantada, saludando (equivale a variant 'wave'). */
  wave?: boolean;
  variant?: PenguinVariant;
  className?: string;
}

const BODY = '#2b2147';
const BELLY = '#fff8fd';
const BEAK = '#ffb44d';
const CHEEK = '#ff9fd0';
const BOW = '#c9a2ff';
const PINK = '#ff6fae';

const WING_L = `<ellipse class="pg-wing-l" cx="13" cy="40" rx="4.6" ry="11" transform="rotate(16 13 40)" fill="${BODY}"/>`;
const WING_R = `<ellipse class="pg-wing-r" cx="51" cy="40" rx="4.6" ry="11" transform="rotate(-16 51 40)" fill="${BODY}"/>`;
const WING_R_UP = `<path class="pg-wing-r" d="M49 32c6-6 10-12 9-15-2-1-8 4-12 11z" fill="${BODY}"/>`;
const WING_L_UP = `<path class="pg-wing-l" d="M15 32c-6-6-10-12-9-15 2-1 8 4 12 11z" fill="${BODY}"/>`;
const HEART_PATH = 'M0 3C-4-1-8 1-6 5c1 2 4 4 6 6 2-2 5-4 6-6 2-4-2-6-6-2z';

/** Marcado interno en un cuadro de 64x64 (sin <svg>). */
export function penguinMarkup(opts: Pick<PenguinOptions, 'bow' | 'wave' | 'variant'> = {}): string {
  const v: PenguinVariant = opts.variant ?? (opts.wave ? 'wave' : 'plain');
  const wingL = v === 'celebrate' ? WING_L_UP : WING_L;
  const wingR = v === 'wave' || v === 'celebrate' ? WING_R_UP : WING_R;
  const bow = opts.bow
    ? `<g transform="translate(40 11) rotate(18)"><path d="M0 0l-7-4v8zM0 0l7-4v8z" fill="${BOW}" stroke="#7d4fd6" stroke-width="1" stroke-linejoin="round"/><circle r="2" fill="#7d4fd6"/></g>`
    : '';
  const eyes =
    v === 'sleep'
      ? `<path d="M23 27.5q3 2.4 6 0M35 27.5q3 2.4 6 0" stroke="#1a1030" stroke-width="1.8" fill="none" stroke-linecap="round"/>`
      : v === 'celebrate'
        ? `<path d="M23 28q3-3.4 6 0M35 28q3-3.4 6 0" stroke="#1a1030" stroke-width="1.8" fill="none" stroke-linecap="round"/>`
        : `<circle cx="26" cy="27" r="2.6" fill="#1a1030"/><circle cx="38" cy="27" r="2.6" fill="#1a1030"/>` +
          `<circle cx="26.9" cy="26.1" r=".9" fill="#fff"/><circle cx="38.9" cy="26.1" r=".9" fill="#fff"/>`;
  let extra = '';
  if (v === 'heart') extra = `<g class="pg-prop" transform="translate(32 44)"><path d="${HEART_PATH}" fill="${PINK}" stroke="#d94a8c" stroke-width=".8"/></g>`;
  if (v === 'headphones')
    extra =
      `<path class="pg-prop" d="M14 26C14 13 22 7 32 7s18 6 18 19" stroke="#7d4fd6" stroke-width="3.2" fill="none" stroke-linecap="round"/>` +
      `<rect x="9" y="22" width="8" height="12" rx="4" fill="${BOW}" stroke="#7d4fd6" stroke-width="1.2"/>` +
      `<rect x="47" y="22" width="8" height="12" rx="4" fill="${BOW}" stroke="#7d4fd6" stroke-width="1.2"/>`;
  if (v === 'sleep')
    extra = `<g class="pg-zz" fill="#7d4fd6" font-family="Inter, sans-serif" font-weight="700"><text x="49" y="14" font-size="9">z</text><text x="55" y="7" font-size="6">z</text></g>`;
  if (v === 'celebrate')
    extra = `<g class="pg-prop"><circle cx="8" cy="12" r="1.6" fill="${PINK}"/><circle cx="56" cy="10" r="1.6" fill="#ffd27f"/><circle cx="50" cy="4" r="1.2" fill="${BOW}"/><circle cx="14" cy="5" r="1.2" fill="#ffd27f"/></g>`;
  if (v === 'tulip')
    extra =
      `<g class="pg-prop"><path d="M52 52V30" stroke="#4caf6e" stroke-width="2" stroke-linecap="round"/><path d="M52 44q5-4 6-10-6 2-6 8" fill="#6fcf8a"/>` +
      `<path d="M47 22q0 9 5 10 5-1 5-10l-2.5 3L52 20l-2.5 5z" fill="${PINK}" stroke="#d94a8c" stroke-width=".8" stroke-linejoin="round"/></g>`;
  return (
    `<ellipse cx="25" cy="59" rx="6" ry="2.6" fill="${BEAK}"/><ellipse cx="39" cy="59" rx="6" ry="2.6" fill="${BEAK}"/>` +
    wingL +
    wingR +
    `<path d="M32 6C18 6 11 18 11 34c0 15 8 24 21 24s21-9 21-24C53 18 46 6 32 6z" fill="${BODY}"/>` +
    `<path d="M32 17c-9 0-14 6-14 13 0 3 1 5 2 7-1 3-2 6-2 9 0 7 6 10 14 10s14-3 14-10c0-3-1-6-2-9 1-2 2-4 2-7 0-7-5-13-14-13z" fill="${BELLY}"/>` +
    eyes +
    `<circle cx="22" cy="32" r="2.6" fill="${CHEEK}" opacity=".7"/><circle cx="42" cy="32" r="2.6" fill="${CHEEK}" opacity=".7"/>` +
    `<path d="M28.5 30.5h7L32 34.6z" fill="${BEAK}" stroke-linejoin="round"/>` +
    bow +
    extra
  );
}

export function penguin(opts: PenguinOptions = {}): string {
  const size = opts.size ?? 48;
  const v = opts.variant ?? (opts.wave ? 'wave' : 'plain');
  const cls = `penguin pg-${v}${opts.className ? ` ${opts.className}` : ''}`;
  return `<svg class="${cls}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true" focusable="false" overflow="visible">${penguinMarkup(opts)}</svg>`;
}

/** Favicon como data URI (para colocarlo en tiempo de ejecución si hiciera falta). */
export function penguinDataUri(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${penguinMarkup({ bow: true })}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
