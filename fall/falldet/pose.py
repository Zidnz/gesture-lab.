"""Extracción de pose con MediaPipe PoseLandmarker (33 puntos de cuerpo completo).

Cada cuadro produce un arreglo (33, 4): x, y en coordenadas de imagen
normalizadas [0, 1] (y crece hacia ABAJO), z relativa a la cadera y la
visibilidad estimada. Si no se detecta a la persona, el cuadro queda en NaN.
"""

from __future__ import annotations

import urllib.request
from pathlib import Path

import numpy as np

from . import MODELS_DIR

N_LANDMARKS = 33
# Índices de MediaPipe Pose que usamos en las features
NOSE = 0
L_SHOULDER, R_SHOULDER = 11, 12
L_HIP, R_HIP = 23, 24
L_ANKLE, R_ANKLE = 27, 28

MODEL_URL = ("https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
             "pose_landmarker_{v}/float16/latest/pose_landmarker_{v}.task")


def model_path(variant: str = "lite") -> Path:
    """Ruta al modelo .task; lo descarga una vez si no existe."""
    path = MODELS_DIR / f"pose_landmarker_{variant}.task"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(MODEL_URL.format(v=variant), path)
    return path


class PoseExtractor:
    """Envoltura mínima sobre PoseLandmarker en modo VIDEO (usa seguimiento
    entre cuadros, por eso necesita marcas de tiempo crecientes)."""

    def __init__(self, variant: str = "lite", min_confidence: float = 0.3):
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision

        self._mp = mp
        opts = vision.PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(model_path(variant))),
            running_mode=vision.RunningMode.VIDEO,
            num_poses=1,
            min_pose_detection_confidence=min_confidence,
            min_pose_presence_confidence=min_confidence,
            min_tracking_confidence=min_confidence,
        )
        self._lm = vision.PoseLandmarker.create_from_options(opts)
        self._last_ts = -1

    def __call__(self, rgb: np.ndarray, t_ms: int) -> np.ndarray:
        """rgb: imagen HxWx3 uint8 en orden RGB. Devuelve (33, 4) o NaN."""
        t_ms = max(int(t_ms), self._last_ts + 1)
        self._last_ts = t_ms
        img = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
        res = self._lm.detect_for_video(img, t_ms)
        out = np.full((N_LANDMARKS, 4), np.nan, dtype=np.float32)
        if res.pose_landmarks:
            for i, p in enumerate(res.pose_landmarks[0]):
                out[i] = (p.x, p.y, p.z, p.visibility if p.visibility is not None else np.nan)
        return out

    def close(self) -> None:
        self._lm.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def save_sequence(path: Path, t: np.ndarray, kp: np.ndarray) -> None:
    """Formato ligero: npz comprimido con t (s) y kp (T, 33, 4) en float16."""
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(path, t=t.astype(np.float32), kp=kp.astype(np.float16))


def load_sequence(path: Path) -> tuple[np.ndarray, np.ndarray]:
    d = np.load(path)
    return d["t"].astype(np.float64), d["kp"].astype(np.float32)
