/** Lógica pura del modo Escribir: el texto que se va formando y las palabras sorpresa. */

export const SURPRISE_WORDS = ['MORCHI', 'TE AMO', 'TE QUIERO', 'OMAR'] as const;
/** Una frase personal cuenta como "corta" si cabe en este número de letras (sin espacios). */
export const SHORT_PHRASE_MAX = 24;

/** Mayúsculas, sin acentos ni signos, espacios simples. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const compact = (s: string) => normalizeText(s).replace(/ /g, '');

/** Lista de objetivos: palabras fijas más las frases personales cortas. */
export function surpriseTargets(phrases: readonly string[] = []): string[] {
  const out: string[] = [...SURPRISE_WORDS];
  for (const p of phrases) {
    const n = normalizeText(p);
    if (n && n.replace(/ /g, '').length <= SHORT_PHRASE_MAX) out.push(n);
  }
  return out;
}

/**
 * Si el texto escrito termina en alguna palabra sorpresa (sin importar espacios, acentos ni
 * mayúsculas), devuelve cuál. Se prefiere la más larga ("TE QUIERO" antes que nada más corto).
 */
export function matchSurprise(text: string, targets: readonly string[]): string | null {
  const t = compact(text);
  if (!t) return null;
  let best: string | null = null;
  for (const target of targets) {
    const c = compact(target);
    if (c && t.endsWith(c) && (!best || c.length > compact(best).length)) best = target;
  }
  return best;
}

/** Texto en construcción con deshacer y control de qué sorpresa ya se celebró. */
export class WordBuffer {
  text = '';
  private celebrated = '';

  constructor(private readonly targets: readonly string[]) {}

  /** Agrega una letra y devuelve la sorpresa si se acaba de completar. */
  add(ch: string): string | null {
    this.text += ch;
    return this.check();
  }

  space(): void {
    if (this.text && !this.text.endsWith(' ')) this.text += ' ';
  }

  backspace(): void {
    this.text = this.text.slice(0, -1);
    if (!compact(this.text).endsWith(compact(this.celebrated))) this.celebrated = '';
  }

  /** Termina la palabra: devuelve el texto final y la sorpresa (aunque ya se hubiera celebrado). */
  finish(): { text: string; surprise: string | null } {
    const text = this.text.trim();
    const surprise = matchSurprise(text, this.targets);
    this.text = '';
    this.celebrated = '';
    return { text, surprise };
  }

  clear(): void {
    this.text = '';
    this.celebrated = '';
  }

  private check(): string | null {
    const s = matchSurprise(this.text, this.targets);
    // Una vez por coincidencia: "TE AMO" no vuelve a explotar al escribir la siguiente letra.
    if (!s || s === this.celebrated) return null;
    this.celebrated = s;
    return s;
  }
}
