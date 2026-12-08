/**
 * Lógica pura del tocadiscos de "Nuestras canciones", sin DOM: lectura del oEmbed de Spotify,
 * decisión al soltar un vinilo (ponerlo, quitarlo o nada) y detector de pellizco con histéresis
 * para arrastrar con la mano.
 */

export interface OEmbedInfo {
  title: string;
  thumbnail: string | null;
}

/**
 * Lee la respuesta JSON de https://open.spotify.com/oembed. Devuelve null si no trae título.
 * La miniatura solo se acepta si es https (evita esquemas raros dentro de un src de imagen).
 */
export function parseOEmbed(data: unknown): OEmbedInfo | null {
  if (!data || typeof data !== 'object') return null;
  const o = data as Record<string, unknown>;
  const title = typeof o.title === 'string' ? o.title.trim() : '';
  if (!title) return null;
  let thumbnail: string | null = null;
  if (typeof o.thumbnail_url === 'string') {
    try {
      const u = new URL(o.thumbnail_url);
      if (u.protocol === 'https:') thumbnail = u.href;
    } catch {
      thumbnail = null;
    }
  }
  return { title: title.slice(0, 120), thumbnail };
}

/** URL del oEmbed para un link de canción. */
export function oEmbedUrl(trackUrl: string): string {
  return `https://open.spotify.com/oembed?url=${encodeURIComponent(trackUrl)}`;
}

/** Convierte spotify:track:ID en el link público (el oEmbed necesita el link). */
export function trackUrlFromUri(uri: string): string {
  const id = uri.split(':')[2] ?? '';
  return `https://open.spotify.com/track/${id}`;
}

export interface Circle {
  cx: number;
  cy: number;
  r: number;
}

export type DragSource = 'shelf' | 'platter';
export type DropAction = 'place' | 'remove' | 'none';

/** true si el punto cae dentro del plato (con un margen generoso para la mano). */
export function overPlatter(x: number, y: number, platter: Circle, slack = 1.15): boolean {
  const dx = x - platter.cx;
  const dy = y - platter.cy;
  return dx * dx + dy * dy <= (platter.r * slack) ** 2;
}

/**
 * Qué pasa al soltar: un vinilo del estante soltado sobre el plato se pone; el disco del plato
 * soltado fuera (lejos) se quita; cualquier otro caso no cambia nada.
 */
export function resolveDrop(source: DragSource, x: number, y: number, platter: Circle): DropAction {
  const inside = overPlatter(x, y, platter);
  if (source === 'shelf') return inside ? 'place' : 'none';
  // Para quitarlo hay que sacarlo claramente del plato, no basta con rozar el borde.
  return overPlatter(x, y, platter, 1.35) ? 'none' : 'remove';
}

export type PinchEvent = { type: 'grab'; x: number; y: number } | { type: 'move'; x: number; y: number } | { type: 'release'; x: number; y: number };

export interface PinchOptions {
  /** Cuadros seguidos con pellizco antes de agarrar. */
  grabFrames?: number;
  /** Cuadros seguidos sin pellizco antes de soltar (el clasificador parpadea al mover la mano). */
  releaseFrames?: number;
}

/**
 * Pellizco con histéresis: agarra tras `grabFrames` cuadros pellizcando y suelta tras
 * `releaseFrames` cuadros sin pellizco o si la mano desaparece varios cuadros.
 */
export class PinchDrag {
  private on = 0;
  private off = 0;
  private holding = false;
  private last = { x: 0, y: 0 };
  private readonly grabFrames: number;
  private readonly releaseFrames: number;

  constructor(opts: PinchOptions = {}) {
    this.grabFrames = opts.grabFrames ?? 2;
    this.releaseFrames = opts.releaseFrames ?? 4;
  }

  get active(): boolean {
    return this.holding;
  }

  /** `pinching` null = no hay mano en este cuadro. */
  update(pinching: boolean | null, x: number, y: number): PinchEvent | null {
    const present = pinching !== null;
    if (present) this.last = { x, y };
    if (pinching) {
      this.off = 0;
      this.on++;
      if (!this.holding && this.on >= this.grabFrames) {
        this.holding = true;
        return { type: 'grab', x, y };
      }
      return this.holding ? { type: 'move', x, y } : null;
    }
    this.on = 0;
    if (!this.holding) return null;
    this.off++;
    if (this.off >= this.releaseFrames) {
      this.holding = false;
      this.off = 0;
      return { type: 'release', x: this.last.x, y: this.last.y };
    }
    return present ? { type: 'move', x, y } : null;
  }

  reset(): void {
    this.on = 0;
    this.off = 0;
    this.holding = false;
  }
}

/** Pellizco geométrico: distancia pulgar-índice pequeña respecto al tamaño de la mano. */
export function isPinchPose(screen: ArrayLike<number>): boolean {
  const d = (a: number, b: number) => Math.hypot(screen[a * 3]! - screen[b * 3]!, screen[a * 3 + 1]! - screen[b * 3 + 1]!);
  const size = d(0, 9);
  if (size <= 0) return false;
  return d(4, 8) / size < 0.32;
}
