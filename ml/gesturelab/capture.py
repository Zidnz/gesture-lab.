"""Lógica de captura del dataset, separada de la cámara y la ventana para poder probarla.

Estados: IDLE -> COUNTDOWN -> CAPTURING -> IDLE.
Solo se guardan cuadros con mano detectada; nunca imágenes.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from .dataset import save
from .labels import LABELS
from .synthetic import LANDMARK_COLS, META_COLS

EXTRA_COLS = ["hand_score", "frame_w", "frame_h"]


@dataclass
class CaptureConfig:
    participant: str
    session: str
    frames_per_burst: int = 30
    countdown_ms: int = 3000
    frame_stride: int = 2  # guardar 1 de cada N cuadros: menos duplicados casi idénticos
    target_per_class: int = 150
    burst_timeout_ms: int = 8000


@dataclass
class CaptureSession:
    cfg: CaptureConfig
    out_path: Path
    label_idx: int = 1
    state: str = "IDLE"
    rows: list = field(default_factory=list)
    counts: dict = field(default_factory=lambda: {lab: 0 for lab in LABELS})
    _t_state: int = 0
    _burst: list = field(default_factory=list)
    _n_bursts: int = 0
    _frame_i: int = 0
    message: str = ""

    @property
    def label(self) -> str:
        return LABELS[self.label_idx]

    def select(self, idx: int) -> None:
        if self.state == "IDLE" and 0 <= idx < len(LABELS):
            self.label_idx = idx

    def start(self, now_ms: int) -> None:
        if self.state == "IDLE":
            self.state, self._t_state, self._burst, self._frame_i = "COUNTDOWN", now_ms, [], 0
            self.message = ""

    def countdown_left_ms(self, now_ms: int) -> int:
        return max(0, self.cfg.countdown_ms - (now_ms - self._t_state)) if self.state == "COUNTDOWN" else 0

    def update(self, now_ms: int, hand, frame_shape: tuple[int, int]) -> None:
        """Llamar en cada cuadro. ``hand`` es HandObservation o None."""
        if self.state == "COUNTDOWN" and self.countdown_left_ms(now_ms) == 0:
            self.state, self._t_state = "CAPTURING", now_ms
        if self.state != "CAPTURING":
            return
        if now_ms - self._t_state > self.cfg.burst_timeout_ms:
            self._finish(now_ms, timeout=True)
            return
        if hand is None:
            return
        self._frame_i += 1
        if (self._frame_i - 1) % self.cfg.frame_stride:
            return
        h, w = frame_shape[:2]
        self._burst.append([self.cfg.participant, self.cfg.session, hand.handedness, int(now_ms), self.label,
                            "", "capture", *np.asarray(hand.landmarks).reshape(63).tolist(), hand.score, w, h])
        if len(self._burst) >= self.cfg.frames_per_burst:
            self._finish(now_ms)

    def _finish(self, now_ms: int, timeout: bool = False) -> None:
        burst_id = f"{self.cfg.participant}-{self.cfg.session}-{self._n_bursts:04d}"
        for r in self._burst:
            r[5] = burst_id
        if self._burst:
            self.rows.append(list(self._burst))
            self.counts[self.label] += len(self._burst)
            self._n_bursts += 1
            self.flush()
        self.message = (f"ráfaga incompleta ({len(self._burst)} cuadros): ¿se perdió la mano?" if timeout
                        else f"guardados {len(self._burst)} cuadros de {self.label}")
        self.state, self._burst = "IDLE", []

    def undo(self) -> None:
        if self.state == "IDLE" and self.rows:
            last = self.rows.pop()
            self.counts[last[0][4]] -= len(last)
            self.flush()
            self.message = f"deshecha la última ráfaga ({len(last)} cuadros)"

    def frame(self) -> pd.DataFrame:
        flat = [r for burst in self.rows for r in burst]
        return pd.DataFrame(flat, columns=META_COLS + LANDMARK_COLS + EXTRA_COLS)

    def flush(self) -> None:
        """Reescribe el archivo de la sesión (es pequeño); así un cierre abrupto no pierde ráfagas."""
        df = self.frame()
        if len(df):
            save(df, self.out_path)
        elif self.out_path.exists():
            self.out_path.unlink()
