/** Sprites pre-renderizados para la lluvia: se dibujan una vez y luego solo se copian. */

export const PETAL_COLORS = ['#ff9fc0', '#ff7aa8', '#ffc0d6', '#ffd7a8'];
export const HEART_COLORS = ['#ff7aa8', '#ff5d8f', '#ffc66d', '#c9a8ff'];

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Tamaño de referencia (px CSS) al que se dibujó. */
  size: number;
}

function make(size: number, pad: number, draw: (c: CanvasRenderingContext2D, s: number) => void): Sprite {
  const dpr = 2;
  const full = size + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(full * dpr);
  canvas.height = Math.ceil(full * dpr);
  const c = canvas.getContext('2d')!;
  c.scale(dpr, dpr);
  c.translate(full / 2, full / 2);
  draw(c, size);
  return { canvas, size: full };
}

export function heartPath(c: CanvasRenderingContext2D, s: number): void {
  // Corazón centrado en (0,0) de ancho ~s.
  const k = s / 2;
  c.beginPath();
  c.moveTo(0, k * 0.75);
  c.bezierCurveTo(-k * 1.25, -k * 0.05, -k * 0.75, -k * 1.05, 0, -k * 0.45);
  c.bezierCurveTo(k * 0.75, -k * 1.05, k * 1.25, -k * 0.05, 0, k * 0.75);
  c.closePath();
}

export function petalSprite(color: string): Sprite {
  return make(24, 6, (c, s) => {
    const g = c.createLinearGradient(-s / 2, 0, s / 2, 0);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(255,255,255,0.85)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, -s / 2);
    c.bezierCurveTo(s * 0.45, -s * 0.3, s * 0.35, s * 0.35, 0, s / 2);
    c.bezierCurveTo(-s * 0.35, s * 0.35, -s * 0.45, -s * 0.3, 0, -s / 2);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, -s * 0.35);
    c.lineTo(0, s * 0.35);
    c.stroke();
  });
}

export function heartSprite(color: string): Sprite {
  return make(24, 10, (c, s) => {
    c.shadowColor = color;
    c.shadowBlur = 8;
    c.fillStyle = color;
    heartPath(c, s);
    c.fill();
    c.shadowBlur = 0;
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.beginPath();
    c.ellipse(-s * 0.2, -s * 0.15, s * 0.1, s * 0.06, -0.6, 0, Math.PI * 2);
    c.fill();
  });
}

/** Cápsula de luz: halo radial cálido con un núcleo en forma de píldora. */
export function capsuleSprite(): Sprite {
  return make(92, 26, (c, s) => {
    const halo = c.createRadialGradient(0, 0, 0, 0, 0, s * 0.75);
    halo.addColorStop(0, 'rgba(255, 214, 150, 0.55)');
    halo.addColorStop(0.45, 'rgba(255, 122, 168, 0.22)');
    halo.addColorStop(1, 'rgba(255, 122, 168, 0)');
    c.fillStyle = halo;
    c.beginPath();
    c.arc(0, 0, s * 0.75, 0, Math.PI * 2);
    c.fill();
    const w = s * 0.62;
    const hh = s * 0.3;
    const body = c.createLinearGradient(0, -hh, 0, hh);
    body.addColorStop(0, 'rgba(255, 250, 240, 0.98)');
    body.addColorStop(0.55, 'rgba(255, 198, 109, 0.95)');
    body.addColorStop(1, 'rgba(255, 122, 168, 0.95)');
    c.fillStyle = body;
    c.beginPath();
    c.roundRect(-w / 2, -hh / 2, w, hh, hh / 2);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = 1.5;
    c.stroke();
    // Pequeño corazón dentro, como sello.
    c.fillStyle = 'rgba(140, 30, 80, 0.75)';
    c.save();
    c.translate(0, 1);
    heartPath(c, hh * 0.62);
    c.fill();
    c.restore();
  });
}
