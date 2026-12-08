/**
 * Fuente de simulación: genera manos sintéticas y un "video" de fondo dibujado en un lienzo.
 * No descarga el modelo de MediaPipe ni pide la cámara.
 */
import type { HandSource } from '../source';
import type { HandFrame, RawHand } from '../types';
import { buildScenario, evaluateScenario, type Scenario, type ScenarioOptions } from './scenarios';
import { placeHand, synthesizeRaw, VIRTUAL_H, VIRTUAL_W } from './synth';

const BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export class ReplaySource implements HandSource {
  readonly kind = 'replay' as const;
  readonly media: HTMLCanvasElement;
  readonly mirrored = true;
  readonly width = VIRTUAL_W;
  readonly height = VIRTUAL_H;
  onFrame: ((frame: HandFrame) => void) | null = null;
  readonly scenario: Scenario;

  private timer = 0;
  private t0 = 0;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly pool: RawHand[] = [0, 1].map(() => ({ landmarks: new Float32Array(63), handedness: 'Right' as const, score: 0.98 }));
  /** Permite fijar el reloj desde las pruebas (window.__replayClock). */
  timeOffset = 0;

  constructor(scenarioId: string, opts: ScenarioOptions = {}) {
    const s = buildScenario(scenarioId, opts) ?? buildScenario('gestures')!;
    this.scenario = s;
    this.media = document.createElement('canvas');
    this.media.width = VIRTUAL_W;
    this.media.height = VIRTUAL_H;
    this.ctx = this.media.getContext('2d')!;
  }

  async start(): Promise<void> {
    this.t0 = performance.now();
    const tick = () => {
      const t = performance.now() - this.t0 + this.timeOffset;
      const hands = evaluateScenario(this.scenario, t);
      const out: RawHand[] = [];
      hands.forEach((h, i) => {
        const slot = this.pool[i]!;
        slot.handedness = synthesizeRaw(h.pose, h.place, slot.landmarks);
        out.push(slot);
      });
      this.draw(t, hands);
      this.onFrame?.({ timestamp: performance.now(), aspect: VIRTUAL_W / VIRTUAL_H, hands: out, inferenceMs: 0 });
    };
    tick();
    this.timer = window.setInterval(tick, 1000 / 30);
  }

  stop(): void {
    window.clearInterval(this.timer);
    this.onFrame = null;
  }

  /** Dibuja un fondo suave y la mano sintética, sin espejar (como lo vería la cámara). */
  private draw(t: number, hands: ReturnType<typeof evaluateScenario>): void {
    const c = this.ctx;
    const W = VIRTUAL_W;
    const H = VIRTUAL_H;
    c.setTransform(1, 0, 0, 1, 0, 0);
    const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#2a1c38');
    g.addColorStop(1, '#3b2a3f');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    // Luces de fondo desenfocadas, como un cuarto con luz cálida.
    for (let i = 0; i < 7; i++) {
      const x = ((i * 233 + t * 0.006 * (i % 3 ? 1 : -1)) % (W + 200)) - 100;
      const y = 80 + ((i * 151) % (H - 160));
      const r = 60 + ((i * 37) % 90);
      const rg = c.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, i % 2 ? 'rgba(255,198,109,0.16)' : 'rgba(255,122,168,0.14)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = rg;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Espejo: el simulador piensa en la vista espejo, pero el lienzo es la imagen "cruda".
    c.setTransform(-1, 0, 0, 1, W, 0);
    for (const h of hands) {
      const pts = placeHand(h.pose, h.place);
      const w = h.place.size * 0.2;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = 'rgba(232, 190, 172, 0.92)';
      c.fillStyle = 'rgba(232, 190, 172, 0.92)';
      c.beginPath();
      for (const i of [0, 1, 5, 9, 13, 17]) {
        const p = pts[i]!;
        if (i === 0) c.moveTo(p[0], p[1]);
        else c.lineTo(p[0], p[1]);
      }
      c.closePath();
      c.fill();
      c.lineWidth = w * 1.1;
      c.stroke();
      c.lineWidth = w;
      c.beginPath();
      for (const [a, b] of BONES) {
        c.moveTo(pts[a]![0], pts[a]![1]);
        c.lineTo(pts[b]![0], pts[b]![1]);
      }
      c.stroke();
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }
}
