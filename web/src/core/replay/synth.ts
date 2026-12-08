/**
 * Convierte una mano canónica en lo que entregaría MediaPipe para una cámara frontal:
 * coordenadas de imagen sin espejar, z relativo en anchos de imagen y la lateralidad
 * de la persona (según la documentación de tasks-vision 1.3: "Left/Right corresponden a las
 * manos del sujeto" cuando la imagen no se espeja). El RuleClassifier es invariante a espejo,
 * así que una posible inversión de etiquetas en cámaras reales no le afecta.
 */
import type { Handedness, RawHand } from '../types';
import { rotateHand, solveHand, type HandPose, type Vec3 } from './handModel';

export const VIRTUAL_W = 1280;
export const VIRTUAL_H = 720;

export interface HandPlacement {
  /** Mano real de la persona. */
  side: 'right' | 'left';
  /** Centro de la muñeca en coordenadas de pantalla (vista espejo) normalizadas [0,1]. */
  wrist: [number, number];
  /** Tamaño de la palma (muñeca -> nudillo medio) en píxeles del cuadro virtual. */
  size: number;
  roll: number;
  yaw: number;
  pitch: number;
}

/** Puntos 3D en px de pantalla (vista espejo) para dibujar o depurar. */
export function placeHand(pose: HandPose, place: HandPlacement): Vec3[] {
  let pts = rotateHand(solveHand(pose), place.roll, place.yaw, place.pitch);
  if (place.side === 'left') pts = pts.map(([x, y, z]) => [-x, y, z]);
  const ox = place.wrist[0] * VIRTUAL_W;
  const oy = place.wrist[1] * VIRTUAL_H;
  return pts.map(([x, y, z]) => [ox + x * place.size, oy + y * place.size, z * place.size]);
}

/** Escribe la mano en `out` (63 floats crudos, como MediaPipe) y devuelve la lateralidad reportada. */
export function synthesizeRaw(pose: HandPose, place: HandPlacement, out: Float32Array): Handedness {
  const pts = placeHand(pose, place);
  for (let i = 0; i < 21; i++) {
    const p = pts[i]!;
    out[i * 3] = 1 - p[0] / VIRTUAL_W; // la cámara ve la imagen sin espejo
    out[i * 3 + 1] = p[1] / VIRTUAL_H;
    out[i * 3 + 2] = p[2] / VIRTUAL_W;
  }
  return place.side === 'right' ? 'Right' : 'Left';
}

export function makeRawHand(pose: HandPose, place: HandPlacement): RawHand {
  const landmarks = new Float32Array(63);
  const handedness = synthesizeRaw(pose, place, landmarks);
  return { landmarks, handedness, score: 0.98 };
}
