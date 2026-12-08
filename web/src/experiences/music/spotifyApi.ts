/**
 * Envoltura mínima del Spotify iFrame API (https://open.spotify.com/embed/iframe-api/v1).
 * El script se carga solo al pedirlo, una vez, con tiempo límite. Tipos propios (subconjunto).
 */

export interface SpotifyPlayback {
  isPaused: boolean;
  isBuffering: boolean;
  duration: number;
  position: number;
}

export interface SpotifyController {
  loadUri(uri: string): void;
  play(): void;
  togglePlay(): void;
  pause(): void;
  resume(): void;
  destroy(): void;
  addListener(ev: 'ready', fn: () => void): void;
  addListener(ev: 'playback_update', fn: (e: { data: SpotifyPlayback }) => void): void;
}

export interface SpotifyIFrameApi {
  createController(el: HTMLElement, opts: { uri: string; width?: string | number; height?: string | number }, cb: (c: SpotifyController) => void): void;
}

const SCRIPT_ID = 'spotify-iframe-api';
let pending: Promise<SpotifyIFrameApi> | null = null;
let ready: SpotifyIFrameApi | null = null;

export function loadSpotifyApi(timeoutMs = 12000): Promise<SpotifyIFrameApi> {
  if (ready) return Promise.resolve(ready);
  if (pending) return pending;
  const w = window as unknown as { onSpotifyIframeApiReady?: (api: SpotifyIFrameApi) => void };
  pending = new Promise<SpotifyIFrameApi>((resolve, reject) => {
    const timer = window.setTimeout(() => fail('Spotify tardó demasiado en responder. Revisa tu conexión.'), timeoutMs);
    function fail(msg: string) {
      window.clearTimeout(timer);
      pending = null;
      document.getElementById(SCRIPT_ID)?.remove();
      reject(new Error(msg));
    }
    w.onSpotifyIframeApiReady = (api) => {
      window.clearTimeout(timer);
      ready = api;
      resolve(api);
    };
    const s = document.createElement('script');
    s.id = SCRIPT_ID;
    s.src = 'https://open.spotify.com/embed/iframe-api/v1';
    s.async = true;
    s.onerror = () => fail('No se pudo cargar Spotify. Puede que no haya internet o que un bloqueador lo impida.');
    document.head.append(s);
  });
  return pending;
}
