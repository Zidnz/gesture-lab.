/**
 * Álbum: las fotos en un carrusel 3D. Deslizar a la izquierda o derecha pasa de foto con un giro
 * de página; pellizco acerca la foto (con dos manos, el zoom sigue la separación); paz muestra u
 * oculta el pie de foto; mano abierta quieta inicia o detiene la presentación automática.
 */
import { pt, type TrackedHand } from '../../core/engine';
import { handSize } from '../../core/motion';
import { pickPhrase } from '../../personal/phrases';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { drawHoldRing, palmCenter } from '../hold';
import { ALBUM_META } from '../metas';
import type { Experience, ExperienceContext } from '../types';
import { Fireworks } from '../fx/fireworks';
import './album.css';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const SLIDE_MS = 4200;
const HOLD_MS = 1500;

/** Fecha legible a partir del nombre del archivo ("01-2026-06-19-carrusel.jpg" -> "19 de junio de 2026"). */
export function dateFromName(url: string): string | null {
  const name = decodeURIComponent(url.split('/').pop() ?? '');
  const m = /(\d{4})-(\d{2})-(\d{2})/.exec(name);
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${day} de ${MONTHS[month - 1]} de ${m[1]}`;
}

/** Pie de foto: el configurado, o la fecha del nombre, o una frase. */
export function captionFor(i: number, photos: readonly string[], captions: readonly string[] | undefined, phrases: readonly string[] | undefined): string {
  const c = captions?.[i]?.trim();
  if (c) return c;
  const d = dateFromName(photos[i] ?? '');
  if (d) return d;
  return pickPhrase(phrases && phrases.length > 0 ? [phrases[i % phrases.length]!] : []);
}

export class AlbumExperience implements Experience {
  readonly id = ALBUM_META.id;
  readonly title = ALBUM_META.title;
  readonly legend = ALBUM_META.legend;

  private d = new Disposer();
  private raf = 0;
  private slideTimer = 0;

  mount(ctx: ExperienceContext): void {
    const { stage, engine, hud, personal } = ctx;
    const photos = personal.photos;
    const n = photos.length;
    const fallbackPhrase = pickPhrase(personal.phrases ?? []);
    const captionText = photos.map((_, i) => {
      const c = captionFor(i, photos, personal.captions, personal.phrases);
      return c || fallbackPhrase;
    });

    const cards = photos.map((src, i) => {
      const img = h('img', { alt: `Foto ${i + 1} de ${n}`, decoding: 'async', draggable: 'false' });
      img.dataset.src = src;
      const cap = h('figcaption', { class: 'album-caption' }, captionText[i]!);
      return h('figure', { class: 'album-card', 'aria-hidden': 'true' }, h('div', { class: 'album-photo' }, img), cap);
    });
    const track = h('div', { class: 'album-track' }, ...cards);
    const scene = h('div', { class: 'album-scene' }, track);
    const counter = h('p', { class: 'album-count mono', 'aria-live': 'polite' });
    const prevBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Foto anterior', html: icon('back', 18) });
    const nextBtn = h('button', { class: 'icon-btn portal-next', type: 'button', 'aria-label': 'Foto siguiente', html: icon('back', 18) });
    const capBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-pressed': 'true' }, 'Pie de foto');
    const zoomBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-pressed': 'false' }, 'Acercar');
    const playBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-pressed': 'false', html: `${icon('play', 16)}<span>Presentación</span>` });
    const progress = h('div', { class: 'album-progress', 'aria-hidden': 'true' }, h('span', {}));
    const bar = h('div', { class: 'album-bar glass' }, prevBtn, counter, nextBtn, h('span', { class: 'album-sep', 'aria-hidden': 'true' }), capBtn, zoomBtn, playBtn);
    const root = h('div', { class: 'album', role: 'region', 'aria-label': 'Álbum de fotos', 'aria-roledescription': 'carrusel' }, scene, progress, bar);
    hud.append(root);
    // El fondo oscurece el video pero queda debajo del esqueleto de la mano y del anillo de progreso.
    const backdrop = h('div', { class: 'album-backdrop', 'aria-hidden': 'true' });
    stage.layers.append(backdrop);
    this.d.add(() => {
      root.remove();
      backdrop.remove();
    });
    const ringCanvas = stage.createLayer('album-ring');
    const rctx = ringCanvas.getContext('2d')!;
    this.d.add(() => ringCanvas.remove());
    // Confeti de corazones al llegar a la última foto (encima del álbum).
    const fxCanvas = h('canvas', { class: 'album-fx', 'aria-hidden': 'true', style: 'position:absolute;inset:0;width:100%;height:100%;z-index:6' }) as HTMLCanvasElement;
    hud.append(fxCanvas);
    const fw = new Fireworks(fxCanvas);
    this.d.add(() => {
      fw.clear();
      fxCanvas.remove();
    });
    const celebrate = () => {
      if (prefersReducedMotion()) return;
      const w = stage.width;
      const hh = stage.height;
      fw.unit = Math.max(0.6, Math.min(1.6, Math.min(w, hh) / 700));
      fw.burst(w * 0.5, hh * 0.42, 150 * fw.unit);
      window.setTimeout(() => fw.sprinkle(w * 0.25, hh * 0.3, 30, 'heart'), 250);
      window.setTimeout(() => fw.sprinkle(w * 0.75, hh * 0.3, 30, 'star'), 450);
      for (let i = 0; i < 3; i++) window.setTimeout(() => fw.launch(w * (0.25 + i * 0.25), hh * (0.2 + (i % 2) * 0.1), hh + 10), 200 + i * 180);
    };
    let tiltX = 0;
    let tiltY = 0;
    let light = 0;

    let cur = 0;
    let showCaption = true;
    let zoom = 1;
    let zoomTarget = 1;
    let origin: [number, number] = [50, 50];
    let playing = false;

    const layout = () => {
      cards.forEach((card, i) => {
        let off = i - cur;
        // Carrusel circular: elige el camino más corto.
        if (off > n / 2) off -= n;
        if (off < -n / 2) off += n;
        const a = Math.abs(off);
        const near = a <= 3;
        const img = card.querySelector('img')!;
        if (a <= 2 && !img.src) img.src = img.dataset.src!;
        card.style.setProperty('--off', String(off));
        card.style.setProperty('--abs', String(a));
        card.classList.toggle('is-current', off === 0);
        card.classList.toggle('is-far', !near);
        card.setAttribute('aria-hidden', String(off !== 0));
      });
      counter.textContent = `${cur + 1} / ${n}`;
    };

    const setZoom = (z: number, o?: [number, number]) => {
      zoomTarget = Math.max(1, Math.min(3, z));
      if (o) origin = o;
      zoomBtn.setAttribute('aria-pressed', String(zoomTarget > 1.05));
      zoomBtn.textContent = zoomTarget > 1.05 ? 'Alejar' : 'Acercar';
    };

    const go = (delta: number) => {
      if (n === 0) return;
      cur = (cur + delta + n) % n;
      setZoom(1);
      root.classList.remove('turn-next', 'turn-prev');
      void root.offsetWidth;
      root.classList.add(delta > 0 ? 'turn-next' : 'turn-prev');
      layout();
      if (playing) restartSlide();
      if (cur === n - 1 && n > 1) celebrate();
    };

    const setCaption = (on: boolean) => {
      showCaption = on;
      root.classList.toggle('captions-off', !on);
      capBtn.setAttribute('aria-pressed', String(on));
    };

    const restartSlide = () => {
      window.clearTimeout(this.slideTimer);
      progress.classList.remove('is-running');
      void progress.offsetWidth;
      if (!playing) return;
      progress.classList.add('is-running');
      this.slideTimer = window.setTimeout(() => go(1), SLIDE_MS);
    };
    const setPlaying = (on: boolean) => {
      playing = on;
      root.classList.toggle('is-playing', on);
      playBtn.setAttribute('aria-pressed', String(on));
      playBtn.innerHTML = on ? `${icon('pause', 16)}<span>Detener</span>` : `${icon('play', 16)}<span>Presentación</span>`;
      restartSlide();
    };
    this.d.add(() => window.clearTimeout(this.slideTimer));

    prevBtn.addEventListener('click', () => go(-1));
    nextBtn.addEventListener('click', () => go(1));
    capBtn.addEventListener('click', () => setCaption(!showCaption));
    zoomBtn.addEventListener('click', () => setZoom(zoomTarget > 1.05 ? 1 : 2.2, [50, 50]));
    playBtn.addEventListener('click', () => setPlaying(!playing));
    this.d.listen(window, 'keydown', (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    });
    cards.forEach((card, i) =>
      card.addEventListener('click', () => {
        if (i !== cur) go(i - cur);
        else setZoom(zoomTarget > 1.05 ? 1 : 2.2, [50, 50]);
      }),
    );
    // Deslizar con el dedo en pantallas táctiles.
    let touchX: number | null = null;
    this.d.listen(scene, 'pointerdown', ((e: PointerEvent) => {
      touchX = e.clientX;
    }) as EventListener);
    this.d.listen(scene, 'pointerup', ((e: PointerEvent) => {
      if (touchX !== null && Math.abs(e.clientX - touchX) > 60) go(e.clientX < touchX ? 1 : -1);
      touchX = null;
    }) as EventListener);

    // Gestos.
    this.d.add(
      engine.bus.on('swipe', (e) => {
        if (e.label === 'pinch') return;
        resetHold();
        // Deslizar hacia la izquierda trae la siguiente foto (como pasar la página).
        if (e.dir === 'left') go(1);
        else if (e.dir === 'right') go(-1);
      }),
    );
    this.d.add(
      engine.bus.on('gesture', (e) => {
        if (e.label === 'peace') setCaption(!showCaption);
      }),
    );

    // Mano abierta quieta sostenida: presentación.
    let holdSince = 0;
    let holdFired = false;
    let holdStart: [number, number] = [0, 0];
    let holdHand: TrackedHand | null = null;
    const resetHold = () => {
      holdSince = 0;
      holdFired = false;
    };
    // Pellizco: con dos manos, zoom continuo; con una sola sostenida, alterna el acercamiento.
    let pinchBase: { dist: number; zoom: number } | null = null;
    let onePinchSince = 0;
    let onePinchDone = false;

    let last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (ringCanvas.width !== Math.round(stage.width * stage.dpr)) stage.sizeCanvas(ringCanvas);
      const f = engine.last;
      const hands = f?.hands ?? [];
      const aspect = f?.aspect ?? 16 / 9;

      // Presentación con la mano abierta quieta.
      const open = hands.find((x) => x.label === 'open_palm') ?? null;
      let holdFrac = 0;
      if (open && hands.length === 1) {
        const p = palmCenter(open);
        const size = handSize(open, aspect);
        if (holdSince === 0 || holdHand !== open || Math.hypot((p[0] - holdStart[0]) * aspect, p[1] - holdStart[1]) > 0.6 * size) {
          holdSince = now;
          holdStart = p;
          holdHand = open;
          holdFired = false;
        }
        holdFrac = holdFired ? 0 : Math.min(1, (now - holdSince) / HOLD_MS);
        if (!holdFired && holdFrac >= 1) {
          holdFired = true;
          holdFrac = 0;
          setPlaying(!playing);
        }
      } else resetHold();

      // Zoom con pellizco.
      const pinching = hands.filter((x) => x.label === 'pinch');
      if (pinching.length >= 2) {
        const a = pt(pinching[0]!, 8);
        const b = pt(pinching[1]!, 8);
        const dist = Math.hypot((a[0] - b[0]) * aspect, a[1] - b[1]);
        if (!pinchBase) pinchBase = { dist, zoom: zoomTarget };
        setZoom(pinchBase.zoom * (dist / Math.max(0.01, pinchBase.dist)), [50, 50]);
        onePinchSince = 0;
        onePinchDone = true;
      } else {
        pinchBase = null;
        if (pinching.length === 1) {
          if (onePinchSince === 0) onePinchSince = now;
          if (!onePinchDone && now - onePinchSince > 600) {
            onePinchDone = true;
            const [px, py] = pt(pinching[0]!, 8);
            setZoom(zoomTarget > 1.05 ? 1 : 2.2, [Math.max(10, Math.min(90, px * 100)), Math.max(10, Math.min(90, py * 100))]);
          }
        } else {
          onePinchSince = 0;
          onePinchDone = false;
        }
      }
      zoom += (zoomTarget - zoom) * Math.min(1, dt * (prefersReducedMotion() ? 60 : 8));
      const curCard = cards[cur];
      if (curCard) {
        const photo = curCard.querySelector<HTMLElement>('.album-photo img')!;
        photo.style.transform = `scale(${zoom.toFixed(3)})`;
        photo.style.transformOrigin = `${origin[0]}% ${origin[1]}%`;
      }
      cards.forEach((c, i) => {
        if (i !== cur) {
          const img = c.querySelector<HTMLElement>('.album-photo img')!;
          if (img.style.transform) img.style.transform = '';
        }
      });

      // Luz y relieve: la foto activa se inclina un poco hacia la mano y el brillo la sigue.
      const lead = hands[0];
      let hx = 0.5;
      let hy = 0.5;
      if (lead) {
        // En px de pantalla (ya con el espejo aplicado) para que la luz vaya hacia donde se ve la mano.
        const [px, py] = stage.toPx(...palmCenter(lead));
        hx = Math.max(0, Math.min(1, px / Math.max(1, stage.width)));
        hy = Math.max(0, Math.min(1, py / Math.max(1, stage.height)));
      }
      const tx = lead && zoomTarget <= 1.05 ? (0.5 - hy) * 10 : 0;
      const ty = lead && zoomTarget <= 1.05 ? (hx - 0.5) * 14 : 0;
      const kk = Math.min(1, dt * 6);
      tiltX += (tx - tiltX) * kk;
      tiltY += (ty - tiltY) * kk;
      light += ((lead ? 1 : 0) - light) * Math.min(1, dt * 3);
      if (curCard) {
        const ph = curCard.querySelector<HTMLElement>('.album-photo')!;
        ph.style.setProperty('--tilt-x', `${tiltX.toFixed(2)}deg`);
        ph.style.setProperty('--tilt-y', `${tiltY.toFixed(2)}deg`);
        ph.style.setProperty('--lx', `${(hx * 100).toFixed(1)}%`);
        ph.style.setProperty('--ly', `${(hy * 100).toFixed(1)}%`);
        ph.style.setProperty('--light', light.toFixed(3));
      }
      if (fxCanvas.width !== Math.round(stage.width * stage.dpr)) {
        fxCanvas.width = Math.round(stage.width * stage.dpr);
        fxCanvas.height = Math.round(stage.height * stage.dpr);
      }
      if (fw.active) fw.step(dt, stage.dpr);

      rctx.setTransform(1, 0, 0, 1, 0, 0);
      rctx.clearRect(0, 0, ringCanvas.width, ringCanvas.height);
      if (holdFrac > 0.08 && open) {
        rctx.setTransform(stage.dpr, 0, 0, stage.dpr, 0, 0);
        const [x, y] = stage.toPx(...palmCenter(open));
        drawHoldRing(rctx, x, y, 34, holdFrac, '#ffc66d');
      }
    };
    layout();
    setCaption(true);
    this.raf = requestAnimationFrame(loop);
    this.d.add(() => cancelAnimationFrame(this.raf));
  }

  unmount(): void {
    this.d.dispose();
  }
}
