/**
 * Lluvia de frases: caen pétalos, corazones y cápsulas de luz con frases.
 * La mano abierta es una canasta; al cerrar el puño se abren las cápsulas atrapadas y la frase
 * se lee en grande. Señalar revienta una cápsula; la señal de paz cambia el clima.
 */
import { pt, type TrackedHand } from '../../core/engine';
import { pickPhrase } from '../../personal/phrases';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { toast } from '../../ui/toast';
import { palmCenter, token } from '../hold';
import type { Experience, ExperienceContext } from '../types';
import { RAIN_META } from './meta';
import { basketWidth, RainWorld, WEATHER_NAMES, type Basket, type Drop } from './rainWorld';
import { capsuleSprite, heartSprite, petalSprite, type RainPalette, type Sprite } from './sprites';
import './rain.css';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const MAX_SPARKS = 120;
/** Tiempo que la canasta sigue "viva" tras dejar la mano abierta (para cerrar el puño). */
const BASKET_GRACE_MS = 900;
const REVEAL_MS = 5200;

export class RainExperience implements Experience {
  readonly id = RAIN_META.id;
  readonly title = RAIN_META.title;
  readonly legend = RAIN_META.legend;

  private d = new Disposer();
  private ctx!: ExperienceContext;
  private canvas!: HTMLCanvasElement;
  private c!: CanvasRenderingContext2D;
  private world!: RainWorld;
  private raf = 0;
  private lastT = 0;
  private reduced = false;
  private sprites!: { petals: Sprite[]; hearts: Sprite[]; capsule: Sprite };
  private sparks: Spark[] = [];
  private lastPhrase = '';
  private pal!: RainPalette;

  /** Canasta de la mano: slot que la sostiene y última vez que estuvo abierta. */
  private basketSlot = -1;
  private basketSeen = 0;
  private basket: Basket = { x: 0, y: 0, width: 0 };
  private basketOn = false;
  private mouseBasket: Basket | null = null;

  private caughtTotal = 0;
  private collection: string[] = [];
  private revealQueue: string[] = [];
  private revealTimer = 0;
  private revealing = false;

  private counterEl!: HTMLElement;
  private weatherEl!: HTMLElement;
  private basketEl!: HTMLElement;
  private revealEl!: HTMLElement;
  private revealText!: HTMLElement;
  private collectionBtn!: HTMLButtonElement;
  private collectionPanel!: HTMLElement;
  private collectionList!: HTMLElement;

