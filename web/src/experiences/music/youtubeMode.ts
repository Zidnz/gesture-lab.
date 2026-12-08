/**
 * Modo YouTube: reproductor de los links de personal.youtube controlado con gestos.
 * La API de YouTube se carga solo al entrar aquí. Si YouTube falla (sin red, bloqueador,
 * video que no permite insertarse) se muestra un mensaje y el resto sigue funcionando.
 */
import type { TrackedHand } from '../../core/engine';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { palmCenter } from '../hold';
import type { ExperienceContext } from '../types';
import { PlayerGestures, type PlayerCommand } from './gestureControls';
import { buildQueue, planStep, playerErrorText, type QueueEntry } from './youtube';
import { loadYouTubeApi, YT_STATE, type YTPlayer } from './ytPlayer';

const READY_TIMEOUT_MS = 15000;

export class YouTubeMode {
  private d = new Disposer();
  private player: YTPlayer | null = null;
  private entries: QueueEntry[] = [];
  private entry = 0;
  private gestures = new PlayerGestures(70);
  private playing = false;
  private gone = false;
  private skipTimer = 0;
  private flashTimer = 0;
  /** Errores seguidos: si fallan todas las canciones se deja de saltar. */
  private errorsInARow = 0;

  private box!: HTMLElement;
  private frameWrap!: HTMLElement;
  private msg!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private volFill!: HTMLElement;
  private volText!: HTMLElement;
  private flash!: HTMLElement;
  private heart!: HTMLElement;
  private listEl!: HTMLElement;
  private items: { entry: number; index: number; videoId?: string; btn: HTMLButtonElement; label: HTMLElement }[] = [];
  private titles = new Map<string, string>();

  constructor(private readonly ctx: ExperienceContext) {}

