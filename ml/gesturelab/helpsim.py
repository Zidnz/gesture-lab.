"""Secuencias simuladas para evaluar el detector de la señal de ayuda (notebook 03).

Tres tipos de flujo, todos generados con personas y sesiones nuevas (no vistas al entrenar):
- positivos: la señal completa, con duraciones y transiciones variables;
- casi-positivos: secuencias parecidas que NO son la señal (p. ej. palma -> puño con el pulgar por fuera);
- actividad normal: horas de uso con gestos comunes, para medir falsas alarmas por hora.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .labels import NONE
from .sequence import STEP1, STEP2
from .synthetic import Person, Session, simulate_stream

NORMAL_GESTURES = ["open_palm", "fist", "point", "pinch", "peace", "thumbs_up"]

NEAR_POSITIVES = {
    "palma -> puño (pulgar fuera)": lambda r: [("open_palm", r.uniform(400, 1500)), ("fist", r.uniform(400, 1500))],
    "pulgar doblado -> puño (pulgar fuera)": lambda r: [(STEP1, r.uniform(400, 1500)), ("fist", r.uniform(400, 1500))],
    "palma -> puño sobre pulgar": lambda r: [("open_palm", r.uniform(400, 1500)), (STEP2, r.uniform(400, 1500))],
    "solo paso 1 (y vuelve a abrir)": lambda r: [(STEP1, r.uniform(400, 1500)), ("open_palm", r.uniform(400, 1500))],
    "pasos con pausa > 2 s": lambda r: [(STEP1, r.uniform(400, 1000)), (NONE, r.uniform(2600, 4000)),
                                        (STEP2, r.uniform(400, 1000))],
}


@dataclass
class Episode:
    landmarks: np.ndarray
    times_ms: np.ndarray
    labels: np.ndarray
    aspect: float
    handedness: str
    kind: str
    window: tuple[float, float]  # ventana (ms) en la que una detección cuenta como acierto


def _wrap(script, rng):
    pre = [(NONE, rng.uniform(800, 2500))]
    post = [(NONE, rng.uniform(1500, 2500))]
    return pre + script + post


def _episode(script, kind, rng, person, session, fps):
    left = rng.random() < person.p_left
    st = simulate_stream(script, rng, person, session, fps=fps, is_left=left)
    # ventana: desde que empieza el primer segmento no-none hasta 1.5 s después del último
    idx = np.flatnonzero(st.labels != NONE)
    window = (float(st.times_ms[idx[0]]), float(st.times_ms[idx[-1]] + 1500)) if len(idx) else (0.0, 0.0)
    return Episode(st.landmarks, st.times_ms, st.labels, st.aspect, st.handedness, kind, window)


def positives(n: int, seed: int, fps: float = 30.0, fast_fraction: float = 0.2) -> list[Episode]:
    """Señales completas. Una fracción se hace rápido (pasos de 300-450 ms, justo sobre el mínimo)."""
    rng = np.random.default_rng(seed)
    out = []
    for i in range(n):
        person, session = Person.sample(f"H{i}", rng), Session.sample(f"H{i}-s", rng)
        fast = rng.random() < fast_fraction
        hold = (330, 450) if fast else (450, 1500)
        script = [(STEP1, rng.uniform(*hold)), (STEP2, rng.uniform(*hold))]
        out.append(_episode(_wrap(script, rng), "rápida" if fast else "normal", rng, person, session, fps))
    return out


def near_positives(n_per_kind: int, seed: int, fps: float = 30.0) -> list[Episode]:
    rng = np.random.default_rng(seed)
    out = []
    for kind, make in NEAR_POSITIVES.items():
        for i in range(n_per_kind):
            person, session = Person.sample(f"N{i}", rng), Session.sample(f"N{i}-s", rng)
            out.append(_episode(_wrap(make(rng), rng), kind, rng, person, session, fps))
    return out


def normal_activity(minutes: float, seed: int, fps: float = 30.0, chunk_minutes: float = 3.0,
                    p_none: float = 0.5) -> list[Episode]:
    """Uso normal: gestos comunes y 'none' con duraciones de 0.5 a 4 s. Bloques de ``chunk_minutes``
    por persona simulada (cada bloque, otra persona y otra sesión)."""
    rng = np.random.default_rng(seed)
    out = []
    n_chunks = int(np.ceil(minutes / chunk_minutes))
    for c in range(n_chunks):
        person, session = Person.sample(f"A{c}", rng), Session.sample(f"A{c}-s", rng)
        total, script = 0.0, []
        while total < chunk_minutes * 60_000:
            lab = NONE if rng.random() < p_none else str(rng.choice(NORMAL_GESTURES))
            dur = float(rng.uniform(500, 4000))
            script.append((lab, dur))
            total += dur + 275
        out.append(_episode(script, "normal", rng, person, session, fps))
    return out
