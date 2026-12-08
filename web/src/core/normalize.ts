/**
 * Normalización de landmarks: implementación TypeScript del contrato
 * (ARCHITECTURE.md, "Normalización"; referencia en contracts/normalize.py).
 */
import { N_LANDMARKS, VEC_LEN, type Handedness } from './types';

const WRIST = 0;
const MIDDLE_MCP = 9;
const EPS = 1e-6;

/**
 * Convierte 21 landmarks (63 floats) en un vector de 63 floats invariante a posición, escala,
 * mano y relación de aspecto (contrato v2).
 * `aspect` = ancho / alto del cuadro que procesó MediaPipe: x y z se multiplican por él antes de trasladar.
 * Escribe en `out` (se reutiliza para no asignar memoria por cuadro) y lo devuelve.
 */
export function normalizeInto(landmarks: ArrayLike<number>, handedness: Handedness, aspect: number, out: Float32Array | Float64Array): typeof out {
  if (landmarks.length !== VEC_LEN) throw new Error(`se esperaban ${N_LANDMARKS} landmarks (${VEC_LEN} valores), llegaron ${landmarks.length}`);
  if (handedness !== 'Left' && handedness !== 'Right') throw new Error(`lateralidad inválida: ${String(handedness)}`);
  if (!(aspect > 0)) throw new Error(`aspect inválido: ${aspect}`);
  const a = aspect;
  const wx = landmarks[WRIST * 3]! * a;
  const wy = landmarks[WRIST * 3 + 1]!;
  const wz = landmarks[WRIST * 3 + 2]! * a;
  const sx = handedness === 'Left' ? -1 : 1;
  const mx = (landmarks[MIDDLE_MCP * 3]! * a - wx) * sx;
  const my = landmarks[MIDDLE_MCP * 3 + 1]! - wy;
  const mz = landmarks[MIDDLE_MCP * 3 + 2]! * a - wz;
  const scale = Math.sqrt(mx * mx + my * my + mz * mz);
  if (scale < EPS) {
    out.fill(0);
    return out;
  }
  for (let i = 0; i < N_LANDMARKS; i++) {
    out[i * 3] = ((landmarks[i * 3]! * a - wx) * sx) / scale;
    out[i * 3 + 1] = (landmarks[i * 3 + 1]! - wy) / scale;
    out[i * 3 + 2] = (landmarks[i * 3 + 2]! * a - wz) / scale;
  }
  return out;
}

/** Variante cómoda que acepta [[x,y,z], ...] y devuelve un arreglo nuevo (Float64 para pruebas exactas). */
export function normalize(landmarks: readonly (readonly number[])[], handedness: Handedness, aspect = 1): Float64Array {
  if (landmarks.length !== N_LANDMARKS) throw new Error(`se esperaban ${N_LANDMARKS} landmarks, llegaron ${landmarks.length}`);
  const flat = new Float64Array(VEC_LEN);
  landmarks.forEach((p, i) => {
    flat[i * 3] = p[0]!;
    flat[i * 3 + 1] = p[1]!;
    flat[i * 3 + 2] = p[2]!;
  });
  return normalizeInto(flat, handedness, aspect, new Float64Array(VEC_LEN)) as Float64Array;
}