  mount(ctx: ExperienceContext): void {
    this.ctx = ctx;
    const { stage, engine, personal, hud } = ctx;
    this.reduced = prefersReducedMotion();
    const phrases = personal.phrases ?? [];
    this.world = new RainWorld(
      { reduced: this.reduced, ambientRate: this.reduced ? 3 : 7, capacity: this.reduced ? 32 : 64 },
      () => (this.lastPhrase = pickPhrase(phrases, this.lastPhrase)),
    );
    // Colores del tema (lila y morado): se leen de las variables CSS para seguir al sistema de diseño.
    const pal: RainPalette = { accent: token('--accent', stage.el), accent2: token('--accent-2', stage.el), accent3: token('--accent-3', stage.el), text: token('--text', stage.el) };
    this.pal = pal;
    const tones = [pal.accent, pal.accent3, pal.accent2, pal.text];
    this.sprites = { petals: tones.map(petalSprite), hearts: tones.map(heartSprite), capsule: capsuleSprite(pal) };

    this.canvas = stage.createLayer('rain-layer');
    this.c = this.canvas.getContext('2d')!;
    this.world.resize(stage.width, stage.height);
    this.d.add(() => this.canvas.remove());
    this.d.add(stage.onResize(() => this.world.resize(stage.width, stage.height)));

    this.buildHud(hud);

    this.d.add(engine.bus.on('gesture', (e) => this.onGesture(e.hand, e.label, e.prev)));
    this.d.add(engine.bus.on('frame', (f) => this.onFrame(f.hands, f.t)));

    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = this.lastT ? (now - this.lastT) / 1000 : 0;
      this.lastT = now;
      this.tick(dt, now);
    };
    this.raf = requestAnimationFrame(loop);
    this.d.add(() => cancelAnimationFrame(this.raf));
    this.d.add(() => window.clearTimeout(this.revealTimer));
  }

  unmount(): void {
    this.d.dispose();
    this.world?.clear();
    this.sparks = [];
    this.revealQueue = [];
  }

  // ---------- Interfaz ----------

  private buildHud(hud: HTMLElement): void {
    const surface = h('div', { class: 'rain-surface', 'aria-hidden': 'true' });
    this.d.listen(surface, 'pointermove', (e) => {
      const ev = e as PointerEvent;
      this.mouseBasket = { x: ev.offsetX, y: ev.offsetY, width: 150 };
    });
    this.d.listen(surface, 'pointerleave', () => (this.mouseBasket = null));
    this.d.listen(surface, 'pointerdown', (e) => {
      const ev = e as PointerEvent;
      const hit = this.world.hitCapsule(ev.offsetX, ev.offsetY, 20);
      if (hit) this.burst(hit);
      else if (ev.pointerType !== 'mouse') this.mouseBasket = { x: ev.offsetX, y: ev.offsetY, width: 150 };
    });

    this.counterEl = h('strong', { class: 'rain-count' }, '0');
    this.weatherEl = h('span', { class: 'rain-weather' }, WEATHER_NAMES[this.world.weather]);
    const status = h(
      'div',
      { class: 'rain-status glass', role: 'status', 'aria-live': 'polite' },
      h('span', { class: 'rain-status-row' }, this.counterEl, h('span', {}, ' frases atrapadas')),
      this.weatherEl,
    );
    this.basketEl = h('span', { class: 'rain-basket-note' }, '');

    const openBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: `${icon('sparkle', 16)}<span>Abrir canasta</span>` });
    openBtn.addEventListener('click', () => this.openBasket(this.mouseBasket ?? this.basket));
    const weatherBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: `${icon('play', 16)}<span>Cambiar clima</span>` });
    weatherBtn.addEventListener('click', () => this.changeWeather());
    this.collectionBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'rain-collection', html: `${icon('heart', 16)}<span>Colección (0)</span>` });
    this.collectionBtn.addEventListener('click', () => this.toggleCollection());
    const actions = h('div', { class: 'rain-actions' }, openBtn, weatherBtn, this.collectionBtn);

    this.collectionList = h('ol', { class: 'rain-collection-list' });
    const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cerrar colección', html: icon('close', 18) });
    closeBtn.addEventListener('click', () => this.toggleCollection(false));
    this.collectionPanel = h(
      'aside',
      { class: 'rain-collection glass is-hidden', id: 'rain-collection', 'aria-label': 'Frases leídas' },
      h('div', { class: 'rain-collection-head' }, h('h2', {}, 'Colección'), closeBtn),
      h('p', { class: 'rain-collection-empty' }, 'Todavía no hay frases. Atrapa una cápsula de luz y cierra el puño.'),
      this.collectionList,
    );

    this.revealText = h('p', { class: 'rain-reveal-text' });
    this.revealEl = h('div', { class: 'rain-reveal', 'aria-live': 'assertive', role: 'status' }, h('div', { class: 'rain-reveal-card' }, this.revealText));
    this.d.listen(this.revealEl, 'click', () => this.nextReveal());

    const hint = h('p', { class: 'rain-hint glass' }, 'Abre la mano bajo las cápsulas de luz para atraparlas');
    window.setTimeout(() => hint.classList.add('is-hidden'), 7000);

    hud.prepend(surface);
    hud.append(status, this.basketEl, actions, this.collectionPanel, this.revealEl, hint);
    this.d.add(() => {
      for (const el of [surface, status, this.basketEl, actions, this.collectionPanel, this.revealEl, hint]) el.remove();
    });
  }

  private toggleCollection(force?: boolean): void {
    const open = force ?? this.collectionPanel.classList.contains('is-hidden');
    this.collectionPanel.classList.toggle('is-hidden', !open);
    this.collectionBtn.setAttribute('aria-expanded', String(open));
  }

  private updateCounters(): void {
    this.counterEl.textContent = String(this.caughtTotal);
    this.collectionBtn.querySelector('span')!.textContent = `Colección (${this.collection.length})`;
    const inBasket = this.world.caughtCapsules().length;
    this.basketEl.textContent = inBasket > 0 ? `${inBasket} en la canasta: cierra el puño para abrir` : '';
    this.basketEl.classList.toggle('is-on', inBasket > 0);
  }

  // ---------- Gestos ----------

  private onGesture(hand: TrackedHand, label: string, prev: string): void {
    if (label === 'peace' && prev !== 'peace') this.changeWeather();
    if (label === 'fist' && prev !== 'fist') {
      // Solo abre si el puño es de la mano que sostenía la canasta (o de cualquiera si no hay).
      if (this.basketSlot === -1 || this.basketSlot === hand.slot) this.openBasket(this.basket);
    }
  }

  private onFrame(hands: readonly TrackedHand[], t: number): void {
    const { stage } = this.ctx;
    const open = hands.find((hh) => hh.label === 'open_palm');
    if (open) {
      const [cx, cy] = stage.toPx(...palmCenter(open));
      const [ax, ay] = stage.toPx(...pt(open, 5));
      const [bx, by] = stage.toPx(...pt(open, 17));
      this.basket.x = cx;
      this.basket.y = cy;
      this.basket.width = basketWidth(Math.hypot(ax - bx, ay - by));
      this.basketSlot = open.slot;
      this.basketSeen = t;
      this.basketOn = true;
    } else if (this.basketSlot !== -1) {
      const holder = hands.find((hh) => hh.slot === this.basketSlot);
      if (holder && t - this.basketSeen < BASKET_GRACE_MS) {
        // La canasta sigue a la mano unos instantes mientras cierra el puño.
        const [cx, cy] = stage.toPx(...palmCenter(holder));
        this.basket.x = cx;
        this.basket.y = cy;
        this.basketOn = true;
      } else {
        this.basketOn = false;
        this.basketSlot = -1;
      }
    } else {
      this.basketOn = false;
    }

    // Señalar: la punta del índice revienta cápsulas.
    for (const hand of hands) {
      if (hand.label !== 'point') continue;
      const [x, y] = stage.toPx(...pt(hand, 8));
      const hit = this.world.hitCapsule(x, y, 18);
      if (hit) this.burst(hit);
    }
  }

  private activeBasket(): Basket | null {
    if (this.basketOn) return this.basket;
    return this.mouseBasket;
  }

  private changeWeather(): void {
    const w = this.world.nextWeather();
    this.weatherEl.textContent = WEATHER_NAMES[w];
    toast(`Clima: ${WEATHER_NAMES[w]}`, 'info', 1400);
  }

  private openBasket(at: Basket): void {
    const phrases = this.world.openBasket();
    if (phrases.length === 0) {
      this.updateCounters();
      return;
    }
    this.spray(at.x, at.y - 20, 34, this.pal.accent2);
    for (const p of phrases) this.read(p);
    this.updateCounters();
  }

  private burst(d: Drop): void {
    const phrase = d.phrase;
    this.spray(d.x, d.y, 40, this.pal.accent);
    this.world.release(d);
    this.caughtTotal++;
    this.read(phrase);
    this.updateCounters();
  }

  private read(phrase: string): void {
    if (!this.collection.includes(phrase)) {
      this.collection.push(phrase);
      const li = h('li', {}, phrase);
      this.collectionList.append(li);
      this.collectionPanel.classList.add('has-items');
    }
    this.revealQueue.push(phrase);
    if (!this.revealing) this.nextReveal();
  }

  private nextReveal(): void {
    window.clearTimeout(this.revealTimer);
    const next = this.revealQueue.shift();
    if (!next) {
      this.revealing = false;
      this.revealEl.classList.remove('is-on');
      return;
    }
    this.revealing = true;
    this.revealText.textContent = next;
    // Reinicia la animación de entrada.
    this.revealEl.classList.remove('is-on');
    void this.revealEl.offsetWidth;
    this.revealEl.classList.add('is-on');
    this.revealTimer = window.setTimeout(() => this.nextReveal(), REVEAL_MS);
  }

  private spray(x: number, y: number, n: number, color: string): void {
    if (this.reduced) n = Math.min(n, 10);
    for (let i = 0; i < n; i++) {
      // Reutiliza chispas muertas antes de crear nuevas.
      let s = this.sparks.find((p) => p.life <= 0);
      if (!s) {
        if (this.sparks.length >= MAX_SPARKS) break;
        s = { x: 0, y: 0, vx: 0, vy: 0, life: 0, color };
        this.sparks.push(s);
      }
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 220;
      s.x = x;
      s.y = y;
      s.vx = Math.cos(a) * v;
      s.vy = Math.sin(a) * v - 60;
      s.life = 0.6 + Math.random() * 0.5;
      s.color = Math.random() < 0.5 ? color : this.pal.text;
    }
  }

  // ---------- Bucle ----------

  private tick(dt: number, now: number): void {
    const t = now / 1000;
    const basket = this.activeBasket();
    this.world.step(dt, t, basket);
    if (basket) {
      const got = this.world.catchInto(basket);
      if (got.length > 0) {
        this.caughtTotal += got.length;
        this.updateCounters();
      }
    }
    this.render(basket, t, dt);
  }

  private render(basket: Basket | null, t: number, dt: number): void {
    const c = this.c;
    const { dpr } = this.ctx.stage;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (basket) this.drawBasket(basket, t);

    for (const d of this.world.drops) {
      if (!d.active) continue;
      if (d.kind === 'star') {
        const len = 70;
        const sp = Math.hypot(d.vx, d.vy) || 1;
        const tx = d.x - (d.vx / sp) * len;
        const ty = d.y - (d.vy / sp) * len;
        const g = c.createLinearGradient(tx, ty, d.x, d.y);
        g.addColorStop(0, 'transparent');
        g.addColorStop(1, this.pal.text);
        c.strokeStyle = g;
        c.lineWidth = d.size * 0.6;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(tx, ty);
        c.lineTo(d.x, d.y);
        c.stroke();
        c.fillStyle = this.pal.text;
        c.beginPath();
        c.arc(d.x, d.y, d.size * 0.5, 0, Math.PI * 2);
        c.fill();
        continue;
      }
      let sprite: Sprite;
      let scale: number;
      if (d.kind === 'capsule') {
        sprite = this.sprites.capsule;
        const pulse = this.reduced ? 1 : 1 + Math.sin(t * 3 + d.phase) * 0.05;
        scale = ((d.size * 2) / 92) * pulse;
      } else if (d.kind === 'heart') {
        sprite = this.sprites.hearts[d.hue % this.sprites.hearts.length]!;
        scale = d.size / 24;
      } else {
        sprite = this.sprites.petals[d.hue % this.sprites.petals.length]!;
        scale = d.size / 24;
      }
      const s = sprite.size * scale;
      c.save();
      c.translate(d.x, d.y);
      if (d.rot) c.rotate(d.rot);
      // Pétalos: un "aleteo" aplanando en x.
      if (d.kind === 'petal' && !this.reduced) c.scale(0.55 + 0.45 * Math.abs(Math.sin(t * 2 + d.phase)), 1);
      c.drawImage(sprite.canvas, -s / 2, -s / 2, s, s);
      c.restore();
    }

    if (this.sparks.length) {
      c.globalCompositeOperation = 'lighter';
      for (const p of this.sparks) {
        if (p.life <= 0) continue;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 260 * dt;
        p.vx *= 0.98;
        p.life -= dt;
        if (p.life <= 0) continue;
        c.globalAlpha = Math.min(1, p.life * 1.6);
        c.fillStyle = p.color;
        c.beginPath();
        c.arc(p.x, p.y, 1.5 + p.life * 2.5, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
  }

  /** Canasta: un arco de luz bajo la palma con un brillo suave. */
  private drawBasket(b: Basket, t: number): void {
    const c = this.c;
    const half = b.width / 2;
    const glow = this.reduced ? 0.6 : 0.55 + 0.15 * Math.sin(t * 4);
    c.save();
    const g = c.createRadialGradient(b.x, b.y, 0, b.x, b.y, half * 1.1);
    g.addColorStop(0, this.pal.accent3);
    g.addColorStop(1, 'transparent');
    c.fillStyle = g;
    c.globalAlpha = 0.22 * glow;
    c.beginPath();
    c.arc(b.x, b.y, half * 1.1, 0, Math.PI * 2);
    c.fill();
    c.lineCap = 'round';
    c.globalAlpha = 0.5 + 0.4 * glow;
    c.strokeStyle = this.pal.accent;
    c.lineWidth = 4;
    c.beginPath();
    c.ellipse(b.x, b.y - 6, half, half * 0.42, 0, 0.1, Math.PI - 0.1);
    c.stroke();
    c.globalAlpha = 0.7;
    c.strokeStyle = this.pal.text;
    c.lineWidth = 1.5;
    c.beginPath();
    c.ellipse(b.x, b.y - 6, half * 0.92, half * 0.34, 0, 0.2, Math.PI - 0.2);
    c.stroke();
    c.restore();
  }
}
