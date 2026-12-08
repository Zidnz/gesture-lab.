"""Envoltorio mínimo de MediaPipe HandLandmarker (Tasks API).

El modelo (.task, ~7.8 MB) se descarga una vez de storage.googleapis.com a una
caché local ignorada por Git (ml/.cache/models/ o GESTURELAB_MODEL_DIR).
"""
from __future__ import annotations

import os
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .labels import ML_DIR

# Versión fija (no "latest"): si Google publica otro modelo, los landmarks cambian y el
# dataset capturado dejaría de ser comparable. El SHA-256 se verifica al descargar y al cargar.
MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
)
MODEL_SHA256 = "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1"
MODEL_NAME = "hand_landmarker.task"


def sha256_file(path: str | Path) -> str:
    import hashlib

    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def model_dir() -> Path:
    return Path(os.environ.get("GESTURELAB_MODEL_DIR", ML_DIR / ".cache" / "models"))


def ensure_model(path: str | Path | None = None) -> Path:
    """Devuelve la ruta del modelo, descargándolo si no existe."""
    custom = path is not None
    path = Path(path) if path else model_dir() / MODEL_NAME
    if path.exists():
        if custom or sha256_file(path) == MODEL_SHA256:
            return path
        print(f"El modelo en caché no coincide con el SHA-256 esperado; se descarga de nuevo: {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    print(f"Descargando modelo de manos de MediaPipe a {path} ...")
    urllib.request.urlretrieve(MODEL_URL, tmp)
    digest = sha256_file(tmp)
    if digest != MODEL_SHA256:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"SHA-256 inesperado del modelo descargado ({digest}); no se usará.")
    tmp.replace(path)
    return path


@dataclass
class HandObservation:
    landmarks: np.ndarray  # (21, 3) coordenadas normalizadas de imagen
    handedness: str  # "Left" o "Right" (según MediaPipe)
    score: float


class HandDetector:
    """Detecta manos en cuadros BGR de OpenCV.

    Convención (la misma que web/): a MediaPipe se le entrega el cuadro TAL COMO LO
    DA LA CÁMARA, sin espejar, y la lateralidad se toma tal como la reporta. El efecto
    espejo es solo de presentación: ``mirror_for_display`` voltea la imagen y las x de
    los landmarks para dibujar.

    Por qué no da igual espejar antes de detectar: en teoría, voltear x e intercambiar
    la lateralidad deja igual el vector normalizado, pero MediaPipe no es simétrico
    ante el espejo (sobre todo en z). Medido con imágenes públicas de prueba, la
    diferencia entre convenciones es de 3 a 12 veces mayor que la que produce desplazar
    la imagen 6 píxeles (ver ml/scripts/public_hands_fixture.py y tests/test_convention.py).
    ``mirror=True`` existe solo para ese experimento.
    """

    def __init__(self, num_hands: int = 1, mirror: bool = False, model_path: str | Path | None = None,
                 min_detection_confidence: float = 0.5, min_tracking_confidence: float = 0.5,
                 video_mode: bool = True):
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions
        from mediapipe.tasks.python import vision

        self._mp = mp
        self.mirror = mirror
        self.video_mode = video_mode
        opts = vision.HandLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(ensure_model(model_path))),
            running_mode=vision.RunningMode.VIDEO if video_mode else vision.RunningMode.IMAGE,
            num_hands=num_hands,
            min_hand_detection_confidence=min_detection_confidence,
            min_tracking_confidence=min_tracking_confidence,
        )
        self._landmarker = vision.HandLandmarker.create_from_options(opts)
        self._last_ts = -1

    def detect(self, frame_bgr: np.ndarray, timestamp_ms: int | None = None) -> tuple[list[HandObservation], np.ndarray]:
        """Devuelve (manos ordenadas por confianza, cuadro tal como lo vio MediaPipe en BGR).

        Los landmarks están en las coordenadas del cuadro que vio MediaPipe: son los que se
        guardan y se clasifican. Para mostrar en espejo usa ``mirror_for_display``.
        """
        import cv2

        if self.mirror:
            frame_bgr = cv2.flip(frame_bgr, 1)
        rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        image = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
        if self.video_mode:
            ts = int(timestamp_ms if timestamp_ms is not None else self._last_ts + 33)
            ts = max(ts, self._last_ts + 1)  # MediaPipe exige tiempos crecientes
            self._last_ts = ts
            result = self._landmarker.detect_for_video(image, ts)
        else:
            result = self._landmarker.detect(image)
        hands = []
        for lms, handed in zip(result.hand_landmarks, result.handedness):
            arr = np.array([[p.x, p.y, p.z] for p in lms], dtype=np.float64)
            hands.append(HandObservation(arr, handed[0].category_name, float(handed[0].score)))
        hands.sort(key=lambda h: -h.score)
        return hands, frame_bgr

    def close(self) -> None:
        self._landmarker.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def mirror_for_display(frame_bgr: np.ndarray, hands: list[HandObservation]) -> tuple[np.ndarray, list[np.ndarray]]:
    """Vista espejo para la pantalla: voltea la imagen y las x de los landmarks (solo para dibujar)."""
    import cv2

    flipped = []
    for h in hands:
        lm = h.landmarks.copy()
        lm[:, 0] = 1.0 - lm[:, 0]
        flipped.append(lm)
    return cv2.flip(frame_bgr, 1), flipped


def ascii_text(text: str) -> str:
    """Las fuentes Hershey de OpenCV solo dibujan ASCII: quita acentos (señal -> senal)."""
    import unicodedata

    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")


HAND_CONNECTIONS = [
    (0, 1), (1, 2), (2, 3), (3, 4), (0, 5), (5, 6), (6, 7), (7, 8), (5, 9), (9, 10), (10, 11), (11, 12),
    (9, 13), (13, 14), (14, 15), (15, 16), (13, 17), (0, 17), (17, 18), (18, 19), (19, 20),
]


def draw_hand(frame_bgr: np.ndarray, landmarks: np.ndarray, color=(80, 200, 120)) -> None:
    import cv2

    h, w = frame_bgr.shape[:2]
    pts = [(int(x * w), int(y * h)) for x, y, _ in landmarks]
    for a, b in HAND_CONNECTIONS:
        cv2.line(frame_bgr, pts[a], pts[b], color, 2, cv2.LINE_AA)
    for p in pts:
        cv2.circle(frame_bgr, p, 3, (255, 255, 255), -1, cv2.LINE_AA)
