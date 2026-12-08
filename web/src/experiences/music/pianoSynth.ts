/**
 * Sonido de piano sintetizado con Web Audio, sin archivos: por nota, tres osciladores
 * (fundamental y armónicos) con envolvente de ataque rápido y caída exponencial, filtro que
 * se abre con la fuerza, y una reverberación suave por convolución con respuesta generada.
 */

type AudioCtor = typeof AudioContext;

export function audioSupported(): boolean {
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return Boolean(w.AudioContext ?? w.webkitAudioContext);
}

export class PianoSynth {
  readonly ctx: AudioContext;
  private readonly bus: GainNode;
  private closed = false;

  constructor() {
    const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
    const ctx = new (w.AudioContext ?? w.webkitAudioContext)!();
    this.ctx = ctx;
    const comp = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 4, attack: 0.003, release: 0.25 });
    const master = new GainNode(ctx, { gain: 0.8 });
    this.bus = new GainNode(ctx, { gain: 1 });
    const wet = new GainNode(ctx, { gain: 0.22 });
    const verb = new ConvolverNode(ctx, { buffer: impulse(ctx, 2.2) });
    this.bus.connect(master);
    this.bus.connect(verb);
    verb.connect(wet);
    wet.connect(master);
    master.connect(comp);
    comp.connect(ctx.destination);
  }

  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  play(midi: number, velocity: number): void {
    if (this.closed) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const f = 440 * 2 ** ((midi - 69) / 12);
    // Las notas agudas se apagan antes, como en un piano.
    const decay = Math.max(0.9, 2.6 - (midi - 60) * 0.06);
    const peak = 0.12 + 0.28 * velocity;
    const env = new GainNode(ctx, { gain: 0 });
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.006);
    env.gain.exponentialRampToValueAtTime(peak * 0.35, now + 0.18);
    env.gain.exponentialRampToValueAtTime(0.0008, now + decay);
    const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1400 + 4200 * velocity, Q: 0.6 });
    lp.frequency.exponentialRampToValueAtTime(900, now + decay);
    lp.connect(env);
    env.connect(this.bus);
    const partials: [OscillatorType, number, number, number][] = [
      ['triangle', 1, 1, 0],
      ['sine', 2, 0.35, 3],
      ['sine', 3, 0.12, -4],
      ['sine', 0.5, 0.08, 0],
    ];
    for (const [type, mult, gain, detune] of partials) {
      const o = new OscillatorNode(ctx, { type, frequency: f * mult, detune });
      const g = new GainNode(ctx, { gain });
      o.connect(g);
      g.connect(lp);
      o.start(now);
      o.stop(now + decay + 0.05);
      o.onended = () => {
        o.disconnect();
        g.disconnect();
      };
    }
    window.setTimeout(() => {
      lp.disconnect();
      env.disconnect();
    }, (decay + 0.2) * 1000);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    void this.ctx.close().catch(() => undefined);
  }
}

function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  }
  return buf;
}
