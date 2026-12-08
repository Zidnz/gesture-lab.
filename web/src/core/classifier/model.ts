/**
 * Clasificador con el modelo propio exportado desde ml/ (contracts/model.schema.json).
 * MLP en TypeScript puro: escalador estándar + capas densas. Sin dependencias.
 */
import { normalizeInto } from '../normalize';
import { GESTURE_LABELS, VEC_LEN, isGestureLabel, type Classification, type GestureLabel } from '../types';
import type { Classifier, ClassifierInput } from './types';

export type Activation = 'relu' | 'tanh' | 'identity' | 'softmax';

export interface ModelJson {
  format: 'gesture-lab-mlp';
  version: number;
  input_dim: 63;
  labels: string[];
  scaler: { mean: number[]; scale: number[] };
  /** W tiene forma [in][out]; salida = act(x @ W + b). */
  layers: { W: number[][]; b: number[]; activation: Activation }[];
  metadata: { trained_at: string; n_samples: number; metrics: Record<string, unknown>; confidence_threshold?: number };
}

interface DenseLayer {
  inDim: number;
  outDim: number;
  /** Pesos aplanados en orden [in][out]. */
  W: Float64Array;
  b: Float64Array;
  activation: Activation;
  out: Float64Array;
}

/** Valida la estructura del JSON y lanza un error legible si algo no cuadra. */
export function validateModel(raw: unknown): ModelJson {
  const m = raw as Partial<ModelJson> | null;
  const fail = (msg: string): never => {
    throw new Error(`model.json inválido: ${msg}`);
  };
  if (!m || typeof m !== 'object') fail('no es un objeto');
  if (m!.format !== 'gesture-lab-mlp') fail('format debe ser "gesture-lab-mlp"');
  if (m!.input_dim !== 63) fail('input_dim debe ser 63');
  if (!Array.isArray(m!.labels) || m!.labels.length < 2) fail('labels debe tener al menos 2 etiquetas');
  if (!m!.scaler || m!.scaler.mean?.length !== 63 || m!.scaler.scale?.length !== 63) fail('scaler.mean y scaler.scale deben tener 63 valores');
  if (!Array.isArray(m!.layers) || m!.layers.length === 0) fail('layers vacío');
  let dim = 63;
  m!.layers!.forEach((layer, i) => {
    if (!Array.isArray(layer.W) || layer.W.length !== dim) fail(`la capa ${i} espera ${dim} entradas y W tiene ${layer.W?.length}`);
    const outDim = layer.b?.length ?? 0;
    if (outDim === 0) fail(`la capa ${i} no tiene sesgos`);
    if (layer.W.some((row) => row.length !== outDim)) fail(`la capa ${i} tiene filas de W de largo distinto a b`);
    if (!['relu', 'tanh', 'identity', 'softmax'].includes(layer.activation)) fail(`activación desconocida en la capa ${i}`);
    dim = outDim;
  });
  if (dim !== m!.labels!.length) fail(`la última capa produce ${dim} salidas pero hay ${m!.labels!.length} etiquetas`);
  return m as ModelJson;
}

export class ModelClassifier implements Classifier {
  readonly id = 'model' as const;
  readonly name: string;
  readonly labels: string[];
  readonly threshold: number;
  readonly metadata: ModelJson['metadata'];

  private readonly mean: Float64Array;
  private readonly invScale: Float64Array;
  private readonly layers: DenseLayer[];
  private readonly x = new Float64Array(VEC_LEN);
  /** Índice en GESTURE_LABELS de cada salida del modelo (-1 si la etiqueta no existe en el contrato). */
  private readonly labelMap: number[];

  constructor(json: unknown, name = 'Modelo propio') {
    const m = validateModel(json);
    this.name = name;
    this.labels = m.labels;
    this.metadata = m.metadata;
    this.threshold = m.metadata.confidence_threshold ?? 0.5;
    this.mean = Float64Array.from(m.scaler.mean);
    this.invScale = Float64Array.from(m.scaler.scale, (s) => (Math.abs(s) < 1e-12 ? 1 : 1 / s));
    this.layers = m.layers.map((l) => {
      const inDim = l.W.length;
      const outDim = l.b.length;
      const W = new Float64Array(inDim * outDim);
      l.W.forEach((row, i) => row.forEach((v, j) => (W[i * outDim + j] = v)));
      return { inDim, outDim, W, b: Float64Array.from(l.b), activation: l.activation, out: new Float64Array(outDim) };
    });
    this.labelMap = m.labels.map((l) => (isGestureLabel(l) ? GESTURE_LABELS.indexOf(l) : -1));
  }

  /** Probabilidades crudas del modelo, en el orden de `labels` del modelo. */
  predictProba(input: ClassifierInput): Float64Array {
    normalizeInto(input.landmarks, input.handedness, input.aspect > 0 ? input.aspect : 1, this.x);
    for (let i = 0; i < VEC_LEN; i++) this.x[i] = (this.x[i]! - this.mean[i]!) * this.invScale[i]!;
    let v: Float64Array = this.x;
    for (const layer of this.layers) {
      const { inDim, outDim, W, b, out } = layer;
      for (let j = 0; j < outDim; j++) out[j] = b[j]!;
      for (let i = 0; i < inDim; i++) {
        const xi = v[i]!;
        if (xi === 0) continue;
        const row = i * outDim;
        for (let j = 0; j < outDim; j++) out[j] = out[j]! + xi * W[row + j]!;
      }
      activate(out, layer.activation);
      v = out;
    }
    return v;
  }

  classify(input: ClassifierInput): Classification {
    const raw = this.predictProba(input);
    const probs = new Float32Array(GESTURE_LABELS.length);
    let best = -1;
    let bestP = -1;
    for (let k = 0; k < raw.length; k++) {
      const gi = this.labelMap[k]!;
      if (gi >= 0) probs[gi] = probs[gi]! + raw[k]!;
      if (raw[k]! > bestP) {
        bestP = raw[k]!;
        best = k;
      }
    }
    const top = best >= 0 ? this.labels[best]! : 'none';
    const label: GestureLabel = bestP >= this.threshold && isGestureLabel(top) ? top : 'none';
    return { label, confidence: label === 'none' && top !== 'none' ? 1 - bestP : bestP, probs };
  }
}

function activate(v: Float64Array, act: Activation): void {
  switch (act) {
    case 'relu':
      for (let i = 0; i < v.length; i++) if (v[i]! < 0) v[i] = 0;
      return;
    case 'tanh':
      for (let i = 0; i < v.length; i++) v[i] = Math.tanh(v[i]!);
      return;
    case 'identity':
      return;
    case 'softmax': {
      let max = -Infinity;
      for (let i = 0; i < v.length; i++) max = Math.max(max, v[i]!);
      let sum = 0;
      for (let i = 0; i < v.length; i++) {
        v[i] = Math.exp(v[i]! - max);
        sum += v[i]!;
      }
      for (let i = 0; i < v.length; i++) v[i] = v[i]! / sum;
      return;
    }
  }
}
