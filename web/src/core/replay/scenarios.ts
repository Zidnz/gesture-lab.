/**
 * Escenarios de simulación: líneas de tiempo de una o dos manos sintéticas.
 * Cada escenario es una lista de segmentos; las poses se mezclan suavemente al
 * cambiar de segmento y la posición puede seguir una trayectoria (p. ej. un corazón).
 */
import type { GestureLabel } from '../types';
import { lerpPose, type HandPose } from './handModel';
import { framePose, gesturePose } from './poses';
import { placeHand, VIRTUAL_H, VIRTUAL_W, type HandPlacement } from './synth';
import { clapHand, heartHands } from './twoHands';

type Pt = [number, number];

export interface HandKey {
  g: GestureLabel;
  /** Posición en pantalla (vista espejo, normalizada). Puede depender del avance u en [0,1]. */
  at: Pt | ((u: number) => Pt);
  /** Qué punto de la mano se coloca en `at`. */
  anchor?: 'wrist' | 'index' | 'pinch' | 'palm';
  size?: number;
  roll?: number;
  yaw?: number;
  /** Pose explícita (si no, la del gesto `g`). */
  pose?: HandPose;
}

export interface Segment {
  dur: number;
  right?: HandKey;
  left?: HandKey;
  /** Manos colocadas a mano (poses de dos manos como el corazón); reemplaza a right/left. */
  custom?: (u: number) => ScenarioHand[];
}

export interface ScenarioHand {
  pose: HandPose;
  place: HandPlacement;
}

export interface Scenario {
  id: string;
  title: string;
  loop: boolean;
  segments: Segment[];
}

export interface ScenarioOptions {
  /** Secuencia secreta configurada, para el escenario del mensaje. */
  secret?: GestureLabel[];
}

const BLEND_MS = 260;

const heart = (cx: number, cy: number, s: number) => (u: number): Pt => {
  // Curva paramétrica clásica del corazón, recorrida desde la punta superior central.
  const t = u * Math.PI * 2;
  const x = 16 * Math.sin(t) ** 3;
  const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
  return [cx + (x / 17) * s * (VIRTUAL_H / VIRTUAL_W), cy - (y / 17) * s];
};
const line = (a: Pt, b: Pt) => (u: number): Pt => {
  const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
  return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e];
};
const spiral = (cx: number, cy: number, r: number) => (u: number): Pt => {
  const t = u * Math.PI * 4;
  const rr = r * (0.25 + 0.75 * u);
  return [cx + Math.cos(t) * rr * (VIRTUAL_H / VIRTUAL_W), cy + Math.sin(t) * rr];
};

