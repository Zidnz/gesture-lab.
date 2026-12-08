/**
 * Carga el contenido personal en este orden:
 *  1. personal/config.json servido junto a la app (carpeta web/public/personal/, ignorada por Git).
 *  2. Lo que se guardó en este navegador con "Cargar recuerdos" (IndexedDB).
 *  3. Contenido de demostración neutro.
 */
import { isGestureLabel, type GestureLabel } from '../core/types';
import { demoContent, demoPhotos } from './demo';
import { loadStored } from './store';
import { DEFAULT_SEQUENCE, DEFAULT_START, type PersonalConfig, type PersonalContent } from './types';

const blobUrls: string[] = [];

/** Valida y completa un objeto de configuración con valores por defecto. */
export function sanitizeConfig(raw: unknown): Omit<PersonalConfig, 'photos'> & { photos: string[] } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
  const letter = (r.letter ?? {}) as Record<string, unknown>;
  const seq = Array.isArray(r.secretSequence) ? (r.secretSequence as unknown[]).filter((x): x is GestureLabel => typeof x === 'string' && isGestureLabel(x) && x !== 'none') : [];
  const date = str(r.startDate, DEFAULT_START);
  return {
    herName: str(r.herName),
    fromName: str(r.fromName),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : DEFAULT_START,
    letter: { title: str(letter.title, 'Para ti'), body: str(letter.body), signature: str(letter.signature) },
    photos: Array.isArray(r.photos) ? (r.photos as unknown[]).filter((p): p is string => typeof p === 'string') : [],
    secretSequence: seq.length >= 2 ? seq : [...DEFAULT_SEQUENCE],
    secretHint: str(r.secretHint),
  };
}

export async function loadPersonal(): Promise<PersonalContent> {
  for (const u of blobUrls.splice(0)) URL.revokeObjectURL(u);
  try {
    const base = new URL('personal/', document.baseURI);
    const res = await fetch(new URL('config.json', base), { cache: 'no-store' });
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const cfg = sanitizeConfig(await res.json());
      return finish({ ...cfg, photos: cfg.photos.map((p) => new URL(p, base).href), origin: 'file' });
    }
  } catch {
    // Sin archivo personal: se intenta el navegador.
  }
  const stored = await loadStored();
  if (stored) {
    const cfg = sanitizeConfig(stored.config);
    const photos = stored.photos.map((b) => {
      const u = URL.createObjectURL(b);
      blobUrls.push(u);
      return u;
    });
    return finish({ ...cfg, photos, origin: 'browser' });
  }
  return finish(demoContent());
}

function finish(c: PersonalContent): PersonalContent {
  if (c.photos.length === 0) c.photos = demoPhotos();
  return c;
}

/** Tiempo juntos desde la fecha de inicio. */
export function timeTogether(startDate: string, now = new Date()): { months: number; days: number; totalDays: number; hours: number; minutes: number; seconds: number } {
  const [y, m, d] = startDate.split('-').map(Number) as [number, number, number];
  const start = new Date(y, m - 1, d);
  let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  const anchor = new Date(start);
  anchor.setMonth(start.getMonth() + months);
  if (anchor > now) {
    months--;
    anchor.setMonth(start.getMonth() + months);
  }
  const msDay = 86_400_000;
  const sinceAnchor = now.getTime() - anchor.getTime();
  const days = Math.floor(sinceAnchor / msDay);
  const rem = sinceAnchor - days * msDay;
  return {
    months: Math.max(0, months),
    days: Math.max(0, days),
    totalDays: Math.max(0, Math.floor((now.getTime() - start.getTime()) / msDay)),
    hours: Math.floor(rem / 3_600_000),
    minutes: Math.floor((rem % 3_600_000) / 60_000),
    seconds: Math.floor((rem % 60_000) / 1000),
  };
}
