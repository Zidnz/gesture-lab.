/**
 * Modo "Nuestras canciones": reproductor compacto de Spotify (no es video) dentro de una
 * interfaz propia: tocadiscos que gira mientras suena, pingüino DJ que se mueve al ritmo y
 * lista de canciones. Paz = reproducir/pausar, deslizar = siguiente/anterior, pulgar arriba =
 * corazón y el pingüino baila. El API de Spotify se carga solo al entrar aquí.
 */
import type { TrackedHand } from '../../core/engine';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { penguin } from '../../ui/penguin';
import { palmCenter } from '../hold';
import type { ExperienceContext } from '../types';
import { PlayerGestures, type PlayerCommand } from './gestureControls';
import { buildSongs, type SpotifySong } from './spotify';
import { loadSpotifyApi, type SpotifyController } from './spotifyApi';

const READY_TIMEOUT_MS = 15000;

export class SpotifyMode {
  private d = new Disposer();
  private songs: SpotifySong[] = [];
  private index = 0;
  private ctrl: SpotifyController | null = null;
  private gestures = new PlayerGestures(70);
  private playing = false;
  private gone = false;
  private flashTimer = 0;
  private danceTimer = 0;

  private box!: HTMLElement;
  private deck!: HTMLElement;
  private embedWrap!: HTMLElement;
  private msg!: HTMLElement;
  private nowTitle!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private flash!: HTMLElement;
  private heart!: HTMLElement;
  private items: HTMLButtonElement[] = [];

  constructor(private readonly ctx: ExperienceContext) {}

  mount(host: HTMLElement): void {
    const p = this.ctx.personal;
    const { songs, invalid } = buildSongs(p.spotify ?? [], p.songTitles ?? []);
    this.songs = songs;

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

    const btn = (name: Parameters<typeof icon>[0], label: string, fn: () => void, extra = '') => {
      const b = h('button', { class: `icon-btn ${extra}`, type: 'button', 'aria-label': label, title: label, html: icon(name, 18) });
      b.addEventListener('click', fn);
      return b;
    };
    this.playBtn = h('button', { class: 'btn btn-primary btn-sm music-play', type: 'button', html: `${icon('play', 16)}<span>Reproducir</span>` });
    this.playBtn.addEventListener('click', () => this.apply({ type: 'toggle' }));
    const controls = h(
      'div',
      { class: 'music-sp-controls' },
      btn('back', 'Anterior', () => this.apply({ type: 'prev' })),
      this.playBtn,
      btn('back', 'Siguiente', () => this.apply({ type: 'next' }), 'music-flip'),
      btn('heart', 'Me encanta', () => this.apply({ type: 'like' })),
    );

    this.deck = h(
      'div',
      { class: 'music-sp-deck', 'aria-hidden': 'true' },
      h('div', { class: 'sp-table' }, h('div', { class: 'sp-vinyl' }, h('span', { class: 'sp-label' }, h('span', { class: 'sp-label-heart', html: icon('heart', 18) }))), h('div', { class: 'sp-arm' })),
      h('div', { class: 'sp-dj', html: penguin({ size: 120, variant: 'headphones', bow: true }) }),
      h('div', { class: 'sp-notes' }, h('span', {}), h('span', {}), h('span', {})),
    );
    this.nowTitle = h('p', { class: 'music-sp-now' }, songs[0]!.title);
    this.embedWrap = h('div', { class: 'music-sp-embed' }, h('div', { class: 'music-yt-placeholder' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, 'Cargando Spotify')));
    this.msg = h('p', { class: 'music-yt-msg', role: 'status', 'aria-live': 'polite' }, invalid.length > 0 ? `Se omitieron ${invalid.length} link(s) que no son canciones de Spotify.` : '');

    const list = h('ol', { class: 'music-sp-list', 'aria-label': 'Canciones' });
    songs.forEach((s, i) => {
      const b = h('button', { class: 'music-yt-item', type: 'button' }, h('span', { class: 'music-yt-item-num' }, String(i + 1).padStart(2, '0')), h('span', { class: 'music-yt-item-title' }, s.title));
      b.addEventListener('click', () => this.select(i, true));
      this.items.push(b);
      list.append(h('li', {}, b));
    });

    this.box = h(
      'div',
      { class: 'music-sp' },
      h('div', { class: 'music-sp-main' }, this.deck, this.nowTitle, this.embedWrap, controls, this.msg),
      h('div', { class: 'music-sp-side' }, h('h2', { class: 'music-sp-side-title' }, 'Nuestras canciones'), list, h('p', { class: 'small muted' }, 'Paz: reproducir o pausar. Desliza: cambiar de canción. Pulgar arriba: corazón.')),
    );
    this.flash = h('div', { class: 'music-flash', 'aria-hidden': 'true' });
    this.heart = h('div', { class: 'music-heart', 'aria-hidden': 'true', html: icon('heart', 120) });
    host.append(this.box, this.flash, this.heart);
    this.d.add(() => {
      this.box.remove();
      this.flash.remove();
      this.heart.remove();
    });
    this.markCurrent();

    this.d.add(this.ctx.engine.bus.on('frame', (f) => this.onHands(f.hands, f.t)));
    this.d.add(() => window.clearTimeout(this.flashTimer));
    this.d.add(() => window.clearTimeout(this.danceTimer));
    this.d.add(() => {
      try {
        this.ctrl?.destroy();
      } catch {
        // El iframe ya no existe.
      }
      this.ctrl = null;
    });
    void this.createPlayer();
  }

