/**
 * Carga el contenido personal en este orden:
 *  - personal/config.json servido junto a la app (carpeta web/public/personal/), con fotos publicadas.
 *  - Lo que se guardó en este navegador con "Cargar recuerdos" (IndexedDB). Si existen los dos, los textos
 *    del navegador reemplazan a los del archivo y sus fotos solo reemplazan a las publicadas si se eligieron.
 *  - Si no hay ninguno, contenido de demostración neutro.
 */
import { isGestureLabel, type GestureLabel } from '../core/types';
import { demoContent, demoPhotos } from './demo';
import { loadStored } from './store';
import { DEFAULT_SEQUENCE, DEFAULT_START, type PersonalConfig, type PersonalContent } from './types';

const blobUrls: string[] = [];

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
}

/** Pies de foto: se conservan los vacíos intermedios para no desfasar el orden de las fotos. */
function captionList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out = v.map((x) => (typeof x === 'string' ? x.trim() : ''));
  while (out.length > 0 && !out[out.length - 1]) out.pop();
  return out;
}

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
    phrases: strList(r.phrases),
    captions: captionList(r.captions),
    spotify: strList(r.spotify),
    songTitles: captionList(r.songTitles),
  };
}

export async function loadPersonal(): Promise<PersonalContent> {
  for (const u of blobUrls.splice(0)) URL.revokeObjectURL(u);
  let fromFile: (ReturnType<typeof sanitizeConfig> & { photos: string[] }) | null = null;
  try {
    const base = new URL('personal/', document.baseURI);
    const res = await fetch(new URL('config.json', base), { cache: 'no-store' });
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const cfg = sanitizeConfig(await res.json());
      fromFile = { ...cfg, photos: cfg.photos.map((p) => new URL(p, base).href) };
    }
  } catch {
    // Sin archivo personal: se intenta solo el navegador.
  }
  const stored = await loadStored();
  if (!stored) return finish(fromFile ? { ...fromFile, origin: 'file' } : demoContent());

  const saved = sanitizeConfig(stored.config);
  const savedPhotos = stored.photos.map((b) => {
    const u = URL.createObjectURL(b);
    blobUrls.push(u);
    return u;
  });
  if (!fromFile) return finish({ ...saved, photos: savedPhotos, origin: 'browser' });
  // Hay archivo publicado y datos en el navegador: los textos guardados aquí mandan
  // (nombre, carta, secuencia); las fotos del navegador reemplazan a las publicadas solo si se eligieron.
  return finish({ ...mergeTexts(fromFile, saved), photos: savedPhotos.length > 0 ? savedPhotos : fromFile.photos, origin: 'browser' });
}

/** Combina dos configuraciones: cada campo de texto de `over` que no esté vacío reemplaza al de `base`. */
export function mergeTexts<T extends ReturnType<typeof sanitizeConfig>>(base: T, over: ReturnType<typeof sanitizeConfig>): T {
  const pick = (a: string, b: string) => (b.trim() ? b : a);
  return {
    ...base,
    herName: pick(base.herName, over.herName),
    fromName: pick(base.fromName, over.fromName),
    startDate: over.startDate || base.startDate,
    letter: { title: pick(base.letter.title, over.letter.title), body: pick(base.letter.body, over.letter.body), signature: pick(base.letter.signature ?? '', over.letter.signature ?? '') },
    secretSequence: over.secretSequence.length >= 2 ? over.secretSequence : base.secretSequence,
    secretHint: pick(base.secretHint ?? '', over.secretHint ?? ''),
    phrases: (over.phrases?.length ?? 0) > 0 ? over.phrases : base.phrases,
    captions: (over.captions?.length ?? 0) > 0 ? over.captions : base.captions,
    spotify: (over.spotify?.length ?? 0) > 0 ? over.spotify : base.spotify,
    songTitles: (over.songTitles?.length ?? 0) > 0 ? over.songTitles : base.songTitles,
  };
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
