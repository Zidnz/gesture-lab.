"""Filtro One Euro (Casiez, Roussel y Vogel, CHI 2012).

Un pasa-bajas cuyo corte se adapta a la velocidad: con la mano quieta filtra mucho
(quita el temblor de los landmarks); al moverse rápido filtra poco (menos retraso).
"""
from __future__ import annotations

import math


def _alpha(cutoff_hz: float, dt_s: float) -> float:
    tau = 1.0 / (2 * math.pi * cutoff_hz)
    return 1.0 / (1.0 + tau / dt_s)


class OneEuroFilter:
    def __init__(self, min_cutoff: float = 1.0, beta: float = 0.5, d_cutoff: float = 1.0):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.reset()

    def reset(self) -> None:
        self._x = None
        self._dx = 0.0
        self._t = None

    def __call__(self, t_s: float, x: float) -> float:
        if self._x is None or self._t is None or t_s <= self._t:
            self._x, self._t, self._dx = x, t_s, 0.0
            return x
        dt = t_s - self._t
        self._t = t_s
        dx = (x - self._x) / dt
        self._dx = self._dx + _alpha(self.d_cutoff, dt) * (dx - self._dx)
        cutoff = self.min_cutoff + self.beta * abs(self._dx)
        self._x = self._x + _alpha(cutoff, dt) * (x - self._x)
        return self._x


class OneEuro2D:
    def __init__(self, **kw):
        self.fx, self.fy = OneEuroFilter(**kw), OneEuroFilter(**kw)

    def reset(self) -> None:
        self.fx.reset()
        self.fy.reset()

    def __call__(self, t_s: float, x: float, y: float) -> tuple[float, float]:
        return self.fx(t_s, x), self.fy(t_s, y)
