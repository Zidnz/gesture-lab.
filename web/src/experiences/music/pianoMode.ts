/**
 * Modo piano en el aire: teclas en pantalla (abajo), cada punta de dedo que baja sobre una
 * tecla la toca, con fuerza según la velocidad. Las teclas se iluminan y un pingüino salta
 * sobre la que suena. También se puede tocar con el mouse o el dedo.
 */
import type { TrackedHand } from '../../core/engine';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { penguin, type PenguinVariant } from '../../ui/penguin';
import type { ExperienceContext } from '../types';
import { buildKeys, KEYBOARD, PressDetector, type PianoKey, type Tip } from './piano';
import { audioSupported, PianoSynth } from './pianoSynth';
import { noteName } from './scale';

const TIPS = [4, 8, 12, 16, 20];
const JUMPERS: PenguinVariant[] = ['plain', 'heart', 'celebrate', 'tulip', 'headphones'];
const MAX_JUMPERS = 8;

export class PianoMode {
  private d = new Disposer();
  private keys: PianoKey[] = buildKeys();
  private detector = new PressDetector(this.keys);
  private synth: PianoSynth | null = null;
  private keyEls: HTMLElement[] = [];
  private board!: HTMLElement;
  private startCard!: HTMLElement;
  private noteEl!: HTMLElement;
  private jumpers = 0;
  private jumpCount = 0;
  private reduced = false;
  private timers = new Set<number>();

  constructor(private readonly ctx: ExperienceContext) {}

  mount(host: HTMLElement): void {
    this.reduced = prefersReducedMotion();
    const span = (k: PianoKey) => `left:${k.x0 * 100}%;width:${(k.x1 - k.x0) * 100}%;top:${k.y0 * 100}%;height:${(k.y1 - k.y0) * 100}%`;
    this.board = h('div', { class: 'piano', role: 'group', 'aria-label': 'Piano' });
    this.board.style.cssText = `--kb-top:${KEYBOARD.y0 * 100}%`;
    this.keys.forEach((k, i) => {
      const el = h('div', { class: `piano-key ${k.black ? 'is-black' : 'is-white'}`, style: span(k), 'aria-label': noteName(k.midi) }, k.black ? null : h('span', { class: 'piano-key-name' }, noteName(k.midi).replace(/\d/, '')));
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        void this.ensureAudio();
        this.strike(i, 0.7);
      });
      this.keyEls.push(el);
      this.board.append(el);
    });
    this.noteEl = h('div', { class: 'piano-note', 'aria-live': 'polite' });

    const startBtn = h('button', { class: 'btn btn-primary', type: 'button', html: `${icon('play', 18)}<span>Activar sonido</span>` });
    startBtn.addEventListener('click', () => void this.ensureAudio());
    this.startCard = h(
      'div',
      { class: 'music-start glass' },
      h('span', { html: penguin({ size: 72, variant: 'headphones', bow: true }) }),
      h('h2', {}, 'Piano en el aire'),
      h('p', {}, audioSupported() ? 'Baja las puntas de los dedos sobre las teclas, como si tocaras un piano. Más rápido, más fuerte.' : 'Este navegador no permite sonido.'),
      startBtn,
    );
    host.append(this.board, this.noteEl, this.startCard);
    // La leyenda de gestos taparía las primeras teclas: se cierra (el botón "Gestos" la vuelve a abrir).
    const legend = document.getElementById('legend');
    if (legend && !legend.classList.contains('is-hidden')) {
      legend.classList.add('is-hidden');
      document.querySelector('[aria-controls="legend"]')?.setAttribute('aria-expanded', 'false');
    }
    this.d.add(() => {
      this.board.remove();
      this.noteEl.remove();
      this.startCard.remove();
      for (const t of this.timers) window.clearTimeout(t);
      this.synth?.close();
      this.synth = null;
    });
    this.d.add(this.ctx.engine.bus.on('frame', (f) => this.onHands(f.hands, f.t)));
  }

  unmount(): void {
    this.d.dispose();
    this.detector.reset();
  }

  private async ensureAudio(): Promise<void> {
    if (!audioSupported()) return;
    try {
      this.synth ??= new PianoSynth();
      await this.synth.resume();
      this.startCard.classList.add('is-hidden');
    } catch (err) {
      console.warn(err);
    }
  }

  private onHands(hands: readonly TrackedHand[], t: number): void {
    const tips: Tip[] = [];
    for (const hand of hands) {
      if (!hand.present) continue;
      TIPS.forEach((lm, j) => tips.push({ id: hand.slot * 5 + j, x: hand.screen[lm * 3]!, y: hand.screen[lm * 3 + 1]! }));
    }
    for (const s of this.detector.update(tips, t)) this.strike(s.key, s.velocity);
  }

  private later(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  private strike(i: number, velocity: number): void {
    const k = this.keys[i];
    const el = this.keyEls[i];
    if (!k || !el) return;
    this.synth?.play(k.midi, velocity);
    el.classList.remove('is-on');
    void el.offsetWidth;
    el.classList.add('is-on');
    this.later(() => el.classList.remove('is-on'), 260);
    this.noteEl.textContent = noteName(k.midi);
    if (this.reduced || this.jumpers >= MAX_JUMPERS) return;
    const variant = JUMPERS[this.jumpCount++ % JUMPERS.length]!;
    const size = k.black ? 30 : 40;
    const pg = h('div', { class: 'piano-jumper', 'aria-hidden': 'true', html: penguin({ size, variant }) });
    pg.style.left = `${((k.x0 + k.x1) / 2) * 100}%`;
    pg.style.top = `${k.y0 * 100}%`;
    pg.style.setProperty('--s', String(0.7 + velocity * 0.6));
    this.board.append(pg);
    this.jumpers++;
    this.later(() => {
      pg.remove();
      this.jumpers--;
    }, 750);
  }
}
