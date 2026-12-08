/**
 * Escenario: el video (o el lienzo del simulador) a pantalla completa con recorte tipo
 * "cover", más capas de lienzo encima. Traduce coordenadas normalizadas de pantalla a píxeles.
 */
import type { HandSource } from '../core/source';
import { h } from './dom';

export const MAX_DPR = 2;

export class Stage {
  readonly el: HTMLElement;
  /** Contenedor donde las experiencias agregan sus capas (entre el video y el esqueleto). */
  readonly layers: HTMLElement;
  /** Lienzo superior para el esqueleto de la mano y cursores. */
  readonly overlay: HTMLCanvasElement;
  readonly octx: CanvasRenderingContext2D;
  private readonly mediaWrap: HTMLElement;
  private source: HandSource | null = null;
  private ro: ResizeObserver;
  private resizeCbs = new Set<() => void>();
  width = 0;
  height = 0;
  dpr = 1;
  /** Transformación cover: tamaño mostrado del cuadro y su desplazamiento. */
  private dw = 1;
  private dh = 1;
  private ox = 0;
  private oy = 0;

  constructor() {
    this.mediaWrap = h('div', { class: 'stage-media' });
    this.layers = h('div', { class: 'stage-layers' });
    this.overlay = h('canvas', { class: 'stage-overlay', 'aria-hidden': 'true' });
    this.octx = this.overlay.getContext('2d')!;
    this.el = h('div', { class: 'stage' }, this.mediaWrap, this.layers, this.overlay);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.el);
  }

  setSource(source: HandSource | null): void {
    this.source = source;
    this.mediaWrap.replaceChildren();
    if (source) {
      source.media.classList.add('stage-video');
      source.media.classList.toggle('is-mirrored', source.mirrored);
      this.mediaWrap.append(source.media);
    }
    this.resize();
  }

  get media(): HTMLVideoElement | HTMLCanvasElement | null {
    return this.source?.media ?? null;
  }

  onResize(fn: () => void): () => void {
    this.resizeCbs.add(fn);
    return () => this.resizeCbs.delete(fn);
  }

  /** Crea un lienzo de capa con el tamaño del escenario (y lo mantiene al redimensionar). */
  createLayer(className = 'stage-layer'): HTMLCanvasElement {
    const c = h('canvas', { class: className, 'aria-hidden': 'true' });
    this.layers.append(c);
    this.sizeCanvas(c);
    return c;
  }

  sizeCanvas(c: HTMLCanvasElement): void {
    c.width = Math.max(1, Math.round(this.width * this.dpr));
    c.height = Math.max(1, Math.round(this.height * this.dpr));
  }

  resize(): void {
    const r = this.el.getBoundingClientRect();
    this.width = Math.max(1, r.width);
    this.height = Math.max(1, r.height);
    this.dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const sw = this.source?.width ?? 1280;
    const sh = this.source?.height ?? 720;
    const s = Math.max(this.width / sw, this.height / sh);
    this.dw = sw * s;
    this.dh = sh * s;
    this.ox = (this.width - this.dw) / 2;
    this.oy = (this.height - this.dh) / 2;
    this.sizeCanvas(this.overlay);
    for (const c of this.layers.querySelectorAll('canvas')) this.sizeCanvas(c);
    for (const fn of this.resizeCbs) fn();
  }

  /** Revisa si el video cambió de tamaño (p. ej. al rotar el celular). */
  syncSourceSize(): void {
    const sw = this.source?.width ?? 1280;
    const sh = this.source?.height ?? 720;
    const s = Math.max(this.width / sw, this.height / sh);
    if (Math.abs(sw * s - this.dw) > 0.5 || Math.abs(sh * s - this.dh) > 0.5) this.resize();
  }

  /** Coordenadas normalizadas de pantalla (ya espejadas) -> píxeles CSS del escenario. */
  toPx(nx: number, ny: number): [number, number] {
    return [this.ox + nx * this.dw, this.oy + ny * this.dh];
  }
  /** Rectángulo (px CSS) donde se dibuja el cuadro de video con el recorte "cover". */
  get cover(): { ox: number; oy: number; dw: number; dh: number } {
    return { ox: this.ox, oy: this.oy, dw: this.dw, dh: this.dh };
  }
  /** Escala de una distancia normalizada en x a píxeles CSS. */
  get pxPerUnit(): number {
    return this.dw;
  }

  clearOverlay(): void {
    this.octx.setTransform(1, 0, 0, 1, 0, 0);
    this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.octx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  destroy(): void {
    this.ro.disconnect();
    this.resizeCbs.clear();
    this.mediaWrap.replaceChildren();
    this.el.remove();
  }
}