  mount(host: HTMLElement): void {
    const { entries, invalid } = buildQueue(this.ctx.personal.youtube ?? []);
    this.entries = entries;

    if (entries.length === 0) {
      const card = h(
        'div',
        { class: 'music-empty glass' },
        h('h2', {}, 'Todavía no hay canciones'),
        h('p', {}, 'Agrega links de YouTube (de un video o de una lista) en "Cargar recuerdos", en el campo de música, o en personal/config.json en "youtube". Luego vuelve aquí.'),
        invalid.length > 0 ? h('p', { class: 'music-warn' }, `No se reconocieron ${invalid.length} link(s). Copia el link desde el botón Compartir de YouTube.`) : null,
        h('a', { class: 'btn btn-primary', href: '#/recuerdos', html: `${icon('upload', 18)}<span>Cargar recuerdos</span>` }),
      );
      host.append(card);
      this.d.add(() => card.remove());
      return;
    }

    this.frameWrap = h('div', { class: 'music-yt-frame' }, h('div', { class: 'music-yt-placeholder' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, 'Cargando YouTube')));
    this.msg = h('p', { class: 'music-yt-msg', role: 'status', 'aria-live': 'polite' }, invalid.length > 0 ? `Se omitieron ${invalid.length} link(s) que no son de YouTube.` : '');

    const btn = (name: Parameters<typeof icon>[0], label: string, fn: () => void, extra = '') => {
      const b = h('button', { class: `icon-btn ${extra}`, type: 'button', 'aria-label': label, title: label, html: icon(name, 18) });
      b.addEventListener('click', fn);
      return b;
    };
    const prevBtn = btn('back', 'Anterior', () => this.apply({ type: 'prev' }));
    const nextBtn = btn('back', 'Siguiente', () => this.apply({ type: 'next' }), 'music-flip');
    this.playBtn = h('button', { class: 'btn btn-primary btn-sm music-play', type: 'button', html: `${icon('play', 16)}<span>Reproducir</span>` });
    this.playBtn.addEventListener('click', () => this.apply({ type: 'toggle' }));
    const volDown = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Bajar volumen', title: 'Bajar volumen' }, '−');
    volDown.addEventListener('click', () => this.apply({ type: 'volume', value: Math.max(0, this.gestures.volume - 10) }));
    const volUp = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Subir volumen', title: 'Subir volumen' }, '+');
    volUp.addEventListener('click', () => this.apply({ type: 'volume', value: Math.min(100, this.gestures.volume + 10) }));
    const likeBtn = btn('heart', 'Me gusta', () => this.apply({ type: 'like' }));
    this.volFill = h('span', { class: 'music-vol-fill' });
    this.volText = h('span', { class: 'music-vol-text' }, '70');
    const vol = h('div', { class: 'music-vol', role: 'meter', 'aria-label': 'Volumen', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 70 }, h('span', { class: 'music-vol-track' }, this.volFill), this.volText);
    const controls = h('div', { class: 'music-yt-controls glass' }, prevBtn, this.playBtn, nextBtn, h('span', { class: 'palette-sep', 'aria-hidden': 'true' }), volDown, vol, volUp, likeBtn);

    this.flash = h('div', { class: 'music-flash', 'aria-hidden': 'true' });
    this.heart = h('div', { class: 'music-heart', 'aria-hidden': 'true', html: icon('heart', 120) });
    this.listEl = h('ol', { class: 'music-yt-list glass', 'aria-label': 'Canciones' });
    let n = 0;
    entries.forEach((e, ei) => {
      const ids = e.kind === 'videos' ? e.ids : [undefined];
      ids.forEach((id, index) => {
        n++;
        const label = h('span', { class: 'music-yt-item-title' }, e.kind === 'list' ? `Lista de YouTube ${n}` : `Canción ${n}`);
        const b = h('button', { class: 'music-yt-item', type: 'button' }, h('span', { class: 'music-yt-item-num' }, String(n).padStart(2, '0')), label);
        b.addEventListener('click', () => this.choose(ei, index));
        this.items.push({ entry: ei, index, videoId: id, btn: b, label });
        this.listEl.append(h('li', {}, b));
      });
    });
    this.box = h('div', { class: 'music-yt' }, h('div', { class: 'music-yt-main' }, this.frameWrap, this.msg, controls), this.listEl);
    host.append(this.box, this.flash, this.heart);
    this.d.add(() => {
      this.box.remove();
      this.flash.remove();
      this.heart.remove();
    });
    this.setVolumeUi(this.gestures.volume);

    this.d.add(this.ctx.engine.bus.on('frame', (f) => this.onHands(f.hands, f.t)));
    this.d.add(() => window.clearTimeout(this.skipTimer));
    this.d.add(() => window.clearTimeout(this.flashTimer));
    this.d.add(() => {
      try {
        this.player?.destroy();
      } catch {
        // El iframe ya no existe.
      }
      this.player = null;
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
      const YT = await loadYouTubeApi();
      if (this.gone) return;
      const target = h('div', {});
      let pendingPlayer: YTPlayer | null = null;
      this.d.add(() => {
        if (!this.player) pendingPlayer?.destroy?.();
      });
      this.frameWrap.replaceChildren(target);
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('YouTube no respondió a tiempo.')), READY_TIMEOUT_MS);
        // El objeto solo tiene sus métodos cuando llega onReady: hasta entonces no se guarda.
        pendingPlayer = new YT.Player(target, {
          width: '100%',
          height: '100%',
          playerVars: { playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin },
          events: {
            onReady: (e) => {
              window.clearTimeout(timer);
              this.player = e.target;
              resolve();
            },
            onStateChange: (e) => this.onState(e.data),
            onError: (e) => this.onError(e.data),
          },
        });
      });
      if (this.gone || !this.player) return;
      this.player.setVolume(this.gestures.volume);
      this.load(0, false);
      this.msg.textContent = 'Haz la señal de paz o toca Reproducir.';
    } catch (err) {
      if (this.gone) return;
      const text = err instanceof Error ? err.message : 'No se pudo cargar YouTube.';
      this.frameWrap.replaceChildren(h('div', { class: 'music-yt-placeholder' }, h('h2', {}, 'YouTube no está disponible'), h('p', {}, text), h('p', { class: 'music-warn' }, 'Puedes seguir con el theremín mientras tanto.')));
      this.msg.textContent = '';
    }
  }

  private choose(entry: number, index: number): void {
    const p = this.player;
    if (!p) return;
    try {
      if (entry === this.entry) p.playVideoAt(index);
      else this.load(entry, true, index);
    } catch (err) {
      console.error(err);
    }
  }

  /** Marca la canción actual en la lista y pone su título si el reproductor lo da. */
  private syncList(): void {
    const p = this.player;
    if (!p) return;
    let index: number;
    let data: { title?: string; video_id?: string } | undefined;
    try {
      index = Math.max(0, p.getPlaylistIndex());
      data = p.getVideoData?.();
    } catch {
      return;
    }
    if (data?.video_id && data.title) this.titles.set(data.video_id, data.title);
    for (const it of this.items) {
      const current = it.entry === this.entry && (this.entries[it.entry]?.kind === 'list' || it.index === index);
      it.btn.classList.toggle('is-current', current);
      if (current) it.btn.setAttribute('aria-current', 'true');
      else it.btn.removeAttribute('aria-current');
      const title = it.videoId ? this.titles.get(it.videoId) : current ? data?.title : undefined;
      if (title) it.label.textContent = title;
    }
  }

  private load(i: number, autoplay: boolean, startIndex = 0): void {
    const p = this.player;
    const e = this.entries[i];
    if (!p || !e) return;
    this.entry = i;
    const arg = e.kind === 'videos' ? e.ids : { listType: 'playlist' as const, list: e.id };
    try {
      if (Array.isArray(arg)) {
        if (autoplay) p.loadPlaylist(arg, startIndex);
        else p.cuePlaylist(arg);
      } else if (autoplay) p.loadPlaylist({ ...arg, index: startIndex });
      else p.cuePlaylist(arg);
      // Con una sola entrada, la lista se repite.
      p.setLoop(this.entries.length === 1);
    } catch (err) {
      console.error(err);
      this.msg.textContent = 'YouTube no pudo cargar esta canción.';
    }
  }

  private onState(state: number): void {
    this.playing = state === YT_STATE.PLAYING || state === YT_STATE.BUFFERING;
    this.playBtn.innerHTML = this.playing ? `${icon('close', 16)}<span>Pausar</span>` : `${icon('play', 16)}<span>Reproducir</span>`;
    if (state === YT_STATE.PLAYING) {
      this.errorsInARow = 0;
      const title = this.player?.getVideoData?.().title;
      this.msg.textContent = title ? title : '';
    }
    this.syncList();
    if (state === YT_STATE.ENDED && this.entries.length > 1) this.apply({ type: 'next' });
  }

  private onError(code: number): void {
    this.msg.textContent = playerErrorText(code);
    // Salta al siguiente para que la música no se detenga (sin dar vueltas si todo falla).
    window.clearTimeout(this.skipTimer);
    this.errorsInARow++;
    if (this.errorsInARow >= this.items.length) {
      this.msg.textContent = `${playerErrorText(code)} Ninguna canción se pudo reproducir; revisa los links o la conexión.`;
      return;
    }
    this.skipTimer = window.setTimeout(() => this.step(1), 2500);
  }

  private onHands(hands: readonly TrackedHand[], t: number): void {
    const samples = hands.map((hand) => {
      const [x, y] = palmCenter(hand);
      return { slot: hand.slot, label: hand.label, x, y };
    });
    for (const cmd of this.gestures.update(samples, t)) this.apply(cmd, true);
    this.box.classList.toggle('is-volume', this.gestures.adjustingVolume);
  }

  private step(dir: 1 | -1): void {
    const p = this.player;
    if (!p) return;
    let index = 0;
    let length = 1;
    try {
      index = p.getPlaylistIndex();
      length = p.getPlaylist()?.length ?? 1;
    } catch {
      // Sin lista todavía.
    }
    const plan = planStep(dir, { entry: this.entry, entries: this.entries.length, index, length });
    try {
      if (plan.type === 'within') {
        if (dir === 1) p.nextVideo();
        else p.previousVideo();
      } else this.load(plan.entry, true);
    } catch (err) {
      console.error(err);
    }
  }

  private apply(cmd: PlayerCommand, fromGesture = false): void {
    try {
      this.run(cmd, fromGesture);
    } catch (err) {
      // Un fallo del reproductor no debe romper el bucle de gestos.
      console.error(err);
    }
  }

  private run(cmd: PlayerCommand, fromGesture: boolean): void {
    const p = this.player;
    switch (cmd.type) {
      case 'toggle':
        if (p) {
          if (this.playing) p.pauseVideo();
          else p.playVideo();
        }
        this.showFlash(this.playing ? 'Pausa' : 'Reproducir');
        break;
      case 'next':
        this.step(1);
        this.showFlash('Siguiente');
        break;
      case 'prev':
        this.step(-1);
        this.showFlash('Anterior');
        break;
      case 'volume':
        if (!fromGesture) this.gestures.volume = cmd.value;
        p?.setVolume(cmd.value);
        this.setVolumeUi(cmd.value);
        break;
      case 'like':
        this.like();
        break;
    }
  }

  private setVolumeUi(v: number): void {
    this.volFill.style.width = `${v}%`;
    this.volText.textContent = String(v);
    this.volFill.parentElement?.parentElement?.setAttribute('aria-valuenow', String(v));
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
    const title = this.player?.getVideoData?.().title;
    this.msg.textContent = title ? `Te gustó: ${title}` : 'Te gustó esta canción';
  }
}
