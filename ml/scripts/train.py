"""Entrenamiento reproducible del clasificador (escalador + MLP).

Pasos:
1. Carga el dataset (reales de ml/data/raw/ si existen; si no, sintéticos).
2. Validación cruzada agrupada por participante (StratifiedGroupKFold): predicciones fuera de pliegue.
3. Calibración por escalamiento de temperatura sobre esas predicciones.
4. Umbral de confianza: máxima cobertura con precisión de acciones >= --min-precision.
5. Entrena el modelo final con todos los datos y guarda ml/artifacts/ (ignorado por Git).

Uso:
    python ml/scripts/train.py                 # auto: reales si hay, si no sintéticos
    python ml/scripts/train.py --source raw    # exige datos reales
Después: python ml/scripts/export.py
"""
from __future__ import annotations

import argparse
import json
import pickle
import sys
import time
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML))

import numpy as np  # noqa: E402
import sklearn  # noqa: E402
from sklearn.metrics import f1_score  # noqa: E402

from gesturelab.dataset import SYNTHETIC_NOTICE, load_dataset  # noqa: E402
from gesturelab.labels import LABELS  # noqa: E402
from gesturelab.modeling import (  # noqa: E402
    MLP_HIDDEN, choose_threshold, cross_fitted_temperature, cross_validate, expected_calibration_error,
    fit_temperature, fold_scores, make_model, operating_point, precision_at_prevalence, threshold_curve,
)
from gesturelab.classifiers import softmax  # noqa: E402

ARTIFACTS = ML / "artifacts"


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--source", choices=["auto", "raw", "synthetic"], default="auto")
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--splits", type=int, default=5)
    p.add_argument("--group", choices=["participant", "session"], default="participant")
    p.add_argument("--min-precision", type=float, default=0.98)
    p.add_argument("--out", type=Path, default=ARTIFACTS)
    a = p.parse_args(argv)

    np.random.seed(a.seed)
    ds = load_dataset(a.source, seed=a.seed)
    X, y, groups = ds.X, ds.y, ds.groups(a.group)
    n_groups = len(np.unique(groups))
    print(f"Datos: {ds.source} | {len(y)} cuadros | {n_groups} grupos ({a.group})")
    if ds.is_synthetic:
        print(f"AVISO: {SYNTHETIC_NOTICE}")
    splits = min(a.splits, n_groups)
    if splits < 2:
        print("Se necesitan al menos 2 participantes para validar sin fuga.", file=sys.stderr)
        return 1

    t0 = time.perf_counter()
    oof = cross_validate("mlp", X, y, groups, "participante", n_splits=splits, seed=a.seed)
    raw_pred = oof.pred
    per_fold = fold_scores(y, raw_pred, oof.fold)
    T = fit_temperature(oof.logits, y)
    proba_cal = softmax(oof.logits / T)
    curve = threshold_curve(proba_cal, y)
    thr, why = choose_threshold(curve, a.min_precision)
    at = curve.loc[(curve["umbral"] - thr).abs().idxmin()]
    proba_cf, _ = cross_fitted_temperature(oof.logits, y, oof.fold)
    ece_cf = expected_calibration_error(proba_cf, y)
    op = operating_point(proba_cal, y, thr)
    fold_prec = []
    for k in np.unique(oof.fold):
        m = oof.fold == k
        c = threshold_curve(proba_cal[m], y[m], thresholds=[thr])
        fold_prec.append(float(c["precision_acciones"].iloc[0]))
    prev = {f"{p:.3f}" if p == op["prevalencia_none"] else f"{p:.2f}": round(precision_at_prevalence(op, p), 4)
            for p in (op["prevalencia_none"], 0.5, 0.8)}
    print(f"Validación ({splits} pliegues por {a.group}): macro-F1 {per_fold.mean():.3f} +/- {per_fold.std():.3f}"
          f" ({time.perf_counter() - t0:.0f} s)")
    print(f"Temperatura: {T:.3f} | ECE {expected_calibration_error(oof.proba, y):.4f} -> "
          f"{expected_calibration_error(proba_cal, y):.4f} (misma T y datos; con ajuste cruzado: {ece_cf:.4f})")
    print(f"Umbral: {thr:.2f} ({why}); precisión de acciones {at['precision_acciones']:.4f}, "
          f"cobertura {at['cobertura']:.4f}, falsas en none {at['falsas_en_none']:.4f}")
    print(f"  Por cuadro, antes del suavizado. Precisión por pliegue: {min(fold_prec):.3f} a {max(fold_prec):.3f}")
    print(f"  Precisión esperada según la prevalencia de none: {prev}")

    model = make_model("mlp", a.seed)
    model.fit(X, y)
    metrics = {
        "cv_scheme": f"StratifiedGroupKFold({splits}) por {a.group}",
        "cv_macro_f1_mean": round(float(per_fold.mean()), 4),
        "cv_macro_f1_std": round(float(per_fold.std()), 4),
        "cv_f1_per_class": {lab: round(float(v), 4) for lab, v in
                            zip(LABELS, f1_score(y, raw_pred, labels=LABELS, average=None))},
        "ece_before": round(expected_calibration_error(oof.proba, y), 4),
        "ece_after": round(expected_calibration_error(proba_cal, y), 4),
        "ece_after_note": "ece_after usa la misma T y los mismos datos con que se ajustó; ece_after_crossfit no",
        "ece_after_crossfit": round(ece_cf, 4),
        "at_threshold_note": "tasas por cuadro, antes del suavizado temporal, con la prevalencia de none del dataset",
        "precision_acciones_por_pliegue": [round(v, 4) for v in fold_prec],
        "precision_acciones_si_prevalencia_none": prev,
        "threshold_rule": why,
        "at_threshold": {k: round(float(at[k]), 4) for k in ("precision_acciones", "cobertura", "falsas_en_none",
                                                             "macro_f1")},
    }
    report = {
        "data_source": ds.source,
        "synthetic_notice": SYNTHETIC_NOTICE if ds.is_synthetic else None,
        "seed": a.seed,
        "n_samples": int(len(y)),
        "n_participants": int(ds.frame["participant"].nunique()),
        "n_sessions": int(ds.frame["session"].nunique()),
        "architecture": {"hidden": list(MLP_HIDDEN), "activation": "relu", "output": "softmax"},
        "temperature": T,
        "confidence_threshold": thr,
        "metrics": metrics,
        "sklearn_version": sklearn.__version__,
        "n_iter": int(model[-1].n_iter_),
    }
    a.out.mkdir(parents=True, exist_ok=True)
    with open(a.out / "model.pkl", "wb") as f:
        pickle.dump(model, f)
    (a.out / "train_report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    curve.to_csv(a.out / "threshold_curve.csv", index=False)
    print(f"Guardado en {a.out}/ (model.pkl, train_report.json). Siguiente: python ml/scripts/export.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
