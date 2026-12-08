/**
 * Aplicación: carga el contenido personal, administra la fuente de manos (cámara o
 * simulación) y monta la vista de cada ruta.
 */
import { GestureEngine } from './core/engine';
import { CameraSource, type LandmarkerStatus } from './core/landmarker';
import { DEFAULT_SCENARIO_BY_ROUTE } from './core/replay/scenarios';
import { ReplaySource } from './core/replay/replaySource';
import type { HandSource } from './core/source';
import type { Experience } from './experiences/types';
import { loadPersonal } from './personal/loader';
import type { PersonalContent } from './personal/types';
import { currentRoute, onRouteChange, type RouteName } from './ui/router';
import { mountExperience } from './ui/shell';

export interface AppView {
  (root: HTMLElement, app: App): () => void;
}

export class App {
  readonly engine = new GestureEngine();
  personal!: PersonalContent;
  readonly root: HTMLElement;
  private unmountView: (() => void) | null = null;
  private source: HandSource | null = null;
  /** Escenario pedido en la URL (?replay=...), o null para usar la cámara. */
  readonly replayParam: string | null;
  cameraOpts: { deviceId?: string } = {};

  constructor(
    root: HTMLElement,
    private readonly views: Partial<Record<RouteName, AppView>>,
    private readonly experiences: Partial<Record<RouteName, () => Experience>>,
  ) {
    this.root = root;
    this.replayParam = new URLSearchParams(location.search).get('replay');
  }

  get replay(): boolean {
    return this.replayParam !== null;
  }

  async start(): Promise<void> {
    this.personal = await loadPersonal();
    onRouteChange(() => this.render());
    this.render();
  }

  async reloadPersonal(): Promise<void> {
    this.personal = await loadPersonal();
  }

  /** Enlace a la misma ruta en modo simulación. */
  replayHref(route: RouteName = currentRoute()): string {
    const url = new URL(location.href);
    url.searchParams.set('replay', 'auto');
    url.hash = route === 'inicio' ? '#/' : `#/${route}`;
    return url.pathname + url.search + url.hash;
  }

  scenarioFor(route: RouteName): string {
    const p = this.replayParam;
    if (p && p !== 'auto' && p !== '1' && p !== 'true') return p;
    return DEFAULT_SCENARIO_BY_ROUTE[route] ?? 'gestures';
  }

  async acquireSource(route: RouteName, onStatus: (text: string) => void): Promise<HandSource> {
    this.releaseSource();
    if (this.replay) {
      this.source = new ReplaySource(this.scenarioFor(route), { secret: this.personal.secretSequence });
      return this.source;
    }
    const status = (s: LandmarkerStatus) => {
      if (s.stage === 'loading-runtime') onStatus('Preparando la cámara y el motor de gestos');
      else if (s.stage === 'loading-model') onStatus('Descargando el modelo de manos (solo la primera vez)');
    };
    this.source = new CameraSource(this.cameraOpts, status);
    return this.source;
  }

  releaseSource(): void {
    this.source?.stop();
    this.source = null;
  }

  get activeSource(): HandSource | null {
    return this.source;
  }

  render(): void {
    this.unmountView?.();
    this.unmountView = null;
    window.scrollTo(0, 0);
    const route = currentRoute();
    const expFactory = this.experiences[route];
    if (expFactory) {
      this.unmountView = mountExperience(this.root, expFactory(), {
        engine: this.engine,
        personal: this.personal,
        replay: this.replay,
        acquireSource: (onStatus) => this.acquireSource(route, onStatus),
        releaseSource: () => this.releaseSource(),
        replayHref: this.replayHref(route),
      });
    } else {
      const view = this.views[route] ?? this.views.inicio!;
      this.unmountView = view(this.root, this);
    }
    const title: Record<RouteName, string> = {
      inicio: 'Inicio',
      dibujar: 'Dibujar en el aire',
      portal: 'Portal',
      corazon: 'Corazón',
      secreto: 'Mensaje secreto',
      manos: 'Corazón con las manos',
      album: 'Álbum',
      lluvia: 'Lluvia de frases',
      musica: 'Música',
      lab: 'Laboratorio',
      recuerdos: 'Recuerdos',
    };
    document.title = `${title[route]} · gesture-lab`;
    document.documentElement.dataset.route = route;
  }
}
