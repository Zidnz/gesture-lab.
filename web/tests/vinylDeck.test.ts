import { describe, expect, it } from 'vitest';
import { isPinchPose, oEmbedUrl, overPlatter, parseOEmbed, PinchDrag, resolveDrop, trackUrlFromUri } from '../src/experiences/music/vinylDeck';

describe('parseOEmbed', () => {
  it('lee título y miniatura https', () => {
    expect(parseOEmbed({ title: ' Mi canción ', thumbnail_url: 'https://image-cdn-ak.spotifycdn.com/image/abc', type: 'rich' })).toEqual({
      title: 'Mi canción',
      thumbnail: 'https://image-cdn-ak.spotifycdn.com/image/abc',
    });
  });
  it('sin miniatura o con esquema no https deja thumbnail en null', () => {
    expect(parseOEmbed({ title: 'A' })).toEqual({ title: 'A', thumbnail: null });
    expect(parseOEmbed({ title: 'A', thumbnail_url: 'javascript:alert(1)' })?.thumbnail).toBeNull();
    expect(parseOEmbed({ title: 'A', thumbnail_url: 'http://x.com/a.jpg' })?.thumbnail).toBeNull();
    expect(parseOEmbed({ title: 'A', thumbnail_url: 42 })?.thumbnail).toBeNull();
  });
  it.each([null, undefined, 'texto', 3, {}, { title: '' }, { title: '   ' }, { title: 5 }])('rechaza %j', (v) => {
    expect(parseOEmbed(v)).toBeNull();
  });
  it('recorta títulos muy largos', () => {
    expect(parseOEmbed({ title: 'x'.repeat(500) })!.title).toHaveLength(120);
  });
  it('arma las URL', () => {
    const t = '4uLU6hMCjMI75M1A2tKUQC';
    expect(trackUrlFromUri(`spotify:track:${t}`)).toBe(`https://open.spotify.com/track/${t}`);
    expect(oEmbedUrl(`https://open.spotify.com/track/${t}`)).toBe(`https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F${t}`);
  });
});

describe('soltar vinilos', () => {
  const platter = { cx: 100, cy: 100, r: 50 };
  it('detecta el plato con margen', () => {
    expect(overPlatter(100, 100, platter)).toBe(true);
    expect(overPlatter(155, 100, platter)).toBe(true);
    expect(overPlatter(170, 100, platter)).toBe(false);
  });
  it('del estante al plato se pone; fuera no pasa nada', () => {
    expect(resolveDrop('shelf', 110, 90, platter)).toBe('place');
    expect(resolveDrop('shelf', 300, 300, platter)).toBe('none');
  });
  it('el disco del plato se quita solo si sale claramente', () => {
    expect(resolveDrop('platter', 100, 100, platter)).toBe('none');
    expect(resolveDrop('platter', 160, 100, platter)).toBe('none');
    expect(resolveDrop('platter', 300, 100, platter)).toBe('remove');
  });
});

describe('PinchDrag', () => {
  it('agarra tras dos cuadros, sigue y suelta tras varios sin pellizco', () => {
    const p = new PinchDrag({ grabFrames: 2, releaseFrames: 3 });
    expect(p.update(true, 0.1, 0.1)).toBeNull();
    expect(p.update(true, 0.12, 0.1)).toEqual({ type: 'grab', x: 0.12, y: 0.1 });
    expect(p.update(true, 0.3, 0.2)).toEqual({ type: 'move', x: 0.3, y: 0.2 });
    // Un parpadeo del clasificador no suelta.
    expect(p.update(false, 0.31, 0.2)?.type).toBe('move');
    expect(p.update(true, 0.4, 0.25)?.type).toBe('move');
    expect(p.active).toBe(true);
    p.update(false, 0.5, 0.3);
    p.update(false, 0.5, 0.3);
    expect(p.update(false, 0.5, 0.3)).toEqual({ type: 'release', x: 0.5, y: 0.3 });
    expect(p.active).toBe(false);
  });
  it('si la mano desaparece suelta en la última posición', () => {
    const p = new PinchDrag({ grabFrames: 1, releaseFrames: 2 });
    p.update(true, 0.2, 0.2);
    p.update(true, 0.6, 0.4);
    expect(p.update(null, 0, 0)).toBeNull();
    expect(p.update(null, 0, 0)).toEqual({ type: 'release', x: 0.6, y: 0.4 });
  });
  it('sin pellizco no emite nada', () => {
    const p = new PinchDrag();
    for (let i = 0; i < 5; i++) expect(p.update(false, 0.5, 0.5)).toBeNull();
    expect(p.update(null, 0, 0)).toBeNull();
  });
});

describe('isPinchPose', () => {
  const hand = (thumbTip: [number, number], indexTip: [number, number]) => {
    const s = new Float32Array(63);
    s[0] = 0.5;
    s[1] = 0.8; // muñeca
    s[27] = 0.5;
    s[28] = 0.5; // base del dedo medio (9)
    s[12] = thumbTip[0];
    s[13] = thumbTip[1];
    s[24] = indexTip[0];
    s[25] = indexTip[1];
    return s;
  };
  it('puntas juntas = pellizco; separadas = no', () => {
    expect(isPinchPose(hand([0.45, 0.4], [0.46, 0.41]))).toBe(true);
    expect(isPinchPose(hand([0.35, 0.5], [0.55, 0.3]))).toBe(false);
  });
});
