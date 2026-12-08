/**
 * Modo "Nuestras canciones" como un tocadiscos real: un estante de vinilos (portadas del oEmbed
 * de Spotify o generadas) que se hojea deslizando la mano o con flechas; para poner una canción
 * se pellizca el vinilo y se arrastra hasta el plato (también con mouse o con el botón "Poner").
 * Al soltarlo el disco cae girando, baja el brazo y suena con el reproductor compacto de Spotify.
 * Paz = pausa/reproduce; arrastrar el disco fuera del plato lo quita. El pingüino DJ se queda.
 */
import type { TrackedHand } from '../../core/engine';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { penguin } from '../../ui/penguin';
import { palmCenter } from '../hold';
import type { ExperienceContext } from '../types';
import { fetchCover } from './covers';
import { PlayerGestures, type PlayerCommand } from './gestureControls';
import { buildSongs, type SpotifySong } from './spotify';
import { loadSpotifyApi, type SpotifyController } from './spotifyApi';
import { isPinchPose, overPlatter, PinchDrag, resolveDrop, type Circle, type DragSource, type PinchEvent } from './vinylDeck';

const READY_TIMEOUT_MS = 15000;
const DROP_MS = 750;
const GENERIC_TITLE = /^Canción \d+$/;

interface Drag {
  source: DragSource;
  index: number;
  by: 'hand' | 'mouse';
}

export class SpotifyMode {
  private d = new Disposer();
  private songs: SpotifySong[] = [];
  private covers: (string | null)[] = [];
  /** Vinilo seleccionado en el estante. */
  private sel = 0;
  /** Vinilo puesto en el plato (null = plato vacío). */
  private loaded: number | null = null;
  /** Canción que tiene cargada el reproductor de Spotify. */
  private embedIndex = 0;
  private ctrl: SpotifyController | null = null;
  private pendingPlay = false;
  private gestures = new PlayerGestures(70);
  private pinch = new PinchDrag();
  private drag: Drag | null = null;
  private playing = false;
  private gone = false;
  private reduced = false;
  private timers = new Set<number>();
  private abort = new AbortController();

  private box!: HTMLElement;
  private deckEl!: HTMLElement;
  private platter!: HTMLElement;
  private disc!: HTMLElement;
  private discLabel!: HTMLElement;
  private crate!: HTMLElement;
  private embedWrap!: HTMLElement;
  private msg!: HTMLElement;
  private nowTitle!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private putBtn!: HTMLButtonElement;
  private flash!: HTMLElement;
  private heart!: HTMLElement;
  private ghost!: HTMLElement;
  private ghostLabel!: HTMLElement;
  private handDot!: HTMLElement;
  private items: HTMLElement[] = [];

  constructor(private readonly ctx: ExperienceContext) {}

