"""Generador de manos sintéticas (21 landmarks estilo MediaPipe).

Sirve para desarrollar y probar todo el pipeline ANTES de tener datos reales.
No sustituye a los datos reales: los resultados con datos sintéticos no
representan el desempeño en el mundo real.

Modelo cinemático simple
------------------------
Marco local de una mano derecha:
- Y: de la muñeca hacia el nudillo medio (dirección de los dedos).
- X: lateral, hacia el lado del pulgar.
- Z: normal de la palma (lado palmar). Los dedos se flexionan hacia +Z.

Cada dedo (índice, medio, anular, meñique) tiene una "flexión" c en [0, 1]
que se reparte entre sus tres articulaciones (MCP, PIP, DIP) y una abducción
(separación lateral). El pulgar se define por abducción ``a`` (en el plano de
la palma), elevación ``e`` (fuera del plano) y flexión ``c``.

Después se aplica una rotación global (guiñada, cabeceo, alabeo), escala,
traslación, la relación de aspecto de la cámara (MediaPipe normaliza x entre
el ancho e y entre el alto) y ruido de jitter por punto. Las manos izquierdas
se obtienen espejando la imagen.

Variación entre "personas" simuladas: proporciones de dedos y palma, sesgos
en cuánto extiende o flexiona cada quien, postura típica del pulgar,
orientación preferida, mano dominante y nivel de ruido. Variación entre
sesiones: distancia a la cámara, iluminación (más ruido), relación de aspecto
y un pequeño cambio de orientación.

Los cuadros de una misma ráfaga están muy correlacionados (la pose deriva
lentamente), como en una captura real a 30 fps. Eso es lo que hace que un
split aleatorio por cuadro filtre información (ver notebooks/02_modelado).
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from .labels import LABELS, NONE

DEG = np.pi / 180.0

# Índices MediaPipe
THUMB = [1, 2, 3, 4]
FINGERS = {"index": [5, 6, 7, 8], "middle": [9, 10, 11, 12], "ring": [13, 14, 15, 16], "pinky": [17, 18, 19, 20]}
FINGER_ORDER = ["index", "middle", "ring", "pinky"]

# Geometría base (unidades: longitud muñeca -> nudillo medio = 1)
MCP_BASE = np.array([[0.30, 0.95, 0.0], [0.03, 1.00, 0.0], [-0.22, 0.94, 0.0], [-0.42, 0.84, 0.0]])
SEG_LEN = np.array([[0.45, 0.27, 0.22], [0.50, 0.31, 0.23], [0.47, 0.29, 0.22], [0.37, 0.22, 0.20]])
NATURAL_SPLAY = np.array([7.0, 0.0, -7.0, -15.0]) * DEG
JOINT_SHARE = np.array([85.0, 105.0, 75.0]) * DEG  # flexión máxima por articulación (MCP, PIP, DIP)
THUMB_CMC = np.array([0.24, 0.27, 0.06])
THUMB_LEN = np.array([0.40, 0.32, 0.27])
THUMB_JOINT = np.array([0.0, 50.0, 70.0]) * DEG

POSE_KEYS = ["curl", "spread", "thumb", "pinch_w", "orient"]


# ---------------------------------------------------------------------------
# Prototipos por clase: media y desviación de cada parámetro de pose
# curl: flexión [índice, medio, anular, meñique]; thumb: [a°, e°, c]; orient: [guiñada°, cabeceo°, alabeo°]
# La postura del pulgar en fist, point y peace se ajustó para reproducir las distancias pulgar-nudillos
# medidas con MediaPipe en imágenes públicas de prueba (una por gesto): es una calibración anecdótica.
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class Proto:
    curl: tuple
    curl_sd: float
    thumb: tuple
    thumb_sd: tuple = (8.0, 8.0, 0.08)
    spread: tuple = (0.0, 0.0, 0.0, 0.0)
    spread_sd: float = 3.0
    orient: tuple = (0.0, 0.0, 0.0)
    orient_sd: tuple = (20.0, 15.0, 15.0)
    pinch: float = 0.0


PROTOS: dict[str, Proto] = {
    "open_palm": Proto(curl=(0.03, 0.03, 0.04, 0.05), curl_sd=0.04, thumb=(48, 12, 0.05), spread=(4, 0, -4, -6)),
    "fist": Proto(curl=(0.95, 0.96, 0.96, 0.95), curl_sd=0.04, thumb=(38, 5, 0.95), orient_sd=(25, 15, 18)),
    "point": Proto(curl=(0.03, 0.93, 0.95, 0.94), curl_sd=0.05, thumb=(12, 15, 0.55)),
    "pinch": Proto(curl=(0.42, 0.20, 0.22, 0.25), curl_sd=0.10, thumb=(30, 40, 0.30), pinch=1.0),
    "peace": Proto(curl=(0.03, 0.04, 0.93, 0.93), curl_sd=0.05, thumb=(-15, 5, 0.35), spread=(9, -9, 0, 0)),
    "thumbs_up": Proto(curl=(0.95, 0.96, 0.96, 0.95), curl_sd=0.04, thumb=(80, 12, 0.02),
                       orient=(60, 0, 90), orient_sd=(18, 12, 15)),
    "palm_thumb_tucked": Proto(curl=(0.05, 0.05, 0.06, 0.07), curl_sd=0.05, thumb=(-22, 18, 0.65)),
    "fist_over_thumb": Proto(curl=(0.97, 0.97, 0.97, 0.96), curl_sd=0.03, thumb=(-22, 10, 0.62)),
}
GESTURE_LABELS = [lab for lab in LABELS if lab != NONE]
assert set(GESTURE_LABELS) == set(PROTOS), "contracts/gestures.json cambió: actualiza PROTOS"


@dataclass
class Person:
    pid: str
    finger_len: np.ndarray  # (5,) multiplicador por dedo (pulgar, índice, medio, anular, meñique)
    palm_width: float
    curl_bias: np.ndarray  # (4,)
    thumb_bias: np.ndarray  # (3,) [a°, e°, c]
    spread_bias: float  # grados
    orient_bias: np.ndarray  # (3,) grados
    p_left: float
    noise: float  # sigma del jitter en coordenadas de imagen

    @classmethod
    def sample(cls, pid: str, rng: np.random.Generator) -> "Person":
        return cls(
            pid=pid,
            finger_len=np.clip(rng.normal(1.0, 0.06, 5), 0.85, 1.15),
            palm_width=float(np.clip(rng.normal(1.0, 0.08), 0.8, 1.2)),
            curl_bias=rng.normal(0.0, 0.05, 4),
            thumb_bias=rng.normal(0.0, 1.0, 3) * np.array([8.0, 8.0, 0.08]),
            spread_bias=float(rng.normal(0.0, 3.0)),
            orient_bias=rng.normal(0.0, 1.0, 3) * np.array([12.0, 10.0, 10.0]),
            p_left=float(rng.choice([0.1, 0.5, 0.9], p=[0.6, 0.25, 0.15])),
            noise=float(np.exp(rng.normal(np.log(0.0035), 0.3))),
        )


@dataclass
class Session:
    sid: str
    hand_scale: float  # tamaño de la mano en la imagen (muñeca -> nudillo medio, fracción del alto)
    noise_mult: float  # iluminación: más ruido con poca luz
    aspect: float  # ancho / alto del cuadro (4/3 o 16/9)
    frame: tuple = (1280, 720)  # resolución simulada (ancho, alto)
    orient_shift: np.ndarray = field(default_factory=lambda: np.zeros(3))

    @classmethod
    def sample(cls, sid: str, rng: np.random.Generator) -> "Session":
        return cls(
            sid=sid,
            hand_scale=float(rng.uniform(0.10, 0.30)),
            noise_mult=float(rng.uniform(1.0, 2.5)),
            orient_shift=rng.normal(0.0, 5.0, 3),
            **_frame(rng),
        )


FRAMES = [(640, 480), (1280, 720)]  # 4:3 y 16:9, las resoluciones de webcam más comunes


def _frame(rng: np.random.Generator) -> dict:
    w, h = FRAMES[int(rng.integers(len(FRAMES)))]
    return {"aspect": w / h, "frame": (w, h)}


# ---------------------------------------------------------------------------
# Muestreo de parámetros de pose
# ---------------------------------------------------------------------------
def _empty_pose(n: int) -> dict[str, np.ndarray]:
    return {
        "curl": np.zeros((n, 4)),
        "spread": np.zeros((n, 4)),
        "thumb": np.zeros((n, 3)),
        "pinch_w": np.zeros(n),
        "orient": np.zeros((n, 3)),
    }


def sample_pose(label: str, n: int, rng: np.random.Generator, person: Person, session: Session) -> dict[str, np.ndarray]:
    """Parámetros de pose (en grados para ángulos) para ``n`` muestras de ``label``."""
    if label == NONE:
        return _sample_none(n, rng, person, session)
    p = PROTOS[label]
    pose = _empty_pose(n)
    pose["curl"] = np.clip(np.array(p.curl) + person.curl_bias * _bias_dir(p.curl) + rng.normal(0, p.curl_sd, (n, 4)), -0.08, 1.0)
    pose["spread"] = np.array(p.spread) + person.spread_bias * np.array([1, 0.3, -0.3, -1]) + rng.normal(0, p.spread_sd, (n, 4))
    pose["thumb"] = np.array(p.thumb) + person.thumb_bias + rng.normal(0, 1, (n, 3)) * np.array(p.thumb_sd)
    pose["thumb"][:, 2] = np.clip(pose["thumb"][:, 2], 0.0, 1.0)
    pose["pinch_w"] = np.full(n, p.pinch)
    pose["orient"] = np.array(p.orient) + person.orient_bias + session.orient_shift + rng.normal(0, 1, (n, 3)) * np.array(p.orient_sd)
    return pose


def _bias_dir(curl: tuple) -> np.ndarray:
    # El sesgo personal empuja hacia el centro: quien no extiende del todo y quien no cierra del todo.
    return np.where(np.array(curl) < 0.5, 1.0, -1.0)


def _sample_none(n: int, rng: np.random.Generator, person: Person, session: Session) -> dict[str, np.ndarray]:
    """'none' es heterogéneo a propósito: transiciones, manos relajadas y poses intermedias."""
    pose = _empty_pose(n)
    kind = rng.choice(3, size=n, p=[0.4, 0.4, 0.2])
    # 0: transición entre dos gestos, a mitad del camino
    idx = np.flatnonzero(kind == 0)
    if len(idx):
        a = rng.choice(GESTURE_LABELS, size=len(idx))
        b = rng.choice(GESTURE_LABELS, size=len(idx))
        t = rng.uniform(0.35, 0.65, len(idx))
        for j, (la, lb, tj) in enumerate(zip(a, b, t)):
            pa = sample_pose(la, 1, rng, person, session)
            pb = sample_pose(lb, 1, rng, person, session)
            mix = interpolate_pose(pa, pb, np.array([tj]))
            for k in POSE_KEYS:
                pose[k][idx[j]] = mix[k][0]
    # 1: mano relajada (flexión intermedia, pulgar neutro)
    idx = np.flatnonzero(kind == 1)
    if len(idx):
        m = len(idx)
        pose["curl"][idx] = np.clip(rng.normal(0.4, 0.12, (m, 4)) + np.linspace(0, 0.1, 4), 0, 1)
        pose["thumb"][idx] = np.column_stack([rng.normal(25, 12, m), rng.normal(25, 10, m), rng.uniform(0.2, 0.5, m)])
        pose["spread"][idx] = rng.normal(0, 4, (m, 4))
    # 2: aleatoria, con al menos dos dedos a medio flexionar (evita imitar gestos válidos)
    idx = np.flatnonzero(kind == 2)
    if len(idx):
        m = len(idx)
        curl = rng.uniform(0, 1, (m, 4))
        for r in range(m):
            half = rng.choice(4, size=2, replace=False)
            curl[r, half] = rng.uniform(0.3, 0.7, 2)
        pose["curl"][idx] = curl
        pose["thumb"][idx] = np.column_stack([rng.uniform(-30, 80, m), rng.uniform(0, 50, m), rng.uniform(0, 0.9, m)])
        pose["spread"][idx] = rng.normal(0, 6, (m, 4))
    # La orientación de 'none' se reparte como la de los gestos: no debe delatar la clase.
    pose["orient"] = person.orient_bias + session.orient_shift + rng.normal(0, 1, (n, 3)) * np.array([22.0, 15.0, 20.0])
    roll_side = rng.random(n) < 0.12
    pose["orient"][roll_side, 2] += 90.0
    pose["orient"][roll_side, 0] += 60.0
    return pose


def interpolate_pose(a: dict, b: dict, t: np.ndarray) -> dict[str, np.ndarray]:
    """Mezcla lineal de dos poses (t=0 -> a, t=1 -> b)."""
    t = np.asarray(t, dtype=float)
    out = {}
    for k in POSE_KEYS:
        ta = t.reshape((-1,) + (1,) * (np.ndim(a[k]) - 1))
        out[k] = (1 - ta) * a[k] + ta * b[k]
    return out


# ---------------------------------------------------------------------------
# Cinemática directa (vectorizada)
# ---------------------------------------------------------------------------
def _rot_matrices(orient_deg: np.ndarray) -> np.ndarray:
    """Matrices de rotación (N, 3, 3): guiñada (Y), cabeceo (X), alabeo (Z)."""
    yaw, pitch, roll = (orient_deg * DEG).T
    cy, sy, cp, sp, cr, sr = np.cos(yaw), np.sin(yaw), np.cos(pitch), np.sin(pitch), np.cos(roll), np.sin(roll)
    n = len(yaw)
    ry = np.zeros((n, 3, 3)); ry[:, 0, 0] = cy; ry[:, 0, 2] = sy; ry[:, 1, 1] = 1; ry[:, 2, 0] = -sy; ry[:, 2, 2] = cy
    rx = np.zeros((n, 3, 3)); rx[:, 0, 0] = 1; rx[:, 1, 1] = cp; rx[:, 1, 2] = -sp; rx[:, 2, 1] = sp; rx[:, 2, 2] = cp
    rz = np.zeros((n, 3, 3)); rz[:, 0, 0] = cr; rz[:, 0, 1] = -sr; rz[:, 1, 0] = sr; rz[:, 1, 1] = cr; rz[:, 2, 2] = 1
    return rz @ rx @ ry


def _align_rotation(v: np.ndarray, t: np.ndarray) -> np.ndarray:
    """Rotaciones (N, 3, 3) que llevan la dirección de v a la de t (Rodrigues)."""
    vn = v / np.linalg.norm(v, axis=1, keepdims=True)
    tn = t / np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    axis = np.cross(vn, tn)
    s = np.linalg.norm(axis, axis=1)
    c = (vn * tn).sum(axis=1)
    k = axis / np.maximum(s, 1e-9)[:, None]
    kx = np.zeros((len(v), 3, 3))
    kx[:, 0, 1], kx[:, 0, 2], kx[:, 1, 0] = -k[:, 2], k[:, 1], k[:, 2]
    kx[:, 1, 2], kx[:, 2, 0], kx[:, 2, 1] = -k[:, 0], -k[:, 1], k[:, 0]
    eye = np.broadcast_to(np.eye(3), kx.shape)
    return eye + s[:, None, None] * kx + (1 - c)[:, None, None] * (kx @ kx)


def hand_local(pose: dict, finger_len: np.ndarray, palm_width: np.ndarray, rng: np.random.Generator | None = None) -> np.ndarray:
    """Puntos (N, 21, 3) en el marco local de una mano derecha."""
    n = len(pose["curl"])
    finger_len = np.broadcast_to(finger_len, (n, 5))
    palm_width = np.broadcast_to(palm_width, (n,))
    pts = np.zeros((n, 21, 3))
    z_axis = np.array([0.0, 0.0, 1.0])
    for f, name in enumerate(FINGER_ORDER):
        ids = FINGERS[name]
        base = np.tile(MCP_BASE[f], (n, 1))
        base[:, 0] *= palm_width
        pts[:, ids[0]] = base
        theta = NATURAL_SPLAY[f] + pose["spread"][:, f] * DEG
        u = np.column_stack([np.sin(theta), np.cos(theta), np.zeros(n)])
        c = pose["curl"][:, f]
        phi = np.zeros(n)
        p = base
        for j in range(3):
            phi = phi + JOINT_SHARE[j] * c
            d = np.cos(phi)[:, None] * u + np.sin(phi)[:, None] * z_axis
            p = p + d * (SEG_LEN[f, j] * finger_len[:, f + 1])[:, None]
            pts[:, ids[j + 1]] = p
    # Pulgar
    a, e, c = pose["thumb"][:, 0] * DEG, pose["thumb"][:, 1] * DEG, pose["thumb"][:, 2]
    b = np.column_stack([np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)])
    want = np.array([-0.8, -0.1, 0.6])
    nt = want - (b @ want)[:, None] * b
    nt /= np.linalg.norm(nt, axis=1, keepdims=True)
    cmc = np.tile(THUMB_CMC, (n, 1))
    cmc[:, 0] *= palm_width
    pts[:, THUMB[0]] = cmc
    p = cmc
    phi = np.zeros(n)
    for j in range(3):
        phi = phi + THUMB_JOINT[j] * c
        d = np.cos(phi)[:, None] * b + np.sin(phi)[:, None] * nt
        p = p + d * (THUMB_LEN[j] * finger_len[:, 0])[:, None]
        pts[:, THUMB[j + 1]] = p
    # Pinza: rota y escala la cadena del pulgar para que la punta toque la del índice
    w = pose["pinch_w"]
    if np.any(w > 0):
        gap = rng.normal(0, 0.025, (n, 3)) if rng is not None else np.zeros((n, 3))
        target = pts[:, 8] + gap - cmc
        v = pts[:, 4] - cmc
        R = _align_rotation(v, target)
        k = np.clip(np.linalg.norm(target, axis=1) / np.linalg.norm(v, axis=1), 0.6, 1.4)
        chain = pts[:, THUMB[1:]] - cmc[:, None]
        new = cmc[:, None] + k[:, None, None] * np.einsum("nij,nkj->nki", R, chain)
        pts[:, THUMB[1:]] = (1 - w)[:, None, None] * pts[:, THUMB[1:]] + w[:, None, None] * new
    return pts


def render(
    pose: dict,
    person: Person,
    session: Session,
    rng: np.random.Generator,
    center: np.ndarray | None = None,
    scale: np.ndarray | None = None,
    is_left: np.ndarray | None = None,
) -> np.ndarray:
    """Proyecta la pose a coordenadas de imagen estilo MediaPipe: (N, 21, 3)."""
    n = len(pose["curl"])
    local = hand_local(pose, person.finger_len, np.full(n, person.palm_width), rng)
    R = _rot_matrices(pose["orient"])
    world = np.einsum("nij,nkj->nki", R, local)
    s = np.full(n, session.hand_scale) if scale is None else np.asarray(scale)
    if center is None:
        center = np.column_stack([rng.uniform(0.3, 0.7, n), rng.uniform(0.35, 0.75, n)])
    img = np.empty_like(world)
    # MediaPipe mide x en anchos e y en altos (z aproximadamente en la escala de x):
    # en unidades de alto, x y z se dividen entre aspect = ancho / alto.
    img[:, :, 0] = center[:, 0:1] + s[:, None] * world[:, :, 0] / session.aspect
    img[:, :, 1] = center[:, 1:2] - s[:, None] * world[:, :, 1]
    img[:, :, 2] = -s[:, None] * world[:, :, 2] / session.aspect
    # Ruido isotrópico en píxeles: en coordenadas normalizadas, x (y z) se divide entre aspect.
    sigma = person.noise * session.noise_mult
    img[:, :, 0] += rng.normal(0, sigma, (n, 21)) / session.aspect
    img[:, :, 1] += rng.normal(0, sigma, (n, 21))
    img[:, :, 2] += rng.normal(0, 1.5 * sigma, (n, 21)) / session.aspect
    img[:, :, 2] -= img[:, 0:1, 2]  # MediaPipe: z relativo a la muñeca
    if is_left is not None:
        img[is_left, :, 0] = 1.0 - img[is_left, :, 0]
    return img


# ---------------------------------------------------------------------------
# Dataset de cuadros por ráfagas
# ---------------------------------------------------------------------------
LANDMARK_COLS = [f"{c}{i}" for i in range(21) for c in ("x", "y", "z")]
META_COLS = ["participant", "session", "hand", "timestamp_ms", "label", "burst_id", "source", "frame_w", "frame_h"]


def _drift(n: int, rng: np.random.Generator, sd: float, shape_tail: tuple = ()) -> np.ndarray:
    """Deriva AR(1) lenta dentro de una ráfaga (cuadros consecutivos casi idénticos)."""
    steps = rng.normal(0, sd, (n,) + shape_tail)
    out = np.zeros_like(steps)
    for i in range(1, n):
        out[i] = 0.9 * out[i - 1] + steps[i]
    return out


def make_dataset(
    n_participants: int = 12,
    sessions_per_participant: int = 2,
    bursts_per_class: int = 3,
    frames_per_burst: int = 30,
    fps: float = 30.0,
    seed: int = 0,
    labels: list[str] | None = None,
    force_frame: tuple[int, int] | None = None,
) -> pd.DataFrame:
    """Dataset sintético con el mismo esquema que la captura real (ver dataset.py).

    force_frame=(ancho, alto) fija la resolución de todas las sesiones sin alterar el resto del
    muestreo: con la misma semilla se obtienen exactamente las mismas poses y el mismo ruido
    vistos con otra cámara (útil para aislar el efecto de la relación de aspecto).
    """
    rng = np.random.default_rng(seed)
    labels = labels or LABELS
    rows = []
    burst = 0
    t0 = 1_700_000_000_000
    for pi in range(n_participants):
        person = Person.sample(f"S{pi:02d}", rng)
        for si in range(sessions_per_participant):
            session = Session.sample(f"{person.pid}-s{si + 1}", rng)
            if force_frame is not None:
                session.frame, session.aspect = tuple(force_frame), force_frame[0] / force_frame[1]
            t = t0 + pi * 10_000_000 + si * 1_000_000
            for label in labels:
                for _ in range(bursts_per_class):
                    n = frames_per_burst
                    center_pose = sample_pose(label, 1, rng, person, session)
                    pose = {k: np.repeat(v, n, axis=0) for k, v in center_pose.items()}
                    pose["curl"] = np.clip(pose["curl"] + _drift(n, rng, 0.008, (4,)), -0.08, 1.0)
                    pose["thumb"] = pose["thumb"] + _drift(n, rng, 1.0, (3,)) * np.array([1, 1, 0.01])
                    pose["orient"] = pose["orient"] + _drift(n, rng, 0.8, (3,))
                    left = rng.random() < person.p_left
                    c0 = np.array([rng.uniform(0.3, 0.7), rng.uniform(0.35, 0.75)])
                    center = c0 + _drift(n, rng, 0.002, (2,))
                    scale = session.hand_scale * np.exp(rng.normal(0, 0.1)) * (1 + _drift(n, rng, 0.004))
                    lm = render(pose, person, session, rng, center=center, scale=scale, is_left=np.full(n, left))
                    ts = t + np.round(np.arange(n) * 1000.0 / fps).astype(np.int64)
                    t = int(ts[-1]) + int(rng.integers(2000, 6000))
                    df = pd.DataFrame(lm.reshape(n, 63), columns=LANDMARK_COLS)
                    df.insert(0, "participant", person.pid)
                    df.insert(1, "session", session.sid)
                    df.insert(2, "hand", "Left" if left else "Right")
                    df.insert(3, "timestamp_ms", ts)
                    df.insert(4, "label", label)
                    df.insert(5, "burst_id", f"b{burst:05d}")
                    df.insert(6, "source", "synthetic")
                    df.insert(7, "frame_w", session.frame[0])
                    df.insert(8, "frame_h", session.frame[1])
                    rows.append(df)
                    burst += 1
    return pd.concat(rows, ignore_index=True)


# ---------------------------------------------------------------------------
# Secuencias continuas (para la señal de ayuda y para el agente de escritorio)
# ---------------------------------------------------------------------------
@dataclass
class Stream:
    landmarks: np.ndarray
    labels: np.ndarray
    times_ms: np.ndarray
    aspect: float
    handedness: str

    def __iter__(self):  # permite: lm, labels, t = simulate_stream(...)
        return iter((self.landmarks, self.labels, self.times_ms))


def simulate_stream(
    script: list[tuple[str, float]],
    rng: np.random.Generator,
    person: Person | None = None,
    session: Session | None = None,
    fps: float = 30.0,
    transition_ms: float | tuple[float, float] = (150.0, 400.0),
    is_left: bool = False,
    hand_center: tuple[float, float] | None = None,
) -> "Stream":
    """Genera un flujo continuo de cuadros a partir de un guion [(etiqueta, duración_ms), ...].

    Entre segmentos hay una transición suave (interpolación de pose); esos cuadros
    se etiquetan "none". Devuelve un Stream con landmarks (N,21,3), etiquetas (N,), tiempos_ms (N,)
    y el aspect (ancho / alto) del cuadro simulado.
    """
    person = person or Person.sample("stream", rng)
    session = session or Session.sample("stream-s1", rng)
    keys_pose = [sample_pose(lab, 1, rng, person, session) for lab, _ in script]
    poses, labels = [], []
    for i, ((lab, dur), pose) in enumerate(zip(script, keys_pose)):
        n_hold = max(1, int(round(dur * fps / 1000.0)))
        hold = {k: np.repeat(v, n_hold, axis=0) for k, v in pose.items()}
        hold["curl"] = np.clip(hold["curl"] + _drift(n_hold, rng, 0.006, (4,)), -0.08, 1.0)
        hold["orient"] = hold["orient"] + _drift(n_hold, rng, 0.6, (3,))
        poses.append(hold)
        labels += [lab] * n_hold
        if i + 1 < len(script):
            tr = transition_ms if np.isscalar(transition_ms) else rng.uniform(*transition_ms)
            n_tr = int(round(tr * fps / 1000.0))
            if n_tr > 0:
                t = (np.arange(1, n_tr + 1) / (n_tr + 1))
                t = 0.5 - 0.5 * np.cos(np.pi * t)  # suavizado
                poses.append(interpolate_pose(pose, keys_pose[i + 1], t))
                labels += [NONE] * n_tr
    pose = {k: np.concatenate([p[k] for p in poses]) for k in POSE_KEYS}
    n = len(labels)
    c0 = np.array(hand_center) if hand_center else np.array([rng.uniform(0.35, 0.65), rng.uniform(0.4, 0.7)])
    center = c0 + _drift(n, rng, 0.0015, (2,))
    lm = render(pose, person, session, rng, center=center, is_left=np.full(n, is_left))
    times = np.round(np.arange(n) * 1000.0 / fps).astype(np.int64)
    return Stream(lm, np.array(labels), times, session.aspect, "Left" if is_left else "Right")
