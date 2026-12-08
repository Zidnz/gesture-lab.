/**
 * Links de YouTube: lectura de IDs de video y de lista, y la cola de reproducción.
 * Sin DOM ni red, para poder probarlo.
 */

export interface YouTubeRef {
  videoId?: string;
  listId?: string;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const LIST_ID = /^[A-Za-z0-9_-]{10,64}$/;
const HOSTS = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)$/i;

/** Devuelve el video y/o la lista de un link de YouTube, o null si no se reconoce. */
export function parseYouTube(input: string): YouTubeRef | null {
  const raw = input.trim();
  if (!raw) return null;
  if (VIDEO_ID.test(raw)) return { videoId: raw };
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  let videoId: string | undefined;
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = parts[0];
  } else if (HOSTS.test(host)) {
    if (parts[0] === 'watch') videoId = url.searchParams.get('v') ?? undefined;
    else if (['shorts', 'embed', 'live', 'v', 'e'].includes(parts[0] ?? '')) videoId = parts[1];
    else if (parts.length === 0 || parts[0] === 'playlist') videoId = undefined;
    else return null;
  } else {
    return null;
  }
  const list = url.searchParams.get('list') ?? undefined;
  const ref: YouTubeRef = {};
  if (videoId && VIDEO_ID.test(videoId)) ref.videoId = videoId;
  // Las listas automáticas "RD..." (mixes) no se pueden cargar con la API; se ignoran.
  if (list && LIST_ID.test(list) && !list.startsWith('RD')) ref.listId = list;
  return ref.videoId || ref.listId ? ref : null;
}

/** Un elemento de la cola: un grupo de videos sueltos o una lista de YouTube. */
export type QueueEntry = { kind: 'videos'; ids: string[] } | { kind: 'list'; id: string; startVideo?: string };

/**
 * Convierte los links en una cola. Videos sueltos consecutivos se agrupan en una sola lista
 * (así "siguiente" funciona dentro del reproductor). Devuelve también los links no válidos.
 */
export function buildQueue(urls: readonly string[]): { entries: QueueEntry[]; invalid: string[] } {
  const entries: QueueEntry[] = [];
  const invalid: string[] = [];
  for (const u of urls) {
    if (!u.trim()) continue;
    const ref = parseYouTube(u);
    if (!ref) {
      invalid.push(u);
      continue;
    }
    if (ref.listId) {
      entries.push(ref.videoId ? { kind: 'list', id: ref.listId, startVideo: ref.videoId } : { kind: 'list', id: ref.listId });
      continue;
    }
    const last = entries[entries.length - 1];
    if (last?.kind === 'videos') {
      if (!last.ids.includes(ref.videoId!)) last.ids.push(ref.videoId!);
    } else entries.push({ kind: 'videos', ids: [ref.videoId!] });
  }
  return { entries, invalid };
}

/**
 * Qué hacer al pedir siguiente/anterior: moverse dentro de la lista actual del reproductor
 * o cambiar de elemento de la cola (dando la vuelta al final).
 */
export function planStep(dir: 1 | -1, s: { entry: number; entries: number; index: number; length: number }): { type: 'within' } | { type: 'entry'; entry: number } {
  const len = Math.max(1, s.length);
  const idx = s.index < 0 ? 0 : s.index;
  if (dir === 1 && idx < len - 1) return { type: 'within' };
  if (dir === -1 && idx > 0) return { type: 'within' };
  if (s.entries <= 1) {
    // Una sola lista: se da la vuelta dentro de ella.
    return { type: 'entry', entry: 0 };
  }
  const n = s.entries;
  return { type: 'entry', entry: (((s.entry + dir) % n) + n) % n };
}

/** Texto para errores del reproductor de YouTube (códigos de la IFrame API). */
export function playerErrorText(code: number): string {
  switch (code) {
    case 2:
      return 'El link de YouTube no es válido.';
    case 5:
      return 'Este video no se puede reproducir en el navegador.';
    case 100:
      return 'El video no existe o es privado.';
    case 101:
    case 150:
      return 'Quien subió este video no permite verlo fuera de YouTube.';
    default:
      return 'YouTube no pudo reproducir este video.';
  }
}
