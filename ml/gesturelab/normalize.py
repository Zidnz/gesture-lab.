"""Normalización de landmarks, idéntica a contracts/normalize.py.

Dos versiones:
- ``normalize``: un solo ejemplo, firma igual a la de referencia.
- ``normalize_batch``: vectorizada con NumPy para miles de cuadros.

Ambas se prueban contra contracts/fixtures/normalize_cases.json (tolerancia 1e-6).
"""
from __future__ import annotations

from typing import Sequence

import numpy as np

N_LANDMARKS = 21
N_FEATURES = N_LANDMARKS * 3
WRIST = 0
MIDDLE_MCP = 9
EPS = 1e-6


def normalize(landmarks: Sequence[Sequence[float]], handedness: str) -> np.ndarray:
    """21 landmarks (x, y, z) + lateralidad -> vector de 63 floats."""
    pts = np.asarray(landmarks, dtype=np.float64)
    if pts.shape != (N_LANDMARKS, 3):
        raise ValueError(f"se esperaban {N_LANDMARKS} landmarks (x, y, z), llegó forma {pts.shape}")
    if handedness not in ("Left", "Right"):
        raise ValueError(f"lateralidad inválida: {handedness!r}")
    out = normalize_batch(pts[None], np.array([handedness == "Left"]))
    return out[0]


def normalize_batch(landmarks: np.ndarray, is_left: np.ndarray) -> np.ndarray:
    """Versión vectorizada.

    landmarks: (N, 21, 3). is_left: (N,) booleano (True si MediaPipe reportó "Left").
    Devuelve (N, 63).
    """
    pts = np.asarray(landmarks, dtype=np.float64)
    if pts.ndim != 3 or pts.shape[1:] != (N_LANDMARKS, 3):
        raise ValueError(f"forma esperada (N, 21, 3), llegó {pts.shape}")
    pts = pts - pts[:, WRIST : WRIST + 1, :]
    sign = np.where(np.asarray(is_left, dtype=bool), -1.0, 1.0)
    pts[:, :, 0] *= sign[:, None]
    scale = np.sqrt((pts[:, MIDDLE_MCP, :] ** 2).sum(axis=1))
    degenerate = scale < EPS
    safe = np.where(degenerate, 1.0, scale)
    out = (pts / safe[:, None, None]).reshape(len(pts), N_FEATURES)
    out[degenerate] = 0.0
    return out


def handedness_to_bool(hands: Sequence[str]) -> np.ndarray:
    arr = np.asarray(hands)
    bad = ~np.isin(arr, ["Left", "Right"])
    if bad.any():
        raise ValueError(f"lateralidad inválida: {sorted(set(arr[bad]))}")
    return arr == "Left"
