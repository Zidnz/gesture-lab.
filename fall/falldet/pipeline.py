"""Del .npz de keypoints a la tabla de ventanas etiquetadas, y validación agrupada."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.model_selection import StratifiedGroupKFold

from . import DATA_PROCESSED, SEED
from .dataset import FallEvent, events, load_labels, sequence_ids
from .detector import ThresholdDetector
from .evaluation import SeqScores, evaluate_events, select_threshold, threshold_curve
from .features import MODEL_FEATURES, label_windows, sequence_windows
from .pose import load_sequence

WINDOW = 1.5


def build_windows(window: float = WINDOW, seqs: list[str] | None = None) -> tuple[pd.DataFrame, dict[str, FallEvent]]:
    evs = events(load_labels())
    tables = []
    for seq in seqs or sequence_ids():
        path = DATA_PROCESSED / f"{seq}.npz"
        if not path.exists():
            continue
        t, kp = load_sequence(path)
        w = sequence_windows(t, kp, window=window)
        ev = evs[seq]
        w["label"] = label_windows(w.t_end.to_numpy(), ev.onset if ev.is_fall else None,
                                   ev.impact if ev.is_fall else None)
        w.insert(0, "seq", seq)
        w.insert(1, "is_fall", ev.is_fall)
        tables.append(w)
    return pd.concat(tables, ignore_index=True), evs


def make_models() -> dict:
    """Modelos sobre features de ventana. Ambos aceptan NaN de forma nativa."""
    return {
        "random_forest": RandomForestClassifier(
            n_estimators=300, min_samples_leaf=3, class_weight="balanced_subsample",
            n_jobs=1, random_state=SEED),
        "gradient_boosting": HistGradientBoostingClassifier(
            max_iter=200, learning_rate=0.05, max_leaf_nodes=15, l2_regularization=1.0,
            class_weight="balanced", random_state=SEED),
    }


def _seq_scores(df: pd.DataFrame, scores: np.ndarray) -> dict[str, SeqScores]:
    out = {}
    for seq, idx in df.groupby("seq", sort=False).indices.items():
        out[seq] = SeqScores(df.t_end.to_numpy()[idx], scores[idx])
    return out


def _score(model, train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
    if isinstance(model, ThresholdDetector):
        return model.score(test)
    tr = train[train.label >= 0]
    m = clone(model).fit(tr[MODEL_FEATURES], tr.label)
    return m.predict_proba(test[MODEL_FEATURES])[:, 1]


def _folds(df: pd.DataFrame, n_splits: int, seed: int):
    seqs = df.drop_duplicates("seq")[["seq", "is_fall"]].reset_index(drop=True)
    cv = StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=seed)
    for tr, te in cv.split(seqs, seqs.is_fall, groups=seqs.seq):
        yield set(seqs.seq[tr]), set(seqs.seq[te])


def nested_group_cv(df: pd.DataFrame, evs: dict[str, FallEvent], model, n_outer: int = 5,
                    n_inner: int = 4, min_recall: float = 0.9, seed: int = SEED, **alarm_kw):
    """Validación cruzada ANIDADA y agrupada por secuencia.

    - Externa: cada secuencia completa cae en un solo fold de prueba.
    - Interna (solo con las secuencias de entrenamiento): puntajes fuera de
      fold -> curva de umbral -> umbral según la política de `select_threshold`.
    Así el umbral nunca se elige mirando las secuencias de prueba.

    Devuelve: puntajes fuera de fold (todas las secuencias), umbral elegido por
    fold y el resumen de eventos aplicando a cada fold SU umbral.
    """
    oof = np.full(len(df), np.nan)
    chosen, per_fold = {}, []
    for k, (tr_seqs, te_seqs) in enumerate(_folds(df, n_outer, seed)):
        tr = df[df.seq.isin(tr_seqs)]
        te_mask = df.seq.isin(te_seqs).to_numpy()
        inner = np.full(len(tr), np.nan)
        for itr, ite in _folds(tr, n_inner, seed + 1):
            m_te = tr.seq.isin(ite).to_numpy()
            inner[m_te] = _score(model, tr[tr.seq.isin(itr)], tr[m_te])
        curve = threshold_curve(_seq_scores(tr, inner), evs, **alarm_kw)
        th = select_threshold(curve, min_recall)
        oof[te_mask] = _score(model, tr, df[te_mask])
        te = df[te_mask]
        summ, per = evaluate_events(_seq_scores(te, oof[te_mask]), evs, th, **alarm_kw)
        per["fold"], per["threshold"] = k, th
        per_fold.append(per)
        for s in te_seqs:
            chosen[s] = th
    per_seq = pd.concat(per_fold, ignore_index=True)
    return oof, chosen, per_seq


def summarize(per_seq: pd.DataFrame) -> dict:
    """Agrega el detalle por secuencia (cada una evaluada con el umbral de su fold)."""
    from .evaluation import poisson_ci
    falls = per_seq[per_seq.is_fall]
    hours = per_seq.normal_seconds.sum() / 3600
    fa = int(per_seq.false_alarms.sum())
    lat = falls.latency.dropna()
    lo, hi = poisson_ci(fa, hours)
    return {
        "n_falls": int(len(falls)), "detected": int(falls.detected.sum()),
        "recall": float(falls.detected.mean()),
        "false_alarms": fa, "normal_minutes": round(hours * 60, 2),
        "fa_per_hour": round(fa / hours, 1), "fa_per_hour_ci95": [round(lo, 1), round(hi, 1)],
        "adl_seqs_with_alarm": int((per_seq[~per_seq.is_fall].false_alarms > 0).sum()),
        "n_adl": int((~per_seq.is_fall).sum()),
        "latency_median_s": round(float(lat.median()), 2) if len(lat) else None,
        "latency_p90_s": round(float(lat.quantile(0.9)), 2) if len(lat) else None,
        "thresholds_by_fold": sorted(set(round(float(x), 3) for x in per_seq.threshold)),
    }


def seq_scores(df: pd.DataFrame, scores: np.ndarray) -> dict[str, SeqScores]:
    return _seq_scores(df, scores)
