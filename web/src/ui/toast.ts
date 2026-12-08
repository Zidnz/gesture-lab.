import { h } from './dom';

let region: HTMLElement | null = null;

/** Muestra un aviso breve y accesible (aria-live). */
export function toast(message: string, kind: 'info' | 'success' | 'error' = 'info', ms = 3200): void {
  if (!region) {
    region = h('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite' });
    document.body.append(region);
  }
  const el = h('div', { class: `toast toast-${kind}` }, message);
  region.append(el);
  requestAnimationFrame(() => el.classList.add('is-in'));
  window.setTimeout(() => {
    el.classList.remove('is-in');
    window.setTimeout(() => el.remove(), 400);
  }, ms);
}
