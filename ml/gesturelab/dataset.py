"""Carga y guardado del dataset de landmarks.

Esquema (una fila por cuadro), igual para captura real y datos sintéticos:

    participant, session, hand, timestamp_ms, label, burst_id, source, frame_w, frame_h, x0, y0, z0, ..., x20, y20, z20

frame_w / frame_h son el ancho y alto del cuadro que procesó MediaPipe: la normalización
(contrato v2) los usa para corregir la relación de aspecto.

Se guardan los landmarks CRUDOS (coordenadas de MediaPipe), no los normalizados,
para poder cambiar la normalización sin recapturar. Nunca se guardan imágenes.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from .labels import LABELS, ML_DIR
from .normalize import handedness_to_bool, normalize_batch
from .synthetic import LANDMARK_COLS, META_COLS, make_dataset

RAW_DIR = ML_DIR / "data" / "raw"
FEATURE_COLS = [f"f{i}" for i in range(63)]
SYNTHETIC_NOTICE = (
    "Resultados con datos sintéticos; no representan desempeño real. Reejecutar con ml/data/raw/"
)


@dataclass
class Dataset:
    frame: pd.DataFrame  # metadatos + landmarks crudos
    source: str  # "raw" o "synthetic"

    @property
    def is_synthetic(self) -> bool:
        return self.source == "synthetic"

    @property
    def X(self) -> np.ndarray:
        return features(self.frame)

    @property
    def y(self) -> np.ndarray:
        return self.frame["label"].to_numpy()

    def groups(self, by: str = "participant") -> np.ndarray:
        return self.frame[by].to_numpy()


def landmarks_array(df: pd.DataFrame) -> np.ndarray:
    return df[LANDMARK_COLS].to_numpy(dtype=np.float64).reshape(len(df), 21, 3)


def aspect_array(df: pd.DataFrame) -> np.ndarray:
    return df["frame_w"].to_numpy(dtype=np.float64) / df["frame_h"].to_numpy(dtype=np.float64)


def features(df: pd.DataFrame, correct_aspect: bool = True) -> np.ndarray:
    """Vector normalizado de 63 floats por cuadro (contrato de normalización v2).

    correct_aspect=False reproduce la normalización v1 (sin corregir aspecto); solo se usa
    para medir el efecto de la corrección en el notebook 02.
    """
    aspect = aspect_array(df) if correct_aspect else 1.0
    return normalize_batch(landmarks_array(df), handedness_to_bool(df["hand"].to_numpy()), aspect)


def validate(df: pd.DataFrame) -> pd.DataFrame:
    missing = [c for c in META_COLS + LANDMARK_COLS if c not in df.columns]
    if "source" in missing:
        df = df.assign(source="raw")
        missing.remove("source")
    if "burst_id" in missing:
        df = df.assign(burst_id=df["session"].astype(str))
        missing.remove("burst_id")
    if missing:
        raise ValueError(f"faltan columnas en el dataset: {missing[:6]}{'...' if len(missing) > 6 else ''}")
    unknown = sorted(set(df["label"]) - set(LABELS))
    if unknown:
        raise ValueError(f"etiquetas fuera de contracts/gestures.json: {unknown}")
    if not ((df["frame_w"] > 0) & (df["frame_h"] > 0)).all():
        raise ValueError("frame_w y frame_h deben ser positivos")
    if df[LANDMARK_COLS].isna().any().any():
        raise ValueError("hay landmarks vacíos (NaN)")
    handedness_to_bool(df["hand"].to_numpy())
    return df


def save(df: pd.DataFrame, path: str | Path) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.suffix == ".parquet":
        df.to_parquet(path, index=False)
    else:
        df.to_csv(path, index=False)
    return path


def read_raw(raw_dir: str | Path = RAW_DIR) -> pd.DataFrame | None:
    raw_dir = Path(raw_dir)
    files = sorted(list(raw_dir.glob("**/*.csv")) + list(raw_dir.glob("**/*.parquet"))) if raw_dir.exists() else []
    if not files:
        return None
    parts = [pd.read_parquet(f) if f.suffix == ".parquet" else pd.read_csv(f) for f in files]
    df = pd.concat(parts, ignore_index=True)
    for c in ("participant", "session", "hand", "label", "burst_id", "source"):
        if c in df.columns:
            df[c] = df[c].astype(str)
    return validate(df)


def load_dataset(source: str | None = None, raw_dir: str | Path = RAW_DIR, seed: int = 0, **synthetic_kwargs) -> Dataset:
    """Carga el dataset.

    source:
      - "auto" (por defecto): datos reales de ml/data/raw/ si existen; si no, sintéticos.
      - "raw": exige datos reales.
      - "synthetic": siempre sintéticos.
    También se puede fijar con la variable de entorno GESTURELAB_SOURCE.
    """
    source = source or os.environ.get("GESTURELAB_SOURCE", "auto")
    if source not in ("auto", "raw", "synthetic"):
        raise ValueError(f"source inválido: {source}")
    if source in ("auto", "raw"):
        df = read_raw(raw_dir)
        if df is not None:
            return Dataset(df, "raw")
        if source == "raw":
            raise FileNotFoundError(f"no hay CSV/Parquet en {raw_dir}; captura datos con scripts/capture.py")
    return Dataset(make_dataset(seed=seed, **synthetic_kwargs), "synthetic")