  unmount(): void {
    this.gone = true;
    this.d.dispose();
    this.gestures.reset();
  }

  private async createPlayer(): Promise<void> {
    try {
      const api = await loadSpotifyApi();
      if (this.gone) return;
      const target = h('div', {});
      this.embedWrap.replaceChildren(target);
      const ctrl = await new Promise<SpotifyController>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Spotify no respondió a tiempo.')), READY_TIMEOUT_MS);
        api.createController(target, { uri: this.songs[this.index]!.uri, width: '100%', height: 152 }, (c) => {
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
      this.msg.textContent = 'Haz la señal de paz o toca Reproducir.';
    } catch (err) {
      if (this.gone) return;
      const text = err instanceof Error ? err.message : 'No se pudo cargar Spotify.';
      this.embedWrap.replaceChildren(h('div', { class: 'music-yt-placeholder' }, h('h2', {}, 'Spotify no está disponible'), h('p', {}, text), h('p', { class: 'music-warn' }, 'Puedes seguir con el theremín mientras tanto.')));
      this.msg.textContent = '';
    }
  }

  private onPlayback(isPaused: boolean, position: number, duration: number): void {
    this.setPlaying(!isPaused);
    // Al terminar una canción pasa sola a la siguiente.
    if (isPaused && duration > 0 && position >= duration - 400 && this.songs.length > 1) this.select((this.index + 1) % this.songs.length, true);
  }

  private setPlaying(on: boolean): void {
    if (on === this.playing) return;
    this.playing = on;
    this.box.classList.toggle('is-playing', on);
    this.playBtn.innerHTML = on ? `${icon('close', 16)}<span>Pausar</span>` : `${icon('play', 16)}<span>Reproducir</span>`;
  }

  private select(i: number, autoplay: boolean): void {
    const n = this.songs.length;
    this.index = ((i % n) + n) % n;
    this.markCurrent();
    const c = this.ctrl;
    if (!c) return;
    c.loadUri(this.songs[this.index]!.uri);
    if (autoplay) c.play();
  }

  private markCurrent(): void {
    this.items.forEach((b, i) => {
      b.classList.toggle('is-current', i === this.index);
      if (i === this.index) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    this.nowTitle.textContent = this.songs[this.index]?.title ?? '';
  }

  private onHands(hands: readonly TrackedHand[], t: number): void {
    const samples = hands.map((hand) => {
      const [x, y] = palmCenter(hand);
      return { slot: hand.slot, label: hand.label, x, y };
    });
    for (const cmd of this.gestures.update(samples, t)) this.apply(cmd);
  }

  private apply(cmd: PlayerCommand): void {
    try {
      switch (cmd.type) {
        case 'toggle':
          this.ctrl?.togglePlay();
          this.showFlash(this.playing ? 'Pausa' : 'Reproducir');
          break;
        case 'next':
          this.select(this.index + 1, true);
          this.showFlash('Siguiente');
          break;
        case 'prev':
          this.select(this.index - 1, true);
          this.showFlash('Anterior');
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
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => this.flash.classList.remove('is-on'), 900);
  }

  private like(): void {
    this.heart.classList.remove('is-on');
    void this.heart.offsetWidth;
    this.heart.classList.add('is-on');
    if (prefersReducedMotion()) window.setTimeout(() => this.heart.classList.remove('is-on'), 1200);
    this.box.classList.add('is-dancing');
    window.clearTimeout(this.danceTimer);
    this.danceTimer = window.setTimeout(() => this.box.classList.remove('is-dancing'), 1800);
    this.msg.textContent = `Te encantó: ${this.songs[this.index]?.title ?? 'esta canción'}`;
  }
}
