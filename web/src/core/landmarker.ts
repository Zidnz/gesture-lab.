/**
 * Envoltura de MediaPipe HandLandmarker y fuente de manos con cámara.
 * La librería se importa de forma dinámica: el modo simulación nunca la descarga.
 */
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { openCamera, stopStream, type CameraOptions } from './camera';
import type { HandSource } from './source';
import type { HandFrame, Handedness, RawHand } from './types';

export const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const TARGET_FPS = 30;

export type LandmarkerStatus = { stage: 'loading-runtime' } | { stage: 'loading-model' } | { stage: 'ready'; delegate: 'GPU' | 'CPU' };

let shared: Promise<{ landmarker: HandLandmarker; delegate: 'GPU' | 'CPU' }> | null = null;

/** Crea (una sola vez) el HandLandmarker. Intenta GPU y si falla usa CPU. */
export function loadLandmarker(onStatus?: (s: LandmarkerStatus) => void): Promise<{ landmarker: HandLandmarker; delegate: 'GPU' | 'CPU' }> {
  shared ??= (async () => {
    onStatus?.({ stage: 'loading-runtime' });
    const vision = await import('@mediapipe/tasks-vision');
    const wasmBase = new URL('mediapipe/wasm', document.baseURI).href;
    const fileset = await vision.FilesetResolver.forVisionTasks(wasmBase);
    onStatus?.({ stage: 'loading-model' });
    const make = (delegate: 'GPU' | 'CPU') =>
      vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    try {
      return { landmarker: await make('GPU'), delegate: 'GPU' as const };
    } catch (err) {
      console.warn('GPU no disponible para MediaPipe, se usa CPU:', err);
      return { landmarker: await make('CPU'), delegate: 'CPU' as const };
    }
  })();
  shared.then((r) => onStatus?.({ stage: 'ready', delegate: r.delegate })).catch(() => (shared = null));
  return shared;
}

export class CameraSource implements HandSource {
  readonly kind = 'camera' as const;
  readonly media: HTMLVideoElement;
  mirrored = true;
  onFrame: ((frame: HandFrame) => void) | null = null;
  delegate: 'GPU' | 'CPU' | null = null;

  private stream: MediaStream | null = null;
  private landmarker: HandLandmarker | null = null;
  private running = false;
  private lastDetect = 0;
  private lastTs = 0;
  private rvfcHandle = 0;
  private rafHandle = 0;
  private readonly pool: RawHand[] = [0, 1].map(() => ({ landmarks: new Float32Array(63), handedness: 'Right' as Handedness, score: 0 }));
  private readonly out: RawHand[] = [];

  constructor(
    private readonly opts: CameraOptions = {},
    private readonly onStatus?: (s: LandmarkerStatus) => void,
  ) {
    this.media = document.createElement('video');
    this.media.muted = true;
    this.media.playsInline = true;
    this.media.setAttribute('playsinline', '');
    this.mirrored = opts.facingMode !== 'environment';
  }

  get width(): number {
    return this.media.videoWidth || 1280;
  }
  get height(): number {
    return this.media.videoHeight || 720;
  }
  get deviceId(): string | undefined {
    return this.stream?.getVideoTracks()[0]?.getSettings().deviceId;
  }

  async start(): Promise<void> {
    // Cámara y modelo en paralelo: el permiso se pide de inmediato.
    const [stream, lm] = await Promise.all([openCamera(this.media, this.opts), loadLandmarker(this.onStatus)]);
    this.stream = stream;
    this.landmarker = lm.landmarker;
    this.delegate = lm.delegate;
    const facing = stream.getVideoTracks()[0]?.getSettings().facingMode;
    if (facing === 'environment') this.mirrored = false;
    this.running = true;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.rvfcHandle && 'cancelVideoFrameCallback' in this.media) this.media.cancelVideoFrameCallback(this.rvfcHandle);
    cancelAnimationFrame(this.rafHandle);
    stopStream(this.stream);
    this.stream = null;
    this.media.srcObject = null;
    this.onFrame = null;
  }

  private schedule(): void {
    if (!this.running) return;
    if ('requestVideoFrameCallback' in this.media) this.rvfcHandle = this.media.requestVideoFrameCallback((now) => this.process(now));
    else this.rafHandle = requestAnimationFrame((now) => this.process(now));
  }

  private process(now: number): void {
    if (!this.running || !this.landmarker) return;
    // Objetivo ~30 fps: si la cámara entrega 60, se procesa uno de cada dos cuadros.
    if (now - this.lastDetect >= 1000 / TARGET_FPS - 4 && this.media.readyState >= 2) {
      this.lastDetect = now;
      const ts = Math.max(this.lastTs + 1, Math.round(now));
      this.lastTs = ts;
      const t0 = performance.now();
      const res = this.landmarker.detectForVideo(this.media, ts);
      const inferenceMs = performance.now() - t0;
      this.out.length = 0;
      const n = Math.min(2, res.landmarks.length);
      for (let i = 0; i < n; i++) {
        const lm = res.landmarks[i]!;
        const slot = this.pool[i]!;
        for (let k = 0; k < 21; k++) {
          const p = lm[k]!;
          slot.landmarks[k * 3] = p.x;
          slot.landmarks[k * 3 + 1] = p.y;
          slot.landmarks[k * 3 + 2] = p.z;
        }
        const cat = res.handedness[i]?.[0];
        slot.handedness = cat?.categoryName === 'Left' ? 'Left' : 'Right';
        slot.score = cat?.score ?? 0;
        this.out.push(slot);
      }
      this.onFrame?.({ timestamp: now, aspect: this.width / this.height, hands: this.out, inferenceMs });
    }
    this.schedule();
  }
}
