/**
 * Clasificador por reglas geométricas. Funciona sin entrenamiento y cubre todas las
 * etiquetas de contracts/gestures.json.
 *
 * Idea: se calculan rasgos continuos invariantes a rotación y escala (curvatura de cada
 * dedo, extensión y posición del pulgar respecto a la palma, cercanía pulgar-índice) y
 * cada gesto es un producto de pertenencias difusas en [0,1]. Así la salida tiene
 * "probabilidades" interpretables para el laboratorio y no solo un sí/no.
 */
import { normalizeInto } from '../normalize';
import { GESTURE_LABELS, VEC_LEN, type Classification, type GestureLabel } from '../types';
import type { Classifier, ClassifierInput } from './types';

const IDX: Record<GestureLabel, number> = Object.fromEntries(GESTURE_LABELS.map((l, i) => [l, i])) as Record<GestureLabel, number>;

/** Interpolación suave entre a y b (0 antes de a, 1 después de b). Si a > b, invierte. */
export function smooth(x: number, a: number, b: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export interface HandFeatures {
  /** Extensión de índice, medio, anular y meñique en [0,1] (1 = recto). */
  ext: [number, number, number, number];
  /** Curvatura acumulada de cada dedo largo, en grados. */
  curl: [number, number, number, number];
  /** Rectitud del pulgar en [0,1]. */
  thumbStraight: number;
  /** Distancia punta del pulgar a nudillo del índice / tamaño de palma. */
  thumbReach: number;
  /** Posición de la punta del pulgar sobre el eje nudillo índice -> nudillo meñique (0 = índice, 1 = meñique). */
  thumbAcross: number;
  /** Cuánto apunta el pulgar hacia arriba en la imagen, en [-1,1]. */
  thumbUp: number;
  /** Distancia punta pulgar a punta índice / tamaño de palma. */
  pinchDist: number;
  /** Distancia punta índice a punta medio / tamaño de palma (separación de la V). */
  vSpread: number;
}

const FINGERS: readonly [number, number, number, number][] = [
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];

export class RuleClassifier implements Classifier {
  readonly id = 'rules' as const;
  readonly name = 'Reglas geométricas';
  /** Puntaje mínimo para aceptar un gesto; por debajo se reporta "none". */
  threshold = 0.35;

  private readonly corrected = new Float64Array(VEC_LEN);
  private readonly norm = new Float64Array(VEC_LEN);
  private readonly scores = new Float32Array(GESTURE_LABELS.length);

  features(input: ClassifierInput): HandFeatures {
    // Corrige el aspecto: x y z de MediaPipe se miden en anchos de imagen, y en altos.
    const a = input.aspect > 0 ? input.aspect : 1;
    const lm = input.landmarks;
    for (let i = 0; i < 21; i++) {
      this.corrected[i * 3] = lm[i * 3]! * a;
      this.corrected[i * 3 + 1] = lm[i * 3 + 1]!;
      this.corrected[i * 3 + 2] = lm[i * 3 + 2]! * a;
    }
    const p = normalizeInto(this.corrected, input.handedness, this.norm);

    const curl = FINGERS.map(([m, pi, d, t]) => bend(p, 0, m, pi) + bend(p, m, pi, d) + bend(p, pi, d, t)) as [number, number, number, number];
    const ext = curl.map((c) => 1 - smooth(c, 70, 150)) as [number, number, number, number];

    const thumbBend = bend(p, 1, 2, 3) + bend(p, 2, 3, 4);
    const thumbStraight = 1 - smooth(thumbBend, 35, 85);
    const thumbReach = dist(p, 4, 5);

    // Eje de la palma: nudillo índice (5) -> nudillo meñique (17).
    const ax = p[17 * 3]! - p[5 * 3]!;
    const ay = p[17 * 3 + 1]! - p[5 * 3 + 1]!;
    const az = p[17 * 3 + 2]! - p[5 * 3 + 2]!;
    const al2 = ax * ax + ay * ay + az * az || 1;
    const tx = p[4 * 3]! - p[5 * 3]!;
    const ty = p[4 * 3 + 1]! - p[5 * 3 + 1]!;
    const tz = p[4 * 3 + 2]! - p[5 * 3 + 2]!;
    const thumbAcross = (tx * ax + ty * ay + tz * az) / al2;

    const ux = p[4 * 3]! - p[2 * 3]!;
    const uy = p[4 * 3 + 1]! - p[2 * 3 + 1]!;
    const uz = p[4 * 3 + 2]! - p[2 * 3 + 2]!;
    const ul = Math.hypot(ux, uy, uz) || 1;
    const thumbUp = -uy / ul;

    return { ext, curl, thumbStraight, thumbReach, thumbAcross, thumbUp, pinchDist: dist(p, 4, 8), vSpread: dist(p, 8, 12) };
  }

  classify(input: ClassifierInput): Classification {
    const f = this.features(input);
    const [eI, eM, eR, eP] = f.ext;
    const cI = 1 - eI;
    const cM = 1 - eM;
    const cR = 1 - eR;
    const cP = 1 - eP;
    const fourExt = eI * eM * eR * eP;
    const fourCurl = cI * cM * cR * cP;

    const tucked = smooth(f.thumbAcross, 0.3, 0.6);
    const thumbOut = smooth(f.thumbReach, 0.3, 0.55) * (1 - smooth(f.thumbAcross, 0.05, 0.35));
    const pinchClose = 1 - smooth(f.pinchDist, 0.18, 0.38);
    const thumbExt = f.thumbStraight * smooth(f.thumbReach, 0.45, 0.75);
    const thumbUpward = smooth(f.thumbUp, 0.45, 0.8);
    const othersFree = smooth((eM + eR + eP) / 3, 0.25, 0.6);

    const s = this.scores;
    s.fill(0);
    s[IDX.open_palm] = fourExt * thumbOut * (1 - pinchClose);
    s[IDX.palm_thumb_tucked] = fourExt * tucked;
    s[IDX.point] = eI * cM * cR * cP * (1 - pinchClose) * (1 - thumbExt * thumbUpward);
    s[IDX.peace] = eI * eM * cR * cP * smooth(f.vSpread, 0.15, 0.3);
    s[IDX.pinch] = pinchClose * othersFree;
    s[IDX.thumbs_up] = fourCurl * thumbExt * thumbUpward;
    s[IDX.fist] = fourCurl * (1 - tucked) * (1 - thumbExt * thumbUpward);
    s[IDX.fist_over_thumb] = fourCurl * tucked;

    let best = 0;
    let bestScore = 0;
    let total = 0;
    for (let i = 1; i < s.length; i++) {
      total += s[i]!;
      if (s[i]! > bestScore) {
        bestScore = s[i]!;
        best = i;
      }
    }
    s[IDX.none] = Math.max(0, 1 - bestScore) * 0.6;
    total += s[IDX.none]!;
    const probs = new Float32Array(s.length);
    for (let i = 0; i < s.length; i++) probs[i] = total > 0 ? s[i]! / total : i === 0 ? 1 : 0;
    if (bestScore < this.threshold) return { label: 'none', confidence: probs[0]!, probs };
    return { label: GESTURE_LABELS[best]!, confidence: probs[best]!, probs };
  }
}

function dist(p: ArrayLike<number>, a: number, b: number): number {
  return Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!);
}

/** Ángulo (grados) entre los segmentos a->b y b->c: 0 si están alineados. */
function bend(p: ArrayLike<number>, a: number, b: number, c: number): number {
  const v1x = p[b * 3]! - p[a * 3]!;
  const v1y = p[b * 3 + 1]! - p[a * 3 + 1]!;
  const v1z = p[b * 3 + 2]! - p[a * 3 + 2]!;
  const v2x = p[c * 3]! - p[b * 3]!;
  const v2y = p[c * 3 + 1]! - p[b * 3 + 1]!;
  const v2z = p[c * 3 + 2]! - p[b * 3 + 2]!;
  const l = Math.hypot(v1x, v1y, v1z) * Math.hypot(v2x, v2y, v2z);
  if (l < 1e-9) return 0;
  const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y + v1z * v2z) / l));
  return (Math.acos(cos) * 180) / Math.PI;
}
