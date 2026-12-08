"""Exporta el modelo entrenado a ml/export/model.json (contracts/model.schema.json)
y genera ml/export/model_cases.json: entradas y probabilidades esperadas para que
web/ y desktop/ verifiquen que infieren igual que Python.

Uso:
    python ml/scripts/train.py && python ml/scripts/export.py
"""
from __future__ import annotations

import argparse
import json
import pickle
import sys
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML))

import numpy as np  # noqa: E402

from gesturelab.classifiers import ModelClassifier, forward, softmax  # noqa: E402
from gesturelab.dataset import aspect_array, landmarks_array, load_dataset  # noqa: E402
from gesturelab.labels import LABELS  # noqa: E402
from gesturelab.modeling import export_dict, validate_model_dict  # noqa: E402
from gesturelab.normalize import normalize  # noqa: E402

ARTIFACTS = ML / "artifacts"
EXPORT = ML / "export"


def build_cases(model: dict, report: dict, seed: int, per_label: int = 2) -> dict:
    """Casos dorados: landmarks crudos -> vector normalizado -> probabilidades -> etiqueta final."""
    ds = load_dataset(report["data_source"], seed=report["seed"])
    df = ds.frame
    rng = np.random.default_rng(seed)
    idx = []
    for lab in LABELS:
        for hand in ("Right", "Left"):
            cand = np.flatnonzero((df["label"].to_numpy() == lab) & (df["hand"].to_numpy() == hand))
            if len(cand):
                idx += rng.choice(cand, size=min(per_label // 2 or 1, len(cand)), replace=False).tolist()
    lms = landmarks_array(df.iloc[idx])
    aspects = aspect_array(df.iloc[idx])
    clf = ModelClassifier(model)
    cases = []
    for i, lm, aspect in zip(idx, lms, aspects):
        hand = df["hand"].iat[i]
        x = normalize(lm, hand, aspect)
        proba = forward(model, x[None])[0]
        pred = clf.predict(lm, hand, aspect)
        cases.append({
            "handedness": hand,
            "aspect": float(aspect),
            "landmarks": lm.tolist(),
            "features": x.tolist(),
            "probabilities": proba.tolist(),
            "label": pred.label,
            "confidence": pred.confidence,
            "true_label": df["label"].iat[i],
        })
    deg = [[0.5, 0.5, 0.0]] * 21
    x = normalize(deg, "Right")
    proba = forward(model, x[None])[0]
    pred = clf.predict(deg, "Right")
    cases.append({"handedness": "Right", "aspect": 1.0, "landmarks": deg, "features": x.tolist(), "probabilities": proba.tolist(),
                  "label": pred.label, "confidence": pred.confidence, "true_label": None})
    return {
        "description": "Casos dorados de inferencia de ml/export/model.json. Para cada caso: normalize(landmarks, "
                       "handedness, aspect) debe dar 'features' y la inferencia debe dar 'probabilities' (orden de "
                       "model.labels); 'label' aplica el umbral metadata.confidence_threshold (debajo -> none).",
        "tolerance": 1e-6,
        "model_labels": model["labels"],
        "confidence_threshold": model["metadata"].get("confidence_threshold"),
        "cases": cases,
    }


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--artifacts", type=Path, default=ARTIFACTS)
    p.add_argument("--out", type=Path, default=EXPORT)
    p.add_argument("--seed", type=int, default=0)
    a = p.parse_args(argv)

    with open(a.artifacts / "model.pkl", "rb") as f:
        pipe = pickle.load(f)
    report = json.loads((a.artifacts / "train_report.json").read_text(encoding="utf-8"))
    extra = {
        "data_source": report["data_source"],
        "n_participants": report["n_participants"],
        "n_sessions": report["n_sessions"],
        "seed": report["seed"],
        "normalization": "contracts/normalize.py",
        "sklearn_version": report["sklearn_version"],
    }
    if report.get("synthetic_notice"):
        extra["warning"] = report["synthetic_notice"]
    model = export_dict(pipe, n_samples=report["n_samples"], temperature=report["temperature"],
                        threshold=report["confidence_threshold"], metrics=report["metrics"], extra_metadata=extra)
    validate_model_dict(model)

    # Comprobación: la inferencia NumPy reproduce a scikit-learn (con la misma temperatura).
    ds = load_dataset(report["data_source"], seed=report["seed"])
    X = ds.X[:: max(1, len(ds.y) // 2000)]
    # model.json guarda logits / T; al multiplicar por T se recuperan los logits sin calibrar de scikit-learn.
    proba_np = softmax(forward(model, X, logits=True) * report["temperature"])
    err = np.abs(proba_np - pipe.predict_proba(X)).max()
    if err > 1e-9:
        raise SystemExit(f"la inferencia NumPy difiere de scikit-learn: {err:.2e}")

    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / "model.json").write_text(json.dumps(model, separators=(",", ":")), encoding="utf-8")
    cases = build_cases(model, report, a.seed)
    (a.out / "model_cases.json").write_text(json.dumps(cases, indent=1), encoding="utf-8")
    size = (a.out / "model.json").stat().st_size / 1024
    print(f"model.json válido contra el esquema ({size:.0f} KB); NumPy = scikit-learn (error máx. {err:.1e})")
    print(f"model_cases.json: {len(cases['cases'])} casos")
    if report.get("synthetic_notice"):
        print(f"AVISO: {report['synthetic_notice']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
