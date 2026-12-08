"""Suavizado temporal de etiquetas: ventana + histéresis.

Una etiqueta nueva se vuelve "estable" cuando aparece en al menos ``enter`` de los
últimos ``window`` cuadros; la etiqueta estable se mantiene hasta que baja de ``exit``.
Así un cuadro suelto mal clasificado no dispara ni interrumpe una acción.
"""
from __future__ import annotations

from collections import Counter, deque

NONE = "none"


class GestureSmoother:
    def __init__(self, window: int = 6, enter: int = 4, exit: int = 2):
        if not 0 < exit < enter <= window:
            raise ValueError("se requiere 0 < exit < enter <= window")
        self.window, self.enter, self.exit = window, enter, exit
        self.reset()

    def reset(self) -> None:
        self._buf: deque = deque(maxlen=self.window)
        self.stable = NONE

    def update(self, label: str | None) -> str:
        self._buf.append(label or NONE)
        counts = Counter(self._buf)
        if self.stable != NONE and counts[self.stable] < self.exit:
            self.stable = NONE
        best, n = counts.most_common(1)[0]
        if best != self.stable and best != NONE and n >= self.enter:
            self.stable = best
        return self.stable
