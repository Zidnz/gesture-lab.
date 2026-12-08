/**
 * Poses de dos manos para el simulador y las pruebas: el corazón con las manos y el aplauso.
 */
import { rotateHand, solveHand, type HandPose } from './handModel';
import { gesturePose } from './poses';
import { placeHand, VIRTUAL_H, VIRTUAL_W, type HandPlacement } from './synth';

/** Dedos curvos que forman el lóbulo del corazón y pulgar estirado hacia abajo. */
export const HEART_POSE: HandPose = {
  fingers: [
    [28, 50, 28],
    [42, 66, 36],
    [52, 74, 40],
    [58, 80, 42],
  ],
  spread: [0, 0, 2, 5],
  thumb: { across: -22, lift: 8, flex: [8, 8] },
};

export interface PlacedHand {
  pose: HandPose;
  place: HandPlacement;
}

/**
 * Coloca una mano para que la punta del índice quede en `top` y la del pulgar en `bottom`
 * (pantalla normalizada, vista espejo). Elige el giro para que la palma quede del lado de su mano.
 */
export function placeHeartHand(side: 'right' | 'left', top: [number, number], bottom: [number, number], pose: HandPose = HEART_POSE): PlacedHand {
  const tx = top[0] * VIRTUAL_W;
  const ty = top[1] * VIRTUAL_H;
  const bx = bottom[0] * VIRTUAL_W;
  const by = bottom[1] * VIRTUAL_H;
  const want = (Math.atan2(by - ty, bx - tx) * 180) / Math.PI;
  const len = Math.hypot(bx - tx, by - ty);
  let best: PlacedHand | null = null;
  let bestScore = -Infinity;
  // Con la mano girada de lado, la curva de los dedos queda en el plano de la imagen y dibuja el lóbulo.
  for (const yaw of [-70, -55, -40, 40, 55, 70, 0]) {
    const c = rotateHand(solveHand(pose), 0, yaw, 0);
    const vx = c[4]![0] - c[8]![0];
    const vy = c[4]![1] - c[8]![1];
    // La mano izquierda se refleja en x después de rotar: el ángulo se mide sobre el vector reflejado.
    const a = (Math.atan2(vy, side === 'left' ? -vx : vx) * 180) / Math.PI;
    const roll = side === 'left' ? -(want - a) : want - a;
    const place: HandPlacement = { side, wrist: [0, 0], size: len / Math.hypot(vx, vy), roll, yaw, pitch: 0 };
    const pts = placeHand(pose, place);
    place.wrist = [top[0] - pts[8]![0] / VIRTUAL_W, top[1] - pts[8]![1] / VIRTUAL_H];
    const placed = placeHand(pose, place);
    const palmX = (placed[0]![0] + placed[9]![0]) / 2 / VIRTUAL_W;
    const outward = side === 'right' ? 1 : -1;
    const lobe = Math.min(...[5, 6, 9, 10].map((i) => (placed[i]![0] / VIRTUAL_W - top[0]) * outward));
    const score = (palmX - top[0]) * outward > 0 ? lobe : lobe - 10;
    if (score > bestScore) {
      bestScore = score;
      best = { pose, place };
    }
  }
  return best!;
}

/** Las dos manos formando un corazón centrado en `center` con altura `height` (fracción del alto). */
export function heartHands(center: [number, number], height: number, gap = 0): PlacedHand[] {
  const top: [number, number] = [center[0], center[1] - height / 2];
  const bottom: [number, number] = [center[0], center[1] + height / 2];
  const dx = gap / 2;
  return [
    placeHeartHand('right', [top[0] + dx, top[1]], [bottom[0] + dx, bottom[1]]),
    placeHeartHand('left', [top[0] - dx, top[1]], [bottom[0] - dx, bottom[1]]),
  ];
}

/** Mano abierta de perfil (para aplaudir): palma hacia el centro, dedos arriba. */
export function clapHand(side: 'right' | 'left', palmX: number, y: number, size = 150): PlacedHand {
  const g = gesturePose('open_palm');
  const place: HandPlacement = { side, wrist: [0, 0], size, roll: side === 'right' ? -10 : 10, yaw: side === 'right' ? -70 : 70, pitch: 0 };
  const pts = placeHand(g.pose, place);
  const cx = (pts[0]![0] + pts[9]![0]) / 2 / VIRTUAL_W;
  const cy = (pts[0]![1] + pts[9]![1]) / 2 / VIRTUAL_H;
  place.wrist = [palmX - cx, y - cy];
  return { pose: g.pose, place };
}