export function buildScenario(id: string, opts: ScenarioOptions = {}): Scenario | null {
  const R = (g: GestureLabel, at: HandKey['at'], extra: Partial<HandKey> = {}): HandKey => ({ g, at, size: 150, ...extra });
  switch (id) {
    case 'gestures': {
      const labels: GestureLabel[] = ['open_palm', 'fist', 'point', 'pinch', 'peace', 'thumbs_up', 'palm_thumb_tucked', 'fist_over_thumb', 'none'];
      return { id, title: 'Todos los gestos', loop: true, segments: labels.map((g) => ({ dur: 1700, right: R(g, [0.5, 0.55], { anchor: 'palm', size: 170 }) })) };
    }
    case 'draw':
      return {
        id,
        title: 'Dibujar un corazón',
        loop: true,
        segments: [
          { dur: 900, right: R('open_palm', heart(0.5, 0.48, 0.3)(0), { anchor: 'index' }) },
          { dur: 600, right: R('fist', heart(0.5, 0.48, 0.3)(0), { anchor: 'index' }) },
          { dur: 6000, right: R('point', heart(0.5, 0.48, 0.3), { anchor: 'index' }) },
          { dur: 500, right: R('fist', heart(0.5, 0.48, 0.3)(1), { anchor: 'index' }) },
          { dur: 500, right: R('fist', [0.6, 0.3], { anchor: 'index' }) },
          { dur: 1200, right: R('pinch', line([0.6, 0.3], [0.47, 0.105]), { anchor: 'pinch' }) },
          { dur: 500, right: R('open_palm', [0.55, 0.2], { anchor: 'index' }) },
          { dur: 400, right: R('point', [0.78, 0.5], { anchor: 'index' }) },
          { dur: 4200, right: R('point', spiral(0.78, 0.5, 0.15), { anchor: 'index' }) },
          { dur: 800, right: R('fist', [0.7, 0.55], { anchor: 'palm' }) },
          { dur: 2400, right: R('open_palm', [0.5, 0.5], { anchor: 'palm', size: 190 }) },
          { dur: 900, right: R('none', [0.5, 0.6], { anchor: 'palm' }) },
        ],
      };
    case 'portal': {
      // Manos en "L": índices arriba y pulgares abiertos hacia el centro forman el marco.
      const F = framePose();
      const L = (at: HandKey['at'], g: GestureLabel = 'point'): HandKey => ({ g, at, anchor: 'wrist', size: 165, roll: -8, ...(g === 'point' ? { pose: F } : {}) });
      const Rt = (at: HandKey['at'], g: GestureLabel = 'point'): HandKey => ({ g, at, anchor: 'wrist', size: 165, roll: 8, ...(g === 'point' ? { pose: F } : {}) });
      return {
        id,
        title: 'Portal con dos manos',
        loop: true,
        segments: [
          { dur: 900, right: Rt([0.6, 0.86]), left: L([0.4, 0.86]) },
          { dur: 1500, right: Rt(line([0.6, 0.86], [0.7, 0.78])), left: L(line([0.4, 0.86], [0.3, 0.74])) },
          { dur: 2400, right: Rt(line([0.7, 0.78], [0.71, 0.8])), left: L(line([0.3, 0.74], [0.29, 0.76])) },
          { dur: 900, right: Rt([0.71, 0.8], 'peace'), left: L([0.29, 0.76]) },
          { dur: 2400, right: Rt(line([0.71, 0.8], [0.73, 0.74])), left: L(line([0.29, 0.76], [0.28, 0.8])) },
          { dur: 900, right: Rt([0.73, 0.74], 'peace'), left: L([0.28, 0.8]) },
          { dur: 2400, right: Rt([0.72, 0.78]), left: L([0.29, 0.77]) },
          { dur: 1400, right: Rt(line([0.72, 0.78], [0.56, 0.86])), left: L(line([0.29, 0.77], [0.44, 0.86])) },
          { dur: 900 },
        ],
      };
    }
    case 'heart':
      return {
        id,
        title: 'Corazón 3D',
        loop: true,
        segments: [
          { dur: 1400 },
          { dur: 700, right: R('none', [0.66, 0.6], { anchor: 'pinch' }) },
          { dur: 500, right: R('pinch', [0.66, 0.6], { anchor: 'pinch' }) },
          { dur: 2400, right: R('pinch', line([0.66, 0.6], [0.4, 0.5]), { anchor: 'pinch' }) },
          { dur: 600, right: R('none', [0.42, 0.5], { anchor: 'pinch' }) },
          { dur: 500, right: R('pinch', [0.6, 0.55], { anchor: 'pinch' }), left: R('pinch', [0.4, 0.55], { anchor: 'pinch' }) },
          { dur: 2000, right: R('pinch', line([0.6, 0.55], [0.78, 0.5]), { anchor: 'pinch' }), left: R('pinch', line([0.4, 0.55], [0.22, 0.5]), { anchor: 'pinch' }) },
          { dur: 600, right: R('none', [0.8, 0.7], { anchor: 'palm' }) },
          { dur: 1400, right: R('open_palm', [0.5, 0.55], { anchor: 'palm', size: 190 }) },
          { dur: 3000, right: R('none', [0.75, 0.8], { anchor: 'palm' }) },
        ],
      };
    case 'secret': {
      const steps = opts.secret && opts.secret.length > 0 ? opts.secret : (['peace', 'thumbs_up', 'open_palm'] as GestureLabel[]);
      const segs: Segment[] = [{ dur: 1200 }];
      // Primero un intento con un error, para mostrar la retroalimentación.
      segs.push({ dur: 1100, right: R(steps[0]!, [0.5, 0.6], { anchor: 'palm', size: 170 }) });
      segs.push({ dur: 400, right: R('none', [0.5, 0.65], { anchor: 'palm', size: 170 }) });
      const wrong: GestureLabel = steps[1] === 'fist' ? 'point' : 'fist';
      segs.push({ dur: 1300, right: R(wrong, [0.5, 0.6], { anchor: 'palm', size: 170 }) });
      segs.push({ dur: 1500, right: R('none', [0.5, 0.65], { anchor: 'palm', size: 170 }) });
      for (const s of steps) {
        segs.push({ dur: 1200, right: R(s, [0.5, 0.6], { anchor: 'palm', size: 170 }) });
        segs.push({ dur: 450, right: R('none', [0.5, 0.65], { anchor: 'palm', size: 170 }) });
      }
      segs.push({ dur: 6000 });
      return { id, title: 'Mensaje secreto', loop: false, segments: segs };
    }
    case 'ily':
      // Seña "te amo" sostenida (prueba de la sorpresa oculta).
      return {
        id,
        title: 'Te amo',
        loop: false,
        segments: [{ dur: 900 }, { dur: 2400, right: R('ily', [0.5, 0.62], { anchor: 'palm', size: 175 }) }, { dur: 8000 }],
      };
    case 'hands': {
      // Corazón con las manos, se separan, aplauso, y otro corazón más grande.
      const apart = (u: number, c: [number, number], hgt: number, from: number, to: number) => heartHands(c, hgt, from + (to - from) * u);
      const clap = (from: number, to: number) => (u: number) => {
        const half = from + (to - from) * u;
        return [clapHand('right', 0.5 + half, 0.55), clapHand('left', 0.5 - half, 0.55)];
      };
      return {
        id,
        title: 'Corazón con las manos',
        loop: true,
        segments: [
          { dur: 900 },
          { dur: 1000, custom: (u) => apart(u, [0.5, 0.5], 0.34, 0.3, 0) },
          { dur: 2600, custom: () => heartHands([0.5, 0.5], 0.34) },
          { dur: 700, custom: (u) => apart(u, [0.5, 0.5], 0.34, 0, 0.3) },
          { dur: 500, custom: clap(0.22, 0.22) },
          { dur: 200, custom: clap(0.22, 0.04) },
          { dur: 600, custom: clap(0.04, 0.04) },
          { dur: 400, custom: clap(0.04, 0.22) },
          { dur: 900, custom: (u) => apart(u, [0.55, 0.5], 0.42, 0.3, 0) },
          { dur: 2800, custom: () => heartHands([0.55, 0.5], 0.42) },
          { dur: 900 },
        ],
      };
    }
    case 'album': {
      const P = (at: HandKey['at'], g: GestureLabel = 'open_palm', extra: Partial<HandKey> = {}) => R(g, at, { anchor: 'palm', size: 150, ...extra });
      return {
        id,
        title: 'Álbum',
        loop: true,
        segments: [
          { dur: 1200 },
          { dur: 700, right: P([0.72, 0.55]) },
          { dur: 220, right: P(line([0.72, 0.55], [0.28, 0.55])) },
          { dur: 1300, right: P([0.28, 0.55]) },
          { dur: 900 },
          { dur: 700, right: P([0.3, 0.55]) },
          { dur: 220, right: P(line([0.3, 0.55], [0.72, 0.55])) },
          { dur: 900, right: P([0.72, 0.55]) },
          { dur: 900, right: P([0.7, 0.6], 'none') },
          { dur: 1500, right: P([0.7, 0.6], 'peace') },
          { dur: 800, right: P([0.7, 0.6], 'none') },
          { dur: 500, right: R('pinch', [0.62, 0.55], { anchor: 'pinch' }), left: R('pinch', [0.38, 0.55], { anchor: 'pinch' }) },
          { dur: 1600, right: R('pinch', line([0.62, 0.55], [0.8, 0.5]), { anchor: 'pinch' }), left: R('pinch', line([0.38, 0.55], [0.2, 0.5]), { anchor: 'pinch' }) },
          { dur: 1200, right: R('none', [0.8, 0.7], { anchor: 'palm' }), left: R('none', [0.2, 0.7], { anchor: 'palm' }) },
          { dur: 1600, right: R('pinch', line([0.8, 0.5], [0.6, 0.55]), { anchor: 'pinch' }), left: R('pinch', line([0.2, 0.5], [0.4, 0.55]), { anchor: 'pinch' }) },
          { dur: 800 },
          { dur: 1800, right: P([0.5, 0.55], 'open_palm', { size: 180 }) },
          { dur: 4000 },
        ],
      };
    }
    case 'swipes': {
      const P = (at: HandKey['at']) => R('open_palm', at, { anchor: 'palm', size: 150 });
      return {
        id,
        title: 'Deslizar',
        loop: true,
        segments: [
          { dur: 800, right: P([0.7, 0.5]) },
          { dur: 220, right: P(line([0.7, 0.5], [0.3, 0.5])) },
          { dur: 900, right: P([0.3, 0.5]) },
          { dur: 220, right: P(line([0.3, 0.5], [0.7, 0.5])) },
          { dur: 900, right: P([0.7, 0.5]) },
          { dur: 400, right: P([0.5, 0.8]) },
          { dur: 220, right: P(line([0.5, 0.8], [0.5, 0.25])) },
          { dur: 900, right: P([0.5, 0.25]) },
          { dur: 220, right: P(line([0.5, 0.25], [0.5, 0.8])) },
          { dur: 900, right: P([0.5, 0.8]) },
        ],
      };
    }
    case 'help':
      return {
        id,
        title: 'Señal de ayuda',
        loop: true,
        segments: [
          { dur: 1500, right: R('open_palm', [0.5, 0.6], { anchor: 'palm', size: 170 }) },
          { dur: 1000, right: R('palm_thumb_tucked', [0.5, 0.6], { anchor: 'palm', size: 170 }) },
          { dur: 1000, right: R('fist_over_thumb', [0.5, 0.6], { anchor: 'palm', size: 170 }) },
          { dur: 1500, right: R('fist_over_thumb', [0.5, 0.6], { anchor: 'palm', size: 170 }) },
          { dur: 1500, right: R('none', [0.5, 0.65], { anchor: 'palm', size: 170 }) },
        ],
      };
    default:
      return null;
  }
}

