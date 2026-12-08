"""Modelado: candidatos, validación agrupada, métricas, calibración, umbral y exportación.

Requiere scikit-learn (solo para entrenar; la inferencia de model.json es NumPy puro).
"""
from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, ClassifierMixin
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.model_selection import StratifiedGroupKFold, StratifiedKFold
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.preprocessing import StandardScaler

from .classifiers import RuleClassifier, forward, softmax
from .labels import CONTRACTS_DIR, LABELS, NONE

MODEL_NAMES = ["reglas", "logistica", "random_forest", "mlp"]
MLP_HIDDEN = (64, 32)


class RulesEstimator(BaseEstimator, ClassifierMixin):
    """Adapta RuleClassifier a la API de scikit-learn (fit no aprende nada)."""

    def fit(self, X, y):
        self.classes_ = np.array(sorted(LABELS))
        return self

    def predict(self, X):
        return RuleClassifier().predict_features(X)[0].astype(str)

    def predict_proba(self, X):
        lab, conf = RuleClassifier().predict_features(X)
        k = len(self.classes_)
        P = np.tile(((1 - conf) / (k - 1))[:, None], (1, k))
        P[np.arange(len(X)), np.searchsorted(self.classes_, lab.astype(str))] = conf
        return P


def make_model(name: str, seed: int = 0):
    if name == "reglas":
        return RulesEstimator()
    if name == "logistica":
        return make_pipeline(StandardScaler(), LogisticRegression(C=1.0, max_iter=3000))
    if name == "random_forest":
        return RandomForestClassifier(n_estimators=200, min_samples_leaf=2, n_jobs=-1, random_state=seed)
    if name == "mlp":
        return make_pipeline(
            StandardScaler(),
            MLPClassifier(hidden_layer_sizes=MLP_HIDDEN, alpha=1e-3, learning_rate_init=1e-3, batch_size=128,
                          max_iter=200, early_stopping=True, validation_fraction=0.1, n_iter_no_change=10,
                          random_state=seed),
        )
    raise KeyError(name)


def make_cv(scheme: str, n_splits: int = 5, seed: int = 0):
    """'aleatorio': por cuadro (con fuga). 'sesion' / 'participante': agrupado."""
    if scheme == "aleatorio":
        return StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=seed)
    if scheme in ("sesion", "participante"):
        return StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=seed)
    raise KeyError(scheme)


@dataclass
class OOF:
    """Predicciones fuera de pliegue (cada cuadro lo predice un modelo que no lo vio)."""

    model: str
    scheme: str
    proba: np.ndarray  # (N, K) en el orden de LABELS
    fold: np.ndarray
    fit_seconds: list = field(default_factory=list)
    logits: np.ndarray | None = None  # solo MLP

    @property
    def pred(self) -> np.ndarray:
        return np.array(LABELS)[self.proba.argmax(axis=1)]


def _reorder(proba: np.ndarray, classes) -> np.ndarray:
    out = np.zeros((len(proba), len(LABELS)))
    for j, c in enumerate(classes):
        out[:, LABELS.index(c)] = proba[:, j]
    return out


def cross_validate(name: str, X, y, groups, scheme: str, n_splits: int = 5, seed: int = 0) -> OOF:
    cv = make_cv(scheme, n_splits, seed)
    proba = np.zeros((len(y), len(LABELS)))
    logits = np.zeros((len(y), len(LABELS))) if name == "mlp" else None
    fold = np.full(len(y), -1)
    times = []
    split = cv.split(X, y, groups if scheme != "aleatorio" else None)
    for k, (tr, te) in enumerate(split):
        m = make_model(name, seed)
        t0 = time.perf_counter()
        m.fit(X[tr], y[tr])
        times.append(time.perf_counter() - t0)
        proba[te] = _reorder(m.predict_proba(X[te]), m.classes_)
        fold[te] = k
        if logits is not None:
            exp = export_dict(m, n_samples=len(tr))
            logits[te] = _reorder(forward(exp, X[te], logits=True), m.classes_)
    return OOF(name, scheme, proba, fold, times, logits)


