/**
 * "Activar control con las manos" para las vistas sin escenario (inicio, Cargar recuerdos).
 * Pide la cámara con la fuente del App, monta el cursor de mano en toda la página y muestra
 * una vista previa pequeña. La elección se recuerda en sessionStorage: al volver al inicio o
 * pasar entre vistas se reactiva solo (el permiso de cámara ya está dado, no se vuelve a pedir).
 * Al entrar a una experiencia, su marco (shell) toma la cámara y monta su propio cursor.
 */
import type { App } from '../app';
import { Disposer, h } from './dom';
import { mountHandCursor } from './handCursor';
import { icon } from './icons';
import type { RouteName } from './router';

const KEY = 'gl-hand-nav';

export function handNavWanted(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function setWanted(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(KEY, '1');
    else sessionStorage.removeItem(KEY);
  } catch {
    // Sin almacenamiento: solo dura en esta vista.
  }
}

export function mountHandNav(app: App, route: RouteName): { button: HTMLButtonElement; dispose: () => void } {
  const d = new Disposer();
  const button = h('button', { class: 'btn btn-ghost hand-nav-btn', type: 'button', 'aria-pressed': 'false', 'data-hand-target': '' }) as HTMLButtonElement;
  const preview = h('div', { class: 'hand-nav-preview', 'aria-hidden': 'true' });
  let stopCursor: (() => void) | null = null;
  let active = false;
  let busy = false;
  let gone = false;

  const label = (text: string) => {
    button.innerHTML = `${icon('hands', 18)}<span>${text}</span>`;
  };
  label('Activar control con las manos');

  const stop = () => {
    stopCursor?.();
    stopCursor = null;
    if (active) {
      app.engine.detach();
      app.releaseSource();
    }
    active = false;
    preview.remove();
    preview.replaceChildren();
    button.setAttribute('aria-pressed', 'false');
    label('Activar control con las manos');
  };

  const start = async () => {
    if (busy || active) return;
    busy = true;
    label('Encendiendo la cámara');
    try {
      const source = await app.acquireSource(route, (t) => label(t));
      if (gone) return;
      app.engine.attach(source);
      await source.start();
      if (gone) {
        app.engine.detach();
        app.releaseSource();
        return;
      }
      active = true;
      setWanted(true);
      source.media.classList.toggle('is-mirrored', source.mirrored);
      preview.append(source.media);
      document.body.append(preview);
      stopCursor = mountHandCursor(app.engine, { pinchClick: true, edgeScroll: true });
      button.setAttribute('aria-pressed', 'true');
      label('Control con las manos activo');
    } catch (err) {
      console.warn(err);
      if (!gone) {
        app.releaseSource();
        setWanted(false);
        label('No se pudo usar la cámara');
      }
    } finally {
      busy = false;
    }
  };

  button.addEventListener('click', () => {
    if (active) {
      setWanted(false);
      stop();
    } else void start();
  });
  d.add(() => {
    gone = true;
    stop();
  });
  if (handNavWanted()) void start();
  return { button, dispose: () => d.dispose() };
}
