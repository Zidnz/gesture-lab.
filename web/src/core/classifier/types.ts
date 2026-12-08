import type { Classification, Handedness } from '../types';

/** Entrada única de cualquier clasificador: una mano en coordenadas de imagen de MediaPipe. */
export interface ClassifierInput {
  /** 63 floats crudos [x0,y0,z0,...] (x, y en [0,1]). */
  landmarks: ArrayLike<number>;
  handedness: Handedness;
  /** Ancho / alto del cuadro. Las reglas lo usan para corregir la distorsión de aspecto. */
  aspect: number;
}

/** Interfaz común (misma idea que en desktop/): landmarks -> {label, confidence}. */
export interface Classifier {
  readonly id: 'rules' | 'model';
  readonly name: string;
  classify(input: ClassifierInput): Classification;
}
