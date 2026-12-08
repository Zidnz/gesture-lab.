"""Detectores y lógica de alarma.

Un detector asigna un puntaje a cada ventana. La lógica de alarma convierte
la serie de puntajes en eventos discretos ("alarma a las 3.4 s"):
- dispara cuando el puntaje supera el umbral en `k` ventanas seguidas
  (evita alarmas por un solo cuadro ruidoso);
- después de disparar entra en un periodo refractario (no repite la alarma
  por la misma caída).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd


@dataclass
class ThresholdDetector:
    """Baseline interpretable: "la cadera bajó mucho, rápido, y el torso quedó
    inclinado". Cada condición se expresa como cociente valor/umbral; el
    puntaje es el MÍNIMO de los cocientes (un AND difuso):

        puntaje >= 1  <=>  se cumplen las tres condiciones a la vez.

    Subir el umbral de alarma por encima de 1 endurece todas las condiciones
    a la vez; bajarlo las relaja. Así el baseline también tiene curva de umbral.
    """
    min_hip_drop: float = 0.8        # largos de torso
    min_hip_vy: float = 1.5          # largos de torso por segundo hacia abajo
    min_torso_angle: float = 50.0    # grados respecto a la vertical

    def score(self, X: pd.DataFrame) -> np.ndarray:
        r = np.vstack([
            X["hip_drop"].to_numpy() / self.min_hip_drop,
            X["hip_vy_max"].to_numpy() / self.min_hip_vy,
            X["torso_angle_end"].to_numpy() / self.min_torso_angle,
        ])
        r = np.nan_to_num(r, nan=0.0)  # sin dato no hay evidencia de caída
        return np.clip(r.min(axis=0), 0, 3) / 3  # reescalado a [0, 1]: 1/3 = todas justas

    def explain(self, row: pd.Series) -> str:
        return (f"cadera bajó {row.hip_drop:.2f} torsos (umbral {self.min_hip_drop}), "
                f"vel. máx {row.hip_vy_max:.2f} torsos/s (umbral {self.min_hip_vy}), "
                f"torso a {row.torso_angle_end:.0f} grados (umbral {self.min_torso_angle:.0f})")

    @property
    def default_threshold(self) -> float:
        return 1 / 3


@dataclass
class AlarmLogic:
    threshold: float
    k: int = 2                 # ventanas consecutivas por encima del umbral
    refractory: float = 10.0   # segundos sin repetir alarma
    _run: int = field(default=0, init=False)
    _last: float = field(default=-np.inf, init=False)

    def reset(self) -> None:
        self._run, self._last = 0, -np.inf

    def update(self, t: float, score: float) -> bool:
        """Versión en línea (para la demo): devuelve True si dispara ahora."""
        self._run = self._run + 1 if score >= self.threshold else 0
        if self._run >= self.k and t - self._last >= self.refractory:
            self._last = t
            self._run = 0
            return True
        return False

    def alarms(self, t: np.ndarray, scores: np.ndarray) -> list[float]:
        """Versión por lotes: tiempos de alarma de una secuencia completa."""
        self.reset()
        out = [float(ti) for ti, s in zip(t, scores) if self.update(float(ti), float(s))]
        self.reset()
        return out
