/**
 * Marcador temporal: la experiencia real la escribe otro agente en esta misma carpeta.
 * Implementa Experience y solo muestra un aviso de "En construcción".
 */
import { h } from '../../ui/dom';
import { RAIN_META } from '../metas';
import type { Experience, ExperienceContext } from '../types';

export class RainExperience implements Experience {
  readonly id = RAIN_META.id;
  readonly title = RAIN_META.title;
  readonly legend = RAIN_META.legend;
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
