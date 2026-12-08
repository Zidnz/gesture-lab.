/**
 * Modo theremín: la altura de la mano que toca elige la nota (pentatónica cuantizada), la
 * apertura de esa mano es el volumen y la otra mano cambia el brillo (altura) y el eco (apertura).
 * Con mouse o dedo: arrastrar sobre la pantalla toca (altura = nota, horizontal = brillo).
 */
import type { TrackedHand } from '../../core/engine';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { palmCenter, token } from '../hold';
import type { ExperienceContext } from '../types';
import { clamp01, handOpenness, midiToFreq, N_NOTES, noteName, pickLeadHand, quantizeHeight, scaleMidi } from './scale';
import { audioSupported, Theremin } from './synth';

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  hue: number;
}

const MAX_MOTES = 160;

export class ThereminMode {
  private d = new Disposer();
  private synth: Theremin | null = null;
  private canvas!: HTMLCanvasElement;
  private c!: CanvasRenderingContext2D;
  private raf = 0;
  private note = -1;
  private level = 0;
  private tone = 0.6;
  private space = 0.35;
  /** Posición del que toca en px (mano o puntero), o null si nadie toca. */
  private player: { x: number; y: number } | null = null;
  private modPos: { x: number; y: number } | null = null;
  private pointer: { x: number; y: number } | null = null;
  private motes: Mote[] = [];
  private wave = new Uint8Array(1024);
  private reduced = false;
  private startCard!: HTMLElement;
  private noteEl!: HTMLElement;
  private lastT = 0;
  private emitAcc = 0;
  /** Colores del tema leídos de las variables CSS (lila y morado). */
  private colors: string[] = [];
  private textColor = '';
  private modColor = '';

  constructor(private readonly ctx: ExperienceContext) {}

