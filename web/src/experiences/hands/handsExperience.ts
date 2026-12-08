/**
 * Corazón con las manos: al formar un corazón con las dos manos se ilumina su contorno,
 * estallan fuegos artificiales de corazones y aparece una frase. El aplauso lanza otra ráfaga.
 * Cada corazón nuevo cuenta y cambia la frase.
 */
import type { HeartShape } from '../../core/motion';
import { pickPhrase } from '../../personal/phrases';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon, specialIcon } from '../../ui/icons';
import { Fireworks } from '../fx/fireworks';
import { penguin } from '../../ui/penguin';
import './hands.css';
import { PhraseBanner } from '../fx/phrase';
import { HANDS_META } from '../metas';
import type { Experience, ExperienceContext } from '../types';

type Pt = [number, number];

export class HandsExperience implements Experience {
  readonly id = HANDS_META.id;
  readonly title = HANDS_META.title;
  readonly legend = HANDS_META.legend;

  private d = new Disposer();
  private raf = 0;

  mount(ctx: ExperienceContext): void {
    const { stage, engine, hud, personal } = ctx;
    const glowCanvas = stage.createLayer('hands-glow');
    const fxCanvas = stage.createLayer('hands-fx');
    const gctx = glowCanvas.getContext('2d')!;
    const fw = new Fireworks(fxCanvas);
    this.d.add(() => {
      glowCanvas.remove();
      fxCanvas.remove();
    });

    let count = 0;
    let phrase: string | undefined;
    const countText = h('span', {}, 'Corazones: 0');
    const counter = h('div', { class: 'hands-counter glass', 'aria-live': 'polite' }, h('span', { html: icon('heart', 18) }), countText);
    const hint = h('div', { class: 'hands-hint glass' }, h('span', { html: specialIcon('heart_hands', 72) }), h('p', {}, 'Junta las puntas de los índices arriba y las de los pulgares abajo para formar un corazón'));
    const banner = new PhraseBanner();
    const fireBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: `${icon('sparkle', 16)}<span>Fuegos artificiales</span>` });
    const heartBtn = h('button', { class: 'btn btn-primary btn-sm', type: 'button', html: `${icon('heart', 16)}<span>Hacer un corazón</span>` });
    const actions = h('div', { class: 'hands-actions' }, fireBtn, heartBtn);
    // Combo: corazones encadenados (menos de 7 s entre uno y otro).
    const comboText = h('span', {}, '');
    const combo = h('div', { class: 'hands-combo', 'aria-hidden': 'true' }, h('span', { html: icon('sparkle', 18) }), comboText);
    const pengu = h('div', { class: 'hands-penguin', 'aria-hidden': 'true', html: penguin({ size: 84, bow: true, wave: true }) });
    let comboN = 0;
    let lastHeartAt = 0;
    const COMBO_WORDS = ['', '', 'Doble', 'Triple', 'Cuádruple'];
    const pop = (el: HTMLElement) => {
      el.classList.remove('is-on');
      void el.offsetWidth;
      el.classList.add('is-on');
    };
    hud.append(counter, hint, banner.el, actions, combo, pengu);
    this.d.add(() => {
      combo.remove();
      pengu.remove();
      counter.remove();
      hint.remove();
      banner.el.remove();
      actions.remove();
    });

    const fireAround = (cx: number, cy: number, n: number) => {
      if (prefersReducedMotion()) {
        fw.burst(cx, cy, 120 * fw.unit);
        return;
      }
      for (let i = 0; i < n; i++) {
        const x = stage.width * (0.15 + 0.7 * Math.random());
        const ty = stage.height * (0.15 + 0.3 * Math.random());
        window.setTimeout(() => fw.launch(x, ty, stage.height + 10), i * 140);
      }
      fw.burst(cx, cy, 150 * fw.unit);
    };

    const celebrate = (center: Pt) => {
      count++;
      countText.textContent = `Corazones: ${count}`;
      counter.classList.remove('is-bump');
      void counter.offsetWidth;
      counter.classList.add('is-bump');
      phrase = pickPhrase(personal.phrases ?? [], phrase);
      banner.show(phrase);
      hint.classList.add('is-hidden');
      const now = performance.now();
      comboN = now - lastHeartAt < 7000 ? comboN + 1 : 1;
      lastHeartAt = now;
      fireAround(center[0], center[1], 4 + Math.min(4, comboN - 1));
      fw.sprinkle(center[0], center[1], 36, 'heart');
      if (comboN >= 2) {
        comboText.textContent = `${COMBO_WORDS[comboN] ?? 'Combo'} corazón x${comboN}`;
        pop(combo);
        // Estrellas además de corazones al encadenar.
        fw.sprinkle(center[0] - 80 * fw.unit, center[1], 20 + comboN * 4, 'star');
        fw.sprinkle(center[0] + 80 * fw.unit, center[1], 20 + comboN * 4, 'star');
      }
      if (comboN >= 3) pop(pengu);
    };

    this.d.add(
      engine.bus.on('heart', (e) => {
        if (e.phase !== 'start' || !e.shape) return;
        celebrate(stage.toPx(...e.shape.center));
      }),
    );
    this.d.add(
      engine.bus.on('clap', (e) => {
        const [x, y] = stage.toPx(...e.at);
        fireAround(x, Math.min(y, stage.height * 0.6), 5);
      }),
    );
    fireBtn.addEventListener('click', () => fireAround(stage.width / 2, stage.height * 0.4, 5));
    heartBtn.addEventListener('click', () => celebrate([stage.width / 2, stage.height * 0.42]));
    // Respaldo con mouse o dedo: tocar el escenario lanza un estallido ahí.
    this.d.listen(stage.el, 'pointerdown', ((ev: PointerEvent) => {
      const r = stage.el.getBoundingClientRect();
      fw.burst(ev.clientX - r.left, ev.clientY - r.top, 130 * fw.unit);
    }) as EventListener);

    // Contorno del corazón: se suaviza entre cuadros y brilla según el avance.
    let outline: Pt[] | null = null;
    let glow = 0;
    let last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (glowCanvas.width !== Math.round(stage.width * stage.dpr)) {
        stage.sizeCanvas(glowCanvas);
        stage.sizeCanvas(fxCanvas);
      }
      fw.unit = Math.max(0.6, Math.min(1.6, Math.min(stage.width, stage.height) / 700));
      const m = engine.motion;
      const shape: HeartShape | null = m.heartShape;
      const target = m.heartActive ? 1 : m.heartProgress * 0.6;
      glow += (target - glow) * Math.min(1, dt * 6);
      if (shape) {
        const px = shape.outline.map((p) => stage.toPx(p[0], p[1]));
        outline = outline && outline.length === px.length ? outline.map((p, i) => [p[0] + (px[i]![0] - p[0]) * 0.5, p[1] + (px[i]![1] - p[1]) * 0.5] as Pt) : px;
      }
      drawGlow(gctx, glowCanvas, stage.dpr, outline, glow, now / 1000);
      if (glow < 0.01 && !shape) outline = null;
      fw.step(dt, stage.dpr);
    };
    this.raf = requestAnimationFrame(loop);
    this.d.add(() => cancelAnimationFrame(this.raf));
  }

  unmount(): void {
    this.d.dispose();
  }
}

