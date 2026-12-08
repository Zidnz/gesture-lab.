/**
 * Theremín con Web Audio: dos osciladores (triángulo + seno una octava arriba) con vibrato,
 * filtro pasabajos, reverberación por convolución con respuesta al impulso generada
 * (ruido con caída exponencial) y un analizador para dibujar la onda. Sin archivos de audio.
 */

type AudioCtor = typeof AudioContext;

export function audioSupported(): boolean {
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return Boolean(w.AudioContext ?? w.webkitAudioContext);
}

export class Theremin {
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;
  private readonly osc1: OscillatorNode;
  private readonly osc2: OscillatorNode;
  private readonly lfo: OscillatorNode;
  private readonly lfoGain: GainNode;
  private readonly voice: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly master: GainNode;
  private closed = false;

  constructor() {
    const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
    const Ctor = (w.AudioContext ?? w.webkitAudioContext)!;
    const ctx = new Ctor();
    this.ctx = ctx;

    this.osc1 = new OscillatorNode(ctx, { type: 'triangle', frequency: 261.63 });
    this.osc2 = new OscillatorNode(ctx, { type: 'sine', frequency: 523.25 });
    const g2 = new GainNode(ctx, { gain: 0.22 });
    this.lfo = new OscillatorNode(ctx, { type: 'sine', frequency: 5.2 });
    this.lfoGain = new GainNode(ctx, { gain: 2.5 });
    this.lfo.connect(this.lfoGain);
    this.lfoGain.connect(this.osc1.frequency);
    this.lfoGain.connect(this.osc2.frequency);

    this.voice = new GainNode(ctx, { gain: 0 });
    this.osc1.connect(this.voice);
    this.osc2.connect(g2).connect(this.voice);

    this.filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 2800, Q: 4 });
    this.voice.connect(this.filter);

    const reverb = new ConvolverNode(ctx, { buffer: impulse(ctx, 2.6, 2.4) });
    this.dry = new GainNode(ctx, { gain: 0.8 });
    this.wet = new GainNode(ctx, { gain: 0.35 });
    this.master = new GainNode(ctx, { gain: 0.6 });
    this.analyser = new AnalyserNode(ctx, { fftSize: 1024, smoothingTimeConstant: 0.6 });
    // Compresor suave para que nunca sature.
    const comp = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 4, attack: 0.005, release: 0.2 });

    this.filter.connect(this.dry).connect(this.master);
    this.filter.connect(reverb).connect(this.wet).connect(this.master);
    this.master.connect(comp).connect(this.analyser).connect(ctx.destination);

    this.osc1.start();
    this.osc2.start();
    this.lfo.start();
  }

  /** Reanuda el contexto (debe llamarse desde un clic o toque). */
  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  get running(): boolean {
    return this.ctx.state === 'running';
  }

  /** Frecuencia con un portamento corto, para que el cambio de nota sea musical. */
  setFrequency(hz: number, glide = 0.035): void {
    const t = this.ctx.currentTime;
    this.osc1.frequency.setTargetAtTime(hz, t, glide);
    this.osc2.frequency.setTargetAtTime(hz * 2, t, glide);
    // El vibrato escala con la nota.
    this.lfoGain.gain.setTargetAtTime(hz * 0.006, t, 0.1);
  }

  /** Volumen de la voz 0..1 (envolvente: ataque rápido, relajación más lenta). */
  setLevel(v: number): void {
    const t = this.ctx.currentTime;
    const cur = this.voice.gain.value;
    const target = Math.max(0, Math.min(1, v)) * 0.5;
    this.voice.gain.setTargetAtTime(target, t, target > cur ? 0.03 : 0.12);
  }

  /** Brillo 0..1 -> corte del filtro de 350 Hz a 7 kHz (escala logarítmica). */
  setTone(v: number): void {
    const hz = 350 * Math.pow(20, Math.max(0, Math.min(1, v)));
    this.filter.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.06);
  }

  /** Reverberación 0..1. */
  setSpace(v: number): void {
    const x = Math.max(0, Math.min(1, v));
    const t = this.ctx.currentTime;
    this.wet.gain.setTargetAtTime(0.1 + x * 0.9, t, 0.1);
    this.dry.gain.setTargetAtTime(0.9 - x * 0.45, t, 0.1);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.voice.gain.cancelScheduledValues(0);
      this.voice.gain.value = 0;
      this.osc1.stop();
      this.osc2.stop();
      this.lfo.stop();
    } catch {
      // Ya detenidos.
    }
    void this.ctx.close().catch(() => undefined);
  }
}

function impulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}
