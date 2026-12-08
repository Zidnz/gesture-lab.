"""Interfaz Classifier y sus dos implementaciones (solo NumPy, sin scikit-learn).

- RuleClassifier: reglas geométricas sobre el vector normalizado. Funciona sin entrenar.
- ModelClassifier: carga ml/export/model.json (escalador + MLP) e infiere con NumPy.

La misma interfaz existe en web/ (TypeScript): recibe landmarks + lateralidad y
devuelve {label, confidence} con una etiqueta de contracts/gestures.json. ``aspect`` es
ancho / alto del cuadro que procesó MediaPipe (contrato de normalización v2).
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol, Sequence

import numpy as np

from .labels import LABELS, ML_DIR, NONE
from .normalize import normalize, normalize_batch

DEFAULT_MODEL_PATH = ML_DIR / "export" / "model.json"


@dataclass(frozen=True)
class Prediction:
    label: str
    confidence: float


class Classifier(Protocol):
    def predict(self, landmarks: Sequence[Sequence[float]], handedness: str, aspect: float = 1.0) -> Prediction: ...


# ---------------------------------------------------------------------------
# Reglas geométricas
# ---------------------------------------------------------------------------
TIPS = {"thumb": 4, "index": 8, "middle": 12, "ring": 16, "pinky": 20}
PIPS = {"index": 6, "middle": 10, "ring": 14, "pinky": 18}
FINGERS4 = ["index", "middle", "ring", "pinky"]


@dataclass
class RuleThresholds:
    extended_ratio: float = 1.15  # |punta - muñeca| / |PIP - muñeca| para considerar el dedo extendido
    curled_ratio: float = 0.95  # por debajo, el dedo está flexionado
    pinch_dist: float = 0.28  # distancia punta pulgar - punta índice (en unidades de palma)
    thumb_up_dist: float = 1.0  # en puño, punta del pulgar lejos del nudillo del anular: pulgar arriba


def rule_geometry(x: np.ndarray) -> dict[str, np.ndarray]:
    """Medidas geométricas interpretables a partir de vectores normalizados (N, 63)."""
    p = np.asarray(x, dtype=np.float64).reshape(-1, 21, 3)
    d = lambda a, b: np.linalg.norm(p[:, a] - p[:, b], axis=1)  # noqa: E731
    out = {f"ratio_{f}": np.linalg.norm(p[:, TIPS[f]], axis=1) / np.maximum(np.linalg.norm(p[:, PIPS[f]], axis=1), 1e-9)
           for f in FINGERS4}
    out["pinch"] = d(4, 8)
    out["thumb_index_mcp"] = d(4, 5)
    out["thumb_ring_mcp"] = d(4, 13)
    out["thumb_pinky_mcp"] = d(4, 17)
    return out


class RuleClassifier:
    """Baseline sin entrenamiento: reglas legibles sobre extensión de dedos y posición del pulgar."""

    def __init__(self, thresholds: RuleThresholds | None = None):
        self.t = thresholds or RuleThresholds()

    def predict(self, landmarks, handedness: str, aspect: float = 1.0) -> Prediction:
        lab, conf = self.predict_features(normalize(landmarks, handedness, aspect)[None])
        return Prediction(str(lab[0]), float(conf[0]))

    def predict_features(self, x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        t = self.t
        g = rule_geometry(x)
        ratios = np.column_stack([g[f"ratio_{f}"] for f in FINGERS4])
        ext = ratios > t.extended_ratio
        curl = ratios < t.curled_ratio
        n = len(ratios)
        labels = np.full(n, NONE, dtype=object)
        # Margen de la decisión más débil, convertido a una "confianza" heurística en (0.5, 1).
        margin = np.minimum(np.abs(ratios - t.extended_ratio), np.abs(ratios - t.curled_ratio)).min(axis=1)

        thumb_tucked = g["thumb_ring_mcp"] < g["thumb_index_mcp"]
        all_ext, all_curl = ext.all(axis=1), curl.all(axis=1)

        pinch = (g["pinch"] < t.pinch_dist) & ~curl[:, 0]
        labels[pinch] = "pinch"
        rest = ~pinch
        labels[rest & all_ext & thumb_tucked] = "palm_thumb_tucked"
        labels[rest & all_ext & ~thumb_tucked] = "open_palm"
        labels[rest & all_curl & (g["thumb_ring_mcp"] > t.thumb_up_dist)] = "thumbs_up"
        fist_like = rest & all_curl & (g["thumb_ring_mcp"] <= t.thumb_up_dist)
        labels[fist_like & thumb_tucked] = "fist_over_thumb"
        labels[fist_like & ~thumb_tucked] = "fist"
        labels[rest & ext[:, 0] & curl[:, 1] & curl[:, 2] & curl[:, 3]] = "point"
        labels[rest & ext[:, 0] & ext[:, 1] & curl[:, 2] & curl[:, 3]] = "peace"
        labels[~np.any(np.asarray(x).reshape(n, -1), axis=1)] = NONE  # vector degenerado (mano sin escala)
        conf = np.where(labels == NONE, 0.5, 0.5 + 0.5 * np.tanh(4 * margin))
        return labels, conf


# ---------------------------------------------------------------------------
# Modelo exportado (model.json)
# ---------------------------------------------------------------------------
_ACT = {
    "relu": lambda z: np.maximum(z, 0.0),
    "tanh": np.tanh,
    "identity": lambda z: z,
}


def softmax(z: np.ndarray) -> np.ndarray:
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


def forward(model: dict, x: np.ndarray, logits: bool = False) -> np.ndarray:
    """Inferencia de model.json: escalador estándar y capas densas. x: (N, 63) normalizado."""
    h = (np.asarray(x, dtype=np.float64) - np.asarray(model["scaler"]["mean"])) / np.asarray(model["scaler"]["scale"])
    layers = model["layers"]
    for i, layer in enumerate(layers):
        h = h @ np.asarray(layer["W"], dtype=np.float64) + np.asarray(layer["b"], dtype=np.float64)
        act = layer["activation"]
        last = i == len(layers) - 1
        if last and logits:
            return h
        h = softmax(h) if act == "softmax" else _ACT[act](h)
    return h


class ModelClassifier:
    """Clasificador entrenado, exportado a model.json. Rechaza a "none" si la confianza no supera el umbral."""

    def __init__(self, model: dict | str | Path = DEFAULT_MODEL_PATH, threshold: float | None = None):
        if not isinstance(model, dict):
            model = json.loads(Path(model).read_text(encoding="utf-8"))
        if model.get("format") != "gesture-lab-mlp":
            raise ValueError("formato de modelo desconocido")
        self.model = model
        self.labels = list(model["labels"])
        unknown = set(self.labels) - set(LABELS)
        if unknown:
            raise ValueError(f"el modelo tiene etiquetas fuera del contrato: {sorted(unknown)}")
        meta_t = model.get("metadata", {}).get("confidence_threshold")
        self.threshold = float(threshold if threshold is not None else (meta_t if meta_t is not None else 0.0))

    def predict_proba_features(self, x: np.ndarray) -> np.ndarray:
        return forward(self.model, np.atleast_2d(x))

    def predict_proba(self, landmarks: np.ndarray, is_left: np.ndarray, aspect=1.0) -> np.ndarray:
        return self.predict_proba_features(normalize_batch(landmarks, is_left, aspect))

    def decide(self, proba: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        idx = proba.argmax(axis=1)
        conf = proba[np.arange(len(proba)), idx]
        labels = np.array(self.labels, dtype=object)[idx]
        labels[conf < self.threshold] = NONE
        return labels, conf

    def predict_features(self, x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        return self.decide(self.predict_proba_features(x))

    def predict(self, landmarks, handedness: str, aspect: float = 1.0) -> Prediction:
        lab, conf = self.predict_features(normalize(landmarks, handedness, aspect)[None])
        return Prediction(str(lab[0]), float(conf[0]))