export const SCENARIO_IDS = ['gestures', 'draw', 'portal', 'heart', 'secret', 'help', 'hands', 'album', 'swipes', 'ily'] as const;

/** Escenario por defecto para cada ruta cuando se usa `?replay` sin nombre o `?replay=auto`. */
export const DEFAULT_SCENARIO_BY_ROUTE: Record<string, string> = {
  dibujar: 'draw',
  portal: 'portal',
  corazon: 'heart',
  secreto: 'secret',
  lab: 'help',
  manos: 'hands',
  album: 'album',
};

export function scenarioDuration(s: Scenario): number {
  return s.segments.reduce((a, b) => a + b.dur, 0);
}

/** Evalúa el escenario en el tiempo t (ms) y devuelve las manos visibles. */
export function evaluateScenario(s: Scenario, tMs: number): ScenarioHand[] {
  const total = scenarioDuration(s);
  let t = s.loop ? tMs % total : Math.min(tMs, total - 1);
  let i = 0;
  while (i < s.segments.length - 1 && t >= s.segments[i]!.dur) {
    t -= s.segments[i]!.dur;
    i++;
  }
  const seg = s.segments[i]!;
  const prev = s.segments[(i - 1 + s.segments.length) % s.segments.length];
  const u = Math.min(1, t / seg.dur);
  if (seg.custom) return seg.custom(u);
  const out: ScenarioHand[] = [];
  for (const side of ['right', 'left'] as const) {
    const key = seg[side];
    if (!key) continue;
    const prevKey = i > 0 || s.loop ? prev?.[side] : undefined;
    const target = key.pose ? { pose: key.pose, roll: 0, yaw: 0, pitch: 0 } : gesturePose(key.g);
    const prevPose = prevKey ? (prevKey.pose ?? gesturePose(prevKey.g).pose) : null;
    const blend = prevKey && t < BLEND_MS ? t / BLEND_MS : 1;
    const pose = prevPose && blend < 1 ? lerpPose(prevPose, target.pose, blend) : target.pose;
    const roll = target.roll + (key.roll ?? 0);
    const place: HandPlacement = { side, wrist: [0, 0], size: key.size ?? 150, roll, yaw: target.yaw + (key.yaw ?? 0), pitch: target.pitch };
    let at = typeof key.at === 'function' ? key.at(u) : key.at;
    if (prevKey && blend < 1) {
      const pAt = typeof prevKey.at === 'function' ? prevKey.at(1) : prevKey.at;
      at = [pAt[0] + (at[0] - pAt[0]) * blend, pAt[1] + (at[1] - pAt[1]) * blend];
    }
    // Calcula el desplazamiento del punto ancla respecto a la muñeca y coloca la mano.
    const pts = placeHand(pose, place);
    const anchor = key.anchor ?? 'wrist';
    let ax = 0;
    let ay = 0;
    if (anchor === 'index') [ax, ay] = [pts[8]![0], pts[8]![1]];
    else if (anchor === 'pinch') [ax, ay] = [(pts[4]![0] + pts[8]![0]) / 2, (pts[4]![1] + pts[8]![1]) / 2];
    else if (anchor === 'palm') [ax, ay] = [(pts[0]![0] + pts[9]![0]) / 2, (pts[0]![1] + pts[9]![1]) / 2];
    place.wrist = [at[0] - ax / VIRTUAL_W, at[1] - ay / VIRTUAL_H];
    out.push({ pose, place });
  }
  return out;
}