  mount(host: HTMLElement): void {
    const { stage, engine } = this.ctx;
    this.reduced = prefersReducedMotion();
    this.colors = [token('--accent', stage.el), token('--accent-3', stage.el), token('--accent-2', stage.el)];
    this.textColor = token('--text', stage.el);
    this.modColor = token('--accent-3', stage.el);
    this.canvas = stage.createLayer('music-layer');
    this.c = this.canvas.getContext('2d')!;
    this.d.add(() => this.canvas.remove());

    const surface = h('div', { class: 'music-surface', 'aria-hidden': 'true' });
    const setPointer = (e: Event) => {
      const ev = e as PointerEvent;
      this.pointer = { x: ev.offsetX, y: ev.offsetY };
    };
    this.d.listen(surface, 'pointerdown', (e) => {
      surface.setPointerCapture((e as PointerEvent).pointerId);
      setPointer(e);
      void this.start();
    });
    this.d.listen(surface, 'pointermove', (e) => {
      if (this.pointer) setPointer(e);
    });
    const end = () => (this.pointer = null);
    this.d.listen(surface, 'pointerup', end);
    this.d.listen(surface, 'pointercancel', end);

    this.noteEl = h('div', { class: 'music-note', 'aria-live': 'off' });

    const supported = audioSupported();
    const startBtn = h('button', { class: 'btn btn-primary', type: 'button', html: `${icon('play', 18)}<span>Activar sonido</span>` });
    startBtn.addEventListener('click', () => void this.start());
    this.startCard = h(
      'div',
      { class: 'music-start glass' },
      h('h2', {}, supported ? 'Toca música con las manos' : 'Este navegador no reproduce audio'),
      h('p', {}, supported ? 'Sube o baja la mano para cambiar la nota y ábrela para subir el volumen. El sonido empieza cuando tocas el botón.' : 'Prueba en Chrome, Edge o Safari actualizados.'),
      supported ? startBtn : null,
    );
    host.append(surface, this.noteEl, this.startCard);
    this.d.add(() => {
      surface.remove();
      this.noteEl.remove();
      this.startCard.remove();
    });

    this.d.add(engine.bus.on('frame', (f) => this.onHands(f.hands, f.aspect)));
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = this.lastT ? Math.min(0.05, (now - this.lastT) / 1000) : 0;
      this.lastT = now;
      this.tick(dt);
    };
    this.raf = requestAnimationFrame(loop);
    this.d.add(() => cancelAnimationFrame(this.raf));
    this.d.add(() => {
      this.synth?.close();
      this.synth = null;
    });
  }

  unmount(): void {
    this.d.dispose();
    this.motes = [];
  }

  private async start(): Promise<void> {
    if (!audioSupported()) return;
    try {
      if (!this.synth) this.synth = new Theremin();
      await this.synth.resume();
      this.startCard.classList.add('is-hidden');
    } catch (err) {
      console.error(err);
      this.startCard.querySelector('p')!.textContent = 'No se pudo iniciar el audio. Toca el botón otra vez.';
    }
  }

  private onHands(hands: readonly TrackedHand[], aspect: number): void {
    const { stage } = this.ctx;
    const samples = hands.map((hand) => {
      const [x, y] = palmCenter(hand);
      return { hand, x, y };
    });
    const { lead, mod } = pickLeadHand(samples);
    if (lead) {
      this.note = quantizeHeight(lead.y, this.note);
      this.level = handOpenness(lead.hand.screen, aspect);
      const [px, py] = stage.toPx(lead.x, lead.y);
      this.player = { x: px, y: py };
    } else if (!this.pointer) {
      this.player = null;
      this.level = 0;
    }
    if (mod) {
      this.tone = clamp01((0.9 - mod.y) / 0.8);
      this.space = handOpenness(mod.hand.screen, aspect);
      const [mx, my] = stage.toPx(mod.x, mod.y);
      this.modPos = { x: mx, y: my };
    } else {
      this.modPos = null;
    }
  }

  private tick(dt: number): void {
    const { stage } = this.ctx;
    // El puntero manda si no hay manos.
    if (this.pointer && !this.ctx.engine.last?.hands.length) {
      const cover = stage.cover;
      const ny = (this.pointer.y - cover.oy) / cover.dh;
      this.note = quantizeHeight(ny, this.note);
      this.level = 0.85;
      this.tone = clamp01(this.pointer.x / Math.max(1, stage.width));
      this.player = { ...this.pointer };
    } else if (!this.pointer && !this.ctx.engine.last?.hands.length) {
      this.player = null;
      this.level = 0;
    }

    const sounding = this.player !== null && this.note >= 0;
    const midi = this.note >= 0 ? scaleMidi(this.note) : 60;
    if (this.synth) {
      this.synth.setLevel(sounding ? this.level : 0);
      if (this.note >= 0) this.synth.setFrequency(midiToFreq(midi));
      this.synth.setTone(this.tone);
      this.synth.setSpace(this.space);
    }

    this.noteEl.textContent = sounding ? noteName(midi) : '';
    this.noteEl.classList.toggle('is-on', sounding);
    if (this.player && sounding) {
      this.noteEl.style.transform = `translate(${Math.round(this.player.x + 70)}px, ${Math.round(this.player.y - 30)}px)`;
    }

    this.render(dt, sounding);
  }

  private render(dt: number, sounding: boolean): void {
    const c = this.c;
    const { stage } = this.ctx;
    const { dpr, width: W, height: H } = stage;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Guías de las notas: una línea por nota, la activa encendida.
    const cover = stage.cover;
    c.font = '12px "JetBrains Mono", monospace';
    c.textAlign = 'right';
    for (let i = 0; i < N_NOTES; i++) {
      const ny = 0.92 - ((i + 0.5) / N_NOTES) * 0.84;
      const y = cover.oy + ny * cover.dh;
      const on = sounding && i === this.note;
      c.globalAlpha = on ? 0.75 : 0.1;
      c.strokeStyle = on ? this.colors[0]! : this.textColor;
      c.lineWidth = on ? 2 : 1;
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(W, y);
      c.stroke();
      c.globalAlpha = on ? 1 : 0.4;
      c.fillStyle = on ? this.colors[0]! : this.textColor;
      c.fillText(noteName(scaleMidi(i)), W - 12, y - 4);
    }
    c.globalAlpha = 1;

    // Onda del analizador, centrada en la altura de la nota.
    const hue = Math.max(0, this.note) % this.colors.length;
    const noteColor = this.colors[hue]!;
    const cy = this.player?.y ?? H / 2;
    if (this.synth?.running) {
      if (this.wave.length !== this.synth.analyser.fftSize) this.wave = new Uint8Array(this.synth.analyser.fftSize);
      this.synth.analyser.getByteTimeDomainData(this.wave);
      c.save();
      c.lineWidth = 3;
      c.strokeStyle = noteColor;
      if (!this.reduced) {
        c.shadowColor = noteColor;
        c.shadowBlur = 14;
      }
      c.beginPath();
      const n = this.wave.length;
      for (let i = 0; i < n; i += 2) {
        const x = (i / (n - 1)) * W;
        const y = cy + ((this.wave[i]! - 128) / 128) * H * 0.22;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
      c.restore();
    }

    // Partículas que nacen de la mano y suben con la nota.
    if (sounding && this.player) {
      const rate = (this.reduced ? 8 : 50) * (0.3 + this.level);
      this.emitAcc += rate * dt;
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1;
        this.emit(this.player.x, this.player.y, hue);
      }
    }
    if (this.motes.length) {
      c.globalCompositeOperation = 'lighter';
      for (const m of this.motes) {
        if (m.life <= 0) continue;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.vy -= 30 * dt;
        m.life -= dt * 0.8;
        if (m.life <= 0) continue;
        c.globalAlpha = m.life;
        c.fillStyle = this.colors[m.hue % this.colors.length]!;
        c.beginPath();
        c.arc(m.x, m.y, 1.5 + m.life * 3, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }

    // Anillo en la mano que toca (tamaño = volumen) y punto en la que modula.
    if (this.player && sounding) {
      c.strokeStyle = noteColor;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(this.player.x, this.player.y, 18 + this.level * 34, 0, Math.PI * 2);
      c.stroke();
    }
    if (this.modPos) {
      c.strokeStyle = this.modColor;
      c.lineWidth = 2;
      c.setLineDash([4, 6]);
      c.beginPath();
      c.arc(this.modPos.x, this.modPos.y, 16 + this.space * 30, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = this.modColor;
      c.font = '12px Inter, sans-serif';
      c.textAlign = 'center';
      c.fillText(`brillo ${Math.round(this.tone * 100)}  eco ${Math.round(this.space * 100)}`, this.modPos.x, this.modPos.y + 64);
    }
  }

  private emit(x: number, y: number, hue: number): void {
    let m = this.motes.find((p) => p.life <= 0);
    if (!m) {
      if (this.motes.length >= MAX_MOTES) return;
      m = { x: 0, y: 0, vx: 0, vy: 0, life: 0, hue };
      this.motes.push(m);
    }
    const a = Math.random() * Math.PI * 2;
    const v = 20 + Math.random() * 60;
    m.x = x + Math.cos(a) * 10;
    m.y = y + Math.sin(a) * 10;
    m.vx = Math.cos(a) * v;
    m.vy = Math.sin(a) * v - 40;
    m.life = 0.7 + Math.random() * 0.4;
    m.hue = Math.random() < 0.6 ? hue : Math.floor(Math.random() * this.colors.length);
  }
}
