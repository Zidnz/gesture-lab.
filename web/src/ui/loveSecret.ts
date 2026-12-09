/**
 * Sorpresa oculta: sostener la seña "te amo" (etiqueta `ily`) durante 1 s abre una
 * pantalla de tulipanes que florecen, corazones y un mensaje. No se anuncia en la
 * interfaz a propósito. Se monta desde el marco de las experiencias y desde el inicio.
 */
import type { GestureEngine } from '../core/engine';
import type { PersonalContent } from '../personal/types';
import { pickPhrase } from '../personal/phrases';
import { h, prefersReducedMotion } from './dom';
import { icon } from './icons';
import { penguin } from './penguin';
import { tulip, TULIP_COLORS } from './tulip';

export const ILY_HOLD_MS = 1000;
/** Tolerancia a parpadeos del clasificador mientras se sostiene la seña. */
export const ILY_GAP_MS = 250;
export const ILY_COOLDOWN_MS = 4000;

/** Detector puro de "seña sostenida", separado del DOM para probarlo. */
export class IlyHold {
  private since = -1;
  private lastSeen = -Infinity;
  private blockedUntil = -Infinity;

  /** Devuelve true en el cuadro en que la seña completa el tiempo de espera. */
  update(seen: boolean, t: number): boolean {
    if (t < this.blockedUntil) {
      this.since = -1;
      return false;
    }
    if (seen) {
      if (this.since < 0 || t - this.lastSeen > ILY_GAP_MS) this.since = t;
      this.lastSeen = t;
      if (t - this.since >= ILY_HOLD_MS) {
        this.since = -1;
        this.blockedUntil = t + ILY_COOLDOWN_MS;
        return true;
      }
    } else if (t - this.lastSeen > ILY_GAP_MS) {
      this.since = -1;
    }
    return false;
  }

  /** Progreso en [0,1] de la seña en curso (0 si no se está haciendo). */
  progress(t: number): number {
    if (this.since < 0 || t - this.lastSeen > ILY_GAP_MS) return 0;
    return Math.min(1, (t - this.since) / ILY_HOLD_MS);
  }

  block(until: number): void {
    this.blockedUntil = until;
  }
}

export function mountLoveSecret(engine: GestureEngine, personal: PersonalContent): () => void {
  const hold = new IlyHold();
  let overlay: HTMLElement | null = null;
  let closeTimer = 0;

  const close = () => {
    window.clearTimeout(closeTimer);
    if (!overlay) return;
    const el = overlay;
    overlay = null;
    el.classList.add('is-out');
    window.setTimeout(() => el.remove(), prefersReducedMotion() ? 0 : 600);
    hold.block(performance.now() + ILY_COOLDOWN_MS);
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const open = () => {
    if (overlay) return;
    const phrase = pickPhrase(personal.phrases ?? []);
    const field = h(
      'div',
      { class: 'ily-field', 'aria-hidden': 'true' },
      ...Array.from({ length: 13 }, (_, i) => {
        const [c1, c2] = TULIP_COLORS[i % TULIP_COLORS.length]!;
        const x = 4 + ((i * 7.6 + (i % 2) * 3) % 92);
        return h('span', { class: 'ily-tulip', style: `--x:${x.toFixed(1)}%;--d:${(0.1 + (i % 6) * 0.12).toFixed(2)}s;--h:${(0.75 + ((i * 5) % 7) * 0.08).toFixed(2)}`, html: tulip({ size: 190, petal: c1, light: c2, stem: 0.9 + ((i * 3) % 5) * 0.12 }) });
      }),
    );
    const hearts = h(
      'div',
      { class: 'ily-hearts', 'aria-hidden': 'true' },
      ...Array.from({ length: 16 }, (_, i) => h('span', { style: `--x:${((i * 41 + 9) % 100).toFixed(0)}%;--d:${((i * 0.29) % 3).toFixed(2)}s;--s:${(0.6 + (i % 4) * 0.25).toFixed(2)}`, html: icon('heart', 24) })),
    );
    const btn = h('button', { class: 'btn btn-primary btn-sm ily-close', type: 'button' }, 'Cerrar');
    btn.addEventListener('click', close);
    const card = h(
      'div',
      { class: 'ily-card' },
      h('span', { class: 'ily-penguin', 'aria-hidden': 'true', html: penguin({ size: 92, variant: 'tulip', bow: true }) }),
      h('p', { class: 'ily-title' }, 'Yo también te amo, morchi'),
      phrase ? h('p', { class: 'ily-phrase' }, phrase) : null,
      btn,
    );
    overlay = h('div', { class: 'ily-overlay', 'data-theme': 'gift', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Yo también te amo' }, hearts, field, card);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    document.body.append(overlay);
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => overlay?.classList.add('is-in'));
    btn.focus({ preventScroll: true });
    closeTimer = window.setTimeout(close, 14_000);
  };

  const off = engine.bus.on('frame', (f) => {
    if (overlay) return;
    const seen = f.hands.some((hand) => hand.label === 'ily');
    if (hold.update(seen, f.t)) open();
  });

  return () => {
    off();
    window.clearTimeout(closeTimer);
    document.removeEventListener('keydown', onKey);
    overlay?.remove();
    overlay = null;
  };
}
