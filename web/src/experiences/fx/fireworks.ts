/**
 * Fuegos artificiales de corazones en canvas 2D: cohetes que suben y estallan en una figura de
 * corazón, chispas y corazoncitos que caen. Los sprites se pintan una vez por color y se reutilizan,
 * y el número de partículas tiene tope para que el cuadro no se caiga en equipos modestos.
 */

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  sprite: HTMLCanvasElement;
  spin: number;
  rot: number;
  drag: number;
  gravity: number;
}

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ty: number;
  color: number;
}

const MAX_SPARKS = 1600;
export const FIREWORK_COLORS = ['#ff7aa8', '#ffc66d', '#9d8cff', '#ff9ec4', '#fff2f7', '#7ee0b5'];

function heartPath(c: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  c.beginPath();
  c.moveTo(cx, cy + s * 0.35);
  c.bezierCurveTo(cx - s * 1.1, cy - s * 0.35, cx - s * 0.45, cy - s * 1.05, cx, cy - s * 0.45);
  c.bezierCurveTo(cx + s * 0.45, cy - s * 1.05, cx + s * 1.1, cy - s * 0.35, cx, cy + s * 0.35);
  c.closePath();
}

function makeSprite(color: string, kind: 'heart' | 'dot' | 'star'): HTMLCanvasElement {
  const S = 48;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const c = cv.getContext('2d')!;
  c.shadowColor = color;
  c.shadowBlur = 10;
  c.fillStyle = color;
  if (kind === 'heart') {
    heartPath(c, S / 2, S / 2 + 4, 15);
    c.fill();
  } else if (kind === 'star') {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 6 : 15;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      c.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
  } else {
    const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.shadowBlur = 0;
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
  }
  return cv;
}

/** Punto de la curva paramétrica del corazón (t en [0, 2pi)), con y hacia abajo y escala ~1. */
export function heartCurve(t: number): [number, number] {
  const x = 16 * Math.sin(t) ** 3;
  const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
  return [x / 16, -y / 16];
}

export class Fireworks {
  private sparks: Spark[] = [];
  private rockets: Rocket[] = [];
  private readonly ctx: CanvasRenderingContext2D;
  private readonly hearts: HTMLCanvasElement[];
  private readonly dots: HTMLCanvasElement[];
  private readonly stars: HTMLCanvasElement[];
  /** Escala en px CSS (se actualiza con el tamaño del escenario). */
  unit = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly colors: string[] = FIREWORK_COLORS,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.hearts = colors.map((c) => makeSprite(c, 'heart'));
    this.dots = colors.map((c) => makeSprite(c, 'dot'));
    this.stars = colors.map((c) => makeSprite(c, 'star'));
  }

  get active(): boolean {
    return this.sparks.length > 0 || this.rockets.length > 0;
  }

  private add(s: Spark): void {
    if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
    this.sparks.push(s);
  }

  /** Estallido en forma de corazón (con corazoncitos y chispas) centrado en (x, y), px CSS. */
  burst(x: number, y: number, radius = 160, color = Math.floor(Math.random() * this.colors.length)): void {
    const n = 90;
    for (let i = 0; i < n; i++) {
      const [hx, hy] = heartCurve((i / n) * Math.PI * 2);
      const sp = radius * (0.9 + Math.random() * 0.2);
      const useHeart = i % 3 === 0;
      this.add({
        x,
        y,
        vx: hx * sp * 1.6,
        vy: hy * sp * 1.6,
        life: 0,
        max: 1.4 + Math.random() * 0.6,
        size: useHeart ? 16 + Math.random() * 8 : 14 + Math.random() * 6,
        sprite: useHeart ? this.hearts[(color + (i % 2)) % this.hearts.length]! : this.dots[color % this.dots.length]!,
        spin: (Math.random() - 0.5) * 2,
        rot: 0,
        drag: 2.1,
        gravity: 70,
      });
    }
    // Chispas sueltas alrededor.
    for (let i = 0; i < 50; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = radius * (0.4 + Math.random() * 1.4);
      this.add({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0,
        max: 0.7 + Math.random() * 0.8,
        size: 8 + Math.random() * 8,
        sprite: this.dots[Math.floor(Math.random() * this.dots.length)]!,
        spin: 0,
        rot: 0,
        drag: 1.6,
        gravity: 120,
      });
    }
  }

  /** Lluvia de corazoncitos y estrellas desde un punto (px CSS). */
  sprinkle(x: number, y: number, count = 40, kind: 'heart' | 'star' = 'heart'): void {
    const set = kind === 'heart' ? this.hearts : this.stars;
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
      const sp = 120 + Math.random() * 260;
      this.add({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0,
        max: 1.2 + Math.random() * 0.9,
        size: 12 + Math.random() * 14,
        sprite: set[Math.floor(Math.random() * set.length)]!,
        spin: (Math.random() - 0.5) * 4,
        rot: Math.random() * 6,
        drag: 1.2,
        gravity: 220,
      });
    }
  }

  /** Lanza un cohete desde abajo que estalla a la altura `ty` (px CSS). */
  launch(x: number, ty: number, fromY: number): void {
    const dur = 0.75 + Math.random() * 0.25;
    this.rockets.push({ x, y: fromY, vx: (Math.random() - 0.5) * 40, vy: (ty - fromY) / dur, ty, color: Math.floor(Math.random() * this.colors.length) });
  }

  /** Avanza la simulación `dt` segundos y dibuja. `dpr` es la escala del lienzo. */
  step(dt: number, dpr: number): void {
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalCompositeOperation = 'lighter';

    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i]!;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      // Estela.
      this.add({ x: r.x, y: r.y, vx: (Math.random() - 0.5) * 20, vy: 30, life: 0, max: 0.45, size: 10, sprite: this.dots[r.color]!, spin: 0, rot: 0, drag: 2, gravity: 40 });
      if (r.y <= r.ty) {
        this.rockets.splice(i, 1);
        this.burst(r.x, r.y, (90 + Math.random() * 80) * this.unit, r.color);
      }
    }

    const alive: Spark[] = [];
    for (const s of this.sparks) {
      s.life += dt;
      if (s.life >= s.max) continue;
      const k = Math.exp(-s.drag * dt);
      s.vx *= k;
      s.vy = s.vy * k + s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.spin * dt;
      const u = s.life / s.max;
      const alpha = u < 0.1 ? u / 0.1 : 1 - (u - 0.1) / 0.9;
      // Parpadeo al final, como chispa.
      c.globalAlpha = Math.max(0, alpha) * (u > 0.7 ? 0.6 + 0.4 * Math.sin(s.life * 40) : 1);
      const size = s.size * (1 - u * 0.4);
      if (s.rot !== 0) {
        c.save();
        c.translate(s.x, s.y);
        c.rotate(s.rot);
        c.drawImage(s.sprite, -size / 2, -size / 2, size, size);
        c.restore();
      } else {
        c.drawImage(s.sprite, s.x - size / 2, s.y - size / 2, size, size);
      }
      alive.push(s);
    }
    this.sparks = alive;
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  clear(): void {
    this.sparks = [];
    this.rockets = [];
  }
}

export { heartPath };
