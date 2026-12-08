/**
 * Lógica pura de los pinceles, la simetría y el historial del dibujo libre.
 * Sin DOM: se puede probar en Node. Las funciones de pintado reciben un contexto 2D.
 */

export type Brush = 'line' | 'rainbow' | 'glitter' | 'calligraphy' | 'tulip' | 'heart' | 'star' | 'penguin';
export type Background = 'video' | 'slate' | 'paper' | 'sky';
export type Symmetry = 1 | 2 | 4 | 8;

export const BRUSHES: { id: Brush; name: string }[] = [
  { id: 'line', name: 'Neón' },
  { id: 'rainbow', name: 'Arcoíris' },
  { id: 'glitter', name: 'Brillos' },
  { id: 'calligraphy', name: 'Caligrafía' },
  { id: 'tulip', name: 'Tulipanes' },
  { id: 'heart', name: 'Corazones' },
  { id: 'star', name: 'Estrellas' },
  { id: 'penguin', name: 'Pingüinos' },
];

export const BACKGROUNDS: { id: Background; name: string }[] = [
  { id: 'video', name: 'Cámara' },
  { id: 'slate', name: 'Pizarra' },
  { id: 'paper', name: 'Papel lavanda' },
  { id: 'sky', name: 'Cielo estrellado' },
];

export const SYMMETRIES: { id: Symmetry; name: string }[] = [
  { id: 1, name: 'Sin espejo' },
  { id: 2, name: '2 ejes' },
  { id: 4, name: '4 ejes' },
  { id: 8, name: '8 ejes' },
];

/** Paleta ampliada en tonos lila, rosa y dorado. */
export const PALETTE = ['#c9a2ff', '#9b6bff', '#e2cfff', '#d58cff', '#ff9fd0', '#ff6fae', '#ffc2e2', '#ffd27f', '#f5b94a', '#fff1c9', '#7ee0b5', '#6fd6ff', '#f7f1ff'];

export function isStamp(b: Brush | undefined): b is 'tulip' | 'heart' | 'star' | 'penguin' {
  return b === 'tulip' || b === 'heart' || b === 'star' || b === 'penguin';
}

/**
 * Copias de un trazo según la simetría, en coordenadas normalizadas [x0,y0,...].
 * El espejo se calcula en píxeles alrededor del centro para no deformar con pantallas no cuadradas.
 * n ejes = n/2 rotaciones, cada una con su reflejo (grupo diédrico); 1 = sin espejo.
 */
export function symmetryCopies(pts: readonly number[], n: Symmetry, W: number, H: number): number[][] {
  if (n === 1) return [pts.slice()];
  const k = n / 2;
  const cx = W / 2;
  const cy = H / 2;
  const out: number[][] = [];
  for (let r = 0; r < k; r++) {
    const a = (r * 2 * Math.PI) / k;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    for (const mirror of [false, true]) {
      const copy: number[] = new Array(pts.length);
      for (let i = 0; i < pts.length; i += 2) {
        let x = pts[i]! * W - cx;
        const y = pts[i + 1]! * H - cy;
        if (mirror) x = -x;
        copy[i] = (x * cos - y * sin + cx) / W;
        copy[i + 1] = (x * sin + y * cos + cy) / H;
      }
      out.push(copy);
    }
  }
  return out;
}

/** Tono del arcoíris según la distancia recorrida (px) desde el inicio del trazo. */
export function rainbowHue(distance: number, start = 270): number {
  return (((start + distance * 0.7) % 360) + 360) % 360;
}

/**
 * Grosor por segmento para la caligrafía: más rápido (puntos más separados) = más fino.
 * Se suaviza para que el trazo no tiemble. Devuelve un valor por segmento (n/2 - 1).
 */
export function calligraphyWidths(pts: readonly number[], W: number, H: number, base: number): number[] {
  const out: number[] = [];
  let prev = base;
  for (let i = 2; i < pts.length; i += 2) {
    const d = Math.hypot((pts[i]! - pts[i - 2]!) * W, (pts[i + 1]! - pts[i - 1]!) * H);
    const target = base * Math.min(1.8, Math.max(0.3, 1.8 - d / 22));
    prev = prev + (target - prev) * 0.35;
    out.push(prev);
  }
  return out;
}

/** Puntos de estampado cada `gap` px a lo largo del trazo (en px). */
export function stampPositions(pts: readonly number[], W: number, H: number, gap: number): [number, number][] {
  const out: [number, number][] = [];
  if (pts.length < 2 || gap <= 0) return out;
  out.push([pts[0]! * W, pts[1]! * H]);
  let carry = 0;
  for (let i = 2; i < pts.length; i += 2) {
    const x0 = pts[i - 2]! * W, y0 = pts[i - 1]! * H, x1 = pts[i]! * W, y1 = pts[i + 1]! * H;
    const seg = Math.hypot(x1 - x0, y1 - y0);
    let d = gap - carry;
    while (d <= seg) {
      const u = seg > 0 ? d / seg : 0;
      out.push([x0 + (x1 - x0) * u, y0 + (y1 - y0) * u]);
      d += gap;
    }
    carry = seg - (d - gap);
  }
  return out;
}

