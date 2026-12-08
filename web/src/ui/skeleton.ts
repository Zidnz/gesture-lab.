/** Dibujo del esqueleto de la mano (21 puntos) sobre un lienzo. */
import type { TrackedHand } from '../core/engine';
import type { Stage } from './stage';

export const HAND_BONES: readonly [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export interface SkeletonStyle {
  color: string;
  joint: string;
  width: number;
  radius: number;
  alpha: number;
}

export function drawSkeleton(ctx: CanvasRenderingContext2D, stage: Stage, hand: TrackedHand, style: SkeletonStyle): void {
  const s = hand.screen;
  ctx.save();
  ctx.globalAlpha = style.alpha;
  ctx.lineCap = 'round';
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width;
  ctx.beginPath();
  for (const [a, b] of HAND_BONES) {
    const [ax, ay] = stage.toPx(s[a * 3]!, s[a * 3 + 1]!);
    const [bx, by] = stage.toPx(s[b * 3]!, s[b * 3 + 1]!);
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
  }
  ctx.stroke();
  ctx.fillStyle = style.joint;
  ctx.beginPath();
  for (let i = 0; i < 21; i++) {
    const [x, y] = stage.toPx(s[i * 3]!, s[i * 3 + 1]!);
    const r = i % 4 === 0 && i > 0 ? style.radius * 1.4 : style.radius;
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}
