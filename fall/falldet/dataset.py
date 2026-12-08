"""Acceso al UR Fall Detection Dataset (URFD).

Fuente: https://fenix.ur.edu.pl/~mkepski/ds/uf.html
Licencia: CC BY-NC-SA 4.0, uso académico no comercial.
Cita: Kwolek, B., Kepski, M. (2014). Human fall detection on embedded platform
using depth maps and wireless accelerometer. Computer Methods and Programs in
Biomedicine, 117(3), 489-501.

Qué descargamos y por qué:
- `{seq}-cam0.mp4`: video de vista previa de la cámara frontal (cam0), 640x240 a
  30 fps, con la profundidad a la izquierda y el RGB (320x240) a la derecha.
  Pesa ~1.2 MB por secuencia (~90 MB las 70) frente a ~60 MB por secuencia de
  los zip de PNG RGB a 640x480 (~4.2 GB en total). Usamos solo la mitad RGB.
- `{seq}-data.csv`: número de cuadro y milisegundos desde el inicio.
- `urfall-cam0-falls.csv` y `urfall-cam0-adls.csv`: etiqueta de postura por
  cuadro (-1 no acostado, 0 cayendo / transición, 1 acostado en el piso).
"""

from __future__ import annotations

import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from . import DATA_RAW

BASE_URL = "https://fenix.ur.edu.pl/~mkepski/ds/data/"
N_FALLS = 30
N_ADLS = 40
LABEL_FILES = ("urfall-cam0-falls.csv", "urfall-cam0-adls.csv")
LABEL_COLUMNS = [
    "sequence", "frame", "label", "HeightWidthRatio", "MajorMinorRatio",
    "BoundingBoxOccupancy", "MaxStdXZ", "HHmaxRatio", "H", "D", "P40",
]


def sequence_ids() -> list[str]:
    falls = [f"fall-{i:02d}" for i in range(1, N_FALLS + 1)]
    adls = [f"adl-{i:02d}" for i in range(1, N_ADLS + 1)]
    return falls + adls


def is_fall(seq: str) -> bool:
    return seq.startswith("fall-")


def files_for(seq: str) -> list[str]:
    return [f"{seq}-cam0.mp4", f"{seq}-data.csv"]


def _download(url: str, dest: Path, retries: int = 3) -> None:
    for attempt in range(retries):
        try:
            tmp = dest.with_suffix(dest.suffix + ".part")
            req = urllib.request.Request(url, headers={"User-Agent": "gesture-lab-fall/1.0 (academic)"})
            with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
                while chunk := r.read(1 << 16):
                    f.write(chunk)
            tmp.replace(dest)
            return
        except Exception:  # red inestable: reintentar con espera
            if attempt == retries - 1:
                raise
            time.sleep(5 * (attempt + 1))


def download(seqs: list[str] | None = None, raw_dir: Path = DATA_RAW, pause: float = 0.5,
             verbose: bool = True) -> list[Path]:
    """Descarga (si faltan) videos, sincronización y etiquetas. Secuencial y con
    pausa entre archivos para no saturar el servidor de la universidad."""
    raw_dir.mkdir(parents=True, exist_ok=True)
    names = list(LABEL_FILES)
    for s in seqs or sequence_ids():
        names += files_for(s)
    out = []
    for name in names:
        dest = raw_dir / name
        if not dest.exists() or dest.stat().st_size == 0:
            if verbose:
                print(f"descargando {name}")
            _download(BASE_URL + name, dest)
            time.sleep(pause)
        out.append(dest)
    return out


def load_labels(raw_dir: Path = DATA_RAW) -> pd.DataFrame:
    frames = [pd.read_csv(raw_dir / f, header=None, names=LABEL_COLUMNS) for f in LABEL_FILES]
    df = pd.concat(frames, ignore_index=True)
    return df[["sequence", "frame", "label"]]


def load_sync(seq: str, raw_dir: Path = DATA_RAW) -> pd.DataFrame:
    """Columnas: frame (1-indexado), t_ms (ms desde el inicio de la secuencia)."""
    df = pd.read_csv(raw_dir / f"{seq}-data.csv", header=None)
    df = df.iloc[:, :2]
    df.columns = ["frame", "t_ms"]
    return df


@dataclass
class FallEvent:
    """Momentos clave de una secuencia, en segundos desde el inicio.

    onset:  primer cuadro etiquetado 0 (empieza la caída / transición)
    impact: primer cuadro etiquetado 1 (la persona ya está en el piso).
            Lo usamos como "momento del impacto" para medir la latencia.
    En las ADL donde la persona se acuesta a propósito también hay cuadros 0 y 1:
    se guardan (sirven para el análisis de errores) pero `is_fall` es False.
    """
    seq: str
    onset: float | None
    impact: float | None
    is_fall: bool = False


def events(labels: pd.DataFrame, raw_dir: Path = DATA_RAW) -> dict[str, FallEvent]:
    out = {}
    for seq in sequence_ids():
        sync = load_sync(seq, raw_dir).set_index("frame")["t_ms"]
        lab = labels[labels.sequence == seq].sort_values("frame")
        onset = impact = None
        f0 = lab.loc[lab.label == 0, "frame"]
        f1 = lab.loc[lab.label == 1, "frame"]
        if len(f0):
            onset = float(sync.get(int(f0.iloc[0]), np.nan)) / 1000.0
        if len(f1):
            impact = float(sync.get(int(f1.iloc[0]), np.nan)) / 1000.0
        out[seq] = FallEvent(seq, onset, impact, is_fall(seq))
    return out
