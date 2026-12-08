/**
 * Modelo cinemático simple de una mano de 21 puntos (misma numeración que MediaPipe).
 *
 * Espacio canónico: palma de frente a la cámara, dedos hacia arriba (-y), pulgar hacia -x,
 * la palma mira hacia -z (hacia la cámara). Unidad: distancia muñeca -> nudillo medio = 1.
 * Este es el espacio en el que queda la mano derecha de la persona en la vista espejo.
 */

export type Vec3 = [number, number, number];

/** Pose de la mano: flexión por dedo y parámetros del pulgar. Ángulos en grados. */
export interface HandPose {
  /** Flexión [MCP, PIP, DIP] de índice, medio, anular y meñique. */
  fingers: [Vec3, Vec3, Vec3, Vec3];
  /** Separación lateral de cada dedo largo respecto a su dirección base (grados). */
  spread: [number, number, number, number];
  thumb: {
    /** Dirección del pulgar en el plano de la palma: 0 = hacia afuera/arriba, 90 = cruzando la palma. */
    across: number;
    /** Cuánto se adelanta hacia la cámara (oposición), en grados. */
    lift: number;
    /** Flexión de MCP e IP. */
    flex: [number, number];
  };
}

const MCP_BASE: Vec3[] = [
  [-0.32, -0.94, 0],
  [-0.04, -1.0, 0],
  [0.22, -0.93, 0.01],
  [0.44, -0.8, 0.03],
];
const BASE_DIR_DEG = [-8, 0, 7, 15];
const SEGMENTS: Vec3[] = [
  [0.44, 0.27, 0.21],
  [0.5, 0.3, 0.23],
  [0.46, 0.28, 0.22],
  [0.36, 0.22, 0.2],
];
const THUMB_CMC: Vec3 = [-0.18, -0.18, -0.04];
const THUMB_SEG: Vec3 = [0.4, 0.33, 0.27];

const rad = (d: number) => (d * Math.PI) / 180;

/** Calcula los 21 puntos en el espacio canónico. */
export function solveHand(pose: HandPose): Vec3[] {
  const pts: Vec3[] = new Array(21);
  pts[0] = [0, 0, 0];

  // Pulgar: dirección en el plano de la palma. across=0 apunta arriba-afuera; across=90 cruza la palma hacia el meñique.
  const dirAngle = rad(-145 + pose.thumb.across * 1.5); // ángulo en el plano xy desde +x
  let dir: Vec3 = [Math.cos(dirAngle), Math.sin(dirAngle), 0];
  const lift = rad(pose.thumb.lift);
  dir = norm([dir[0] * Math.cos(lift), dir[1] * Math.cos(lift), -Math.sin(lift)]);
  pts[1] = THUMB_CMC;
  // El eje de flexión del pulgar es perpendicular a su dirección, dentro del plano de la palma,
  // y la flexión lo dobla hacia la palma (-z) y hacia el meñique.
  const bendTarget: Vec3 = norm([0.6, 0.15, -0.8]);
  let cur = THUMB_CMC;
  let d = dir;
  const flex = [0, pose.thumb.flex[0], pose.thumb.flex[1]];
  for (let s = 0; s < 3; s++) {
    d = rotateToward(d, bendTarget, rad(flex[s]!));
    cur = add(cur, scale(d, THUMB_SEG[s]!));
    pts[2 + s] = cur;
  }

  // Dedos largos.
  for (let f = 0; f < 4; f++) {
    const base = MCP_BASE[f]!;
    pts[5 + f * 4] = base;
    const ang = rad(BASE_DIR_DEG[f]! + pose.spread[f]!);
    const up: Vec3 = [Math.sin(ang), -Math.cos(ang), 0];
    const palmward: Vec3 = [0, 0, -1];
    let phi = 0;
    let p = base;
    for (let s = 0; s < 3; s++) {
      phi += rad(pose.fingers[f]![s]!);
      const dir2: Vec3 = add(scale(up, Math.cos(phi)), scale(palmward, Math.sin(phi)));
      p = add(p, scale(dir2, SEGMENTS[f]![s]!));
      pts[6 + f * 4 + s] = p;
    }
  }
  return pts;
}

/** Mezcla lineal entre dos poses (t en [0,1]). */
export function lerpPose(a: HandPose, b: HandPose, t: number): HandPose {
  const l = (x: number, y: number) => x + (y - x) * t;
  const lv = (x: Vec3, y: Vec3): Vec3 => [l(x[0], y[0]), l(x[1], y[1]), l(x[2], y[2])];
  return {
    fingers: [lv(a.fingers[0], b.fingers[0]), lv(a.fingers[1], b.fingers[1]), lv(a.fingers[2], b.fingers[2]), lv(a.fingers[3], b.fingers[3])],
    spread: [l(a.spread[0], b.spread[0]), l(a.spread[1], b.spread[1]), l(a.spread[2], b.spread[2]), l(a.spread[3], b.spread[3])],
    thumb: {
      across: l(a.thumb.across, b.thumb.across),
      lift: l(a.thumb.lift, b.thumb.lift),
      flex: [l(a.thumb.flex[0], b.thumb.flex[0]), l(a.thumb.flex[1], b.thumb.flex[1])],
    },
  };
}

/** Rota `v` hacia `target` un ángulo `angle` (en el plano que forman ambos). */
function rotateToward(v: Vec3, target: Vec3, angle: number): Vec3 {
  if (angle === 0) return v;
  const dot = v[0] * target[0] + v[1] * target[1] + v[2] * target[2];
  let perp: Vec3 = [target[0] - v[0] * dot, target[1] - v[1] * dot, target[2] - v[2] * dot];
  const pl = Math.hypot(...perp);
  if (pl < 1e-9) return v;
  perp = scale(perp, 1 / pl);
  return norm(add(scale(v, Math.cos(angle)), scale(perp, Math.sin(angle))));
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
export function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** Rotaciones de la mano completa: roll (en el plano de la imagen), yaw (eje vertical), pitch. */
export function rotateHand(pts: Vec3[], rollDeg: number, yawDeg: number, pitchDeg = 0): Vec3[] {
  const r = rad(rollDeg);
  const y = rad(yawDeg);
  const p = rad(pitchDeg);
  const cr = Math.cos(r), sr = Math.sin(r), cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p);
  return pts.map(([x0, y0, z0]) => {
    // pitch (eje x)
    const y1 = y0 * cp - z0 * sp;
    const z1 = y0 * sp + z0 * cp;
    // yaw (eje y)
    const x2 = x0 * cy + z1 * sy;
    const z2 = -x0 * sy + z1 * cy;
    // roll (eje z)
    return [x2 * cr - y1 * sr, x2 * sr + y1 * cr, z2];
  });
}
