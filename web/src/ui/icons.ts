/**
 * Iconos SVG de trazo simple. Las manos se dibujan a partir del mismo modelo cinemático
 * del simulador, así cada icono corresponde exactamente a la pose que se reconoce.
 */
import { gesturePose } from '../core/replay/poses';
import { rotateHand, solveHand } from '../core/replay/handModel';
import type { GestureLabel } from '../core/types';

const FINGER_CHAINS = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];

const cache = new Map<string, string>();

/** Devuelve el marcado SVG de una mano haciendo el gesto, vista de frente (mano derecha en espejo). */
export function handIcon(label: GestureLabel, size = 64, title?: string): string {
  const key = `${label}:${size}:${title ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const g = gesturePose(label === 'none' ? 'open_palm' : label);
  // Para el icono se exagera un poco la vista: menos giro en profundidad, para que sea legible.
  // El pellizco se ve de tres cuartos para que se lea el aro entre pulgar e índice.
  const yaw = label === 'pinch' ? 55 : g.yaw * 0.35;
  const pts = rotateHand(solveHand(g.pose), label === 'pinch' ? 0 : g.roll, yaw, 0);
  // Orden de pintado: dedos de atrás (z mayor) primero.
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) * 1.32;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const tx = (x: number) => ((x - cx) / span + 0.5) * 100;
  const ty = (y: number) => ((y - cy) / span + 0.5) * 100;
  const sw = (100 / span) * 0.21;
  const palm = [0, 1, 5, 9, 13, 17].map((i) => `${tx(pts[i]![0]).toFixed(1)},${ty(pts[i]![1]).toFixed(1)}`).join(' ');
  const chains = FINGER_CHAINS.map((c) => ({ z: Math.min(...c.map((i) => pts[i]![2])), d: c.map((i, k) => `${k ? 'L' : 'M'}${tx(pts[i]![0]).toFixed(1)} ${ty(pts[i]![1]).toFixed(1)}`).join(' ') }))
    .sort((a, b) => b.z - a.z);
  const fingerPaths = chains
    .map((c) => `<path d="${c.d}" stroke="currentColor" stroke-width="${(sw * 1.35).toFixed(1)}"/><path d="${c.d}" stroke="var(--icon-fill, var(--bg-elevated))" stroke-width="${(sw * 0.62).toFixed(1)}"/>`)
    .join('');
  const t = title ? `<title>${title}</title>` : '';
  const svg = `<svg class="hand-icon" viewBox="0 0 100 100" width="${size}" height="${size}" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-hidden="${title ? 'false' : 'true'}">${t}<polygon points="${palm}" fill="var(--icon-fill, var(--bg-elevated))" stroke="currentColor" stroke-width="${(sw * 0.36).toFixed(1)}"/>${fingerPaths}</svg>`;
  cache.set(key, svg);
  return svg;
}

/** Iconos de interfaz (trazo de 2 px, 24x24). */
export const ICONS = {
  back: '<path d="M15 18l-6-6 6-6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  brush: '<path d="M4 20c3 0 5-1.5 5-4a2.5 2.5 0 0 0-5 0c0 1.5-1 2.5-1 4z"/><path d="M9 14l10-10"/>',
  portal: '<rect x="5" y="4" width="14" height="16" rx="3"/><path d="M9 9l6 6M15 9l-6 6" opacity=".35"/>',
  letter: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 8l9 6 9-6"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
  lab: '<path d="M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2h11.4A1.5 1.5 0 0 0 19 19l-5-10V3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  play: '<path d="M7 5l12 7-12 7z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
} as const;

export function icon(name: keyof typeof ICONS, size = 20): string {
  return `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}