# ---------------------------------------------------------------------------
# Métricas
# ---------------------------------------------------------------------------
def fold_scores(y, pred, fold) -> np.ndarray:
    return np.array([f1_score(y[fold == k], pred[fold == k], average="macro") for k in np.unique(fold)])


def expected_calibration_error(proba: np.ndarray, y: np.ndarray, n_bins: int = 15) -> float:
    conf = proba.max(axis=1)
    correct = np.array(LABELS)[proba.argmax(axis=1)] == y
    bins = np.linspace(0, 1, n_bins + 1)
    idx = np.clip(np.digitize(conf, bins) - 1, 0, n_bins - 1)
    ece = 0.0
    for b in range(n_bins):
        m = idx == b
        if m.any():
            ece += m.mean() * abs(correct[m].mean() - conf[m].mean())
    return float(ece)


def reliability(proba: np.ndarray, y: np.ndarray, n_bins: int = 10) -> pd.DataFrame:
    conf = proba.max(axis=1)
    correct = np.array(LABELS)[proba.argmax(axis=1)] == y
    bins = np.linspace(0, 1, n_bins + 1)
    idx = np.clip(np.digitize(conf, bins) - 1, 0, n_bins - 1)
    rows = [(bins[b], bins[b + 1], conf[idx == b].mean(), correct[idx == b].mean(), (idx == b).sum())
            for b in range(n_bins) if (idx == b).any()]
    return pd.DataFrame(rows, columns=["desde", "hasta", "confianza_media", "exactitud", "n"])


def fit_temperature(logits: np.ndarray, y: np.ndarray) -> float:
    """Escalamiento de temperatura: un solo parámetro T que minimiza la log-verosimilitud negativa."""
    from scipy.optimize import minimize_scalar

    yi = np.array([LABELS.index(v) for v in y])

    def nll(log_t):
        p = softmax(logits / np.exp(log_t))
        return -np.log(np.clip(p[np.arange(len(yi)), yi], 1e-12, None)).mean()

    res = minimize_scalar(nll, bounds=(np.log(0.05), np.log(20.0)), method="bounded")
    return float(np.exp(res.x))


def threshold_curve(proba: np.ndarray, y: np.ndarray, thresholds=None) -> pd.DataFrame:
    """Para cada umbral t: si la confianza máxima < t, la salida se vuelve "none".

    - precision_acciones: de las salidas distintas de "none", fracción correcta (acciones correctas).
    - cobertura: de los cuadros con gesto real, fracción reconocida con su etiqueta correcta.
    - falsas_en_none: de los cuadros "none" reales, fracción que dispara un gesto (acción accidental).
    """
    thresholds = np.round(np.arange(0.30, 1.0, 0.01), 2) if thresholds is None else thresholds
    labels = np.array(LABELS)
    conf = proba.max(axis=1)
    pred = labels[proba.argmax(axis=1)]
    is_gesture = y != NONE
    rows = []
    for t in thresholds:
        out = np.where(conf >= t, pred, NONE)
        act = out != NONE
        prec = (out[act] == y[act]).mean() if act.any() else np.nan
        cov = (out[is_gesture] == y[is_gesture]).mean()
        fp_none = act[~is_gesture].mean() if (~is_gesture).any() else np.nan
        rows.append((t, prec, cov, fp_none, f1_score(y, out, average="macro")))
    return pd.DataFrame(rows, columns=["umbral", "precision_acciones", "cobertura", "falsas_en_none", "macro_f1"])


def choose_threshold(curve: pd.DataFrame, min_precision: float = 0.98) -> tuple[float, str]:
    """Máxima cobertura sujeta a precisión de acciones >= min_precision.

    Si ningún umbral alcanza la precisión pedida, se elige el umbral más conservador
    (máxima precisión): para controlar la computadora, una acción accidental cuesta más
    que tener que sostener el gesto.
    """
    ok = curve[curve["precision_acciones"] >= min_precision]
    if len(ok):
        row = ok.loc[ok["cobertura"].idxmax()]
        return float(row["umbral"]), f"máxima cobertura con precisión de acciones >= {min_precision:.2f}"
    row = curve.loc[curve["precision_acciones"].idxmax()]
    return float(row["umbral"]), f"no se alcanza precisión {min_precision:.2f}; se usa el umbral de máxima precisión"


