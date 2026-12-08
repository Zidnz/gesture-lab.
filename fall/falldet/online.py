"""Detector en línea: recibe una pose por cuadro y decide si hay alarma.

Mantiene un búfer con los últimos segundos de pose y recalcula las features de
la ventana que termina en el cuadro actual, con exactamente el mismo código que
se usó para entrenar (ver tests/test_online.py).
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from . import MODELS_DIR
from .detector import AlarmLogic, ThresholdDetector
from .features import MODEL_FEATURES, frame_signals, window_features


@dataclass
class Step:
    t: float
    score: float
    alarm: bool
    features: dict


class OnlineDetector:
    def __init__(self, model=None, threshold: float | None = None, k: int = 2, window: float = 1.5,
                 min_history: float = 1.0, buffer_seconds: float = 12.0, image_aspect: float = 4 / 3,
                 refractory: float = 10.0):
        self.model = model
        self.baseline = ThresholdDetector() if model is None else None
        if threshold is None:
            threshold = self.baseline.default_threshold if model is None else 0.5
        self.logic = AlarmLogic(threshold, k, refractory)
        self.window, self.min_history = window, min_history
        self.buffer_seconds, self.image_aspect = buffer_seconds, image_aspect
        self._t: deque[float] = deque()
        self._kp: deque[np.ndarray] = deque()

    @classmethod
    def from_file(cls, path: Path | None = None, **kw) -> "OnlineDetector":
        """Carga el modelo de train.py; si no existe, usa el baseline de umbrales."""
        import joblib
        path = path or MODELS_DIR / "fall_model.joblib"
        if not Path(path).exists():
            return cls(None, **kw)
        b = joblib.load(path)
        return cls(b["model"], threshold=b["threshold"], k=b["k"], window=b["window"], **kw)

    @property
    def kind(self) -> str:
        return "umbrales" if self.model is None else type(self.model).__name__

    @property
    def threshold(self) -> float:
        return self.logic.threshold

    def reset(self) -> None:
        self._t.clear()
        self._kp.clear()
        self.logic.reset()

    def update(self, t: float, kp: np.ndarray) -> Step:
        self._t.append(float(t))
        self._kp.append(np.asarray(kp, dtype=np.float32))
        while self._t and self._t[-1] - self._t[0] > self.buffer_seconds:
            self._t.popleft()
            self._kp.popleft()
        tt = np.fromiter(self._t, dtype=float)
        if tt[-1] - tt[0] < min(self.window, self.min_history) - 1e-6:
            return Step(t, 0.0, False, {})
        sig = frame_signals(tt, np.stack(self._kp), image_aspect=self.image_aspect)
        feats = window_features(sig, len(tt) - 1, self.window)
        X = pd.DataFrame([feats])
        if self.model is None:
            score = float(self.baseline.score(X)[0])
        else:
            score = float(self.model.predict_proba(X[MODEL_FEATURES])[0, 1])
        return Step(t, score, self.logic.update(t, score), feats)
