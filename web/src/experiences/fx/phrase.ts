/** Frase grande con animación por palabra (aparece con desenfoque y sube un poco). */
import { h, prefersReducedMotion } from '../../ui/dom';

export class PhraseBanner {
  readonly el: HTMLElement;
  private current: HTMLElement | null = null;

  constructor(className = '') {
    this.el = h('div', { class: `phrase-banner ${className}`.trim(), role: 'status', 'aria-live': 'polite' });
  }

  show(text: string): void {
    const old = this.current;
    if (old) {
      old.classList.add('is-out');
      window.setTimeout(() => old.remove(), prefersReducedMotion() ? 0 : 500);
    }
    const words = text.split(/\s+/).filter(Boolean);
    const line = h('p', { class: 'phrase-text' }, ...words.flatMap((w, i) => [h('span', { class: 'phrase-word', style: `--i:${i}` }, w), ' ']));
    this.current = line;
    this.el.append(line);
  }

  hide(): void {
    this.current?.classList.add('is-out');
    this.current = null;
  }
}
