/**
 * "Cargar recuerdos": formulario para nombre, fecha, carta, secuencia secreta y fotos.
 * Todo se guarda en IndexedDB de este navegador; nada se sube a ningún servidor.
 */
import type { App } from '../app';
import { GESTURE_LABELS, GESTURE_NAMES, type GestureLabel } from '../core/types';
import { Disposer, h } from '../ui/dom';
import { mountHandNav } from '../ui/handNav';
import { icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { sanitizeConfig } from './loader';
import { clearStored, loadStored, saveStored } from './store';
import { DEFAULT_SEQUENCE } from './types';

const SEQ_CHOICES = GESTURE_LABELS.filter((g) => !['none', 'palm_thumb_tucked', 'fist_over_thumb'].includes(g));
const MAX_SIDE = 1800;

function withoutPhotos<T extends { photos: unknown }>(cfg: T): Omit<T, 'photos'> {
  const copy: Partial<T> = { ...cfg };
  delete copy.photos;
  return copy as Omit<T, 'photos'>;
}

/** Reduce fotos grandes para que quepan bien en memoria y en texturas de WebGL. */
async function downscale(file: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (s >= 1 && file.size < 2_500_000) {
      bmp.close();
      return file;
    }
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return await new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('toBlob'))), 'image/jpeg', 0.9));
  } catch {
    return file;
  }
}

