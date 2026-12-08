"""Carga de desktop/config.yaml (con valores por defecto si falta alguna clave)."""
from __future__ import annotations

import copy
from pathlib import Path

import yaml

DESKTOP_DIR = Path(__file__).resolve().parent
DEFAULT_PATH = DESKTOP_DIR / "config.yaml"


def _merge(base: dict, over: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        out[k] = _merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def load_config(path: str | Path | None = None, overrides: dict | None = None) -> dict:
    base = yaml.safe_load(DEFAULT_PATH.read_text(encoding="utf-8"))
    if path and Path(path).resolve() != DEFAULT_PATH:
        base = _merge(base, yaml.safe_load(Path(path).read_text(encoding="utf-8")))
    cfg = _merge(base, overrides or {})
    if cfg["profile"] not in cfg["profiles"]:
        raise ValueError(f"perfil desconocido: {cfg['profile']} (opciones: {list(cfg['profiles'])})")
    mp = Path(cfg["model_path"]).expanduser()
    cfg["model_path"] = str(mp if mp.is_absolute() else (DESKTOP_DIR / mp).resolve())
    return cfg
