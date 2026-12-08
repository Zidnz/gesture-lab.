import type { App } from '../app';
import { h } from '../ui/dom';

export function hubView(root: HTMLElement, _app: App): () => void {
  root.replaceChildren(h('main', { class: 'hub', 'data-theme': 'gift' }, h('h1', {}, 'gesture-lab'), h('p', {}, h('a', { href: '#/lab' }, 'Laboratorio'))));
  return () => undefined;
}
