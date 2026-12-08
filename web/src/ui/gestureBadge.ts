/** Indicador del gesto actual (con icono) para la barra superior. */
import type { GestureEngine } from '../core/engine';
import { GESTURE_NAMES, type GestureLabel } from '../core/types';
import { h } from './dom';
import { handIcon } from './icons';

export function gestureBadge(engine: GestureEngine): { el: HTMLElement; dispose: () => void } {
  const iconEl = h('span', { class: 'gesture-badge-icon' });
  const text = h('span', { class: 'gesture-badge-text' }, 'Buscando tu mano');
  const el = h('div', { class: 'gesture-badge', role: 'status', 'aria-live': 'polite' }, iconEl, text);
  let shown: GestureLabel | 'nohand' | null = null;
  const off = engine.bus.on('frame', (f) => {
    const hand = f.hands[0];
    const next: GestureLabel | 'nohand' = hand ? hand.label : 'nohand';
    if (next === shown) return;
    shown = next;
    el.classList.toggle('is-active', next !== 'nohand' && next !== 'none');
    iconEl.classList.toggle('is-idle', next === 'nohand' || next === 'none');
    if (next === 'nohand') {
      iconEl.innerHTML = handIcon('open_palm', 26);
      text.textContent = 'Buscando tu mano';
    } else {
      iconEl.innerHTML = handIcon(next === 'none' ? 'open_palm' : next, 26);
      text.textContent = next === 'none' ? 'Mano detectada' : GESTURE_NAMES[next];
    }
  });
  return { el, dispose: off };
}