export function recuerdosView(root: HTMLElement, app: App): () => void {
  const d = new Disposer();
  const handNav = mountHandNav(app, 'recuerdos');
  d.add(handNav.dispose);
  handNav.button.classList.add('btn-sm');
  const photos: Blob[] = [];
  const urls: string[] = [];
  d.add(() => urls.forEach((u) => URL.revokeObjectURL(u)));

  const field = (id: string, label: string, control: HTMLElement, help?: string) =>
    h('div', { class: 'field' }, h('label', { for: id, class: 'field-label' }, label), control, help ? h('p', { class: 'muted small' }, help) : null);
  const herName = h('input', { id: 'f-her', class: 'input', type: 'text', autocomplete: 'off', maxlength: 60 });
  const fromName = h('input', { id: 'f-from', class: 'input', type: 'text', autocomplete: 'off', maxlength: 60 });
  const startDate = h('input', { id: 'f-date', class: 'input', type: 'date', required: true });
  const title = h('input', { id: 'f-title', class: 'input', type: 'text', maxlength: 120 });
  const body = h('textarea', { id: 'f-body', class: 'textarea', rows: 10 });
  const signature = h('input', { id: 'f-sign', class: 'input', type: 'text', maxlength: 80 });
  const hint = h('input', { id: 'f-hint', class: 'input', type: 'text', maxlength: 140 });
  const phrasesBox = h('textarea', { id: 'f-phrases', class: 'textarea', rows: 6, placeholder: 'Una frase por línea' });
  const captionsBox = h('textarea', { id: 'f-captions', class: 'textarea', rows: 6, placeholder: 'Una línea por foto, en orden' });
  const spotifyBox = h('textarea', { id: 'f-spotify', class: 'textarea', rows: 3, placeholder: 'https://open.spotify.com/track/...' });
  const songTitlesBox = h('textarea', { id: 'f-song-titles', class: 'textarea', rows: 3, placeholder: 'Un título por línea, en el mismo orden' });
  const lines = (t: string) => t.split('\n').map((x) => x.trim());
  const seqWrap = h('div', { class: 'seq-editor' });
  let seq: GestureLabel[] = [...DEFAULT_SEQUENCE];
  const renderSeq = () => {
    seqWrap.replaceChildren(
      ...seq.map((g, i) => {
        const sel = h('select', { class: 'select', 'aria-label': `Gesto ${i + 1}` }, ...SEQ_CHOICES.map((c) => h('option', { value: c, selected: c === g }, GESTURE_NAMES[c])));
        sel.addEventListener('change', () => (seq[i] = sel.value as GestureLabel));
        return sel;
      }),
      h('div', { class: 'row' }, seq.length < 5 ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { seq.push('fist'); renderSeq(); } }, 'Agregar paso') : null, seq.length > 2 ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { seq.pop(); renderSeq(); } }, 'Quitar paso') : null),
    );
  };
  const thumbs = h('ul', { class: 'thumbs' });
  const renderThumbs = () => {
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    thumbs.replaceChildren(
      ...photos.map((b, i) => {
        const u = URL.createObjectURL(b);
        urls.push(u);
        return h('li', {}, h('img', { src: u, alt: `Foto ${i + 1}` }), h('button', { class: 'icon-btn thumb-remove', type: 'button', 'aria-label': `Quitar foto ${i + 1}`, html: icon('close', 16), onclick: () => { photos.splice(i, 1); renderThumbs(); } }));
      }),
    );
  };
  const photoInput = h('input', { id: 'f-photos', type: 'file', accept: 'image/*', multiple: true, class: 'visually-hidden' });
  d.listen(photoInput, 'change', async () => {
    const files = [...(photoInput.files ?? [])];
    for (const f of files) photos.push(await downscale(f));
    photoInput.value = '';
    renderThumbs();
  });

  const fill = (cfg: ReturnType<typeof sanitizeConfig>) => {
    herName.value = cfg.herName;
    fromName.value = cfg.fromName;
    startDate.value = cfg.startDate;
    title.value = cfg.letter.title;
    body.value = cfg.letter.body;
    signature.value = cfg.letter.signature ?? '';
    hint.value = cfg.secretHint ?? '';
    phrasesBox.value = (cfg.phrases ?? []).join('\n');
    captionsBox.value = (cfg.captions ?? []).join('\n');
    spotifyBox.value = (cfg.spotify ?? []).join('\n');
    songTitlesBox.value = (cfg.songTitles ?? []).join('\n');
    seq = [...cfg.secretSequence];
    renderSeq();
  };
  const current = app.personal;
  fill(sanitizeConfig(current.origin === 'demo' ? { ...current, letter: { title: '', body: '', signature: '' }, secretHint: '' } : current));
  void loadStored().then((s) => {
    if (!s) return;
    photos.splice(0, photos.length, ...s.photos);
    renderThumbs();
  });

  const collect = () =>
    sanitizeConfig({
      herName: herName.value.trim(),
      fromName: fromName.value.trim(),
      startDate: startDate.value,
      letter: { title: title.value.trim(), body: body.value, signature: signature.value.trim() },
      secretSequence: seq,
      secretHint: hint.value.trim(),
      phrases: lines(phrasesBox.value).filter(Boolean),
      captions: lines(captionsBox.value),
      spotify: lines(spotifyBox.value).filter(Boolean),
      songTitles: lines(songTitlesBox.value),
    });

  const form = h('form', { class: 'mem-form', novalidate: true });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cfg = collect();
    try {
      await saveStored({ config: withoutPhotos(cfg), photos: [...photos] });
      await app.reloadPersonal();
      toast('Recuerdos guardados en este navegador', 'success');
    } catch (err) {
      toast(`No se pudo guardar: ${(err as Error).message}`, 'error', 5000);
    }
  });

  const importInput = h('input', { id: 'f-import', type: 'file', accept: 'application/json,.json', class: 'visually-hidden' });
  d.listen(importInput, 'change', async () => {
    const f = importInput.files?.[0];
    if (!f) return;
    try {
      fill(sanitizeConfig(JSON.parse(await f.text())));
      toast('Datos importados. Revisa y guarda.', 'info');
    } catch (err) {
      toast(`JSON inválido: ${(err as Error).message}`, 'error', 5000);
    }
    importInput.value = '';
  });
  const exportBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: `${icon('download', 16)}<span>Exportar JSON</span>` });
  exportBtn.addEventListener('click', () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ ...withoutPhotos(collect()), photos: [] }, null, 2)], { type: 'application/json' })), download: 'config.json' });
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });
  const clearBtn = h('button', { class: 'btn btn-ghost btn-sm btn-danger', type: 'button', html: `${icon('trash', 16)}<span>Borrar de este navegador</span>` });
  clearBtn.addEventListener('click', async () => {
    if (!confirm('¿Borrar los recuerdos guardados en este navegador?')) return;
    await clearStored();
    photos.length = 0;
    renderThumbs();
    await app.reloadPersonal();
    toast('Recuerdos borrados de este navegador', 'info');
  });

  const fileNotice =
    current.photos.some((p) => p.includes('/personal/'))
      ? h('p', { class: 'notice' }, 'Las fotos ya vienen publicadas con la página. Aquí solo escribe su nombre, la carta y la llave secreta; si eliges fotos nuevas, reemplazan a las publicadas en este navegador.')
      : null;

  form.append(
    h('fieldset', {}, h('legend', {}, 'Ustedes'), field('f-her', 'Su nombre', herName, 'Aparece en el saludo del inicio.'), field('f-from', 'Tu nombre', fromName), field('f-date', 'Fecha en que empezaron', startDate, 'Se usa para el contador de tiempo juntos.')),
    h('fieldset', {}, h('legend', {}, 'La carta'), field('f-title', 'Título', title), field('f-body', 'Texto', body, 'Los saltos de línea se respetan.'), field('f-sign', 'Firma', signature)),
    h('fieldset', {}, h('legend', {}, 'La llave secreta'), h('p', { class: 'muted small' }, 'Secuencia de 2 a 5 gestos que abre la carta.'), seqWrap, field('f-hint', 'Pista (opcional)', hint)),
    h(
      'fieldset',
      {},
      h('legend', {}, 'Frases y música'),
      field('f-phrases', 'Frases', phrasesBox, 'Una por línea. Aparecen en el corazón con las manos, la lluvia de frases, el álbum y el mensaje secreto. Si lo dejas vacío se usan frases de ejemplo.'),
      field('f-captions', 'Pies de foto', captionsBox, 'Una línea por foto, en el mismo orden. Una línea vacía usa la fecha del nombre del archivo.'),
      field('f-spotify', 'Links de Spotify, uno por línea', spotifyBox, 'Links de canciones (Compartir, Copiar enlace en Spotify) para Nuestras canciones.'),
      field('f-song-titles', 'Títulos de las canciones', songTitlesBox, 'Opcional. Uno por línea, en el mismo orden que los links.'),
    ),
    h('fieldset', {}, h('legend', {}, 'Fotos'), h('p', { class: 'muted small' }, 'Aparecen en el portal y alrededor del corazón. Se reducen a 1800 px y se quedan en este navegador.'), h('label', { for: 'f-photos', class: 'btn btn-ghost btn-sm', html: `${icon('upload', 16)}<span>Elegir fotos</span>` }), photoInput, thumbs),
    h('div', { class: 'row form-actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Guardar'), h('label', { for: 'f-import', class: 'btn btn-ghost btn-sm', html: `${icon('upload', 16)}<span>Importar JSON</span>` }), importInput, exportBtn, clearBtn),
  );

  root.replaceChildren(
    h(
      'main',
      { class: 'mem-page', 'data-theme': 'gift', id: 'main' },
      h('header', { class: 'mem-head' }, h('a', { class: 'btn btn-ghost btn-sm', href: '#/', html: `${icon('back', 18)}<span>Inicio</span>` }), h('div', {}, h('h1', {}, 'Cargar recuerdos'), h('p', { class: 'muted' }, 'Nombres, fecha, carta y fotos. Se guardan solo en este navegador.')), handNav.button),
      fileNotice,
      form,
    ),
  );
  return () => d.dispose();
}
