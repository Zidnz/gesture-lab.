"""Evaluación honesta: validación cruzada anidada y agrupada por secuencia.

Uso:
    python fall/scripts/evaluate.py
    python fall/scripts/evaluate.py --min-recall 0.95 --window 1.0

Imprime, para el baseline de umbrales y los dos modelos, las métricas por
evento sobre secuencias que el modelo NUNCA vio (ni para entrenar ni para
elegir el umbral). Guarda el resumen en fall/results/metrics.json y el detalle
por secuencia en fall/results/per_sequence_<detector>.csv.
"""

from __future__ import annotations

import argparse
import json
import sys
import warnings
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
warnings.filterwarnings("ignore", category=RuntimeWarning)

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

from falldet import DATA_PROCESSED, RESULTS_DIR, SEED  # noqa: E402
from falldet.detector import ThresholdDetector  # noqa: E402
from falldet.pipeline import build_windows, make_models, nested_group_cv, summarize  # noqa: E402


def run(window: float, min_recall: float, k: int, seed: int) -> tuple[dict, dict]:
    df, evs = build_windows(window)
    detectors = {"umbrales": ThresholdDetector(), **make_models()}
    results, oof_all = {}, {}
    for name, det in detectors.items():
        oof, _, per_seq = nested_group_cv(df, evs, det, min_recall=min_recall, seed=seed, k=k)
        results[name] = summarize(per_seq)
        oof_all[name] = oof
        per_seq.drop(columns=["alarms"]).to_csv(RESULTS_DIR / f"per_sequence_{name}.csv", index=False)
    scores = df[["seq", "is_fall", "t_end", "label"]].copy()
    for name, oof in oof_all.items():
        scores[f"score_{name}"] = oof
    DATA_PROCESSED.mkdir(parents=True, exist_ok=True)
    scores.to_csv(DATA_PROCESSED / "oof_scores.csv", index=False)
    meta = {"window_s": window, "min_recall_policy": min_recall, "k_consecutive": k, "seed": seed,
            "n_windows": int(len(df)), "n_sequences": int(df.seq.nunique()),
            "data": "UR Fall Detection Dataset, cam0 RGB, 30 caídas + 40 ADL (datos reales)"}
    return results, meta


def print_table(results: dict) -> None:
    rows = []
    for name, r in results.items():
        rows.append({
            "detector": name,
            "caídas detectadas": f"{r['detected']}/{r['n_falls']}",
            "recall": f"{r['recall']:.0%}",
            "falsas alarmas": f"{r['false_alarms']} en {r['normal_minutes']:.1f} min",
            "FA/hora (IC95)": f"{r['fa_per_hour']:.0f} ({r['fa_per_hour_ci95'][0]:.0f}-{r['fa_per_hour_ci95'][1]:.0f})",
            "ADL con alarma": f"{r['adl_seqs_with_alarm']}/{r['n_adl']}",
            "latencia mediana (s)": r["latency_median_s"],
            "latencia p90 (s)": r["latency_p90_s"],
        })
    with pd.option_context("display.width", 200, "display.max_columns", 20):
        print(pd.DataFrame(rows).to_string(index=False))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--window", type=float, default=1.5)
    ap.add_argument("--min-recall", type=float, default=0.9)
    ap.add_argument("--k", type=int, default=2, help="ventanas seguidas para disparar")
    ap.add_argument("--seed", type=int, default=SEED)
    ap.add_argument("--no-save", action="store_true")
    args = ap.parse_args()

    np.random.seed(args.seed)
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    results, meta = run(args.window, args.min_recall, args.k, args.seed)
    print(f"Validación anidada agrupada por secuencia (5 externos x 4 internos), ventana {args.window} s, "
          f"política: umbral más alto con recall >= {args.min_recall:.0%} en los folds internos.\n")
    print_table(results)
    print("\nLatencia = segundos desde el primer cuadro 'acostado'; negativa = alarma antes de tocar el piso.")
    if not args.no_save:
        (RESULTS_DIR / "metrics.json").write_text(
            json.dumps({"meta": meta, "results": results}, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"guardado en {RESULTS_DIR / 'metrics.json'}")


if __name__ == "__main__":
    main()
