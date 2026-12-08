"""Métricas a nivel de EVENTO, que son las que importan para el problema.

- Recall de caídas: de las caídas, cuántas generan una alarma entre el inicio
  de la caída y `tol_after` segundos después del impacto.
- Falsas alarmas por hora de actividad cotidiana: alarmas durante ADL o antes
  de que empiece una caída, divididas entre las horas de actividad normal
  observadas.
- Latencia: segundos entre el impacto (primer cuadro "acostado") y la alarma.
  Puede ser negativa si la alarma llega mientras la persona aún va cayendo.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy import stats

from .dataset import FallEvent
from .detector import AlarmLogic

TOL_AFTER = 3.0


@dataclass
class SeqScores:
    t: np.ndarray       # fin de cada ventana (s)
    score: np.ndarray   # puntaje del detector


def poisson_ci(count: int, exposure: float, alpha: float = 0.05) -> tuple[float, float]:
    """Intervalo exacto (Garwood) para una tasa de Poisson count/exposure."""
    lo = stats.chi2.ppf(alpha / 2, 2 * count) / 2 if count > 0 else 0.0
    hi = stats.chi2.ppf(1 - alpha / 2, 2 * count + 2) / 2
    return lo / exposure, hi / exposure


def evaluate_events(scores: dict[str, SeqScores], events: dict[str, FallEvent],
                    threshold: float, k: int = 2, refractory: float = 10.0,
                    tol_after: float = TOL_AFTER) -> tuple[dict, pd.DataFrame]:
    logic = AlarmLogic(threshold, k, refractory)
    rows = []
    for seq, s in scores.items():
        ev = events[seq]
        alarms = logic.alarms(s.t, s.score)
        dt = float(np.median(np.diff(s.t))) if len(s.t) > 1 else 0.0
        if ev.is_fall:
            normal_time = max(0.0, (ev.onset or ev.impact) - s.t[0]) if len(s.t) else 0.0
            false_alarms = [a for a in alarms if a < (ev.onset or ev.impact)]
            hits = [a for a in alarms if (ev.onset or ev.impact) <= a <= ev.impact + tol_after]
            detected = bool(hits)
            latency = hits[0] - ev.impact if hits else np.nan
        else:
            normal_time = float(s.t[-1] - s.t[0] + dt) if len(s.t) else 0.0
            false_alarms = alarms
            detected, latency = False, np.nan
        rows.append({"seq": seq, "is_fall": ev.is_fall, "detected": detected, "latency": latency,
                     "false_alarms": len(false_alarms), "normal_seconds": normal_time,
                     "alarms": alarms, "max_score": float(np.nanmax(s.score)) if len(s.score) else np.nan})
    per_seq = pd.DataFrame(rows)
    falls = per_seq[per_seq.is_fall]
    hours = per_seq.normal_seconds.sum() / 3600
    fa = int(per_seq.false_alarms.sum())
    lat = falls.latency.dropna()
    lo, hi = poisson_ci(fa, hours) if hours > 0 else (np.nan, np.nan)
    summary = {
        "threshold": float(threshold),
        "n_falls": int(len(falls)),
        "detected": int(falls.detected.sum()),
        "recall": float(falls.detected.mean()) if len(falls) else np.nan,
        "false_alarms": fa,
        "normal_minutes": float(hours * 60),
        "fa_per_hour": fa / hours if hours > 0 else np.nan,
        "fa_per_hour_ci95": (float(lo), float(hi)),
        "adl_seqs_with_alarm": int((per_seq[~per_seq.is_fall].false_alarms > 0).sum()),
        "n_adl": int((~per_seq.is_fall).sum()),
        "latency_median": float(lat.median()) if len(lat) else np.nan,
        "latency_p90": float(lat.quantile(0.9)) if len(lat) else np.nan,
    }
    return summary, per_seq


def default_thresholds() -> np.ndarray:
    """Rejilla de umbrales; más fina cerca de 1 porque el gradient boosting
    produce probabilidades muy concentradas en los extremos."""
    return np.round(np.unique(np.concatenate([np.linspace(0.05, 0.95, 37),
                                              [0.96, 0.97, 0.98, 0.99, 0.995]])), 4)


def threshold_curve(scores: dict[str, SeqScores], events: dict[str, FallEvent],
                    thresholds: np.ndarray | None = None, **kw) -> pd.DataFrame:
    if thresholds is None:
        thresholds = default_thresholds()
    rows = []
    for th in thresholds:
        summ, _ = evaluate_events(scores, events, th, **kw)
        rows.append({k: v for k, v in summ.items() if k != "fa_per_hour_ci95"})
    return pd.DataFrame(rows)


def select_threshold(curve: pd.DataFrame, min_recall: float = 0.9) -> float:
    """Política de umbral: el umbral MÁS ALTO (menos falsas alarmas) que aún
    logra `min_recall`. Si ninguno lo logra, el de mayor recall y, entre
    empates, el más alto. Codifica "perder una caída es peor que una falsa
    alarma, pero no queremos más falsas alarmas de las necesarias"."""
    ok = curve[curve.recall >= min_recall]
    if len(ok):
        return float(ok.threshold.max())
    best = curve.recall.max()
    return float(curve[curve.recall == best].threshold.max())
