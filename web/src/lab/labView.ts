/**
 * Laboratorio (tema lab): vista técnica para el portafolio. Landmarks en vivo, etiqueta y
 * probabilidades por clase, fps y latencia, cambio de clasificador y detector local de la
 * señal de ayuda.
 */
import type { App } from '../app';
import { CameraError, CAMERA_ERROR_TEXT, listCameras } from '../core/camera';
import { ModelClassifier, RuleClassifier, type Classifier } from '../core/classifier';
import { CameraSource } from '../core/landmarker';
import { SCENARIO_IDS } from '../core/replay/scenarios';
import { GESTURE_LABELS, GESTURE_NAMES } from '../core/types';
import { Disposer, h } from '../ui/dom';
import { handIcon, icon } from '../ui/icons';
import { drawSkeleton } from '../ui/skeleton';
import { Stage } from '../ui/stage';
import { toast } from '../ui/toast';

const HAND_COLORS = ['#2c5bd6', '#e07a3f'];

export function labView(root: HTMLElement, app: App): () => void {
  const d = new Disposer();
  const engine = app.engine;
  const rules = new RuleClassifier();
  let model: ModelClassifier | null = null;

  const stage = new Stage();
  const stageStatus = h('div', { class: 'lab-stage-status' });
  const stageBanner = h('div', { class: 'lab-stage-banner', role: 'alert', hidden: true }, h('strong', {}, 'Señal de ayuda detectada'), h('span', {}, 'Alerta local, solo en esta pantalla'));
  const stageCard = h('div', { class: 'lab-stage card' }, stage.el, stageStatus, stageBanner);

  // Etiqueta actual y barras de probabilidad.
  const labelIcon = h('span', { class: 'lab-label-icon' });
  const labelText = h('span', { class: 'lab-label-text' }, 'Sin mano');
  const labelConf = h('span', { class: 'lab-label-conf mono' }, '');
  const bars = GESTURE_LABELS.map((l) => {
    const fill = h('span', { class: 'bar-fill' });
    const val = h('span', { class: 'bar-val mono' }, '0.00');
    const row = h('li', { class: 'bar-row' }, h('span', { class: 'bar-name' }, GESTURE_NAMES[l]), h('span', { class: 'bar-track' }, fill), val);
    return { l, row, fill, val };
  });
  const metrics = {
    fps: h('span', { class: 'mono' }, '0'),
    inf: h('span', { class: 'mono' }, '0.0 ms'),
    hands: h('span', { class: 'mono' }, '0'),
    src: h('span', { class: 'mono' }, app.replay ? 'simulación' : 'cámara'),
  };

  // Clasificador.
  const clfSelect = h('select', { id: 'clf', class: 'select' }, h('option', { value: 'rules' }, 'Reglas geométricas'), h('option', { value: 'model', disabled: true }, 'Modelo propio (sin cargar)'));
  const modelInfo = h('p', { class: 'muted small' }, 'Carga un model.json exportado desde ml/ para compararlo con las reglas.');
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', id: 'model-file' });
  const fileBtn = h('label', { class: 'btn btn-ghost btn-sm', for: 'model-file', html: `${icon('upload', 16)}<span>Cargar model.json</span>` });
  const setModel = (json: unknown, name: string) => {
    try {
      model = new ModelClassifier(json, name);
      const opt = clfSelect.querySelector('option[value="model"]') as HTMLOptionElement;
      opt.disabled = false;
      opt.textContent = `Modelo propio (${name})`;
      clfSelect.value = 'model';
      engine.setClassifier(model);
      const acc = model.metadata.metrics['accuracy'] ?? model.metadata.metrics['test_accuracy'];
      modelInfo.textContent = `Modelo cargado: ${model.labels.length} clases, ${model.metadata.n_samples} muestras, entrenado ${model.metadata.trained_at}${typeof acc === 'number' ? `, exactitud ${(acc * 100).toFixed(1)}%` : ''}.`;
    } catch (err) {
      toast((err as Error).message, 'error', 5000);
    }
  };
  d.listen(fileInput, 'change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      setModel(JSON.parse(await f.text()), f.name);
    } catch (err) {
      toast(`No se pudo leer el archivo: ${(err as Error).message}`, 'error', 5000);
    }
  });
  d.listen(clfSelect, 'change', () => {
    const c: Classifier = clfSelect.value === 'model' && model ? model : rules;
    engine.setClassifier(c);
  });
  // Modelo publicado junto a la app, si existe.
  void fetch(new URL('models/model.json', document.baseURI), { cache: 'no-store' })
    .then(async (r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? setModel(await r.json(), 'models/model.json') : undefined))
    .catch(() => undefined);

  // Cámara.
  const camSelect = h('select', { id: 'cam', class: 'select' }, h('option', { value: '' }, 'Cámara predeterminada'));
  d.listen(camSelect, 'change', () => {
    app.cameraOpts = camSelect.value ? { deviceId: camSelect.value } : {};
    void startSource();
  });

  // Señal de ayuda.
  const helpSteps = h('ol', { class: 'help-steps' }, h('li', { 'data-step': '0', html: `${handIcon('palm_thumb_tucked', 44)}<span>Palma con el pulgar doblado</span>` }), h('li', { 'data-step': '1', html: `${handIcon('fist_over_thumb', 44)}<span>Dedos cerrados sobre el pulgar</span>` }));
  const helpAlert = h('div', { class: 'help-alert', hidden: true }, h('strong', {}, 'Señal de ayuda detectada'), h('span', {}, 'Alerta solo visual y local. No se envió nada a ninguna red.'));
  let helpTimer = 0;
  d.add(() => window.clearTimeout(helpTimer));
  d.add(
    engine.bus.on('sequence', (ev) => {
      if (ev.id !== 'help_signal') return;
      if (ev.type === 'progress') helpSteps.querySelectorAll('li').forEach((li, i) => li.classList.toggle('is-done', i < ev.step));
      if (ev.type === 'timeout') helpSteps.querySelectorAll('li').forEach((li) => li.classList.remove('is-done'));
      if (ev.type === 'complete') {
        helpAlert.hidden = false;
        stageBanner.hidden = false;
        stageCard.classList.add('is-alert');
        window.clearTimeout(helpTimer);
        helpTimer = window.setTimeout(() => {
          helpAlert.hidden = true;
          stageBanner.hidden = true;
          stageCard.classList.remove('is-alert');
          helpSteps.querySelectorAll('li').forEach((li) => li.classList.remove('is-done'));
        }, 4000);
      }
    }),
  );

  const scenarioLinks = app.replay
    ? h('p', { class: 'small' }, 'Escenarios: ', ...SCENARIO_IDS.flatMap((s, i) => [i ? ' · ' : '', h('a', { href: `?replay=${s}#/lab` }, s)]))
    : h('p', { class: 'small' }, h('a', { href: app.replayHref('lab') }, 'Abrir en modo simulación'), ' (sin cámara, manos sintéticas).');

  const page = h(
    'div',
    { class: 'lab-page', 'data-theme': 'lab' },
    h('header', { class: 'lab-head' }, h('a', { class: 'btn btn-ghost btn-sm', href: '#/', html: `${icon('back', 18)}<span>Inicio</span>` }), h('div', {}, h('p', { class: 'eyebrow' }, 'gesture-lab'), h('h1', {}, 'Laboratorio de gestos'))),
    h(
      'main',
      { class: 'lab-grid' },
      h('section', { class: 'lab-main' }, stageCard, h('div', { class: 'lab-metrics card' }, h('div', {}, h('span', { class: 'muted small' }, 'FPS'), metrics.fps), h('div', {}, h('span', { class: 'muted small' }, 'Inferencia'), metrics.inf), h('div', {}, h('span', { class: 'muted small' }, 'Manos'), metrics.hands), h('div', {}, h('span', { class: 'muted small' }, 'Fuente'), metrics.src)), h(
      'section',
      { class: 'lab-ethics card' },
      h('h2', { class: 'card-title' }, 'Límites éticos'),
      h(
        'ul',
        {},
        h('li', {}, 'Todo el video se procesa en este dispositivo. Ningún cuadro ni landmark se envía a servidores.'),
        h('li', {}, 'La detección de la señal de ayuda es una demostración: solo muestra una alerta en pantalla y no avisa a nadie. No sustituye a servicios de emergencia.'),
        h('li', {}, 'Los gestos los inicia la persona usuaria. Esta herramienta no está pensada para vigilar a terceros.'),
        h('li', {}, 'La precisión depende de la luz, el encuadre y la mano de cada persona; las reglas geométricas fallan más que un modelo entrenado con datos propios.'),
      ),
    )),
      h(
        'aside',
        { class: 'lab-side' },
        h('section', { class: 'card lab-label', 'aria-live': 'polite' }, labelIcon, h('div', {}, labelText, labelConf)),
        h('section', { class: 'card' }, h('h2', { class: 'card-title' }, 'Probabilidad por clase'), h('ul', { class: 'bars' }, ...bars.map((b) => b.row))),
        h('section', { class: 'card' }, h('h2', { class: 'card-title' }, 'Clasificador'), h('label', { for: 'clf', class: 'field-label' }, 'Clasificador activo'), clfSelect, h('div', { class: 'row' }, fileBtn, fileInput), modelInfo, h('label', { for: 'cam', class: 'field-label' }, 'Cámara'), camSelect, scenarioLinks),
        h('section', { class: 'card' }, h('h2', { class: 'card-title' }, 'Señal de ayuda'), h('p', { class: 'small muted' }, 'Signal for Help: palma con el pulgar doblado y luego cerrar los dedos sobre el pulgar.'), helpSteps, helpAlert),
      ),
    ),
  );
  root.replaceChildren(page);

  let shown = '';
  d.add(
    engine.bus.on('frame', (f) => {
      metrics.fps.textContent = f.fps.toFixed(0);
      metrics.inf.textContent = `${f.inferenceMs.toFixed(1)} ms`;
      metrics.hands.textContent = String(f.hands.length);
      const hand = f.hands[0];
      if (!hand) {
        if (shown !== 'nohand') {
          shown = 'nohand';
          labelText.textContent = 'Sin mano';
          labelConf.textContent = '';
          labelIcon.innerHTML = '';
          bars.forEach((b) => {
            b.fill.style.transform = 'scaleX(0)';
            b.val.textContent = '0.00';
          });
        }
        return;
      }
      if (shown !== hand.label) {
        shown = hand.label;
        labelText.textContent = GESTURE_NAMES[hand.label];
        labelIcon.innerHTML = hand.label === 'none' ? '' : handIcon(hand.label, 56);
      }
      labelConf.textContent = `crudo: ${hand.rawLabel} · ${(hand.confidence * 100).toFixed(0)}%`;
      bars.forEach((b, i) => {
        const p = hand.probs[i] ?? 0;
        b.fill.style.transform = `scaleX(${p.toFixed(3)})`;
        b.val.textContent = p.toFixed(2);
        b.row.classList.toggle('is-top', b.l === hand.label);
      });
    }),
  );

  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    stage.syncSourceSize();
    stage.clearOverlay();
    const f = engine.last;
    if (f) f.hands.forEach((hand) => drawSkeleton(stage.octx, stage, hand, { color: HAND_COLORS[hand.slot]!, joint: '#1b2a4a', width: 3, radius: 3.5, alpha: 0.95 }));
  };

  let alive = true;
  const startSource = async () => {
    stageStatus.replaceChildren(h('div', { class: 'status-card' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, 'Preparando la cámara')));
    engine.detach();
    try {
      const src = await app.acquireSource('lab', (t) => stageStatus.replaceChildren(h('div', { class: 'status-card' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, t))));
      if (!alive) return;
      stage.setSource(src);
      engine.attach(src);
      await src.start();
      if (!alive) return;
      stageStatus.replaceChildren();
      stage.resize();
      if (src instanceof CameraSource) {
        metrics.src.textContent = `cámara (${src.delegate ?? '?'})`;
        const cams = await listCameras();
        if (camSelect.options.length === 1)
          for (const c of cams) camSelect.append(h('option', { value: c.deviceId }, c.label || `Cámara ${camSelect.options.length}`));
        if (src.deviceId) camSelect.value = src.deviceId;
      }
    } catch (err) {
      if (!alive) return;
      const kind = err instanceof CameraError ? err.kind : 'unknown';
      const retry = h('button', { class: 'btn btn-primary btn-sm', type: 'button' }, 'Intentar de nuevo');
      retry.addEventListener('click', () => void startSource());
      stageStatus.replaceChildren(h('div', { class: 'status-card', role: 'alert' }, h('h2', {}, CAMERA_ERROR_TEXT[kind].title), h('p', {}, CAMERA_ERROR_TEXT[kind].body), h('div', { class: 'row' }, retry, h('a', { class: 'btn btn-ghost btn-sm', href: app.replayHref('lab') }, 'Modo simulación'))));
    }
  };
  void startSource();
  loop();

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    engine.detach();
    engine.setClassifier(new RuleClassifier());
    app.releaseSource();
    d.dispose();
    stage.destroy();
  };
}
