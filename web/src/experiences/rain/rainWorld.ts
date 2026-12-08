/**
 * Física de la lluvia de frases, sin DOM: un pool fijo de objetos que caen, una canasta
 * (la palma) que los atrapa y pruebas de toque. Todo en píxeles CSS del escenario.
 * Se mantiene pura para poder probarla y para no crear objetos por cuadro.
 */

export type Weather = 'petalos' | 'corazones' | 'estrellas';
export const WEATHERS: readonly Weather[] = ['petalos', 'corazones', 'estrellas'];
export const WEATHER_NAMES: Record<Weather, string> = {
  petalos: 'Pétalos',
  corazones: 'Nieve de corazones',
  estrellas: 'Estrellas fugaces',
};

export type DropKind = 'petal' | 'heart' | 'star' | 'capsule';

export interface Drop {
  active: boolean;
  kind: DropKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  size: number;
  /** Fase para el vaivén lateral. */
  phase: number;
  /** Índice de color dentro de la paleta del clima. */
  hue: number;
  /** Frase de la cápsula (vacía en los demás). */
  phrase: string;
  /** true mientras está dentro de la canasta. */
  caught: boolean;
  /** Desplazamiento respecto al centro de la canasta cuando está atrapada. */
  ox: number;
  oy: number;
}

export interface Basket {
  x: number;
  y: number;
  /** Ancho total en px. */
  width: number;
}

export interface WorldOptions {
  capacity?: number;
  /** Ambiente (no cápsulas) por segundo. */
  ambientRate?: number;
  /** Segundos entre cápsulas. */
  capsuleEvery?: number;
  /** Máximo de cápsulas en el aire a la vez. */
  maxCapsules?: number;
  /** Menos movimiento: sin giro ni vaivén y caída más lenta. */
  reduced?: boolean;
}

export type Rng = () => number;

const DEFAULTS: Required<WorldOptions> = { capacity: 64, ambientRate: 7, capsuleEvery: 2.4, maxCapsules: 3, reduced: false };

export class RainWorld {
  readonly drops: Drop[];
  readonly opts: Required<WorldOptions>;
  weather: Weather = 'petalos';
  width = 1;
  height = 1;
  private ambientAcc = 0;
  private capsuleAcc = 0;

  constructor(
    opts: WorldOptions = {},
    private readonly nextPhrase: () => string,
    private readonly rng: Rng = Math.random,
  ) {
    this.opts = { ...DEFAULTS, ...opts };
    this.drops = Array.from({ length: this.opts.capacity }, () => blank());
    // La primera cápsula llega pronto, para que se entienda el juego.
    this.capsuleAcc = this.opts.capsuleEvery * 0.6;
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
  }

  get activeCount(): number {
    let n = 0;
    for (const d of this.drops) if (d.active) n++;
    return n;
  }

  /** Toma un objeto libre del pool, o null si está lleno (nunca crea objetos nuevos). */
  acquire(): Drop | null {
    for (const d of this.drops) if (!d.active) return d;
    return null;
  }

  private countFalling(kind: DropKind): number {
    let n = 0;
    for (const d of this.drops) if (d.active && !d.caught && d.kind === kind) n++;
    return n;
  }

  spawn(kind: DropKind): Drop | null {
    const d = this.acquire();
    if (!d) return null;
    const r = this.rng;
    const W = this.width;
    const slow = this.opts.reduced ? 0.6 : 1;
    d.active = true;
    d.kind = kind;
    d.caught = false;
    d.phrase = '';
    d.phase = r() * Math.PI * 2;
    d.hue = Math.floor(r() * 4);
    d.rot = r() * Math.PI * 2;
    d.vrot = this.opts.reduced ? 0 : (r() - 0.5) * 2.4;
    d.ox = 0;
    d.oy = 0;
    if (kind === 'capsule') {
      d.size = 46;
      d.x = W * (0.15 + r() * 0.7);
      d.y = -d.size;
      d.vx = 0;
      d.vy = (70 + r() * 30) * slow;
      d.vrot = 0;
      d.rot = 0;
      d.phrase = this.nextPhrase();
    } else if (kind === 'star') {
      // Estrellas fugaces: entran por arriba en diagonal, rápidas.
      d.size = 3 + r() * 3;
      d.x = W * (r() * 1.1 - 0.1);
      d.y = -20;
      const speed = (380 + r() * 260) * slow;
      d.vx = speed * 0.55;
      d.vy = speed;
    } else {
      d.size = kind === 'heart' ? 9 + r() * 9 : 10 + r() * 10;
      d.x = r() * W;
      d.y = -d.size * 2;
      d.vx = (r() - 0.5) * 30;
      d.vy = (kind === 'heart' ? 45 + r() * 45 : 60 + r() * 60) * slow;
    }
    return d;
  }

  private ambientKind(): DropKind {
    if (this.weather === 'corazones') return 'heart';
    if (this.weather === 'estrellas') return this.rng() < 0.35 ? 'star' : 'petal';
    return this.rng() < 0.15 ? 'heart' : 'petal';
  }

