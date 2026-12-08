"""Etiquetas y secuencias definidas en contracts/gestures.json (fuente de verdad)."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

ML_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = ML_DIR.parent
CONTRACTS_DIR = REPO_DIR / "contracts"


@lru_cache(maxsize=1)
def load_gestures(path: str | None = None) -> dict:
    p = Path(path) if path else CONTRACTS_DIR / "gestures.json"
    return json.loads(p.read_text(encoding="utf-8"))


def label_ids() -> list[str]:
    """Etiquetas en el orden del contrato (incluye "none")."""
    return [lab["id"] for lab in load_gestures()["labels"]]


def sequence(seq_id: str) -> dict:
    for s in load_gestures()["sequences"]:
        if s["id"] == seq_id:
            return s
    raise KeyError(seq_id)


LABELS: list[str] = label_ids()
NONE = "none"
