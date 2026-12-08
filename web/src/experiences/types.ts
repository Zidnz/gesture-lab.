import type { GestureEngine } from '../core/engine';
import type { GestureLabel } from '../core/types';
import type { PersonalContent } from '../personal/types';
import type { Stage } from '../ui/stage';

export interface LegendItem {
  gesture: GestureLabel;
  text: string;
}

export interface ExperienceContext {
  stage: Stage;
  engine: GestureEngine;
  personal: PersonalContent;
  /** Capa de interfaz sobre el escenario (botones, paletas, textos). */
  hud: HTMLElement;
  /** true si se está usando el simulador en lugar de la cámara. */
  replay: boolean;
}

/** Cada experiencia es un módulo con montaje y desmontaje explícitos. */
export interface Experience {
  readonly id: string;
  readonly title: string;
  readonly legend: LegendItem[];
  mount(ctx: ExperienceContext): void | Promise<void>;
  unmount(): void;
}
