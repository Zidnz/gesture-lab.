import { describe, expect, it } from 'vitest';
import { captionFor, dateFromName } from '../src/experiences/album/albumExperience';
import { sanitizeConfig } from '../src/personal/loader';

describe('Pies de foto del álbum', () => {
  it('lee la fecha del nombre del archivo', () => {
    expect(dateFromName('https://x/personal/fotos/01-2026-06-19-carrusel.jpg')).toBe('19 de junio de 2026');
    expect(dateFromName('fotos/08-2026-08-08-polaroid.jpg')).toBe('8 de agosto de 2026');
    expect(dateFromName('fotos/12-corazon-de-manos.jpg')).toBeNull();
    expect(dateFromName('blob:http://localhost/abc')).toBeNull();
  });

  it('usa el pie configurado, luego la fecha, luego una frase', () => {
    const photos = ['fotos/01-2026-06-19-a.jpg', 'fotos/02-2026-06-19-b.jpg', 'fotos/12-corazon.jpg'];
    const captions = ['El carrusel', ''];
    expect(captionFor(0, photos, captions, [])).toBe('El carrusel');
    expect(captionFor(1, photos, captions, [])).toBe('19 de junio de 2026');
    expect(captionFor(2, photos, captions, ['Frase A', 'Frase B', 'Frase C'])).toBe('Frase C');
  });

  it('la configuración conserva los pies vacíos intermedios y quita los del final', () => {
    const cfg = sanitizeConfig({ captions: ['Uno', '', 'Tres', '', ''], phrases: ['a', '', 'b'], spotify: ['spotify:track:x', ''], songTitles: ['A', '', ''] });
    expect(cfg.captions).toEqual(['Uno', '', 'Tres']);
    expect(cfg.phrases).toEqual(['a', 'b']);
    expect(cfg.spotify).toEqual(['spotify:track:x']);
    expect(cfg.songTitles).toEqual(['A']);
  });
});
