/**
 * Envoltura mínima de la IFrame Player API de YouTube. El script se carga solo al pedirlo,
 * con tiempo límite, y cualquier fallo se convierte en un error con mensaje claro.
 * Tipos propios (subconjunto) para no depender de @types/youtube.
 */

export interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  nextVideo(): void;
  playVideoAt(index: number): void;
  previousVideo(): void;
  setVolume(v: number): void;
  getVolume(): number;
  getPlayerState(): number;
  getPlaylist(): string[] | null;
  getPlaylistIndex(): number;
  cuePlaylist(args: string[] | { listType: 'playlist'; list: string; index?: number }): void;
  loadPlaylist(args: string[] | { listType: 'playlist'; list: string; index?: number }, index?: number): void;
  setLoop(loop: boolean): void;
  getVideoData?(): { title?: string; author?: string; video_id?: string };
  getIframe(): HTMLIFrameElement;
  destroy(): void;
}

interface YTEvent<T = unknown> {
  target: YTPlayer;
  data: T;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement | string,
    opts: {
      width?: string | number;
      height?: string | number;
      host?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: YTEvent) => void;
        onStateChange?: (e: YTEvent<number>) => void;
        onError?: (e: YTEvent<number>) => void;
      };
    },
  ) => YTPlayer;
}

export const YT_STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const;

const SCRIPT_ID = 'yt-iframe-api';
let pending: Promise<YTNamespace> | null = null;

/** Carga https://www.youtube.com/iframe_api una sola vez. */
export function loadYouTubeApi(timeoutMs = 12000): Promise<YTNamespace> {
  const w = window as unknown as { YT?: YTNamespace & { loaded?: number }; onYouTubeIframeAPIReady?: () => void };
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (pending) return pending;
  pending = new Promise<YTNamespace>((resolve, reject) => {
    const timer = window.setTimeout(() => fail('YouTube tardó demasiado en responder. Revisa tu conexión.'), timeoutMs);
    function fail(msg: string) {
      window.clearTimeout(timer);
      pending = null;
      document.getElementById(SCRIPT_ID)?.remove();
      reject(new Error(msg));
    }
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prev?.();
      window.clearTimeout(timer);
      if (w.YT?.Player) resolve(w.YT);
      else fail('No se pudo iniciar el reproductor de YouTube.');
    };
    const s = document.createElement('script');
    s.id = SCRIPT_ID;
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => fail('No se pudo cargar YouTube. Puede que no haya internet o que un bloqueador lo impida.');
    document.head.append(s);
  });
  return pending;
}
