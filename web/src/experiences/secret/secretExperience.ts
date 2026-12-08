/**
 * Mensaje secreto: una secuencia de gestos configurable desbloquea una carta que se
 * abre con un sobre lila y aparece párrafo por párrafo. Muestra el avance y avisa cuando hay un error.
 */
import { SequenceDetector } from '../../core/sequence';
import { GESTURE_NAMES } from '../../core/types';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { handIcon, icon } from '../../ui/icons';
import { penguin } from '../../ui/penguin';
import { pickPhrase } from '../../personal/phrases';
import { tulip, TULIP_COLORS } from '../../ui/tulip';
import { PhraseBanner } from '../fx/phrase';
import type { Experience, ExperienceContext } from '../types';
import './secret.css';

export class SecretExperience implements Experience {
  readonly id = 'secreto';
  readonly title = 'Mensaje secreto';
  readonly legend = [
    { gesture: 'peace' as const, text: 'La carta se abre con una secuencia de gestos. Sostén cada gesto hasta que se llene su círculo.' },
    { gesture: 'open_palm' as const, text: 'Si te equivocas, vuelve a empezar desde el primer gesto.' },
  ];

  private d = new Disposer();
  private typing = 0;

  mount(ctx: ExperienceContext): void {
    const { engine, hud, personal } = ctx;
    const steps = personal.secretSequence;
    const detector = new SequenceDetector({ id: 'secret', steps, maxStepGapMs: 6000, minHoldMs: 500, strict: true });

    const dots = steps.map((_, i) => h('li', { class: 'seq-dot', 'aria-label': `Paso ${i + 1}` }, h('span', { class: 'seq-ring', style: '--p:0' }), h('span', { class: 'seq-num' }, String(i + 1))));
    const dotList = h('ol', { class: 'seq-dots' }, ...dots);
    const message = h('p', { class: 'seq-msg', role: 'status', 'aria-live': 'polite' }, 'Haz la secuencia secreta para abrir la carta');
    const hintBox = h('div', { class: 'seq-hint', hidden: true });
    const hintBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-expanded': 'false' }, 'Pista');
    hintBtn.addEventListener('click', () => {
      const open = hintBox.hidden;
      hintBox.hidden = !open;
      hintBtn.setAttribute('aria-expanded', String(open));
      if (open && !hintBox.childElementCount) {
        if (personal.secretHint) hintBox.append(h('p', {}, personal.secretHint));
        hintBox.append(h('div', { class: 'seq-hint-hands' }, ...steps.map((s, i) => h('span', { class: 'seq-hint-step' }, h('span', { html: handIcon(s, 44, GESTURE_NAMES[s]) }), h('span', { class: 'small' }, `${i + 1}. ${GESTURE_NAMES[s]}`)))));
      }
    });
    // Pingüino pequeño que salta sobre el candado con cada paso logrado.
    const pengu = h('span', { class: 'seq-penguin', 'aria-hidden': 'true', html: penguin({ size: 46, bow: true }) });
    const hop = (cls: 'is-hop' | 'is-party') => {
      pengu.classList.remove('is-hop', 'is-party');
      void pengu.offsetWidth;
      pengu.classList.add(cls);
    };
    const panel = h('section', { class: 'seq-panel glass', 'aria-label': 'Candado de gestos' }, pengu, h('span', { class: 'seq-lock', html: icon('lock', 26) }), dotList, message, h('div', { class: 'row seq-actions' }, hintBtn), hintBox);
    // Una frase al completar cada paso.
    const banner = new PhraseBanner('seq-phrase');
    let lastPhrase: string | undefined;
    hud.append(panel, banner.el);
    this.d.add(() => {
      panel.remove();
      banner.el.remove();
    });

    const setRing = (i: number, p: number) => dots[i]?.querySelector<HTMLElement>('.seq-ring')?.style.setProperty('--p', p.toFixed(3));
    const resetDots = () =>
      dots.forEach((dd, i) => {
        dd.classList.remove('is-done', 'is-error');
        setRing(i, 0);
      });
    let unlocked = false;
    let lastProgressStep = 0;

    this.d.add(
      engine.bus.on('frame', (f) => {
        if (unlocked) return;
        const label = f.hands[0]?.label ?? 'none';
        for (const ev of detector.update(label, f.t)) {
          if (ev.type === 'holding') {
            setRing(ev.step, ev.fraction);
          } else if (ev.type === 'progress') {
            dots.forEach((dd, i) => dd.classList.toggle('is-done', i < ev.step));
            lastProgressStep = ev.step;
            if (ev.step < steps.length) {
              message.textContent = ev.step === 1 ? 'Bien, sigue' : 'Vas muy bien';
              hop('is-hop');
              lastPhrase = pickPhrase(personal.phrases ?? [], lastPhrase);
              banner.show(lastPhrase);
            }
          } else if (ev.type === 'mismatch') {
            banner.hide();
            panel.classList.remove('is-shaking');
            void panel.offsetWidth;
            panel.classList.add('is-shaking');
            dots.forEach((dd) => dd.classList.add('is-error'));
            message.textContent = `Ese no era (${GESTURE_NAMES[ev.got].toLowerCase()}). Empieza otra vez desde el primero.`;
            window.setTimeout(resetDots, 900);
            lastProgressStep = 0;
          } else if (ev.type === 'timeout') {
            resetDots();
            if (lastProgressStep > 0) message.textContent = 'Se acabó el tiempo entre gestos. Empieza otra vez.';
            lastProgressStep = 0;
          } else if (ev.type === 'complete') {
            unlocked = true;
            banner.hide();
            message.textContent = 'Abierto';
            hop('is-party');
            panel.classList.add('is-open');
            window.setTimeout(() => this.showLetter(ctx), prefersReducedMotion() ? 0 : 500);
          }
        }
        // El anillo del paso en curso se vacía si se suelta el gesto antes de tiempo.
        const cur = detector.step;
        if (label !== steps[cur]) setRing(cur, 0);
      }),
    );
  }

