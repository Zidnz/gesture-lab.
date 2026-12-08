"""Genera ml/tests/fixtures/public_hands.json a partir de imágenes públicas de prueba de MediaPipe.

Guarda SOLO landmarks (no imágenes) en tres variantes por mano:
- ``landmarks``: convención de gesture-lab y de web/ (cuadro sin espejar, lateralidad tal cual);
- ``mirrored``: la misma imagen espejada antes de detectar (convención descartada);
- ``shifted``: la imagen desplazada 6 px (mide el ruido propio de MediaPipe).

Las pruebas (tests/test_convention.py) comparan las variantes sin red ni MediaPipe.

Uso: python ml/scripts/public_hands_fixture.py
"""
from __future__ import annotations

import json
import sys
import tempfile
import urllib.request
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML))

import numpy as np  # noqa: E402

IMAGES = {
    "thumb_up": ("https://storage.googleapis.com/mediapipe-assets/thumb_up.jpg", "thumbs_up"),
    "victory": ("https://storage.googleapis.com/mediapipe-assets/victory.jpg", "peace"),
    "fist": ("https://storage.googleapis.com/mediapipe-assets/fist.jpg", "fist"),
    "pointing_up": ("https://storage.googleapis.com/mediapipe-assets/pointing_up.jpg", "point"),
    "woman_hands": ("https://storage.googleapis.com/mediapipe-tasks/hand_landmarker/woman_hands.jpg", None),
}
SHIFT_PX = 6
OUT = ML / "tests" / "fixtures" / "public_hands.json"


def main() -> int:
    import cv2

    from gesturelab.mp import HandDetector

    cases = []
    with tempfile.TemporaryDirectory() as tmp, \
            HandDetector(num_hands=2, video_mode=False) as web, \
            HandDetector(num_hands=2, mirror=True, video_mode=False) as mirrored:
        for name, (url, label) in IMAGES.items():
            path = Path(tmp) / f"{name}.jpg"
            urllib.request.urlretrieve(url, path)
            img = cv2.imread(str(path))
            h, w = img.shape[:2]
            shifted_img = cv2.copyMakeBorder(img, SHIFT_PX, 0, SHIFT_PX, 0, cv2.BORDER_REPLICATE)
            base, _ = web.detect(img)
            mir, _ = mirrored.detect(img)
            shf, _ = web.detect(shifted_img)
            for i, hand in enumerate(base):
                wrist = hand.landmarks[0, :2]
                m = min(mir, key=lambda o: np.abs([1 - o.landmarks[0, 0], o.landmarks[0, 1]] - wrist).sum())
                s = min(shf, key=lambda o: np.abs(o.landmarks[0, :2] - wrist).sum())
                cases.append({
                    "image": name, "hand_index": i, "label": label, "frame_w": w, "frame_h": h, "aspect": w / h,
                    "handedness": hand.handedness, "score": round(hand.score, 4),
                    "landmarks": hand.landmarks.round(6).tolist(),
                    "mirrored": {"handedness": m.handedness, "landmarks": m.landmarks.round(6).tolist()},
                    "shifted": {"handedness": s.handedness, "aspect": shifted_img.shape[1] / shifted_img.shape[0],
                                "landmarks": s.landmarks.round(6).tolist()},
                })
    OUT.write_text(json.dumps({
        "description": "Landmarks (no imágenes) extraídos con MediaPipe HandLandmarker de imágenes públicas de prueba "
                       "de MediaPipe (mediapipe-assets: thumb_up, victory, fist, pointing_up; mediapipe-tasks: "
                       "woman_hands). 'landmarks' usa la convención de web/ (cuadro sin espejar); 'mirrored', la "
                       f"imagen espejada antes de detectar; 'shifted', la imagen desplazada {SHIFT_PX} px. "
                       "Son 6 manos: una prueba de humo, no un dataset. Regenerar: python ml/scripts/public_hands_fixture.py",
        "cases": cases,
    }, indent=1), encoding="utf-8")
    print(f"{len(cases)} manos -> {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
