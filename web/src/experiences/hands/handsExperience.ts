/**
 * Marcador temporal mientras se construye la experiencia.
 * Implementa Experience y solo muestra un aviso de "En construcción".
 */
import { h } from '../../ui/dom';
import { HANDS_META } from '../metas';
import type { Experience, ExperienceContext } from '../types';

export class HandsExperience implements Experience {
  readonly id = HANDS_META.id;
  readonly title = HANDS_META.title;
  readonly legend = HANDS_META.legend;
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
