/**
 * Cursor de mano global: la punta del índice (landmark 8, ya espejada como el video) mueve un
 * anillo lila con un pingüino; al quedarse sobre algo clicable se llena el anillo (~900 ms) y se
 * hace click. Pellizco = click inmediato (si la vista lo permite). Suavizado One Euro, zona
 * activa al centro del cuadro, histéresis de objetivo y enfriamiento tras cada click.
 *
 * Las experiencias que usan el índice para otra cosa pueden suspenderlo:
 *   import { handCursor } from '../../ui/handCursor';
 *   handCursor.suspend(true);   // al empezar a trazar
 *   handCursor.suspend(false);  // al terminar / en unmount
 */
import type { GestureEngine, TrackedHand } from '../core/engine';
import { OneEuroVec } from '../core/smoothing/oneEuro';
import { h } from './dom';
import { DwellTracker, mapZone } from './dwell';
import { penguin } from './penguin';

export const HAND_TARGETS = 'a[href], button:not([disabled]), [role="button"], [data-hand-target], summary, label[for]';
const MARGIN = 18;

/** Interruptor global para que las experiencias suspendan el cursor. */
class HandCursorControl {
  private suspended = false;
  suspend(on: boolean): void {
    this.suspended = on;
  }
  get isSuspended(): boolean {
    return this.suspended;
  }
}
export const handCursor = new HandCursorControl();

export interface HandCursorOptions {
  /** Elementos dentro de los que se puede apuntar. Por defecto, todo el documento. */
  scopes?: () => readonly Element[];
  /** Si es true, el anillo solo avanza con la mano apuntando (índice). Útil en experiencias. */
  requirePoint?: boolean;
  /** Pellizco = click inmediato. */
  pinchClick?: boolean;
  /** Con el cursor en el borde de arriba o de abajo, la página se desplaza. */
  edgeScroll?: boolean;
}

export function mountHandCursor(engine: GestureEngine, opts: HandCursorOptions = {}): () => void {
  const el = h('div', { class: 'hand-cursor', 'aria-hidden': 'true' }, h('span', { class: 'hand-cursor-ring' }), h('span', { class: 'hand-cursor-pg', html: penguin({ size: 26, variant: 'plain', bow: true }) }));
  document.body.append(el);
  const filter = new OneEuroVec(2, { minCutoff: 1.1, beta: 6, dCutoff: 1 });
  const dwell = new DwellTracker<Element>();
  let highlighted: Element | null = null;
  let hidden = true;

  const setHighlight = (t: Element | null) => {
    if (t === highlighted) return;
    highlighted?.classList.remove('is-hand-target');
    highlighted = t;
    highlighted?.classList.add('is-hand-target');
  };
  const hide = () => {
    if (!hidden) el.classList.remove('is-on');
    hidden = true;
    setHighlight(null);
    dwell.reset();
    filter.reset();
  };
  const inScope = (t: Element) => {
    if (!opts.scopes) return true;
    return opts.scopes().some((s) => s.contains(t));
  };

  const off = engine.bus.on('frame', (f) => {
    const hand = pickHand(f.hands);
    if (!hand || handCursor.isSuspended) return hide();
    const [nx, ny] = mapZone(hand.screen[8 * 3]!, hand.screen[8 * 3 + 1]!);
    const v = filter.filter([nx, ny], f.t);
    const x = v[0]! * window.innerWidth;
    const y = v[1]! * window.innerHeight;
    if (hidden) el.classList.add('is-on');
    hidden = false;
    el.style.transform = `translate(${x}px, ${y}px)`;
    if (opts.edgeScroll) {
      if (v[1]! > 0.92) window.scrollBy(0, 16);
      else if (v[1]! < 0.08 && window.scrollY > 0) window.scrollBy(0, -16);
    }

    let hit: Element | null = null;
    el.style.display = 'none';
    const under = document.elementFromPoint(x, y);
    el.style.display = '';
    const cand = under?.closest(HAND_TARGETS) ?? null;
    if (cand && inScope(cand)) hit = cand;
    let inside = false;
    if (highlighted && highlighted.isConnected) {
      const r = highlighted.getBoundingClientRect();
      inside = x >= r.left - MARGIN && x <= r.right + MARGIN && y >= r.top - MARGIN && y <= r.bottom + MARGIN;
    }
    const armed = !opts.requirePoint || hand.label === 'point';
    const res = dwell.update(f.t, hit, inside, (opts.pinchClick ?? true) && hand.label === 'pinch', armed && hand.label !== 'fist');
    setHighlight(res.target);
    el.style.setProperty('--p', String(res.progress));
    el.classList.toggle('is-loading', res.progress > 0);
    if (res.fire) {
      el.classList.remove('is-click');
      void el.offsetWidth;
      el.classList.add('is-click');
      if (res.fire instanceof HTMLElement) {
        res.fire.focus({ preventScroll: true });
        res.fire.click();
      }
    }
  });
  return () => {
    off();
    setHighlight(null);
    el.remove();
  };
}

/** La mano que apunta tiene prioridad; si no, la primera presente. */
function pickHand(hands: readonly TrackedHand[]): TrackedHand | null {
  let best: TrackedHand | null = null;
  for (const hand of hands) {
    if (!hand.present) continue;
    if (hand.label === 'point' || hand.label === 'pinch') return hand;
    best ??= hand;
  }
  return best;
}
