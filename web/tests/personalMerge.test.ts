import { describe, expect, it } from 'vitest';
import { mergeTexts, sanitizeConfig } from '../src/personal/loader';

describe('mergeTexts: archivo publicado + lo guardado en el navegador', () => {
  const file = sanitizeConfig({ herName: '', startDate: '2025-11-08', letter: { title: 'Para ti', body: '' }, photos: ['fotos/01.jpg'] });

  it('los textos del navegador reemplazan a los vacíos del archivo', () => {
    const saved = sanitizeConfig({ herName: 'Ella', letter: { title: '', body: 'Hola' }, secretSequence: ['fist', 'peace'] });
    const m = mergeTexts(file, saved);
    expect(m.herName).toBe('Ella');
    expect(m.letter.body).toBe('Hola');
    expect(m.letter.title).toBe('Para ti');
    expect(m.secretSequence).toEqual(['fist', 'peace']);
    expect(m.photos).toEqual(['fotos/01.jpg']);
  });

  it('un campo vacío en el navegador no borra el del archivo', () => {
    const conNombre = sanitizeConfig({ ...file, herName: 'Ella' });
    const m = mergeTexts(conNombre, sanitizeConfig({ herName: '   ' }));
    expect(m.herName).toBe('Ella');
  });
});
