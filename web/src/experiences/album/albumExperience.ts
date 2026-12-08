/**
 * Marcador temporal mientras se construye la experiencia.
 * Implementa Experience y solo muestra un aviso de "En construcción".
 */
import { h } from '../../ui/dom';
import { ALBUM_META } from '../metas';
import type { Experience, ExperienceContext } from '../types';

export class AlbumExperience implements Experience {
  readonly id = ALBUM_META.id;
  readonly title = ALBUM_META.title;
  readonly legend = ALBUM_META.legend;
  private el: HTMLElement | null = null;

  mount(ctx: ExperienceContext): void {
    this.el = h('div', { class: 'status-card glass', role: 'status' }, h('h2', {}, 'En construcción'), h('p', {}, 'Esta experiencia llega muy pronto.'));
    ctx.hud.append(this.el);
  }

  unmount(): void {
    this.el?.remove();
    this.el = null;
  }
}
