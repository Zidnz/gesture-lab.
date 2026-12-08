"""Utilidades de figuras: estilo, aviso de datos sintéticos y guardado."""
from __future__ import annotations

import os
from pathlib import Path

import matplotlib.pyplot as plt

from .dataset import SYNTHETIC_NOTICE
from .labels import ML_DIR

FIG_DIR = ML_DIR / "notebooks" / "figures"
COLORS = {"reglas": "#8a8f98", "logistica": "#4c78a8", "random_forest": "#59a14f", "mlp": "#e15759"}


def style() -> None:
    plt.rcParams.update({
        "figure.dpi": 110, "savefig.dpi": 130, "axes.spines.top": False, "axes.spines.right": False,
        "axes.grid": True, "grid.alpha": 0.25, "font.size": 10, "axes.titleweight": "bold",
        "figure.constrained_layout.use": True,
    })


def mark_synthetic(fig, synthetic: bool) -> None:
    """Aviso visible en la figura cuando los datos son sintéticos."""
    if synthetic:
        fig.suptitle(SYNTHETIC_NOTICE, color="#b03a2e", fontsize=9, fontweight="bold")


def save(fig, name: str, synthetic: bool) -> Path:
    mark_synthetic(fig, synthetic)
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    path = FIG_DIR / f"{name}.png"
    fig.savefig(path, bbox_inches="tight")
    extra = os.environ.get("GESTURELAB_SCREENS_DIR")
    if extra:
        Path(extra).mkdir(parents=True, exist_ok=True)
        fig.savefig(Path(extra) / f"{name}.png", bbox_inches="tight")
    return path
