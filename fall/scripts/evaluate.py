"""Evaluación honesta: validación cruzada anidada y agrupada por secuencia.

Uso:
    python fall/scripts/evaluate.py                    # 10 semillas (0-9) + corrida de referencia (42)
    python fall/scripts/evaluate.py --n-seeds 3        # más rápido
    python fall/scripts/evaluate.py --min-recall 0.95 --window 1.0

Imprime, para el baseline de umbrales y los dos modelos, las métricas por
evento sobre secuencias que el modelo NUNCA vio (ni para entrenar ni para
elegir el umbral).

Por qué varias semillas: con solo 70 secuencias, la forma en que se reparten
entre folds mueve el resultado (una o dos caídas, una o dos falsas alarmas).
Una sola semilla puede ser un caso favorable o desfavorable; por eso se repite
la validación anidada con 10 particiones distintas y se reportan mediana,
rango intercuartil y rango.

Guarda el resumen en fall/results/metrics.json; el detalle por secuencia de la
corrida de referencia en fall/results/per_sequence_<detector>.csv y sus
puntajes fuera de fold en fall/data/processed/oof_scores.csv (los usa el
notebook 03 para el análisis de errores).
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


def run_seed(df: pd.DataFrame, evs: dict, seed: int, min_recall: float, k: int) -> tuple[dict, dict, dict]:
    detectors = {"umbrales": ThresholdDetector(), **make_models()}
    results, oofs, pers = {}, {}, {}
    for name, det in detectors.items():
        oof, _, per_seq = nested_group_cv(df, evs, det, min_recall=min_recall, seed=seed, k=k)
        results[name] = summarize(per_seq)
        oofs[name], pers[name] = oof, per_seq
    return results, oofs, pers


def aggregate(by_seed: dict[int, dict]) -> dict:
    """Mediana, cuartiles y rango de cada métrica entre semillas."""
    out = {}
    names = next(iter(by_seed.values())).keys()
    for name in names:
        rows = pd.DataFrame([{**{m: r[name][m] for m in ("detected", "false_alarms", "fa_per_hour",
                                                          "latency_median_s", "adl_seqs_with_alarm")},
                              "seed": sd} for sd, r in by_seed.items()])
        agg = {}
        for m in ("detected", "false_alarms", "fa_per_hour", "latency_median_s", "adl_seqs_with_alarm"):
            v = rows[m].astype(float)
            agg[m] = {"median": round(float(v.median()), 2), "q1": round(float(v.quantile(0.25)), 2),
                      "q3": round(float(v.quantile(0.75)), 2), "min": round(float(v.min()), 2),
                      "max": round(float(v.max()), 2), "mean": round(float(v.mean()), 2),
                      "values": [round(float(x), 2) for x in v]}
        r0 = next(iter(by_seed.values()))[name]
        agg["n_falls"], agg["n_adl"], agg["normal_minutes"] = r0["n_falls"], r0["n_adl"], r0["normal_minutes"]
        agg["seeds"] = [int(x) for x in rows.seed]
        out[name] = agg
    return out


def print_repeated(agg: dict) -> None:
    def fmt(d, dec=0):
        f = f"{{:.{dec}f}}"
        return f"{f.format(d['median'])} [{f.format(d['q1'])}-{f.format(d['q3'])}] ({f.format(d['min'])}-{f.format(d['max'])})"
    rows = [{"detector": n, f"caídas detectadas de {a['n_falls']}": fmt(a["detected"]),
             f"falsas alarmas en {a['normal_minutes']:.1f} min": fmt(a["false_alarms"]),
             "FA/hora": fmt(a["fa_per_hour"]), "latencia mediana (s)": fmt(a["latency_median_s"], 2)}
            for n, a in agg.items()]
    with pd.option_context("display.width", 220, "display.max_columns", 20):
        print(pd.DataFrame(rows).to_string(index=False))
    print("formato: mediana [rango intercuartil] (mínimo-máximo) entre semillas")


def save_reference(df: pd.DataFrame, oofs: dict, pers: dict) -> None:
    for name, per_seq in pers.items():
        per_seq.drop(columns=["alarms"]).to_csv(RESULTS_DIR / f"per_sequence_{name}.csv", index=False)
    scores = df[["seq", "is_fall", "t_end", "label"]].copy()
    for name, oof in oofs.items():
        scores[f"score_{name}"] = oof
    DATA_PROCESSED.mkdir(parents=True, exist_ok=True)
    scores.to_csv(DATA_PROCESSED / "oof_scores.csv", index=False)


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
    ap.add_argument("--seed", type=int, default=SEED, help="semilla de la corrida de referencia")
    ap.add_argument("--n-seeds", type=int, default=10, help="semillas 0..n-1 para la CV repetida")
    ap.add_argument("--no-save", action="store_true")
    args = ap.parse_args()

    np.random.seed(args.seed)
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    df, evs = build_windows(args.window)

    by_seed = {}
    for sd in range(args.n_seeds):
        by_seed[sd], _, _ = run_seed(df, evs, sd, args.min_recall, args.k)
        print(f"semilla {sd}: " + ", ".join(
            f"{n} {r['detected']}/{r['n_falls']} caídas, {r['false_alarms']} FA" for n, r in by_seed[sd].items()),
            flush=True)
    agg = aggregate(by_seed)
    ref, oofs, pers = run_seed(df, evs, args.seed, args.min_recall, args.k)

    print(f"\nValidación anidada agrupada por secuencia (5 externos x 4 internos), repetida con "
          f"{args.n_seeds} semillas; ventana {args.window} s; política: umbral más alto con recall >= "
          f"{args.min_recall:.0%} en los folds internos.\n")
    print_repeated(agg)
    print(f"\nCorrida de referencia (semilla {args.seed}; la usa el notebook 03 para el análisis de errores):")
    print_table(ref)
    print("\nLatencia = segundos desde el primer cuadro 'acostado'; negativa = alarma antes de tocar el piso.")
    if not args.no_save:
        save_reference(df, oofs, pers)
        p0 = next(iter(pers.values()))
        meta = {"normal_minutes_adl": round(float(p0[~p0.is_fall].normal_seconds.sum() / 60), 2),
                "normal_minutes_before_falls": round(float(p0[p0.is_fall].normal_seconds.sum() / 60), 2),
                "window_s": args.window, "min_recall_policy": args.min_recall, "k_consecutive": args.k,
                "repeated_seeds": list(range(args.n_seeds)), "reference_seed": args.seed,
                "n_windows": int(len(df)), "n_sequences": int(df.seq.nunique()),
                "data": "UR Fall Detection Dataset, cam0 RGB, 30 caídas + 40 ADL (datos reales)",
                "license": "Métricas derivadas del UR Fall Detection Dataset, CC BY-NC-SA 4.0",
                "normal_time_note": "Actividad normal = ADL completas + tramo previo al inicio de cada caída"}
        (RESULTS_DIR / "metrics.json").write_text(json.dumps(
            {"meta": meta, "repeated": agg, "reference": ref,
             "per_seed": {str(k): v for k, v in by_seed.items()}}, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"guardado en {RESULTS_DIR / 'metrics.json'}")


if __name__ == "__main__":
    main()
