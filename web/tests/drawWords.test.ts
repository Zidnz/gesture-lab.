import { describe, expect, it } from 'vitest';
import { matchSurprise, normalizeText, surpriseTargets, WordBuffer } from '../src/experiences/draw/words';

describe('palabras del modo Escribir', () => {
  it('normaliza acentos, mayúsculas y signos', () => {
    expect(normalizeText('  te  amó! ')).toBe('TE AMO');
    expect(normalizeText('Morchí')).toBe('MORCHI');
  });

  it('detecta sorpresas sin importar espacios', () => {
    const t = surpriseTargets([]);
    expect(matchSurprise('TEAMO', t)).toBe('TE AMO');
    expect(matchSurprise('te amo', t)).toBe('TE AMO');
    expect(matchSurprise('HOLA MORCHI', t)).toBe('MORCHI');
    expect(matchSurprise('MORCH', t)).toBeNull();
    expect(matchSurprise('', t)).toBeNull();
  });

  it('incluye solo frases personales cortas', () => {
    const t = surpriseTargets(['Mi osita', 'Contigo hasta los días nublados se ven bonitos.']);
    expect(t).toContain('MI OSITA');
    expect(t.some((x) => x.startsWith('CONTIGO'))).toBe(false);
    expect(matchSurprise('miosita', t)).toBe('MI OSITA');
  });

  it('celebra una vez por coincidencia y vuelve a celebrar tras borrar', () => {
    const b = new WordBuffer(surpriseTargets([]));
    let fired: string | null = null;
    for (const c of 'OMAR') fired = b.add(c) ?? fired;
    expect(fired).toBe('OMAR');
    expect(b.add('X')).toBeNull();
    b.backspace();
    b.backspace();
    expect(b.text).toBe('OMA');
    expect(b.add('R')).toBe('OMAR');
  });

  it('espacio no se duplica y terminar reinicia', () => {
    const b = new WordBuffer(surpriseTargets([]));
    b.space();
    expect(b.text).toBe('');
    for (const c of 'TE') b.add(c);
    b.space();
    b.space();
    expect(b.text).toBe('TE ');
    for (const c of 'AMO') b.add(c);
    const r = b.finish();
    expect(r).toEqual({ text: 'TE AMO', surprise: 'TE AMO' });
    expect(b.text).toBe('');
  });
});
