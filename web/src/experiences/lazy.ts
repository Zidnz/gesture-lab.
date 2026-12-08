import type { Experience, ExperienceContext, LegendItem } from './types';

/**
 * Experiencia cargada bajo demanda: el título y la leyenda están disponibles al instante,
 * y el módulo pesado (p. ej. three.js) se descarga solo al entrar.
 */
export function lazyExperience(meta: { id: string; title: string; legend: LegendItem[] }, load: () => Promise<Experience>): Experience {
  let inner: Experience | null = null;
  let gone = false;
  return {
    ...meta,
    async mount(ctx: ExperienceContext) {
      const exp = await load();
      if (gone) return;
      inner = exp;
      await exp.mount(ctx);
    },
    unmount() {
      gone = true;
      inner?.unmount();
      inner = null;
    },
  };
}
