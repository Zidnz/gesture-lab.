/**
 * Pingüino compañero (ya no se monta en las experiencias; se conserva por sus pruebas). Reacciona
 * a los eventos del motor: saluda al ver una mano, celebra con el corazón de manos y el
 * aplauso, mira hacia donde deslizas y se duerme si no hay mano durante 10 s.
 * No recibe clics (pointer-events: none) para no tapar controles.
 */
import type { GestureEngine } from '../core/engine';
import { h } from './dom';
import { penguin, type PenguinVariant } from './penguin';

const SLEEP_AFTER_MS = 10_000;

/** Estado puro del compañero, separado del DOM para poder probarlo. */
export class CompanionState {
  variant: PenguinVariant = 'plain';
  look: 'left' | 'right' | 'up' | 'down' | null = null;
  private lastHand: number;
  private handVisible = false;
  private busyUntil = 0;
  private lookUntil = 0;

  constructor(now: number) {
    this.lastHand = now;
  }

  hands(count: number, now: number): void {
    if (count > 0) {
      if (!this.handVisible) this.flash('wave', now, 1600);
      this.handVisible = true;
      this.lastHand = now;
    } else {
      this.handVisible = false;
    }
  }

  celebrate(now: number): void {
    this.flash('celebrate', now, 1800);
  }

  swipe(dir: 'left' | 'right' | 'up' | 'down', now: number): void {
    this.look = dir;
    this.lookUntil = now + 900;
  }

  /** Avanza el reloj: vence los estados pasajeros y decide si duerme. */
  tick(now: number): void {
    if (this.look && now >= this.lookUntil) this.look = null;
    if (now < this.busyUntil) return;
    this.variant = !this.handVisible && now - this.lastHand >= SLEEP_AFTER_MS ? 'sleep' : 'plain';
  }

  private flash(v: PenguinVariant, now: number, ms: number): void {
    this.variant = v;
    this.busyUntil = now + ms;
  }
}

export function mountCompanion(parent: HTMLElement, engine: GestureEngine): () => void {
  const el = h('div', { class: 'pg-companion', 'aria-hidden': 'true' });
  parent.append(el);
  const state = new CompanionState(performance.now());
  let shown = '';
  const render = () => {
    const now = performance.now();
    state.tick(now);
    const key = state.variant;
    if (key !== shown) {
      shown = key;
      el.innerHTML = penguin({ size: 64, variant: key, bow: true });
      el.dataset.state = key;
    }
    el.dataset.look = state.look ?? '';
  };
  render();
  const offs = [
    engine.bus.on('frame', (f) => {
      const before = state.variant;
      state.hands(f.hands.length, performance.now());
      if (state.variant !== before) render();
    }),
    engine.bus.on('heart', (e) => {
      if (e.phase === 'start') {
        state.celebrate(performance.now());
        render();
      }
    }),
    engine.bus.on('clap', () => {
      state.celebrate(performance.now());
      render();
    }),
    engine.bus.on('swipe', (e) => {
      state.swipe(e.dir, performance.now());
      render();
    }),
  ];
  const timer = window.setInterval(render, 250);
  return () => {
    window.clearInterval(timer);
    for (const off of offs) off();
    el.remove();
  };
}