/** Contorno luminoso y relleno tenue entre las manos. */
function drawGlow(c: CanvasRenderingContext2D, cv: HTMLCanvasElement, dpr: number, outline: Pt[] | null, glow: number, time: number): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cv.width, cv.height);
  if (!outline || glow < 0.01) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pulse = 1 + 0.08 * Math.sin(time * 6);
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  smoothClosed(c, outline);
  const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length;
  const cy = outline.reduce((s, p) => s + p[1], 0) / outline.length;
  const r = Math.max(...outline.map((p) => Math.hypot(p[0] - cx, p[1] - cy)));
  const g = c.createRadialGradient(cx, cy, 0, cx, cy, r * 1.1);
  g.addColorStop(0, `rgba(255, 198, 109, ${0.45 * glow})`);
  g.addColorStop(1, `rgba(255, 122, 168, ${0.18 * glow})`);
  c.fillStyle = g;
  c.fill();
  c.shadowColor = 'rgba(255, 122, 168, 0.95)';
  c.shadowBlur = 28 * glow * pulse;
  c.strokeStyle = `rgba(255, 122, 168, ${0.9 * glow})`;
  c.lineWidth = 10 * glow * pulse;
  c.stroke();
  c.shadowBlur = 0;
  c.strokeStyle = `rgba(255, 245, 250, ${glow})`;
  c.lineWidth = 3;
  c.stroke();
  c.restore();
}

/** Curva cerrada suave (Catmull-Rom) por los puntos. */
function smoothClosed(c: CanvasRenderingContext2D, pts: Pt[]): void {
  const n = pts.length;
  c.beginPath();
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = pts[(i + 2) % n]!;
    if (i === 0) c.moveTo(p1[0], p1[1]);
    c.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  c.closePath();
}
