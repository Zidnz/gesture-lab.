/**
 * Pingüino propio en SVG (redondeado, con moño lila). Se usa como marca del sitio, en las
 * esquinas de las tarjetas del inicio y caminando al pie del hero. Sin dependencias.
 */

export interface PenguinOptions {
  size?: number;
  /** Moño lila en la cabeza. */
  bow?: boolean;
  /** Ala derecha levantada, saludando. */
  wave?: boolean;
  className?: string;
}

const BODY = '#2b2147';
const BELLY = '#fff8fd';
const BEAK = '#ffb44d';
const CHEEK = '#ff9fd0';
const BOW = '#c9a2ff';

/** Marcado interno en un cuadro de 64x64 (sin <svg>). */
export function penguinMarkup(opts: Pick<PenguinOptions, 'bow' | 'wave'> = {}): string {
  const wingR = opts.wave
    ? `<path class="pg-wing-r" d="M49 32c6-6 10-12 9-15-2-1-8 4-12 11z" fill="${BODY}"/>`
    : `<ellipse class="pg-wing-r" cx="51" cy="40" rx="4.6" ry="11" transform="rotate(-16 51 40)" fill="${BODY}"/>`;
  const bow = opts.bow
    ? `<g transform="translate(40 11) rotate(18)"><path d="M0 0l-7-4v8zM0 0l7-4v8z" fill="${BOW}" stroke="#7d4fd6" stroke-width="1" stroke-linejoin="round"/><circle r="2" fill="#7d4fd6"/></g>`
    : '';
  return (
    `<ellipse cx="25" cy="59" rx="6" ry="2.6" fill="${BEAK}"/><ellipse cx="39" cy="59" rx="6" ry="2.6" fill="${BEAK}"/>` +
    `<ellipse cx="13" cy="40" rx="4.6" ry="11" transform="rotate(16 13 40)" fill="${BODY}"/>` +
    wingR +
    `<path d="M32 6C18 6 11 18 11 34c0 15 8 24 21 24s21-9 21-24C53 18 46 6 32 6z" fill="${BODY}"/>` +
    `<path d="M32 17c-9 0-14 6-14 13 0 3 1 5 2 7-1 3-2 6-2 9 0 7 6 10 14 10s14-3 14-10c0-3-1-6-2-9 1-2 2-4 2-7 0-7-5-13-14-13z" fill="${BELLY}"/>` +
    `<circle cx="26" cy="27" r="2.6" fill="#1a1030"/><circle cx="38" cy="27" r="2.6" fill="#1a1030"/>` +
    `<circle cx="26.9" cy="26.1" r=".9" fill="#fff"/><circle cx="38.9" cy="26.1" r=".9" fill="#fff"/>` +
    `<circle cx="22" cy="32" r="2.6" fill="${CHEEK}" opacity=".7"/><circle cx="42" cy="32" r="2.6" fill="${CHEEK}" opacity=".7"/>` +
    `<path d="M28.5 30.5h7L32 34.6z" fill="${BEAK}" stroke-linejoin="round"/>` +
    bow
  );
}

export function penguin(opts: PenguinOptions = {}): string {
  const size = opts.size ?? 48;
  const cls = `penguin${opts.className ? ` ${opts.className}` : ''}`;
  return `<svg class="${cls}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true" focusable="false">${penguinMarkup(opts)}</svg>`;
}

/** Favicon como data URI (para colocarlo en tiempo de ejecución si hiciera falta). */
export function penguinDataUri(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${penguinMarkup({ bow: true })}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
