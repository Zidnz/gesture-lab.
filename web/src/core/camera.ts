/**
 * Cámara: permisos, selección de dispositivo y errores legibles.
 */
export type CameraErrorKind = 'insecure' | 'unsupported' | 'denied' | 'not-found' | 'busy' | 'unknown';

export class CameraError extends Error {
  constructor(
    readonly kind: CameraErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export const CAMERA_ERROR_TEXT: Record<CameraErrorKind, { title: string; body: string }> = {
  insecure: { title: 'Se necesita una conexión segura', body: 'El navegador solo permite usar la cámara en https o en localhost. Abre la página desde su dirección segura.' },
  unsupported: { title: 'Este navegador no puede usar la cámara', body: 'Prueba con una versión reciente de Chrome, Edge, Firefox o Safari.' },
  denied: { title: 'No hay permiso para usar la cámara', body: 'Toca el icono de la cámara o del candado junto a la dirección, permite la cámara y vuelve a intentarlo.' },
  'not-found': { title: 'No se encontró ninguna cámara', body: 'Conecta una cámara o revisa que no esté desactivada en la configuración del equipo.' },
  busy: { title: 'La cámara está ocupada', body: 'Otra aplicación (videollamada, otra pestaña) la está usando. Ciérrala y vuelve a intentarlo.' },
  unknown: { title: 'No se pudo abrir la cámara', body: 'Recarga la página e inténtalo de nuevo.' },
};

export interface CameraOptions {
  deviceId?: string;
  facingMode?: 'user' | 'environment';
}

export async function openCamera(video: HTMLVideoElement, opts: CameraOptions = {}): Promise<MediaStream> {
  if (!window.isSecureContext) throw new CameraError('insecure', CAMERA_ERROR_TEXT.insecure.title);
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported', CAMERA_ERROR_TEXT.unsupported.title);
  const constraints: MediaStreamConstraints = {
    audio: false,
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30, max: 60 },
      ...(opts.deviceId ? { deviceId: { exact: opts.deviceId } } : { facingMode: opts.facingMode ?? 'user' }),
    },
  };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    const name = (err as DOMException).name;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraError('denied', CAMERA_ERROR_TEXT.denied.title);
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraError('not-found', CAMERA_ERROR_TEXT['not-found'].title);
    if (name === 'NotReadableError' || name === 'AbortError') throw new CameraError('busy', CAMERA_ERROR_TEXT.busy.title);
    throw new CameraError('unknown', (err as Error).message);
  }
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  if (video.videoWidth === 0) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
  return stream;
}

export function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((t) => t.stop());
}

export async function listCameras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}
