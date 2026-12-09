/** Tipos compartidos del motor de gestos. */
import gesturesContract from '../../../contracts/gestures.json';

export type Handedness = 'Left' | 'Right';

export const N_LANDMARKS = 21;
export const VEC_LEN = N_LANDMARKS * 3;

/**
 * Etiquetas definidas en contracts/gestures.json, en el mismo orden. La última, `ily`
 * (seña "te amo"), solo existe del lado web por ahora: no está en el contrato.
 */
export const GESTURE_LABELS = [
  'none',
  'open_palm',
  'fist',
  'point',
  'pinch',
  'peace',
  'thumbs_up',
  'palm_thumb_tucked',
  'fist_over_thumb',
  'ily',
] as const;
export type GestureLabel = (typeof GESTURE_LABELS)[number];

export interface GestureContract {
  version: number;
  labels: { id: string; description: string }[];
  sequences: { id: string; description: string; steps: string[]; max_step_gap_ms: number; min_hold_ms: number }[];
}
export const CONTRACT = gesturesContract as GestureContract;

export function isGestureLabel(v: string): v is GestureLabel {
  return (GESTURE_LABELS as readonly string[]).includes(v);
}

/** Nombres en español para la interfaz. */
export const GESTURE_NAMES: Record<GestureLabel, string> = {
  none: 'Sin gesto',
  open_palm: 'Mano abierta',
  fist: 'Puño',
  point: 'Señalar',
  pinch: 'Pellizco',
  peace: 'Paz',
  thumbs_up: 'Pulgar arriba',
  palm_thumb_tucked: 'Palma, pulgar doblado',
  fist_over_thumb: 'Puño sobre el pulgar',
  ily: 'Te amo',
};

/**
 * Una mano detectada en un cuadro, tal como la entrega MediaPipe:
 * coordenadas de imagen normalizadas (x, y en [0,1], z relativo a la muñeca), sin espejar.
 */
export interface RawHand {
  /** 63 floats [x0,y0,z0,...]. Se reutiliza entre cuadros: copiar si se necesita guardar. */
  landmarks: Float32Array;
  handedness: Handedness;
  score: number;
}

/** Resultado de la fuente de manos para un cuadro. */
export interface HandFrame {
  timestamp: number;
  /** Ancho / alto del cuadro de video. */
  aspect: number;
  hands: RawHand[];
  /** Milisegundos que tardó la inferencia (0 en simulación). */
  inferenceMs: number;
}

export interface Classification {
  label: GestureLabel;
  confidence: number;
  /** Probabilidad por etiqueta, en el orden de GESTURE_LABELS. */
  probs: Float32Array;
}
