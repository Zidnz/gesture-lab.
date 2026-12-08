/**
 * Filtro One Euro (Casiez et al., 2012) vectorizado sobre un Float32Array.
 * Suaviza mucho cuando la mano está quieta (menos temblor) y poco cuando se mueve rápido
 * (menos retraso). Los buffers se asignan una sola vez.
 */
export interface OneEuroParams {
  minCutoff: number;
  beta: number;
  dCutoff: number;
}

export class OneEuroVec {
  readonly value: Float32Array;
  private readonly dx: Float32Array;
  private lastT = -1;

  constructor(
    readonly size: number,
    public params: OneEuroParams = { minCutoff: 1.2, beta: 8, dCutoff: 1 },
  ) {
    this.value = new Float32Array(size);
    this.dx = new Float32Array(size);
  }

  reset(): void {
    this.lastT = -1;
  }

  /** Filtra `x` (tiempo en ms) y devuelve `this.value`. */
  filter(x: ArrayLike<number>, tMs: number): Float32Array {
    const v = this.value;
    if (this.lastT < 0) {
      for (let i = 0; i < this.size; i++) v[i] = x[i]!;
      this.dx.fill(0);
      this.lastT = tMs;
      return v;
    }
    const dt = Math.max(1e-3, (tMs - this.lastT) / 1000);
    this.lastT = tMs;
    const { minCutoff, beta, dCutoff } = this.params;
    const aD = alpha(dCutoff, dt);
    for (let i = 0; i < this.size; i++) {
      const xi = x[i]!;
      const d = (xi - v[i]!) / dt;
      const dHat = this.dx[i]! + aD * (d - this.dx[i]!);
      this.dx[i] = dHat;
      const cutoff = minCutoff + beta * Math.abs(dHat);
      v[i] = v[i]! + alpha(cutoff, dt) * (xi - v[i]!);
    }
    return v;
  }
}

/** Filtro One Euro escalar (para valores sueltos como una escala o un ángulo). */
export class OneEuro {
  private readonly vec: OneEuroVec;
  private readonly buf = new Float32Array(1);
  constructor(params?: OneEuroParams) {
    this.vec = new OneEuroVec(1, params);
  }
  filter(x: number, tMs: number): number {
    this.buf[0] = x;
    return this.vec.filter(this.buf, tMs)[0]!;
  }
  reset(): void {
    this.vec.reset();
  }
}

function alpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}