/** Pseudoaleatorio estable (0..1) para que un trazo se redibuje igual. */
export function hash01(a: number, b: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Oscurece un color #rrggbb hacia ciruela, para que el trazo se lea sobre papel claro. */
export function inkColor(hex: string, amount = 0.45): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const v = parseInt(m[1]!, 16);
  const mix = (c: number, t: number) => Math.round(c + (t - c) * amount);
  const r = mix((v >> 16) & 255, 0x2a);
  const g = mix((v >> 8) & 255, 0x12);
  const b = mix(v & 255, 0x4a);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Historial de trazos con deshacer. Cada entrada puede ser un trazo con simetría. */
export class StrokeHistory<T> {
  private items: T[] = [];
  get length(): number {
    return this.items.length;
  }
  get all(): readonly T[] {
    return this.items;
  }
  push(item: T): void {
    this.items.push(item);
  }
  /** Quita y devuelve el último trazo, o null si no hay. */
  undo(): T | null {
    return this.items.pop() ?? null;
  }
  clear(): T[] {
    const out = this.items;
    this.items = [];
    return out;
  }
}

/** Dibuja un sello centrado en (0,0) de tamaño `size` px. El color se usa para el relleno principal. */
export function drawStamp(c: CanvasRenderingContext2D, kind: 'tulip' | 'heart' | 'star' | 'penguin', size: number, color: string): void {
  const k = size / 2;
  c.fillStyle = color;
  c.beginPath();
  if (kind === 'heart') {
    c.moveTo(0, k * 0.7);
    c.bezierCurveTo(-k * 1.5, -k * 0.3, -k * 0.6, -k * 1.3, 0, -k * 0.5);
    c.bezierCurveTo(k * 0.6, -k * 1.3, k * 1.5, -k * 0.3, 0, k * 0.7);
    c.fill();
  } else if (kind === 'star') {
    for (let j = 0; j < 10; j++) {
      const r = j % 2 ? size * 0.22 : size * 0.55;
      const a = -Math.PI / 2 + (j * Math.PI) / 5;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
  } else if (kind === 'tulip') {
    // Tallo y hoja.
    c.strokeStyle = '#7ee0b5';
    c.lineWidth = Math.max(1.2, size * 0.08);
    c.lineCap = 'round';
    c.moveTo(0, k * 0.1);
    c.lineTo(0, k * 1.1);
    c.stroke();
    c.beginPath();
    c.fillStyle = '#7ee0b5';
    c.ellipse(k * 0.28, k * 0.75, k * 0.32, k * 0.12, -0.7, 0, Math.PI * 2);
    c.fill();
    // Flor: tres pétalos.
    c.beginPath();
    c.fillStyle = color;
    c.moveTo(-k * 0.55, -k * 0.75);
    c.lineTo(-k * 0.25, -k * 0.35);
    c.lineTo(0, -k * 0.85);
    c.lineTo(k * 0.25, -k * 0.35);
    c.lineTo(k * 0.55, -k * 0.75);
    c.quadraticCurveTo(k * 0.65, k * 0.15, 0, k * 0.2);
    c.quadraticCurveTo(-k * 0.65, k * 0.15, -k * 0.55, -k * 0.75);
    c.fill();
  } else {
    // Pingüino pequeño: cuerpo, panza, ojos, pico, patas y un moño del color elegido.
    c.fillStyle = '#2a2148';
    c.ellipse(0, k * 0.05, k * 0.62, k * 0.85, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.fillStyle = '#fbf7ff';
    c.ellipse(0, k * 0.22, k * 0.42, k * 0.62, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.fillStyle = '#1a0f33';
    c.arc(-k * 0.17, -k * 0.32, k * 0.08, 0, Math.PI * 2);
    c.arc(k * 0.17, -k * 0.32, k * 0.08, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.fillStyle = '#ffd27f';
    c.moveTo(-k * 0.12, -k * 0.18);
    c.lineTo(k * 0.12, -k * 0.18);
    c.lineTo(0, -k * 0.02);
    c.closePath();
    c.fill();
    c.beginPath();
    c.ellipse(-k * 0.22, k * 0.9, k * 0.18, k * 0.08, 0, 0, Math.PI * 2);
    c.ellipse(k * 0.22, k * 0.9, k * 0.18, k * 0.08, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.fillStyle = color;
    c.moveTo(0, -k * 0.72);
    c.lineTo(-k * 0.34, -k * 0.92);
    c.lineTo(-k * 0.34, -k * 0.56);
    c.closePath();
    c.moveTo(0, -k * 0.72);
    c.lineTo(k * 0.34, -k * 0.92);
    c.lineTo(k * 0.34, -k * 0.56);
    c.closePath();
    c.fill();
  }
}

/** Pinta el fondo elegido (en px CSS; el contexto ya trae la escala). `video` deja transparente. */
export function paintBackground(c: CanvasRenderingContext2D, bg: Background, W: number, H: number): void {
  c.clearRect(0, 0, W, H);
  if (bg === 'video') return;
  if (bg === 'slate') {
    const g = c.createRadialGradient(W * 0.5, H * 0.4, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.75);
    g.addColorStop(0, '#2a2140');
    g.addColorStop(1, '#100b1c');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    // Polvo de gis.
    c.fillStyle = 'rgba(236, 224, 255, 0.05)';
    for (let i = 0; i < 260; i++) c.fillRect(hash01(i, 1) * W, hash01(i, 2) * H, 1.5, 1.5);
  } else if (bg === 'paper') {
    c.fillStyle = '#efe6ff';
    c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(155, 107, 255, 0.16)';
    c.lineWidth = 1;
    for (let y = 48; y < H; y += 34) {
      c.beginPath();
      c.moveTo(0, y + 0.5);
      c.lineTo(W, y + 0.5);
      c.stroke();
    }
  } else {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b0620');
    g.addColorStop(0.6, '#24124a');
    g.addColorStop(1, '#3b1d5e');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 320; i++) {
      const r = hash01(i, 7);
      c.globalAlpha = 0.25 + r * 0.7;
      c.fillStyle = r > 0.9 ? '#ffd27f' : '#f7f1ff';
      c.beginPath();
      c.arc(hash01(i, 3) * W, hash01(i, 5) * H, 0.4 + r * 1.3, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }
}
