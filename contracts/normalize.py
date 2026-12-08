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


def normalize(landmarks: Sequence[Sequence[float]], handedness: str, aspect: float = 1.0) -> list[float]:
    """Convierte 21 landmarks (x, y, z) en un vector de 63 floats invariante a posición, escala, mano y relación de aspecto.

    aspect = ancho / alto del cuadro que vio MediaPipe. MediaPipe mide x en anchos e y en altos
    (y z aproximadamente en la escala de x), así que x y z se multiplican por aspect para llevar
    todo a unidades de alto antes de cualquier otra operación.
    """
    if len(landmarks) != N_LANDMARKS:
        raise ValueError(f"se esperaban {N_LANDMARKS} landmarks, llegaron {len(landmarks)}")
    if not aspect > 0:
        raise ValueError(f"aspect inválido: {aspect!r}")
    lm = [(x * aspect, y, z * aspect) for x, y, z in landmarks]
    wx, wy, wz = lm[WRIST]
    pts = [[x - wx, y - wy, z - wz] for x, y, z in lm]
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
        aspect = [1.0, 16 / 9, 4 / 3][i % 3]
        cases.append({"handedness": hand, "aspect": aspect, "landmarks": lm, "expected": normalize(lm, hand, aspect)})
    degenerate = [[0.5, 0.5, 0.0] for _ in range(N_LANDMARKS)]
    cases.append({"handedness": "Right", "aspect": 16 / 9, "landmarks": degenerate, "expected": normalize(degenerate, "Right", 16 / 9)})
    path.write_text(json.dumps({"tolerance": 1e-6, "cases": cases}, indent=1))


if __name__ == "__main__":
    out = Path(__file__).parent / "fixtures" / "normalize_cases.json"
    out.parent.mkdir(exist_ok=True)
    _generate_fixtures(out)
    print(f"fixtures escritos en {out}")
