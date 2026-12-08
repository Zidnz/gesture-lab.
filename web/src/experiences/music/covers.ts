/**
 * Portadas y títulos desde el oEmbed público de Spotify, en el navegador. Si falla (CORS, sin
 * internet, tiempo límite) devuelve null y la interfaz usa una portada generada.
 */
import { oEmbedUrl, parseOEmbed, trackUrlFromUri, type OEmbedInfo } from './vinylDeck';

const cache = new Map<string, OEmbedInfo | null>();

export async function fetchCover(uri: string, signal: AbortSignal, timeoutMs = 6000): Promise<OEmbedInfo | null> {
  if (cache.has(uri)) return cache.get(uri) ?? null;
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal.addEventListener('abort', onAbort);
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(oEmbedUrl(trackUrlFromUri(uri)), { signal: ctrl.signal, credentials: 'omit' });
    if (!res.ok) return null;
    const info = parseOEmbed(await res.json());
    cache.set(uri, info);
    return info;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}
