/** Poses canónicas de cada gesto del contrato para el generador de manos sintéticas. */
import type { GestureLabel } from '../types';
import { lerpPose, solveHand, type HandPose, type Vec3 } from './handModel';

const EXT: Vec3 = [4, 4, 2];
const CURL: Vec3 = [88, 102, 62];
const fingers = (i: Vec3, m: Vec3, r: Vec3, p: Vec3): HandPose['fingers'] => [i, m, r, p];

const OPEN: HandPose = {
  fingers: fingers(EXT, EXT, EXT, EXT),
  spread: [-7, -1, 5, 12],
  thumb: { across: 8, lift: 12, flex: [6, 6] },
};

/**
 * Busca numéricamente los parámetros del pulgar que llevan su punta a `target`
 * (búsqueda en rejilla gruesa y luego fina). Se usa para pinza, puño y pulgar doblado.
 */
export function solveThumb(pose: HandPose, target: Vec3): HandPose['thumb'] {
  let best = pose.thumb;
  let bestD = Infinity;
  const tryThumb = (across: number, lift: number, f: number) => {
    const thumb = { across, lift, flex: [f, f * 0.8] as [number, number] };
    const tip = solveHand({ ...pose, thumb })[4]!;
    const d = Math.hypot(tip[0] - target[0], tip[1] - target[1], tip[2] - target[2]);
    if (d < bestD) {
      bestD = d;
      best = thumb;
    }
  };
  for (let across = -30; across <= 110; across += 5) for (let lift = 0; lift <= 85; lift += 5) for (let f = 0; f <= 70; f += 5) tryThumb(across, lift, f);
  const c = best;
  for (let da = -4; da <= 4; da += 1) for (let dl = -4; dl <= 4; dl += 1) for (let df = -4; df <= 4; df += 1) tryThumb(c.across + da, c.lift + dl, c.flex[0] + df);
  return best;
}

const FIST_FINGERS = fingers(CURL, CURL, CURL, CURL);

export interface GesturePose {
  pose: HandPose;
  /** Rotación sugerida de la mano completa (grados): roll, yaw, pitch. */
  roll: number;
  yaw: number;
  pitch: number;
}

function build(): Record<GestureLabel, GesturePose> {
  // Pulgar por fuera del puño, sobre las falanges medias de índice y medio.
  const thumbOver = solveThumb({ ...OPEN, fingers: FIST_FINGERS }, [-0.16, -0.66, -0.52]);
  // Pulgar doblado hacia la base del anular, pegado a la palma.
  const thumbTucked = solveThumb(OPEN, [0.2, -0.68, -0.12]);
  const pinchBase: HandPose = { fingers: fingers([50, 58, 32], [14, 12, 6], [18, 16, 8], [22, 18, 10]), spread: [-4, 2, 7, 14], thumb: OPEN.thumb };
  const pinchTip = solveHand(pinchBase)[8]!;
  const pinch: HandPose = { ...pinchBase, thumb: solveThumb(pinchBase, pinchTip) };
  const fistPose: HandPose = { fingers: FIST_FINGERS, spread: [0, 0, 0, 0], thumb: thumbOver };
  return {
    none: {
      // Mano relajada a medio cerrar: no debería reconocerse como ningún gesto.
      pose: lerpPose(OPEN, fistPose, 0.42),
      roll: 0,
      yaw: 0,
      pitch: 0,
    },
    open_palm: { pose: OPEN, roll: 0, yaw: 0, pitch: 0 },
    fist: { pose: fistPose, roll: 0, yaw: 10, pitch: 0 },
    point: { pose: { fingers: fingers(EXT, CURL, CURL, CURL), spread: [-2, 0, 0, 0], thumb: thumbOver }, roll: -8, yaw: 10, pitch: 0 },
    pinch: { pose: pinch, roll: -10, yaw: 15, pitch: 0 },
    peace: { pose: { fingers: fingers(EXT, EXT, CURL, CURL), spread: [-12, 9, 0, 0], thumb: thumbOver }, roll: 0, yaw: 0, pitch: 0 },
    // Pulgar arriba: el puño de lado (dedos horizontales) y el pulgar perpendicular, hacia arriba.
    thumbs_up: { pose: { fingers: FIST_FINGERS, spread: [0, 0, 0, 0], thumb: { across: -23, lift: 5, flex: [0, 0] } }, roll: 90, yaw: 25, pitch: 0 },
    palm_thumb_tucked: { pose: { fingers: fingers(EXT, EXT, EXT, EXT), spread: [-5, -1, 4, 9], thumb: thumbTucked }, roll: 0, yaw: 0, pitch: 0 },
    fist_over_thumb: { pose: { fingers: FIST_FINGERS, spread: [0, 0, 0, 0], thumb: thumbTucked }, roll: 0, yaw: 0, pitch: 0 },
    // Seña "te amo": pulgar, índice y meñique estirados; medio y anular doblados.
    ily: { pose: { fingers: fingers(EXT, CURL, CURL, EXT), spread: [-8, 0, 0, 14], thumb: OPEN.thumb }, roll: 0, yaw: 0, pitch: 0 },
  };
}

let cache: Record<GestureLabel, GesturePose> | null = null;

export function gesturePose(label: GestureLabel): GesturePose {
  cache ??= build();
  return cache[label];
}

/** Pose "L" (índice arriba, pulgar abierto hacia afuera): la que se usa para enmarcar en el portal. */
export function framePose(): HandPose {
  return { fingers: fingers(EXT, CURL, CURL, CURL), spread: [0, 0, 0, 0], thumb: { across: -40, lift: 5, flex: [0, 0] } };
}