  unmount(): void {
    window.clearTimeout(this.typing);
    this.d.dispose();
  }

  private showLetter(ctx: ExperienceContext): void {
    const { personal, hud } = ctx;
    const letter = personal.letter;
    const reduced = prefersReducedMotion();
    // Párrafos separados por línea en blanco; el primero, si es corto, es el saludo manuscrito.
    const paras = letter.body
      .split(/\n\s*\n/)
      .map((t) => t.trim())
      .filter(Boolean);
    const greeting = paras.length > 1 && paras[0]!.length <= 40 ? paras.shift()! : null;
    const body = h(
      'div',
      { class: 'letter-body' },
      ...paras.map((t, i) => {
        const p = h('p', { class: 'letter-p', style: `--i:${i}` });
        // "13 meses" (y cualquier "N meses") se destaca; el texto no se modifica.
        for (const part of t.split(/(\d+\s+meses)/i)) {
          if (!part) continue;
          p.append(/^\d+\s+meses$/i.test(part) ? h('mark', { class: 'letter-hl' }, part) : document.createTextNode(part));
        }
        return p;
      }),
    );
    const again = h('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, 'Leer de nuevo');
    const sign = letter.signature || personal.fromName;
    const tulipBorder = (side: 'l' | 'r') =>
      h(
        'div',
        { class: `letter-tulips letter-tulips-${side}`, 'aria-hidden': 'true' },
        ...[0, 1, 2].map((k) => {
          const [c1, c2] = TULIP_COLORS[(k + (side === 'l' ? 0 : 2)) % TULIP_COLORS.length]!;
          return h('span', { html: tulip({ size: 70 + k * 16, petal: c1, light: c2, stem: 0.8 + k * 0.15 }) });
        }),
      );
    const paper = h(
      'div',
      { class: 'letter-paper' },
      h('h2', { id: 'letter-title', class: 'letter-title' }, letter.title || 'Para ti'),
      greeting ? h('p', { class: 'letter-greeting' }, greeting) : null,
      body,
      sign ? h('p', { class: 'letter-sign' }, sign) : null,
      h('div', { class: 'row letter-actions' }, again, h('a', { class: 'btn btn-primary btn-sm', href: '#/' }, 'Volver al inicio')),
    );
    const scroller = h('div', { class: 'letter-scroll', tabindex: '-1' }, paper);
    const card = h('article', { class: 'letter', 'aria-labelledby': 'letter-title' }, h('span', { class: 'letter-shine', 'aria-hidden': 'true' }), scroller, tulipBorder('l'), tulipBorder('r'));
    // Sobre lila con sello de lacre en forma de corazón que se parte en dos al abrirse.
    const envelope = h(
      'div',
      { class: 'envelope', 'aria-hidden': 'true' },
      h('div', { class: 'envelope-back' }),
      h('div', { class: 'envelope-peek' }),
      h('div', { class: 'envelope-front' }),
      h('div', { class: 'envelope-flap' }),
      h('div', { class: 'envelope-seal' }, h('span', { class: 'seal-half seal-l', html: icon('heart', 44) }), h('span', { class: 'seal-half seal-r', html: icon('heart', 44) })),
    );
    const hearts = h('div', { class: 'float-hearts', 'aria-hidden': 'true' }, ...Array.from({ length: 14 }, (_, i) => h('span', { style: `--x:${(i * 37) % 100}%;--d:${(i % 5) * 0.35}s;--s:${0.6 + (i % 4) * 0.25}`, html: icon('heart', 22) })));
    // Lluvia de pétalos lila y corazones pequeños (solo CSS, 22 elementos).
    const petals = h(
      'div',
      { class: 'petal-rain', 'aria-hidden': 'true' },
      ...Array.from({ length: 22 }, (_, i) =>
        h('span', {
          class: i % 3 === 0 ? 'petal-heart' : 'petal',
          style: `--x:${(i * 47 + 7) % 100}%;--d:${((i * 0.37) % 4).toFixed(2)}s;--t:${(7 + (i % 4) * 1.4).toFixed(1)}s;--w:${10 + (i % 3) * 5}px;--sx:${(i % 2 ? 1 : -1) * (20 + (i % 5) * 12)}px`,
          html: i % 3 === 0 ? icon('heart', 18) : '',
        }),
      ),
    );
    const overlay = h('div', { class: 'letter-overlay' }, petals, hearts, envelope, card);
    hud.append(overlay);
    hud.parentElement?.querySelector('.legend')?.classList.add('is-hidden');
    this.d.add(() => overlay.remove());
    requestAnimationFrame(() => overlay.classList.add('is-in'));
    this.typing = window.setTimeout(() => scroller.focus({ preventScroll: true }), reduced ? 0 : 2200);

    again.addEventListener('click', () => {
      scroller.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      // Reinicia la aparición por párrafos.
      card.classList.remove('is-replay');
      void card.offsetWidth;
      card.classList.add('is-replay');
    });
  }
}
