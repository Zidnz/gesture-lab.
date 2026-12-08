"""Implementación de referencia de la normalización de landmarks de mano.

Ver ARCHITECTURE.md, sección "Normalización". Cualquier otra implementación
(TypeScript en web/, Python en ml/ y desktop/) debe reproducir exactamente
estos resultados sobre contracts/fixtures/normalize_cases.json.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Sequence

N_LANDMARKS = 21
WRIST = 0
MIDDLE_MCP = 9
EPS = 1e-6


def normalize(landmarks: Sequence[Sequence[float]], handedness: str) -> list[float]:
    """Convierte 21 landmarks (x, y, z) en un vector de 63 floats invariante a posición, escala y mano."""
    if len(landmarks) != N_LANDMARKS:
        raise ValueError(f"se esperaban {N_LANDMARKS} landmarks, llegaron {len(landmarks)}")
    wx, wy, wz = landmarks[WRIST]
    pts = [[x - wx, y - wy, z - wz] for x, y, z in landmarks]
    if handedness == "Left":
        for p in pts:
            p[0] = -p[0]
    elif handedness != "Right":
        raise ValueError(f"lateralidad inválida: {handedness!r}")
    scale = math.sqrt(sum(c * c for c in pts[MIDDLE_MCP]))
    if scale < EPS:
        return [0.0] * (N_LANDMARKS * 3)
    return [c / scale for p in pts for c in p]


def _generate_fixtures(path: Path) -> None:
    import random

    rng = random.Random(42)
    cases = []
    for i in range(12):
        lm = [[rng.uniform(0.2, 0.8), rng.uniform(0.2, 0.8), rng.uniform(-0.1, 0.1)] for _ in range(N_LANDMARKS)]
        hand = "Left" if i % 2 else "Right"
        cases.append({"handedness": hand, "landmarks": lm, "expected": normalize(lm, hand)})
    degenerate = [[0.5, 0.5, 0.0] for _ in range(N_LANDMARKS)]
    cases.append({"handedness": "Right", "landmarks": degenerate, "expected": normalize(degenerate, "Right")})
    path.write_text(json.dumps({"tolerance": 1e-6, "cases": cases}, indent=1))


if __name__ == "__main__":
    out = Path(__file__).parent / "fixtures" / "normalize_cases.json"
    out.parent.mkdir(exist_ok=True)
    _generate_fixtures(out)
    print(f"fixtures escritos en {out}")
