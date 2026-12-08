/**
 * Links de Spotify: acepta open.spotify.com/track/ID (con o sin ?si=, con prefijo de idioma
 * como /intl-es/) y spotify:track:ID. Devuelve la URI spotify:track:ID o null.
 */

const ID = /^[A-Za-z0-9]{22}$/;

export function parseSpotifyTrack(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const uri = /^spotify:track:([A-Za-z0-9]+)$/.exec(s);
  if (uri) return ID.test(uri[1]!) ? `spotify:track:${uri[1]}` : null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.hostname !== 'open.spotify.com') return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0]?.startsWith('intl-')) parts.shift();
  if (parts[0] === 'embed') parts.shift();
  if (parts.length !== 2 || parts[0] !== 'track' || !ID.test(parts[1]!)) return null;
  return `spotify:track:${parts[1]}`;
}

export interface SpotifySong {
  uri: string;
  title: string;
}

/** Arma la lista de canciones con sus títulos (songTitles en el mismo orden, o "Canción N"). */
export function buildSongs(links: readonly string[], titles: readonly string[] = []): { songs: SpotifySong[]; invalid: string[] } {
  const songs: SpotifySong[] = [];
  const invalid: string[] = [];
  links.forEach((link, i) => {
    const uri = parseSpotifyTrack(link);
    if (!uri) {
      invalid.push(link);
      return;
    }
    const t = titles[i]?.trim();
    songs.push({ uri, title: t ? t : `Canción ${songs.length + 1}` });
  });
  return { songs, invalid };
}
