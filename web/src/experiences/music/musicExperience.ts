/**
 * Música con las manos: theremín (síntesis con Web Audio) o reproductor de Spotify (nuestras
 * canciones) controlado con gestos. Un selector arriba cambia de modo; cada modo monta y libera lo suyo.
 */
import { Disposer, h } from '../../ui/dom';
import type { Experience, ExperienceContext } from '../types';
import { MUSIC_META } from './meta';
import { ThereminMode } from './thereminMode';
import { SpotifyMode } from './spotifyMode';
import './music.css';

type Mode = 'theremin' | 'canciones';
const MODE_KEY = 'gl-music-mode';

export class MusicExperience implements Experience {
  readonly id = MUSIC_META.id;
  readonly title = MUSIC_META.title;
  readonly legend = MUSIC_META.legend;

  private d = new Disposer();
  private ctx!: ExperienceContext;
  private host!: HTMLElement;
  private current: ThereminMode | SpotifyMode | null = null;
  private buttons = new Map<Mode, HTMLButtonElement>();

  mount(ctx: ExperienceContext): void {
    this.ctx = ctx;
    this.host = h('div', { class: 'music-host' });
    const tabs = h('div', { class: 'music-modes glass', role: 'group', 'aria-label': 'Modo' });
    for (const [mode, label] of [
      ['theremin', 'Theremín'],
      ['canciones', 'Nuestras canciones'],
    ] as const) {
      const b = h('button', { class: 'music-mode', type: 'button', 'aria-pressed': 'false' }, label);
      b.addEventListener('click', () => this.setMode(mode));
      this.buttons.set(mode, b);
      tabs.append(b);
    }
    ctx.hud.append(this.host, tabs);
    this.d.add(() => {
      this.host.remove();
      tabs.remove();
    });
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(MODE_KEY);
    } catch {
      // Almacenamiento bloqueado: se usa el modo por defecto.
    }
    this.setMode(saved === 'canciones' ? 'canciones' : 'theremin');
  }

  private setMode(mode: Mode): void {
    this.current?.unmount();
    this.host.replaceChildren();
    for (const [m, b] of this.buttons) b.setAttribute('aria-pressed', String(m === mode));
    this.host.dataset.mode = mode;
    this.current = mode === 'theremin' ? new ThereminMode(this.ctx) : new SpotifyMode(this.ctx);
    this.current.mount(this.host);
    try {
      sessionStorage.setItem(MODE_KEY, mode);
    } catch {
      // Sin almacenamiento: no pasa nada.
    }
  }

  unmount(): void {
    this.current?.unmount();
    this.current = null;
    this.d.dispose();
    this.buttons.clear();
  }
}
