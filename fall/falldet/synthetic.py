"""Secuencias de pose SINTÉTICAS para pruebas unitarias.

Generan un "monigote" de 33 puntos con la misma convención que MediaPipe
(x, y en [0, 1], y hacia abajo). No pretenden ser realistas: sirven para
comprobar que las features y la lógica del detector se comportan como se
espera (por ejemplo, que una caída rápida produce una velocidad alta y que
acostarse despacio no).
"""

from __future__ import annotations

import numpy as np

from .pose import L_ANKLE, L_HIP, L_SHOULDER, N_LANDMARKS, NOSE, R_ANKLE, R_HIP, R_SHOULDER


def _body(hip_x: float, hip_y: float, angle_deg: float, torso: float = 0.15) -> np.ndarray:
    """Cuerpo rígido: torso de largo `torso` inclinado `angle_deg` respecto a
    la vertical, piernas del mismo eje hacia el otro lado."""
    kp = np.zeros((N_LANDMARKS, 4), dtype=np.float32)
    a = np.radians(angle_deg)
    ux, uy = np.sin(a) * 0.75, -np.cos(a)  # 0.75 = 1/aspecto (x se escala por 4/3 en las features)
    sh = (hip_x + ux * torso, hip_y + uy * torso)
    head = (hip_x + ux * torso * 1.35, hip_y + uy * torso * 1.35)
    ank = (hip_x - ux * torso * 1.6, hip_y - uy * torso * 1.6)
    pts = {NOSE: head, L_SHOULDER: (sh[0] - 0.02, sh[1]), R_SHOULDER: (sh[0] + 0.02, sh[1]),
           L_HIP: (hip_x - 0.015, hip_y), R_HIP: (hip_x + 0.015, hip_y),
           L_ANKLE: (ank[0] - 0.01, ank[1]), R_ANKLE: (ank[0] + 0.01, ank[1])}
    # El resto de los puntos: interpolados a lo largo del eje del cuerpo
    for i in range(N_LANDMARKS):
        if i not in pts:
            f = (i % 7) / 6.0
            pts[i] = (head[0] * (1 - f) + ank[0] * f, head[1] * (1 - f) + ank[1] * f)
    for i, (x, y) in pts.items():
        kp[i] = (x, y, 0.0, 0.99)
    return kp


def _sequence(hip_y: np.ndarray, angle: np.ndarray, fps: float, hip_x=None,
              noise: float = 0.0, rng=None) -> tuple[np.ndarray, np.ndarray]:
    n = len(hip_y)
    hip_x = np.full(n, 0.5) if hip_x is None else hip_x
    kp = np.stack([_body(hx, hy, an) for hx, hy, an in zip(hip_x, hip_y, angle)])
    if noise:
        rng = rng or np.random.default_rng(0)
        kp[:, :, :2] += rng.normal(0, noise, kp[:, :, :2].shape).astype(np.float32)
    return np.arange(n) / fps, kp


def _transition(n_before: int, n_trans: int, n_after: int, a: float, b: float) -> np.ndarray:
    ramp = a + (b - a) * (1 - np.cos(np.linspace(0, np.pi, n_trans))) / 2
    return np.concatenate([np.full(n_before, a), ramp, np.full(n_after, b)])


def standing(seconds: float = 4.0, fps: float = 15.0, **kw):
    n = int(seconds * fps)
    return _sequence(np.full(n, 0.45), np.zeros(n), fps, **kw)


def fall(fps: float = 15.0, before: float = 2.0, duration: float = 0.6, after: float = 2.5, **kw):
    """Caída: la cadera baja ~1.6 torsos en `duration` s y el torso queda horizontal.
    Devuelve (t, kp, t_impacto)."""
    nb, nt, na = int(before * fps), max(2, int(duration * fps)), int(after * fps)
    t, kp = _sequence(_transition(nb, nt, na, 0.45, 0.70), _transition(nb, nt, na, 0, 88), fps, **kw)
    return t, kp, (nb + nt - 1) / fps


def lie_down_slowly(fps: float = 15.0, before: float = 2.0, duration: float = 4.0, after: float = 2.0, **kw):
    """ADL difícil: acostarse a propósito, despacio (misma postura final que una caída)."""
    nb, nt, na = int(before * fps), int(duration * fps), int(after * fps)
    return _sequence(_transition(nb, nt, na, 0.45, 0.70), _transition(nb, nt, na, 0, 88), fps, **kw)


def sit_down(fps: float = 15.0, before: float = 2.0, duration: float = 0.8, after: float = 2.0, **kw):
    """ADL: sentarse; la cadera baja rápido pero el torso sigue casi vertical."""
    nb, nt, na = int(before * fps), int(duration * fps), int(after * fps)
    return _sequence(_transition(nb, nt, na, 0.45, 0.58), _transition(nb, nt, na, 0, 15), fps, **kw)
