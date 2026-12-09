/**
 * Marco común de las experiencias: escenario a pantalla completa, barra superior con
 * regreso e indicador de gesto, leyenda de gestos, y estados de carga y error de la cámara.
 */
import type { GestureEngine } from '../core/engine';
import { CameraError, CAMERA_ERROR_TEXT } from '../core/camera';
import type { HandSource } from '../core/source';
import { GESTURE_NAMES } from '../core/types';
import type { Experience } from '../experiences/types';
import type { PersonalContent } from '../personal/types';
import { handCursor, mountHandCursor } from './handCursor';
import { mountLoveSecret } from './loveSecret';
import { Disposer, h } from './dom';
import { gestureBadge } from './gestureBadge';
import { handIcon, icon, SPECIAL_NAMES, specialIcon } from './icons';
import { drawSkeleton } from './skeleton';
import { Stage } from './stage';

export interface ShellDeps {
  engine: GestureEngine;
  personal: PersonalContent;
  replay: boolean;
  acquireSource: (onStatus: (text: string) => void) => Promise<HandSource>;
  releaseSource: () => void;
  replayHref: string;
}

export function mountExperience(root: HTMLElement, exp: Experience, deps: ShellDeps): () => void {
  const d = new Disposer();
  const stage = new Stage();
  const hud = h('div', { class: 'hud' });
  const badge = gestureBadge(deps.engine);
  d.add(badge.dispose);

  const legendList = h(
    'ul',
    { class: 'legend-list' },
    ...exp.legend.map((item) => {
      const name = item.special ? SPECIAL_NAMES[item.special] : GESTURE_NAMES[item.gesture];
      const art = item.special ? specialIcon(item.special, 40, name) : handIcon(item.gesture, 40, name);
      return h('li', {}, h('span', { class: 'legend-icon', html: art }), h('span', {}, h('strong', {}, name), h('span', { class: 'legend-text' }, item.text)));
    }),
  );
  const legend = h('aside', { class: 'legend glass', id: 'legend', 'aria-label': 'Gestos de esta experiencia' }, h('h2', { class: 'legend-title' }, 'Gestos'), legendList);
  const legendBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-expanded': 'true', 'aria-controls': 'legend' }, 'Gestos');
  legendBtn.addEventListener('click', () => {
    const open = legend.classList.toggle('is-hidden') === false;
    legendBtn.setAttribute('aria-expanded', String(open));
  });
  // En pantallas angostas la leyenda arranca cerrada.
  if (window.innerWidth < 720) {
    legend.classList.add('is-hidden');
    legendBtn.setAttribute('aria-expanded', 'false');
  }

  const topbar = h(
    'header',
    { class: 'topbar' },
    h('a', { class: 'btn btn-ghost btn-sm', href: '#/', 'aria-label': 'Volver al inicio', html: `${icon('back', 18)}<span>Inicio</span>` }),
    h('h1', { class: 'topbar-title' }, exp.title),
    h('div', { class: 'topbar-right' }, deps.replay ? h('span', { class: 'chip chip-sim' }, 'Simulación') : null, badge.el, legendBtn),
  );
  const status = h('div', { class: 'status-layer' });
  const page = h('div', { class: `exp-page exp-${exp.id}`, 'data-theme': 'gift' }, stage.el, hud, topbar, legend, status);
  root.replaceChildren(page);
  // Sorpresa oculta (seña te amo sostenida 1 s); no se anuncia en la interfaz.
  d.add(mountLoveSecret(deps.engine, deps.personal));
  // Cursor de mano: solo sobre la barra superior, el HUD y los avisos, y solo con la mano apuntando,
  // para no chocar con los gestos de la experiencia (que además puede suspenderlo).
  d.add(mountHandCursor(deps.engine, { scopes: () => [topbar, hud, status], requirePoint: true, pinchClick: false }));
  d.add(() => handCursor.suspend(false));

  const setStatus = (text: string | null) => {
    status.replaceChildren();
    if (text) status.append(h('div', { class: 'status-card glass', role: 'status' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, text)));
  };

  let mounted = false;
  let cancelled = false;
  let raf = 0;
  const start = async () => {
    setStatus('Preparando la cámara');
    try {
      const source = await deps.acquireSource((t) => setStatus(t));
      if (cancelled) return;
      stage.setSource(source);
      deps.engine.attach(source);
      await source.start();
      if (cancelled) return;
      stage.resize();
      setStatus(null);
      await exp.mount({ stage, engine: deps.engine, personal: deps.personal, hud, replay: deps.replay });
      mounted = true;
      const loop = () => {
        raf = requestAnimationFrame(loop);
        stage.syncSourceSize();
        stage.clearOverlay();
        const f = deps.engine.last;
        if (f) for (const hand of f.hands) drawSkeleton(stage.octx, stage, hand, { color: 'rgba(255,240,245,0.55)', joint: 'rgba(201,162,255,0.9)', width: 2, radius: 2.6, alpha: 0.7 });
      };
      loop();
    } catch (err) {
      if (cancelled) return;
      console.warn(err);
      showError(err);
    }
  };

  const showError = (err: unknown) => {
    const kind = err instanceof CameraError ? err.kind : 'unknown';
    const txt = CAMERA_ERROR_TEXT[kind];
    const detail = err instanceof CameraError ? null : h('p', { class: 'muted small' }, (err as Error)?.message ?? '');
    const retry = h('button', { class: 'btn btn-primary', type: 'button' }, 'Intentar de nuevo');
    retry.addEventListener('click', () => {
      deps.releaseSource();
      void start();
    });
    status.replaceChildren(
      h(
        'div',
        { class: 'status-card glass status-error', role: 'alert' },
        h('span', { class: 'status-icon', html: icon('camera', 28) }),
        h('h2', {}, txt.title),
        h('p', {}, txt.body),
        detail,
        h('div', { class: 'row' }, retry, h('a', { class: 'btn btn-ghost', href: deps.replayHref }, 'Ver en modo simulación')),
      ),
    );
  };

  void start();

  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
    if (mounted) exp.unmount();
    deps.engine.detach();
    deps.releaseSource();
    d.dispose();
    stage.destroy();
  };
}