  /** Avanza la simulación `dt` segundos. La canasta (si hay) arrastra lo atrapado. */
  step(dt: number, t: number, basket: Basket | null): void {
    dt = Math.min(dt, 0.05);
    const rate = this.weather === 'estrellas' ? this.opts.ambientRate * 0.6 : this.opts.ambientRate;
    this.ambientAcc += dt * rate;
    while (this.ambientAcc >= 1) {
      this.ambientAcc -= 1;
      // Deja siempre lugar para las cápsulas.
      if (this.activeCount < this.opts.capacity - this.opts.maxCapsules - 2) this.spawn(this.ambientKind());
    }
    this.capsuleAcc += dt;
    if (this.capsuleAcc >= this.opts.capsuleEvery) {
      this.capsuleAcc = 0;
      if (this.countFalling('capsule') < this.opts.maxCapsules) this.spawn('capsule');
    }

    const sway = this.opts.reduced ? 0 : 1;
    for (const d of this.drops) {
      if (!d.active) continue;
      if (d.caught) {
        if (basket) {
          // Se acomoda dentro de la canasta con un poco de retraso (sensación de peso).
          const tx = basket.x + d.ox;
          const ty = basket.y + d.oy;
          const k = 1 - Math.exp(-dt * 18);
          d.x += (tx - d.x) * k;
          d.y += (ty - d.y) * k;
        } else {
          // Sin canasta lo atrapado vuelve a caer.
          d.caught = false;
          d.vy = 40;
        }
        continue;
      }
      if (d.kind === 'petal' || d.kind === 'heart') d.x += Math.sin(t * 1.3 + d.phase) * 22 * dt * sway;
      if (d.kind === 'capsule') d.x += Math.sin(t * 0.9 + d.phase) * 14 * dt * sway;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.vrot * dt;
      if (d.y - d.size * 2 > this.height || d.x < -80 || d.x > this.width + 80) d.active = false;
    }
  }

  /**
   * Atrapa lo que cae dentro de la canasta: horizontalmente dentro de su ancho y verticalmente
   * en una franja alrededor de la palma. Devuelve cuántas cápsulas nuevas atrapó.
   */
  catchInto(basket: Basket): Drop[] {
    const half = basket.width / 2;
    const got: Drop[] = [];
    for (const d of this.drops) {
      if (!d.active || d.caught || d.kind === 'star') continue;
      if (Math.abs(d.x - basket.x) > half) continue;
      const dy = d.y - basket.y;
      if (dy < -basket.width * 0.45 || dy > basket.width * 0.2) continue;
      d.caught = true;
      d.ox = Math.max(-half * 0.7, Math.min(half * 0.7, d.x - basket.x));
      d.oy = -Math.abs(d.ox) * 0.25 - (d.kind === 'capsule' ? 26 : 8);
      d.vx = 0;
      d.vy = 0;
      d.vrot = 0;
      if (d.kind === 'capsule') got.push(d);
    }
    return got;
  }

  /** Cápsulas dentro de la canasta, en orden de llegada no garantizado. */
  caughtCapsules(): Drop[] {
    return this.drops.filter((d) => d.active && d.caught && d.kind === 'capsule');
  }

  /** Vacía la canasta: devuelve las frases atrapadas y libera todo lo que tenía. */
  openBasket(): string[] {
    const phrases: string[] = [];
    for (const d of this.drops) {
      if (!d.active || !d.caught) continue;
      if (d.kind === 'capsule') phrases.push(d.phrase);
      d.active = false;
      d.caught = false;
    }
    return phrases;
  }

  /** Cápsula que cae (no atrapada) más cercana a (x, y) dentro de su radio más `pad`. */
  hitCapsule(x: number, y: number, pad = 12): Drop | null {
    let best: Drop | null = null;
    let bestD = Infinity;
    for (const d of this.drops) {
      if (!d.active || d.caught || d.kind !== 'capsule') continue;
      const dist = Math.hypot(d.x - x, d.y - y);
      if (dist <= d.size + pad && dist < bestD) {
        best = d;
        bestD = dist;
      }
    }
    return best;
  }

  release(d: Drop): void {
    d.active = false;
    d.caught = false;
  }

  nextWeather(): Weather {
    const i = WEATHERS.indexOf(this.weather);
    this.weather = WEATHERS[(i + 1) % WEATHERS.length]!;
    return this.weather;
  }

  clear(): void {
    for (const d of this.drops) d.active = false;
  }
}

function blank(): Drop {
  return { active: false, kind: 'petal', x: 0, y: 0, vx: 0, vy: 0, rot: 0, vrot: 0, size: 0, phase: 0, hue: 0, phrase: '', caught: false, ox: 0, oy: 0 };
}

/** Ancho de la canasta a partir de los nudillos del índice y el meñique (px), con mínimo. */
export function basketWidth(knuckleSpanPx: number): number {
  return Math.max(90, Math.min(360, knuckleSpanPx * 2.4));
}
