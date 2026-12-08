/**
 * Escenario de simulación del modo Escribir: una mano escribe una palabra letra por letra
 * (índice extendido siguiendo el esqueleto conectado de cada letra, mano relajada entre letras
 * para que se reconozca), y al final sostiene el pulgar arriba. No está registrado en core/replay: para
 * usarlo con `?replay=escribir`, agregar en buildScenario (core/replay/scenarios.ts) el caso
 * `case 'escribir': return writeScenario();` e importar `writeScenario` de este archivo.
 */
import type { Scenario, Segment } from '../../core/replay/scenarios';
import { VIRTUAL_H, VIRTUAL_W } from '../../core/replay/synth';
import { connect, SKELETONS, type Pt } from './letters';

type P2 = [number, number];

/** Recorre una polilínea por longitud de arco, u en [0,1]. */
export function polylinePath(pts: readonly Pt[]): (u: number) => P2 {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const L = acc[acc.length - 1]! || 1;
  return (u: number) => {
    const d = Math.min(1, Math.max(0, u)) * L;
    let i = 1;
    while (i < acc.length - 1 && acc[i]! < d) i++;
    const seg = acc[i]! - acc[i - 1]! || 1;
    const t = (d - acc[i - 1]!) / seg;
    const a = pts[i - 1]!, b = pts[i] ?? a;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
}

/** Trayectoria normalizada (0-1 de pantalla) de una letra conectada, centrada en (cx, cy). */
export function letterPath(ch: string, cx: number, cy: number, h: number): (u: number) => P2 {
  const sk = connect(SKELETONS[ch]![0]!)[0]!;
  const aspect = VIRTUAL_H / VIRTUAL_W;
  const pts = sk.map(([x, y]) => [cx + (x - 0.4) * h * aspect, cy + (y - 0.5) * h] as Pt);
  return polylinePath(pts);
}

export function writeScenario(word = 'OMAR'): Scenario {
  const segments: Segment[] = [{ dur: 1200, right: { g: 'fist', at: [0.5, 0.6], anchor: 'index', size: 150 } }];
  for (const ch of word) {
    const path = letterPath(ch, 0.5, 0.55, 0.32);
    segments.push({ dur: 500, right: { g: 'none', at: path(0), anchor: 'index', size: 150 } });
    segments.push({ dur: 2600, right: { g: 'point', at: path, anchor: 'index', size: 150 } });
    segments.push({ dur: 1000, right: { g: 'none', at: path(1), anchor: 'index', size: 150 } });
  }
  segments.push({ dur: 1600, right: { g: 'thumbs_up', at: [0.5, 0.6], anchor: 'palm', size: 170 } });
  segments.push({ dur: 4000, right: { g: 'none', at: [0.5, 0.65], anchor: 'palm', size: 170 } });
  return { id: 'escribir', title: 'Escribir una palabra', loop: true, segments };
}
