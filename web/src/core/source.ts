import type { HandFrame } from './types';

/** Origen de manos: la cámara con MediaPipe o el simulador. Ambos alimentan el mismo motor. */
export interface HandSource {
  readonly kind: 'camera' | 'replay';
  /** Elemento con la imagen de fondo (video de cámara o lienzo del simulador). Siempre sin espejar. */
  readonly media: HTMLVideoElement | HTMLCanvasElement;
  /** Si la vista debe mostrarse en espejo (cámara frontal). */
  readonly mirrored: boolean;
  readonly width: number;
  readonly height: number;
  onFrame: ((frame: HandFrame) => void) | null;
  start(): Promise<void>;
  stop(): void;
}