  mount(host: HTMLElement): void {
    const p = this.ctx.personal;
    const { songs, invalid } = buildSongs(p.spotify ?? [], p.songTitles ?? []);
    this.songs = songs;
    this.covers = songs.map(() => null);
    this.reduced = prefersReducedMotion();

    if (songs.length === 0) {
      const card = h(
        'div',
        { class: 'music-empty music-sp-empty glass' },
        h('span', { class: 'music-sp-empty-art', html: penguin({ size: 96, variant: 'headphones', bow: true }) }),
        h('h2', {}, 'Todavía no hay canciones'),
        h('p', {}, 'Agrega links de Spotify en "Cargar recuerdos", en el campo "Links de Spotify, uno por línea", o en personal/config.json en "spotify".'),
        h('p', { class: 'small muted' }, 'En Spotify: abre la canción, toca Compartir y luego Copiar enlace. Se ve así: open.spotify.com/track/...'),
        invalid.length > 0 ? h('p', { class: 'music-warn' }, `No se reconocieron ${invalid.length} link(s). Deben ser de canciones (track), no de álbumes ni listas.`) : null,
        h('a', { class: 'btn btn-primary', href: '#/recuerdos', html: `${icon('upload', 18)}<span>Cargar recuerdos</span>` }),
      );
      host.append(card);
      this.d.add(() => card.remove());
      return;
    }

    // ---- Tocadiscos ----
    this.discLabel = h('span', { class: 'vd-disc-label' });
    this.disc = h('div', { class: 'vd-disc' }, this.discLabel);
    this.disc.addEventListener('pointerdown', (e) => this.mouseDown(e, 'platter', this.loaded ?? 0));
    this.platter = h('div', { class: 'vd-platter' }, h('span', { class: 'vd-spindle' }), this.disc);
    this.deckEl = h(
      'div',
      { class: 'vd-deck' },
      h(
        'div',
        { class: 'vd-plinth' },
        this.platter,
        h('div', { class: 'vd-arm', 'aria-hidden': 'true' }, h('span', { class: 'vd-arm-head' })),
        h('span', { class: 'vd-knob', 'aria-hidden': 'true' }),
      ),
      h('div', { class: 'vd-dj', 'aria-hidden': 'true', html: penguin({ size: 112, variant: 'headphones', bow: true }) }),
      h('div', { class: 'sp-notes', 'aria-hidden': 'true' }, h('span', {}), h('span', {}), h('span', {})),
    );
    this.nowTitle = h('p', { class: 'vd-now', role: 'status', 'aria-live': 'polite' }, 'Elige un vinilo y ponlo en el tocadiscos');

    // ---- Estante ----
    this.crate = h('div', { class: 'vd-crate', role: 'listbox', 'aria-label': 'Nuestras canciones', tabindex: '0' });
    this.crate.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') this.browse(1);
      else if (e.key === 'ArrowLeft') this.browse(-1);
      else if (e.key === 'Enter' || e.key === ' ') this.place(this.sel);
      else return;
      e.preventDefault();
    });
    songs.forEach((s, i) => {
      const item = h('div', { class: 'vd-item', role: 'option', 'aria-selected': 'false', 'data-i': String(i) }, h('span', { class: 'vd-peek', 'aria-hidden': 'true' }), this.sleeve(i, s.title));
      item.addEventListener('pointerdown', (e) => this.mouseDown(e, 'shelf', i));
      this.items.push(item);
      this.crate.append(item);
    });
    const arrow = (dir: 1 | -1) => {
      const b = h('button', { class: `icon-btn vd-arrow${dir > 0 ? ' music-flip' : ''}`, type: 'button', 'aria-label': dir > 0 ? 'Siguiente vinilo' : 'Vinilo anterior', title: dir > 0 ? 'Siguiente vinilo' : 'Vinilo anterior', html: icon('back', 20) });
      b.addEventListener('click', () => this.browse(dir));
      return b;
    };
    const shelf = h('div', { class: 'vd-shelf' }, arrow(-1), this.crate, arrow(1));

    // ---- Botones ----
    this.putBtn = h('button', { class: 'btn btn-primary btn-sm', type: 'button', html: `${icon('music', 16)}<span>Poner</span>` });
    this.putBtn.addEventListener('click', () => (this.loaded === this.sel ? this.removeDisc() : this.place(this.sel)));
    this.playBtn = h('button', { class: 'btn btn-sm vd-play', type: 'button', html: `${icon('play', 16)}<span>Reproducir</span>` });
    this.playBtn.addEventListener('click', () => this.apply({ type: 'toggle' }));
    const likeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Me encanta', title: 'Me encanta', html: icon('heart', 18) });
    likeBtn.addEventListener('click', () => this.apply({ type: 'like' }));
    const controls = h('div', { class: 'music-sp-controls' }, this.putBtn, this.playBtn, likeBtn);

    this.embedWrap = h('div', { class: 'music-sp-embed' }, h('div', { class: 'music-yt-placeholder' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, 'Cargando Spotify')));
    this.msg = h('p', { class: 'music-yt-msg', role: 'status', 'aria-live': 'polite' }, invalid.length > 0 ? `Se omitieron ${invalid.length} link(s) que no son canciones de Spotify.` : '');
    const hint = h('p', { class: 'vd-hint small' }, 'Desliza la mano para hojear. Pellizca un vinilo y llévalo al plato. Paz: pausa. Para quitarlo, sácalo del plato.');

    this.box = h('div', { class: 'music-sp vd' }, h('div', { class: 'vd-top' }, this.deckEl, this.nowTitle), shelf, controls, this.embedWrap, hint, this.msg);
    this.flash = h('div', { class: 'music-flash', 'aria-hidden': 'true' });
    this.heart = h('div', { class: 'music-heart', 'aria-hidden': 'true', html: icon('heart', 120) });
    this.ghostLabel = h('span', { class: 'vd-disc-label' });
    this.ghost = h('div', { class: 'vd-ghost', 'aria-hidden': 'true' }, h('div', { class: 'vd-disc' }, this.ghostLabel));
    this.handDot = h('div', { class: 'vd-hand', 'aria-hidden': 'true' });
    host.append(this.box, this.flash, this.heart);
    document.body.append(this.ghost, this.handDot);
    this.d.add(() => {
      this.box.remove();
      this.flash.remove();
      this.heart.remove();
      this.ghost.remove();
      this.handDot.remove();
    });
    this.d.add(() => {
      for (const t of this.timers) window.clearTimeout(t);
      this.timers.clear();
    });
    this.d.add(() => this.abort.abort());
    this.renderCrate();
    this.updateButtons();

    const onMove = (e: PointerEvent) => {
      if (this.drag?.by === 'mouse') this.dragMove(e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      if (this.drag?.by === 'mouse') this.dragEnd(e.clientX, e.clientY);
      this.pressed = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    this.d.add(() => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    });

    this.d.add(this.ctx.engine.bus.on('frame', (f) => this.onHands(f.hands, f.t)));
    this.d.add(() => {
      try {
        this.ctrl?.destroy();
      } catch {
        // El iframe ya no existe.
      }
      this.ctrl = null;
    });
    void this.loadCovers();
    void this.createPlayer();
  }

  unmount(): void {
    this.gone = true;
    this.d.dispose();
    this.gestures.reset();
    this.pinch.reset();
    this.drag = null;
  }

  // ---------- Portadas ----------

  private sleeve(i: number, title: string): HTMLElement {
    return h(
      'div',
      { class: 'vd-sleeve vd-fallback', style: `--hue:${(i * 37) % 70}` },
      h('span', { class: 'vd-sleeve-num' }, String(i + 1).padStart(2, '0')),
      h('span', { class: 'vd-sleeve-title' }, title),
    );
  }

  private async loadCovers(): Promise<void> {
    await Promise.all(
      this.songs.map(async (s, i) => {
        const info = await fetchCover(s.uri, this.abort.signal);
        if (this.gone || !info) return;
        if (GENERIC_TITLE.test(s.title)) s.title = info.title;
        const item = this.items[i];
        if (!item) return;
        const sleeve = item.querySelector('.vd-sleeve');
        const titleEl = sleeve?.querySelector('.vd-sleeve-title');
        if (titleEl) titleEl.textContent = s.title;
        if (info.thumbnail && sleeve) {
          const img = h('img', { src: info.thumbnail, alt: '', decoding: 'async', draggable: 'false', referrerpolicy: 'no-referrer' });
          img.addEventListener('load', () => {
            if (this.gone) return;
            this.covers[i] = info.thumbnail;
            sleeve.classList.remove('vd-fallback');
            sleeve.replaceChildren(img, h('span', { class: 'vd-sleeve-title vd-sleeve-title-img' }, s.title));
            if (this.loaded === i) this.paintLabel(this.discLabel, i);
          });
        }
        if (this.loaded === i || (this.loaded === null && this.sel === i)) this.updateTitle();
      }),
    );
  }

  private paintLabel(el: HTMLElement, i: number): void {
    const c = this.covers[i];
    el.style.backgroundImage = c ? `url("${c}")` : '';
    el.classList.toggle('vd-fallback', !c);
    el.style.setProperty('--hue', String((i * 37) % 70));
  }

  // ---------- Estante ----------

  private browse(dir: number): void {
    const n = this.songs.length;
    this.sel = (((this.sel + dir) % n) + n) % n;
    this.renderCrate();
    this.updateButtons();
    this.updateTitle();
  }

  private renderCrate(): void {
    const n = this.songs.length;
    this.items.forEach((item, i) => {
      // Distancia circular al seleccionado, para que el estante dé la vuelta.
      let o = i - this.sel;
      if (o > n / 2) o -= n;
      if (o < -n / 2) o += n;
      item.style.setProperty('--o', String(o));
      item.style.setProperty('--ao', String(Math.abs(o)));
      item.style.zIndex = String(20 - Math.abs(o));
      item.classList.toggle('is-selected', o === 0);
      item.classList.toggle('is-far', Math.abs(o) > 2);
      item.classList.toggle('is-onplatter', this.loaded === i);
      item.setAttribute('aria-selected', String(o === 0));
    });
  }

  private updateTitle(): void {
    if (this.loaded !== null) this.nowTitle.textContent = `${this.playing ? 'Sonando' : 'En el plato'}: ${this.songs[this.loaded]!.title}`;
    else this.nowTitle.textContent = `${this.songs[this.sel]!.title}: pellízcalo y llévalo al plato`;
  }

  private updateButtons(): void {
    const on = this.loaded === this.sel;
    this.putBtn.innerHTML = on ? `${icon('close', 16)}<span>Quitar</span>` : `${icon('music', 16)}<span>Poner</span>`;
    this.playBtn.innerHTML = this.playing ? `${icon('pause', 16)}<span>Pausar</span>` : `${icon('play', 16)}<span>Reproducir</span>`;
  }

  // ---------- Poner y quitar ----------

  private later(fn: () => void, ms: number): void {
    const t = window.setTimeout(() => {
      this.timers.delete(t);
      if (!this.gone) fn();
    }, ms);
    this.timers.add(t);
  }

  private place(i: number): void {
    this.sel = i;
    this.loaded = i;
    this.paintLabel(this.discLabel, i);
    this.box.classList.remove('arm-down', 'is-dropping');
    this.box.classList.add('has-disc');
    if (!this.reduced) {
      void this.disc.offsetWidth;
      this.box.classList.add('is-dropping');
    }
    this.renderCrate();
    this.updateButtons();
    this.updateTitle();
    this.showFlash('Poniendo el disco');
    this.later(
      () => {
        this.box.classList.remove('is-dropping');
        this.box.classList.add('arm-down');
        this.startPlayback();
      },
      this.reduced ? 0 : DROP_MS,
    );
  }

  private startPlayback(): void {
    if (this.loaded === null) return;
    const c = this.ctrl;
    if (!c) {
      this.pendingPlay = true;
      this.msg.textContent = 'Spotify todavía está cargando; sonará en cuanto esté listo.';
      return;
    }
    try {
      this.embedIndex = this.loaded;
      c.loadUri(this.songs[this.loaded]!.uri);
      c.play();
    } catch (err) {
      console.error(err);
    }
  }

  private removeDisc(): void {
    if (this.loaded === null) return;
    try {
      this.ctrl?.pause();
    } catch {
      // Sin reproductor: solo se limpia la vista.
    }
    this.loaded = null;
    this.pendingPlay = false;
    this.box.classList.remove('has-disc', 'arm-down', 'is-dropping');
    this.setPlaying(false);
    this.renderCrate();
    this.updateButtons();
    this.updateTitle();
    this.showFlash('Disco fuera');
  }

  // ---------- Arrastrar (mano y mouse) ----------

  private pressed: { x: number; y: number; source: DragSource; index: number } | null = null;

  private mouseDown(e: PointerEvent, source: DragSource, index: number): void {
    if (e.button !== 0 || this.drag) return;
    if (source === 'platter' && this.loaded === null) return;
    e.preventDefault();
    if (source === 'shelf' && index !== this.sel) {
      this.sel = index;
      this.renderCrate();
      this.updateButtons();
      this.updateTitle();
    }
    this.pressed = { x: e.clientX, y: e.clientY, source, index };
    const startMove = (ev: PointerEvent) => {
      const p = this.pressed;
      if (!p) return;
      if (Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > 6) {
        window.removeEventListener('pointermove', startMove);
        this.pressed = null;
        this.dragStart({ source: p.source, index: p.index, by: 'mouse' }, ev.clientX, ev.clientY);
      }
    };
    window.addEventListener('pointermove', startMove);
    const cleanup = () => {
      window.removeEventListener('pointermove', startMove);
      window.removeEventListener('pointerup', cleanup);
    };
    window.addEventListener('pointerup', cleanup);
    this.d.add(cleanup);
  }

  private platterCircle(): Circle {
    const r = this.platter.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: r.width / 2 };
  }

  private dragStart(drag: Drag, x: number, y: number): void {
    this.drag = drag;
    this.paintLabel(this.ghostLabel, drag.index);
    this.ghost.classList.add('is-on');
    this.box.classList.add('is-dragging');
    if (drag.source === 'platter') this.box.classList.add('disc-lifted');
    else this.items[drag.index]?.classList.add('is-lifted');
    this.dragMove(x, y);
  }

  private dragMove(x: number, y: number): void {
    if (!this.drag) return;
    this.ghost.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    const over = overPlatter(x, y, this.platterCircle());
    this.box.classList.toggle('is-target', this.drag.source === 'shelf' && over);
    this.box.classList.toggle('is-leaving', this.drag.source === 'platter' && resolveDrop('platter', x, y, this.platterCircle()) === 'remove');
  }

  private dragEnd(x: number, y: number): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.ghost.classList.remove('is-on');
    this.box.classList.remove('is-dragging', 'is-target', 'is-leaving', 'disc-lifted');
    this.items.forEach((it) => it.classList.remove('is-lifted'));
    const action = resolveDrop(drag.source, x, y, this.platterCircle());
    if (action === 'place') this.place(drag.index);
    else if (action === 'remove') this.removeDisc();
  }

  /** Busca el vinilo o el disco bajo la mano, con margen. */
  private hitAt(x: number, y: number): { source: DragSource; index: number } | null {
    if (this.loaded !== null && overPlatter(x, y, this.platterCircle(), 1)) return { source: 'platter', index: this.loaded };
    let best: { index: number; d: number } | null = null;
    this.items.forEach((item, i) => {
      if (item.classList.contains('is-far')) return;
      const r = item.getBoundingClientRect();
      const pad = 28;
      if (x < r.left - pad || x > r.right + pad || y < r.top - pad || y > r.bottom + pad) return;
      const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) - (i === this.sel ? 40 : 0);
      if (!best || d < best.d) best = { index: i, d };
    });
    const found = best as { index: number; d: number } | null;
    return found ? { source: 'shelf', index: found.index } : null;
  }

  private onHands(hands: readonly TrackedHand[], t: number): void {
    // Mano principal para arrastrar: la que esté pellizcando, o la primera.
    const hand = hands.find((hd) => hd.label === 'pinch' || isPinchPose(hd.screen)) ?? hands[0] ?? null;
    let ev: PinchEvent | null;
    if (hand) {
      const s = hand.screen;
      const x = ((s[4 * 3]! + s[8 * 3]!) / 2) * window.innerWidth;
      const y = ((s[4 * 3 + 1]! + s[8 * 3 + 1]!) / 2) * window.innerHeight;
      const pinching = hand.label === 'pinch' || isPinchPose(s);
      this.handDot.classList.add('is-on');
      this.handDot.classList.toggle('is-pinch', pinching);
      this.handDot.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      ev = this.pinch.update(pinching, x, y);
    } else {
      this.handDot.classList.remove('is-on');
      ev = this.pinch.update(null, 0, 0);
    }
    if (ev && (!this.drag || this.drag.by === 'hand')) {
      if (ev.type === 'grab') {
        const hit = this.hitAt(ev.x, ev.y);
        if (hit) {
          if (hit.source === 'shelf' && hit.index !== this.sel) {
            this.sel = hit.index;
            this.renderCrate();
            this.updateButtons();
          }
          this.dragStart({ ...hit, by: 'hand' }, ev.x, ev.y);
        }
      } else if (ev.type === 'move') this.dragMove(ev.x, ev.y);
      else this.dragEnd(ev.x, ev.y);
    }

    // Mientras se pellizca o arrastra no se hojea (el arrastre no debe contar como deslizar).
    if (this.pinch.active || this.drag) {
      this.gestures.reset();
      return;
    }
    const samples = hands.map((hd) => {
      const [x, y] = palmCenter(hd);
      return { slot: hd.slot, label: hd.label, x, y };
    });
    for (const cmd of this.gestures.update(samples, t)) this.apply(cmd);
  }

  // ---------- Reproductor ----------

  private async createPlayer(): Promise<void> {
    try {
      const api = await loadSpotifyApi();
      if (this.gone) return;
      const target = h('div', {});
      this.embedWrap.replaceChildren(target);
      const ctrl = await new Promise<SpotifyController>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Spotify no respondió a tiempo.')), READY_TIMEOUT_MS);
        api.createController(target, { uri: this.songs[this.embedIndex]!.uri, width: '100%', height: 80 }, (c) => {
          c.addListener('ready', () => {
            window.clearTimeout(timer);
            resolve(c);
          });
          c.addListener('playback_update', (e) => this.onPlayback(e.data.isPaused, e.data.position, e.data.duration));
        });
      });
      if (this.gone) {
        ctrl.destroy();
        return;
      }
      this.ctrl = ctrl;
      this.msg.textContent = '';
      if (this.pendingPlay) {
        this.pendingPlay = false;
        this.startPlayback();
      }
    } catch (err) {
      if (this.gone) return;
      const text = err instanceof Error ? err.message : 'No se pudo cargar Spotify.';
      this.embedWrap.replaceChildren(h('div', { class: 'music-yt-placeholder' }, h('h2', {}, 'Spotify no está disponible'), h('p', {}, text), h('p', { class: 'music-warn' }, 'Puedes seguir con el piano mientras tanto.')));
      this.msg.textContent = '';
    }
  }

  private onPlayback(isPaused: boolean, position: number, duration: number): void {
    // Si se le dio play desde el propio reproductor de Spotify, el disco aparece en el plato.
    if (!isPaused && this.loaded === null && !this.drag) {
      this.loaded = this.embedIndex;
      this.paintLabel(this.discLabel, this.embedIndex);
      this.box.classList.add('has-disc', 'arm-down');
      this.renderCrate();
    }
    this.setPlaying(!isPaused && this.loaded !== null);
    // Al terminar una canción se pone sola la siguiente.
    if (isPaused && this.loaded !== null && duration > 0 && position >= duration - 400 && this.songs.length > 1) {
      this.place((this.loaded + 1) % this.songs.length);
    }
  }

  private setPlaying(on: boolean): void {
    if (on === this.playing) return;
    this.playing = on;
    this.box.classList.toggle('is-playing', on);
    this.updateButtons();
    this.updateTitle();
  }

  private apply(cmd: PlayerCommand): void {
    try {
      switch (cmd.type) {
        case 'toggle':
          if (this.loaded === null) {
            this.place(this.sel);
            break;
          }
          this.ctrl?.togglePlay();
          this.showFlash(this.playing ? 'Pausa' : 'Reproducir');
          break;
        case 'next':
          this.browse(1);
          break;
        case 'prev':
          this.browse(-1);
          break;
        case 'like':
          this.like();
          break;
        case 'volume':
          // El reproductor de Spotify no permite cambiar el volumen desde fuera.
          break;
      }
    } catch (err) {
      // Un fallo del reproductor no debe romper el bucle de gestos.
      console.error(err);
    }
  }

  private showFlash(text: string): void {
    this.flash.textContent = text;
    this.flash.classList.remove('is-on');
    void this.flash.offsetWidth;
    this.flash.classList.add('is-on');
    this.later(() => this.flash.classList.remove('is-on'), 900);
  }

  private like(): void {
    this.heart.classList.remove('is-on');
    void this.heart.offsetWidth;
    this.heart.classList.add('is-on');
    if (this.reduced) this.later(() => this.heart.classList.remove('is-on'), 1200);
    this.box.classList.add('is-dancing');
    this.later(() => this.box.classList.remove('is-dancing'), 1800);
    const i = this.loaded ?? this.sel;
    this.msg.textContent = `Te encantó: ${this.songs[i]?.title ?? 'esta canción'}`;
  }
}
