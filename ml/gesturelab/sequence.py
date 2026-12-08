"""Detector de la secuencia help_signal (Signal for Help) definida en contracts/gestures.json.

Paso 1 (palm_thumb_tucked) sostenido >= min_hold_ms, y después, con una pausa
<= max_step_gap_ms desde el último cuadro del paso 1, paso 2 (fist_over_thumb)
sostenido >= min_hold_ms.

El detector trabaja con la PROBABILIDAD de cada paso (suavizada en una ventana corta),
no con la etiqueta final del clasificador. Así su umbral es independiente del umbral
de acciones: para controlar la PC conviene un umbral alto (evitar acciones
accidentales), pero para una señal de ayuda una alarma perdida es peor que una falsa,
y el umbral debe ser más permisivo. Ver notebooks/03_senal_de_ayuda.ipynb.

Solo NumPy y la biblioteca estándar: lo usan el notebook 03 y el agente de escritorio.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, replace

import numpy as np

from .labels import sequence

_SPEC = sequence("help_signal")
STEP1, STEP2 = _SPEC["steps"]


@dataclass
class HelpSignalConfig:
    threshold: float = 0.5
    min_hold_ms: float = float(_SPEC["min_hold_ms"])
    max_step_gap_ms: float = float(_SPEC["max_step_gap_ms"])
    smoothing_frames: int = 3
    cooldown_ms: float = 5000.0
    # Etiquetas extra que también cuentan como paso 2. Con ("fist",) el detector acepta un puño
    # cualquiera después del paso 1: más detecciones cuando el clasificador confunde
    # fist_over_thumb con fist, a cambio de disparar con "pulgar doblado -> puño".
    step2_extra: tuple = ()


class HelpSignalDetector:
    """Máquina de estados: IDLE -> PASO1 -> (PASO2 sostenido) -> DETECTADA -> ESPERA -> IDLE."""

    def __init__(self, config: HelpSignalConfig | None = None):
        self.cfg = config or HelpSignalConfig()
        self.reset()

    def reset(self) -> None:
        self.state = "IDLE"
        self._buf1: deque = deque(maxlen=self.cfg.smoothing_frames)
        self._buf2: deque = deque(maxlen=self.cfg.smoothing_frames)
        self._hold1 = None
        self._hold2 = None
        self._step1_last = None
        self._cooldown_until = -np.inf

    @staticmethod
    def probs_from_prediction(label: str, confidence: float) -> dict[str, float]:
        """Para clasificadores que solo dan etiqueta y confianza (reglas)."""
        return {label: float(confidence)}

    def update(self, t_ms: float, probs: dict[str, float] | None) -> bool:
        """Procesa un cuadro. ``probs`` = probabilidad por etiqueta, o None si no hay mano.

        Devuelve True exactamente en el cuadro en que se completa la señal.
        """
        p1 = probs.get(STEP1, 0.0) if probs else 0.0
        p2 = sum(probs.get(k, 0.0) for k in (STEP2, *self.cfg.step2_extra)) if probs else 0.0
        self._buf1.append(p1)
        self._buf2.append(p2)
        s1 = sum(self._buf1) / len(self._buf1)
        s2 = sum(self._buf2) / len(self._buf2)
        th, hold, gap = self.cfg.threshold, self.cfg.min_hold_ms, self.cfg.max_step_gap_ms

        if self.state == "ESPERA":
            if t_ms < self._cooldown_until:
                return False
            self.reset()

        if self.state == "IDLE":
            if s1 >= th:
                self._hold1 = t_ms if self._hold1 is None else self._hold1
                if t_ms - self._hold1 >= hold:
                    self.state, self._step1_last = "PASO1", t_ms
            else:
                self._hold1 = None
            return False

        # state == PASO1: paso 1 completo, esperando el paso 2
        if s1 >= th:
            self._step1_last = t_ms
        if s2 >= th:
            if self._hold2 is None:
                if t_ms - self._step1_last > gap:
                    self._to_idle()
                    return False
                self._hold2 = t_ms
            if t_ms - self._hold2 >= hold:
                self.state = "ESPERA"
                self._cooldown_until = t_ms + self.cfg.cooldown_ms
                return True
        else:
            self._hold2 = None
            if t_ms - self._step1_last > gap:
                self._to_idle()
        return False

    def _to_idle(self) -> None:
        self.state, self._hold1, self._hold2, self._step1_last = "IDLE", None, None, None


def run_detector(proba: np.ndarray, labels: list[str], times_ms: np.ndarray, config: HelpSignalConfig,
                 present: np.ndarray | None = None) -> np.ndarray:
    """Corre el detector sobre un flujo completo. proba: (N, K) en el orden de ``labels``.

    Devuelve los tiempos (ms) de las detecciones.
    """
    i1 = labels.index(STEP1)
    i2 = [labels.index(k) for k in (STEP2, *config.step2_extra)]
    det = HelpSignalDetector(replace(config, step2_extra=()))  # el paso 2 ya se suma abajo
    hits = []
    p1s, p2s = proba[:, i1].tolist(), proba[:, i2].sum(axis=1).tolist()
    pres = np.ones(len(proba), bool) if present is None else present
    for t, a, b, ok in zip(times_ms.tolist(), p1s, p2s, pres.tolist()):
        if det.update(t, {STEP1: a, STEP2: b} if ok else None):
            hits.append(t)
    return np.array(hits)