# ---------------------------------------------------------------------------
# Exportación a model.json
# ---------------------------------------------------------------------------
def export_dict(pipeline: Pipeline, n_samples: int, temperature: float = 1.0, threshold: float | None = None,
                metrics: dict | None = None, extra_metadata: dict | None = None) -> dict:
    scaler, mlp = pipeline[0], pipeline[-1]
    if not isinstance(scaler, StandardScaler) or not isinstance(mlp, MLPClassifier):
        raise TypeError("se esperaba Pipeline(StandardScaler, MLPClassifier)")
    if mlp.out_activation_ != "softmax":
        raise ValueError("la exportación asume salida softmax (clasificación multiclase)")
    layers = []
    n_layers = len(mlp.coefs_)
    for i, (W, b) in enumerate(zip(mlp.coefs_, mlp.intercepts_)):
        last = i == n_layers - 1
        if last:
            W, b = W / temperature, b / temperature
        layers.append({"W": W.tolist(), "b": b.tolist(), "activation": "softmax" if last else mlp.activation})
    meta = {
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "n_samples": int(n_samples),
        "metrics": metrics or {},
        "temperature": float(temperature),
    }
    if threshold is not None:
        meta["confidence_threshold"] = float(threshold)
    meta.update(extra_metadata or {})
    return {
        "format": "gesture-lab-mlp",
        "version": 1,
        "input_dim": 63,
        "labels": [str(c) for c in mlp.classes_],
        "scaler": {"mean": scaler.mean_.tolist(), "scale": scaler.scale_.tolist()},
        "layers": layers,
        "metadata": meta,
    }


def validate_model_dict(model: dict) -> None:
    import jsonschema

    schema = json.loads((CONTRACTS_DIR / "model.schema.json").read_text(encoding="utf-8"))
    jsonschema.validate(model, schema)
    dims = [model["input_dim"]] + [len(layer["b"]) for layer in model["layers"]]
    for i, layer in enumerate(model["layers"]):
        W = np.asarray(layer["W"])
        if W.shape != (dims[i], dims[i + 1]):
            raise ValueError(f"capa {i}: W tiene forma {W.shape}, se esperaba {(dims[i], dims[i + 1])}")
    if dims[-1] != len(model["labels"]):
        raise ValueError("la última capa no coincide con el número de etiquetas")
    if model["layers"][-1]["activation"] != "softmax":
        raise ValueError("la última capa debe ser softmax")


def operating_point(proba: np.ndarray, y: np.ndarray, threshold: float) -> dict:
    """Tasas por cuadro en un umbral, separadas por si el cuadro es gesto o "none".

    c: gestos reconocidos con la etiqueta correcta; w: gestos convertidos en OTRO gesto;
    f: cuadros "none" que disparan un gesto. Con ellas se puede recalcular la precisión de
    acciones para cualquier prevalencia de "none" (ver precision_at_prevalence).
    """
    labels = np.array(LABELS)
    out = np.where(proba.max(axis=1) >= threshold, labels[proba.argmax(axis=1)], NONE)
    g = y != NONE
    act = out != NONE
    return {
        "c": float((out[g] == y[g]).mean()),
        "w": float((act[g] & (out[g] != y[g])).mean()),
        "f": float(act[~g].mean()),
        "prevalencia_none": float((~g).mean()),
    }


def precision_at_prevalence(op: dict, prevalence_none: float) -> float:
    """Precisión de acciones esperada si la fracción de cuadros "none" fuera ``prevalence_none``."""
    pg = 1.0 - prevalence_none
    tp = pg * op["c"]
    return float(tp / (tp + pg * op["w"] + prevalence_none * op["f"]))


def cross_fitted_temperature(logits: np.ndarray, y: np.ndarray, fold: np.ndarray) -> tuple[np.ndarray, list]:
    """Probabilidades calibradas donde la T de cada pliegue se ajusta con los OTROS pliegues."""
    proba = np.zeros_like(logits)
    temps = []
    for k in np.unique(fold):
        tr, te = fold != k, fold == k
        T = fit_temperature(logits[tr], y[tr])
        temps.append(T)
        proba[te] = softmax(logits[te] / T)
    return proba, temps
