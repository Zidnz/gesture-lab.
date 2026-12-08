"""Convención de entrada a MediaPipe: cuadro sin espejar (igual que web/).

Con manos reales de imágenes públicas (fixtures/public_hands.json, landmarks extraídos con
MediaPipe) se comprueba:
1. Espejar la imagen intercambia la lateralidad reportada (la teoría se cumple en eso).
2. Pero el vector normalizado NO sale igual: la diferencia entre convenciones es mucho
   mayor que el ruido de MediaPipe al desplazar la imagen 6 px. Por eso captura, desktop y
   web deben usar la misma convención; se eligió la de web/ (sin espejar).
"""
import json
from pathlib import Path

import numpy as np
import pytest

from gesturelab.normalize import normalize

CASES = json.loads((Path(__file__).parent / "fixtures" / "public_hands.json").read_text())["cases"]


def _vec(lm, hand, aspect):
    return normalize(lm, hand, aspect)


@pytest.mark.parametrize("c", CASES, ids=lambda c: f"{c['image']}-{c['hand_index']}")
def test_mirroring_swaps_handedness(c):
    assert {c["handedness"], c["mirrored"]["handedness"]} == {"Left", "Right"}


def test_conventions_are_not_interchangeable():
    ratios, labeled = [], []
    for c in CASES:
        base = _vec(c["landmarks"], c["handedness"], c["aspect"])
        mirrored = _vec(c["mirrored"]["landmarks"], c["mirrored"]["handedness"], c["aspect"])
        shifted = _vec(c["shifted"]["landmarks"], c["shifted"]["handedness"], c["shifted"]["aspect"])
        ratios.append(np.linalg.norm(mirrored - base) / max(np.linalg.norm(shifted - base), 1e-9))
        labeled.append(c["label"] is not None)
    ratios, labeled = np.array(ratios), np.array(labeled)
    # En las 4 imágenes de una sola mano bien encuadrada, espejar cambia el vector bastante más que
    # el ruido de desplazar 6 px; en la mediana de todas, varias veces más. (Una mano de woman_hands
    # está cortada en el borde y es inestable incluso al desplazarla, por eso no entra en el mínimo.)
    assert ratios[labeled].min() > 2.0
    assert np.median(ratios) > 3.0


def test_detector_default_is_web_convention():
    import inspect

    from gesturelab.mp import HandDetector

    assert inspect.signature(HandDetector.__init__).parameters["mirror"].default is False
