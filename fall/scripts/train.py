"""Entrena el modelo final que usa la demo (semilla fija).

Uso:
    python fall/scripts/train.py                       # random forest (por defecto)
    python fall/scripts/train.py --model gradient_boosting

Pasos:
1. Construye las ventanas etiquetadas de las 70 secuencias.
2. Elige el umbral con validación cruzada agrupada por secuencia (5 folds):
   puntajes fuera de fold -> curva de umbral -> umbral más alto que logra el
   recall mínimo. Nunca se elige el umbral con puntajes del mismo modelo que
   ya vio esas secuencias (estarían inflados).
3. Reentrena con TODAS las ventanas etiquetadas y guarda modelo + umbral en
   fall/models/fall_model.joblib (ignorado por Git; derivado de datos CC BY-NC-SA).

La estimación honesta del desempeño NO sale de aquí sino de evaluate.py
(validación anidada), porque aquí el umbral se elige con todos los datos.
"""

from __future__ import annotations

import argparse
import sys
import warnings
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
warnings.filterwarnings("ignore", category=RuntimeWarning)

import joblib  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.base import clone  # noqa: E402

from falldet import MODELS_DIR, SEED  # noqa: E402
from falldet.evaluation import select_threshold, threshold_curve  # noqa: E402
from falldet.features import MODEL_FEATURES  # noqa: E402
from falldet.pipeline import _folds, _score, build_windows, make_models, seq_scores  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default="random_forest", choices=list(make_models()))
    ap.add_argument("--window", type=float, default=1.5)
    ap.add_argument("--min-recall", type=float, default=0.9)
    ap.add_argument("--k", type=int, default=2)
    ap.add_argument("--seed", type=int, default=SEED)
    args = ap.parse_args()
    np.random.seed(args.seed)

    df, evs = build_windows(args.window)
    model = make_models()[args.model]
    oof = np.full(len(df), np.nan)
    for tr, te in _folds(df, 5, args.seed):
        m = df.seq.isin(te).to_numpy()
        oof[m] = _score(model, df[df.seq.isin(tr)], df[m])
    curve = threshold_curve(seq_scores(df, oof), evs, k=args.k)
    th = select_threshold(curve, args.min_recall)
    row = curve.set_index("threshold").loc[th]
    print(f"umbral elegido: {th:.3f} (en CV agrupada: recall {row.recall:.0%}, "
          f"{int(row.false_alarms)} falsas alarmas en {row.normal_minutes:.1f} min)")

    labeled = df[df.label >= 0]
    final = clone(model).fit(labeled[MODEL_FEATURES], labeled.label)
    if hasattr(final, "feature_importances_"):
        imp = pd.Series(final.feature_importances_, index=MODEL_FEATURES).sort_values(ascending=False)
        print("importancia (impureza) de features:\n" + imp.round(3).to_string())

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    out = MODELS_DIR / "fall_model.joblib"
    joblib.dump({"model": final, "threshold": th, "k": args.k, "window": args.window,
                 "features": MODEL_FEATURES, "name": args.model, "seed": args.seed}, out)
    print(f"modelo guardado en {out}")


if __name__ == "__main__":
    main()
